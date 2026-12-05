import { buildSentenceGroups, distributeGroupTranslation } from "./sentence-groups.js";
import { classifyProviderLimit, providerRetryDelay } from "./provider-limits.js";
import { buildProviderRequest, createReasoningProfile, extractText, getReasoningFallbackMode } from "./provider-request.js";
import { assertProviderEndpoint } from "./provider-security.js";
import { getCustomSystemPromptSettingKey, getDeepLEndpoint, isCustomTranslationStyle, buildSystemPromptFromSettings, buildStyleSystemPrompt, extractStyleSystemPrompt, normalizeLlmParallelRequests } from "./defaults.js";
import { isCustomLlmProviderId } from "./custom-llm-options.js";
import { getSettings } from "./storage.js";
import { getExchangeRates } from "./exchange-rates.js";
import { buildUnitLocalizationPromptLines } from "./unit-localization.js";
import { decodeXmlEntities, normalizeCue, validateCues } from "./subtitles.js";

const TRANSLATION_CACHE_KEY = "translationCache";
const TRANSLATION_CACHE_VERSION = "v6";
export const TRANSLATION_CACHE_MAX_ENTRIES = 30;
export const TRANSLATION_CACHE_MAX_BYTES = 4 * 1024 * 1024;
const DEFAULT_MAX_CUE_CHARS_PER_CHUNK = 24000;
const DEFAULT_MAX_CUES_PER_CHUNK = 500;
const DEFAULT_LLM_CHUNK_MAX_DURATION_SECONDS = 420;
const MIN_LLM_RETRY_CUES_PER_CHUNK = 1;
const LLM_ALIGNMENT_MAX_SPLIT_DEPTH = 1;
const ALIGNMENT_FALLBACK_REASON = "alignment_failed";
const LLM_ALIGNMENT_MAX_CUES = 40;
const LLM_ALIGNMENT_MAX_CHARS = 3000;
const LLM_ALIGNMENT_MAX_SECONDS = 90;
// Simple mode usually runs on a free API tier, where two parallel requests already hit 429.
const LLM_PARALLEL_CHUNK_LIMIT = 1;
const GOOGLE_MAX_CHARS_PER_CHUNK = 1500;
const GOOGLE_TRANSLATE_PROVIDER_ID = "googleTranslate";
const DEEPL_MAX_TEXTS_PER_REQUEST = 50;
const DEEPL_MAX_REQUEST_BODY_BYTES = 128 * 1024;
const QUOTA_EXCEEDED_FALLBACK_REASON = "quota_exceeded";
const CONTEXT_CUE_COUNT = 8;
const INITIAL_LLM_CHUNK_MAX_DURATION_SECONDS = 60;
const INITIAL_LLM_CHUNK_MAX_CHARS = 1500;
const LLM_RATE_LIMIT_FALLBACK_THRESHOLD = 4;
const LLM_RATE_LIMIT_RETRY_BASE_DELAY_MS = 1000;
// A provider-wide limit (e.g. EXAONE "service limit(600) exceeded per minute") says nothing about this
// user's usage, so it neither lowers concurrency nor uses up the user rate-limit budget above.
const LLM_SERVICE_LIMIT_FALLBACK_THRESHOLD = 6;
const LLM_LEARNED_LIMITS_STORAGE_KEY = "llmLearnedLimits";
const LLM_LEARNED_LIMITS_TTL_MS = 6 * 60 * 60 * 1000;
// Request starts are spaced at least this far apart. Tests lower it to keep fake requests fast.
export const llmRequestTiming = { minIntervalMs: 1000 };
const LLM_TRANSIENT_RETRY_MAX_ATTEMPTS = 5;
const LLM_TRANSIENT_RETRY_BASE_DELAY_MS = 1000;
const LLM_TRANSIENT_RETRY_MAX_AFTER_MS = 30000;
const LLM_TRANSIENT_STATUS_CODES = new Set([408, 500, 502, 503, 504]);
const LLM_CHUNK_SIZE_STATUS_CODES = new Set([413]);
const LLM_SERVER_BUSY_STATUS_CODES = new Set([503, 529]);
const LLM_SERVER_BUSY_FALLBACK_THRESHOLD = 3;
const LLM_SERVER_BUSY_RETRY_BASE_DELAY_MS = 3000;
const LLM_SERVER_BUSY_RECOVERY_MS = 30000;

function throwIfAborted(signal) {
  if (signal?.aborted) throw signal.reason || new DOMException("Translation canceled.", "AbortError");
}

function waitForAbortableDelay(delayMs, signal) {
  throwIfAborted(signal);
  return new Promise((resolve, reject) => {
    const timeoutId = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, delayMs);
    const onAbort = () => {
      clearTimeout(timeoutId);
      reject(signal.reason || new DOMException("Translation canceled.", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function selectSentenceContext(cues, before = false) {
  const candidates = before ? cues.slice(-4).reverse() : cues.slice(0, 4);
  const selected = [];
  let chars = 0;
  for (const cue of candidates) {
    const remaining = 600 - chars;
    if (remaining <= 0) break;
    const text = before ? cue.text.slice(-remaining) : cue.text.slice(0, remaining);
    selected.push({ text });
    chars += text.length;
    if (selected.length >= 2 && (before
      ? /[.!?。！？]["'”’」』)\]]*\s*$/u.test(candidates[selected.length]?.text || "")
      : /[.!?。！？]["'”’」』)\]]*\s*$/u.test(text))) break;
  }
  return before ? selected.reverse() : selected;
}

// YouTube marks a speaker change with ">>". Models copy it into the reply, where it lands
// next to JSON quotes and breaks the syntax, so a leading one is dropped and an inner one becomes a dash.
function stripSpeakerMarkers(text) {
  const cleaned = String(text ?? "").replace(/^\s*>>+\s*/, "").replace(/\s*>>+\s*/g, " — ").trim();
  return cleaned || "…";
}

function buildTranslationInput(document, { contextBefore = [], contextAfter = document.contextAfter || [] } = {}) {
  const clean = (cues) => cues.map((cue) => ({ ...cue, text: stripSpeakerMarkers(cue.text) }));
  return JSON.stringify({
    sourceLanguage: document.sourceLanguage,
    contextBefore: selectSentenceContext(clean(contextBefore), true),
    contextAfter: selectSentenceContext(clean(contextAfter)),
    cues: document.cues.map(({ id, text }) => ({ id, text: stripSpeakerMarkers(text) }))
  });
}

function cueTextLength(cue) {
  return String(cue.text ?? "").length;
}

function pushChunk(chunks, document, cues) {
  if (cues.length === 0) return;
  chunks.push({
    ...document,
    videoId: document.videoId,
    chunkIndex: chunks.length,
    chunkCount: 0,
    cues
  });
}

function splitRemainingCuesIntoChunks(document, cues, maxCueChars, cueLimit, maxDurationSeconds, chunks) {
  let currentCues = [];
  let currentSize = 0;
  let chunkStartTime = 0;

  for (const cue of cues) {
    const cueSize = cueTextLength(cue);
    const exceedsCharLimit = currentSize + cueSize > maxCueChars;
    const exceedsCueLimit = currentCues.length >= cueLimit;
    const cueStart = Number(cue.start);
    const exceedsDurationLimit = currentCues.length > 0
      && Number.isFinite(cueStart)
      && cueStart >= chunkStartTime + maxDurationSeconds;
    if (currentCues.length > 0 && (exceedsCharLimit || exceedsCueLimit || exceedsDurationLimit)) {
      pushChunk(chunks, document, currentCues);
      currentCues = [];
      currentSize = 0;
    }

    if (currentCues.length === 0) {
      chunkStartTime = Number.isFinite(cueStart) ? cueStart : 0;
    }
    currentCues.push(cue);
    currentSize += cueSize;
  }

  pushChunk(chunks, document, currentCues);
}

function findCueIndexAtOrAfterTime(cues, currentTime) {
  return cues.findIndex((cue) => currentTime < cue.end || currentTime <= cue.start);
}

// Keep wide scheduling windows separate from the smaller units sent to the model.
function splitLlmChunksAtSentenceBoundaries(chunks) {
  const result = [];
  for (const chunk of chunks) {
    const cues = chunk.cues;
    let start = 0;
    while (start < cues.length) {
      let end = start;
      let chars = 0;
      let sentenceEnd = 0;
      while (end < cues.length) {
        const cue = cues[end];
        if (end > start && (end - start >= LLM_ALIGNMENT_MAX_CUES
          || chars + cueTextLength(cue) > LLM_ALIGNMENT_MAX_CHARS
          || cue.start - cues[start].start >= LLM_ALIGNMENT_MAX_SECONDS)) break;
        chars += cueTextLength(cue);
        end += 1;
        const next = cues[end];
        if (/[.!?。！？]["'”’」』)\]]*\s*$/u.test(cue.text)
          || (next && next.start - cue.end >= 1.2)) sentenceEnd = end;
      }
      // Backtrack to a complete sentence; punctuation-free ASR still has hard limits.
      const boundary = end < cues.length && sentenceEnd > start ? sentenceEnd : end;
      pushChunk(result, chunk, cues.slice(start, boundary));
      start = boundary;
    }
  }
  return result.map((chunk, index) => ({ ...chunk, chunkIndex: index, chunkCount: result.length }));
}

function getChunkContextBefore(document, chunk) {
  const firstCueId = chunk.cues[0]?.id;
  const firstCueIndex = document.cues.findIndex((cue) => cue.id === firstCueId);
  // A part of a longer document (a live event's newest lines) can carry the lines before it.
  if (firstCueIndex === 0) return getDocumentContextBefore(document);
  if (firstCueIndex < 0) return [];
  return document.cues.slice(Math.max(0, firstCueIndex - CONTEXT_CUE_COUNT), firstCueIndex).map((cue) => ({
    id: cue.id,
    text: cue.text
  }));
}

function getDocumentContextBefore(document) {
  const context = Array.isArray(document.contextBefore) ? document.contextBefore : [];
  return context
    .filter((cue) => cue && typeof cue.text === "string" && cue.text.trim())
    .slice(-CONTEXT_CUE_COUNT)
    .map((cue) => ({ id: String(cue.id ?? ""), text: cue.text.slice(0, 1000) }));
}

function splitDocumentIntoChunks(
  document,
  maxCueChars = DEFAULT_MAX_CUE_CHARS_PER_CHUNK,
  maxCues = DEFAULT_MAX_CUES_PER_CHUNK,
  {
    initialStartTime = 0,
    initialMaxDurationSeconds = INITIAL_LLM_CHUNK_MAX_DURATION_SECONDS,
    initialMaxCueChars = INITIAL_LLM_CHUNK_MAX_CHARS,
    maxDurationSeconds = DEFAULT_LLM_CHUNK_MAX_DURATION_SECONDS
  } = {}
) {
  const chunks = [];
  const cues = Array.isArray(document.cues) ? document.cues : [];
  const cueLimit = Math.max(1, Number(maxCues) || DEFAULT_MAX_CUES_PER_CHUNK);
  const initialDurationLimit = Math.max(0, Number(initialMaxDurationSeconds) || 0);
  const durationLimit = Math.max(1, Number(maxDurationSeconds) || DEFAULT_LLM_CHUNK_MAX_DURATION_SECONDS);
  const initialCharLimit = Math.min(
    Math.max(1, Number(maxCueChars) || DEFAULT_MAX_CUE_CHARS_PER_CHUNK),
    Math.max(1, Number(initialMaxCueChars) || INITIAL_LLM_CHUNK_MAX_CHARS)
  );
  const priorityStartIndex = findCueIndexAtOrAfterTime(cues, Number(initialStartTime) || 0);

  if (priorityStartIndex >= 0 && initialDurationLimit > 0) {
    const firstCue = cues[priorityStartIndex];
    const firstStart = Number(firstCue.start);
    const initialWindowStart = Math.max(Number(initialStartTime) || 0, Number.isFinite(firstStart) ? firstStart : 0);
    const initialEnd = initialWindowStart + initialDurationLimit;
    const initialCues = [];
    let currentSize = 0;
    let cursor = priorityStartIndex;

    for (; cursor < cues.length; cursor += 1) {
      const cue = cues[cursor];
      const cueStart = Number(cue.start);
      const cueSize = cueTextLength(cue);
      const exceedsDurationLimit = initialCues.length > 0 && Number.isFinite(cueStart) && cueStart >= initialEnd;
      const exceedsCharLimit = initialCues.length > 0 && currentSize + cueSize > initialCharLimit;
      if (exceedsDurationLimit || exceedsCharLimit) break;

      initialCues.push(cue);
      currentSize += cueSize;
    }
    pushChunk(chunks, document, initialCues);
    splitRemainingCuesIntoChunks(document, cues.slice(cursor), maxCueChars, cueLimit, durationLimit, chunks);
    splitRemainingCuesIntoChunks(document, cues.slice(0, priorityStartIndex), maxCueChars, cueLimit, durationLimit, chunks);
  } else {
    splitRemainingCuesIntoChunks(document, cues, maxCueChars, cueLimit, durationLimit, chunks);
  }

  return chunks.map((chunk) => ({
    ...chunk,
    chunkCount: chunks.length
  }));
}

function stripReasoningBlocks(value) {
  return String(value ?? "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .trim();
}

function extractJsonText(value) {
  const text = stripReasoningBlocks(value);
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    return fenced[1].trim();
  }

  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start >= 0 && end > start) {
    return text.slice(start, end + 1);
  }

  return text;
}

function parseTranslationResponse(text) {
  const jsonText = extractJsonText(text);
  let parsed;

  try {
    parsed = JSON.parse(jsonText);
  } catch (error) {
    const looseTranslations = parseLooseTranslations(jsonText);
    if (looseTranslations.length > 0) {
      return looseTranslations;
    }
    error.retryWithSmallerChunk = true;
    throw error;
  }

  if (Array.isArray(parsed)) {
    return parsed;
  }
  if (Array.isArray(parsed.translations)) {
    return parsed.translations;
  }
  const error = new Error("Translation response must contain a translations array.");
  error.retryWithSmallerChunk = true;
  throw error;
}

function parseLooseTranslations(text) {
  const translations = [];
  const objectPattern = /\{[^{}]*["']id["']\s*:\s*["']([^"']+)["'][^{}]*["']text["']\s*:\s*(["'])([\s\S]*?)\2[^{}]*\}/g;

  for (const match of String(text ?? "").matchAll(objectPattern)) {
    translations.push({
      id: match[1],
      text: match[3]
        .replace(/\\n/g, "\n")
        .replace(/\\"/g, "\"")
        .replace(/\\\\/g, "\\")
        .trim()
    });
  }

  return translations;
}

function sanitizeTranslatedText(value) {
  return decodeXmlEntities(value)
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function createTranslatedCues(document, translations) {
  const translationById = new Map(
    translations
      .filter((item) => item?.id && typeof item.text === "string")
      .map((item) => [String(item.id), sanitizeTranslatedText(item.text)])
  );
  return document.cues.map((cue) => normalizeCue({
    ...cue,
    text: translationById.get(cue.id) || cue.text
  }));
}

function analyzeChunkTranslations(chunk, translations) {
  const expectedIds = new Set(chunk.cues.map((cue) => String(cue.id)));
  const translationById = new Map();
  const invalidIds = [];
  const unexpectedIds = [];
  const duplicateIds = [];
  const emptyIds = [];

  for (const item of translations) {
    const id = item?.id == null ? "" : String(item.id);
    if (!id) {
      invalidIds.push(id);
      continue;
    }
    if (!expectedIds.has(id)) {
      unexpectedIds.push(id);
      continue;
    }
    if (translationById.has(id)) {
      duplicateIds.push(id);
      continue;
    }
    if (typeof item.text !== "string" || item.text.trim() === "") {
      emptyIds.push(id);
      continue;
    }
    translationById.set(id, item.text);
  }

  const missingIds = [...expectedIds].filter((id) => !translationById.has(id));
  const ok = invalidIds.length === 0
    && unexpectedIds.length === 0
    && duplicateIds.length === 0
    && emptyIds.length === 0
    && missingIds.length === 0;

  return {
    ok,
    invalidIds,
    unexpectedIds,
    duplicateIds,
    emptyIds,
    missingIds,
    translationById
  };
}

function buildChunkTranslationError(analysis) {
  let error;
  if (analysis.invalidIds.length > 0) {
    error = new Error("Translation response contains an item without a cue id.");
  } else if (analysis.unexpectedIds.length > 0) {
    error = new Error(`Translation response contains an unexpected cue id: ${analysis.unexpectedIds[0]}`);
  } else if (analysis.duplicateIds.length > 0) {
    error = new Error(`Translation response contains a duplicate cue id: ${analysis.duplicateIds[0]}`);
  } else if (analysis.emptyIds.length > 0) {
    error = new Error(`Translation response contains an empty translation for cue id: ${analysis.emptyIds[0]}`);
  } else if (analysis.missingIds.length > 0) {
    error = new Error(`Translation response is missing ${analysis.missingIds.length} cue translation(s): ${analysis.missingIds.slice(0, 5).join(", ")}`);
  } else {
    error = new Error("Translation response is invalid.");
  }
  error.retryWithSmallerChunk = true;
  return error;
}

function orderChunkTranslations(chunk, translationById) {
  return chunk.cues.map((cue) => ({
    id: cue.id,
    text: translationById.get(String(cue.id))
  }));
}

function validateChunkTranslations(chunk, translations) {
  const analysis = analyzeChunkTranslations(chunk, translations);
  if (!analysis.ok) {
    throw buildChunkTranslationError(analysis);
  }
}

function sanitizeTranslatedDocument(document = {}) {
  return {
    ...document,
    cues: Array.isArray(document?.cues)
      ? document.cues.map((cue) => normalizeCue({
        ...cue,
        text: sanitizeTranslatedText(cue.text)
      }))
      : []
  };
}

function getReusableCachedTranslation(sourceDocument, cachedDocument, provider) {
  if (!cachedDocument || cachedDocument.fallbackProviderId) return null;
  if (cachedDocument.providerId && cachedDocument.providerId !== provider.id) return null;

  const sanitized = sanitizeTranslatedDocument(cachedDocument);
  if (!Array.isArray(sourceDocument?.cues) || sanitized.cues.length !== sourceDocument.cues.length) return null;
  if (!validateCues(sanitized.cues).ok) return null;

  for (let index = 0; index < sourceDocument.cues.length; index += 1) {
    const sourceCue = sourceDocument.cues[index];
    const cachedCue = sanitized.cues[index];
    if (String(cachedCue.id) !== String(sourceCue.id)
      || cachedCue.start !== Number(sourceCue.start)
      || cachedCue.end !== Number(sourceCue.end)
      || !cachedCue.text) {
      return null;
    }
  }

  return sanitized;
}

function mergeTranslations(document, translations) {
  const cues = createTranslatedCues(document, translations);
  const validation = validateCues(cues);

  if (!validation.ok) {
    throw new Error(validation.error);
  }

  return {
    ...document,
    sourceDocument: document,
    targetLanguage: document.targetLanguage,
    cues
  };
}

function buildCacheKey(document, settings, provider) {
  const cueSignature = document.cues
    .map((cue) => `${cue.id}:${cue.start}:${cue.end}:${cue.text}`)
    .join("|");
  const usesTranslationStyle = provider.apiStyle !== "google-translate" && provider.apiStyle !== "deepl";
  return [
    TRANSLATION_CACHE_VERSION,
    document.platform,
    document.videoId,
    document.sourceLanguage,
    settings.targetLanguage,
    usesTranslationStyle ? settings.translationStyle : "",
    usesTranslationStyle && isCustomTranslationStyle(settings.translationStyle)
      ? String(hashString(settings[getCustomSystemPromptSettingKey(settings.translationStyle)] || ""))
      : "",
    // Only present while the option is on, so keys made without it stay the same.
    ...(usesTranslationStyle && settings.localizeUnits === true ? [`units-${settings.unitCountry || ""}`] : []),
    provider.id,
    provider.model,
    ...(provider.apiStyle === "google-translate" ? ["google-batch-v1"] : []),
    String(cueSignature.length),
    String(hashString(cueSignature))
  ].join(":");
}

function hashString(value) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

async function readCachedTranslation(cacheKey) {
  const stored = await chrome.storage.local.get(TRANSLATION_CACHE_KEY);
  return stored[TRANSLATION_CACHE_KEY]?.[cacheKey] || null;
}

function estimateJsonBytes(value) {
  const json = JSON.stringify(value);
  return typeof TextEncoder === "function"
    ? new TextEncoder().encode(json).byteLength
    : json.length * 2;
}

function pruneTranslationCache(cache, {
  maxEntries = TRANSLATION_CACHE_MAX_ENTRIES,
  maxBytes = TRANSLATION_CACHE_MAX_BYTES
} = {}) {
  const entries = Object.entries(cache || {}).sort(([, left], [, right]) => {
    const leftTime = Date.parse(left?.createdAt || "") || 0;
    const rightTime = Date.parse(right?.createdAt || "") || 0;
    return leftTime - rightTime;
  });

  while (entries.length > Math.max(1, maxEntries)) {
    entries.shift();
  }

  let pruned = Object.fromEntries(entries);
  while (entries.length > 1 && estimateJsonBytes(pruned) > maxBytes) {
    entries.shift();
    pruned = Object.fromEntries(entries);
  }
  return pruned;
}

let cacheWriteQueue = Promise.resolve();

async function writeCachedTranslation(cacheKey, document) {
  cacheWriteQueue = cacheWriteQueue.catch(() => {}).then(async () => {
    const stored = await chrome.storage.local.get(TRANSLATION_CACHE_KEY);
    const cache = {
      ...(stored[TRANSLATION_CACHE_KEY] || {}),
      [cacheKey]: {
        createdAt: new Date().toISOString(),
        document
      }
    };
    await chrome.storage.local.set({
      [TRANSLATION_CACHE_KEY]: pruneTranslationCache(cache)
    });
  });
  return cacheWriteQueue;
}

function buildGroupCacheKey(document, settings, provider) {
  return `sentence-v1:${buildCacheKey({ ...document, cues: [] }, settings, provider)}:${provider.baseUrl || ""}`;
}

async function createGroupCache(document, settings, provider) {
  const key = buildGroupCacheKey(document, settings, provider);
  const stored = await readCachedTranslation(key);
  const groups = { ...(stored?.groups || {}) };
  return {
    hits: 0,
    get(source) {
      const entry = groups[String(hashString(source))];
      if (entry?.source !== source || typeof entry.text !== "string" || !entry.text.trim()) return null;
      this.hits += 1;
      return entry.text;
    },
    async save(entries) {
      if (!entries.length) return;
      for (const { source, text } of entries) groups[String(hashString(source))] = { source, text };
      cacheWriteQueue = cacheWriteQueue.catch(() => {}).then(async () => {
        const all = await chrome.storage.local.get(TRANSLATION_CACHE_KEY);
        const cache = all[TRANSLATION_CACHE_KEY] || {};
        const current = cache[key];
        cache[key] = {
          createdAt: new Date().toISOString(),
          document: { platform: document.platform, videoId: document.videoId },
          groups: { ...(current?.groups || {}), ...groups }
        };
        await chrome.storage.local.set({ [TRANSLATION_CACHE_KEY]: pruneTranslationCache(cache) });
      });
      try { await cacheWriteQueue; }
      catch (error) {
        this.writeFailed = true;
        console.warn("[AST] Could not persist sentence translations:", error.message);
      }
    }
  };
}

async function fetchProviderJson(provider, payload, signal, onRateLimitHeaders) {
  throwIfAborted(signal);
  const response = await fetch(payload.url, { ...payload.init, signal });
  const rateLimitHeaders = readRateLimitHeaders(response.headers);
  onRateLimitHeaders?.(rateLimitHeaders);
  const body = await response.json().catch(() => ({}));

  if (!response.ok) {
    const detail = body.error?.message || body.message || response.statusText;
    const error = new Error(`HTTP ${response.status}: ${detail}`);
    error.status = response.status;
    error.providerId = provider.id;
    error.providerErrorType = body.error?.type;
    error.providerErrorCode = body.error?.code;
    error.providerErrorDetails = Array.isArray(body.error?.details) ? body.error.details : [];
    error.retryAfterMs = rateLimitHeaders.retryAfterMs ?? parseRetryAfterHeader(response.headers?.get?.("retry-after"));
    error.rateLimitRemaining = rateLimitHeaders.remaining;
    throw error;
  }

  return extractText(provider, body).trim();
}

function readHeaderNumber(headers, name) {
  const value = headers?.get?.(name);
  if (value === null || value === undefined || value === "") return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

// Reads the per-second/minute/day limits some OpenAI-compatible providers (e.g. EXAONE) send.
function readRateLimitHeaders(headers) {
  const retryAfterMs = readHeaderNumber(headers, "retry-after-ms");
  const remaining = {};
  for (const [key, name] of [
    ["second", "x-second-rate-limit-remaining"],
    ["minute", "x-minute-rate-limit-remaining"],
    ["day", "x-day-rate-limit-remaining"],
    ["requests", "x-ratelimit-remaining-requests"],
    ["tokens", "x-ratelimit-remaining-tokens"]
  ]) {
    const value = readHeaderNumber(headers, name);
    if (value !== undefined) remaining[key] = value;
  }
  return {
    secondLimit: readHeaderNumber(headers, "x-second-rate-limit"),
    minuteLimit: readHeaderNumber(headers, "x-minute-rate-limit"),
    retryAfterMs: retryAfterMs !== undefined && retryAfterMs >= 0 ? retryAfterMs : undefined,
    remaining
  };
}

function getRateLimitIntervalMs({ secondLimit, minuteLimit } = {}) {
  return Math.max(
    secondLimit > 0 ? Math.ceil(1000 / secondLimit) : 0,
    minuteLimit > 0 ? Math.ceil(60000 / minuteLimit) : 0
  );
}

// A 429 is provider-wide when the provider says so, or when every limit it reports for this user still has room.
function isServiceWideRateLimit(error) {
  if (/\bservice limit\b/i.test(String(error?.message || ""))) return true;
  const remaining = Object.values(error?.rateLimitRemaining || {});
  return remaining.length > 0 && remaining.every((value) => value > 0);
}

const learnedLlmLimits = new Map();
let learnedLlmLimitsLoaded = false;

function getLlmLimitKey(provider) {
  return [provider?.id, provider?.baseUrl, provider?.model].map((part) => String(part || "")).join("|");
}

function getSessionStorage() {
  return globalThis.chrome?.storage?.session;
}

async function loadLearnedLlmLimits() {
  if (learnedLlmLimitsLoaded) return;
  learnedLlmLimitsLoaded = true;
  try {
    const stored = (await getSessionStorage()?.get?.(LLM_LEARNED_LIMITS_STORAGE_KEY))?.[LLM_LEARNED_LIMITS_STORAGE_KEY];
    for (const [key, entry] of Object.entries(stored || {})) {
      if (!learnedLlmLimits.has(key)) learnedLlmLimits.set(key, entry);
    }
  } catch (error) {
    console.warn("[AST] Could not read learned LLM limits:", error?.message);
  }
}

// Limits learned for one configured parallel value; changing that setting starts over.
async function readLearnedLlmLimit(provider, configuredConcurrency, now = Date.now()) {
  await loadLearnedLlmLimits();
  const key = getLlmLimitKey(provider);
  const entry = learnedLlmLimits.get(key);
  if (!entry) return null;
  if (entry.configuredConcurrency !== configuredConcurrency || !(entry.expiresAt > now)) {
    learnedLlmLimits.delete(key);
    return null;
  }
  return entry;
}

async function rememberLearnedLlmLimit(provider, configuredConcurrency, update, now = Date.now()) {
  const key = getLlmLimitKey(provider);
  const previous = learnedLlmLimits.get(key);
  const base = previous?.configuredConcurrency === configuredConcurrency ? previous : {};
  learnedLlmLimits.set(key, {
    ...base,
    ...update,
    configuredConcurrency,
    expiresAt: now + LLM_LEARNED_LIMITS_TTL_MS
  });
  try {
    await getSessionStorage()?.set?.({ [LLM_LEARNED_LIMITS_STORAGE_KEY]: Object.fromEntries(learnedLlmLimits) });
  } catch (error) {
    console.warn("[AST] Could not save learned LLM limits:", error?.message);
  }
}

function resetLearnedLlmLimits() {
  learnedLlmLimits.clear();
  learnedLlmLimitsLoaded = false;
}

function parseRetryAfterHeader(value) {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const dateMs = Date.parse(value);
  return Number.isFinite(dateMs) ? Math.max(0, dateMs - Date.now()) : null;
}

function getTransientRetryDelayMs(error, retryNumber) {
  const status = Number(error?.status);
  const isNetworkError = !Number.isFinite(status) && error?.name === "TypeError";
  if (!LLM_TRANSIENT_STATUS_CODES.has(status) && !isNetworkError) return null;

  const retryAfterMs = error?.retryAfterMs;
  const exponentialDelay = LLM_TRANSIENT_RETRY_BASE_DELAY_MS * (2 ** (retryNumber - 1));
  const delayMs = Number.isFinite(retryAfterMs) ? retryAfterMs : exponentialDelay;
  return Math.min(LLM_TRANSIENT_RETRY_MAX_AFTER_MS, Math.max(0, delayMs));
}

function isChunkSizeError(error) {
  const status = Number(error?.status);
  if (LLM_CHUNK_SIZE_STATUS_CODES.has(status)) return true;
  if (![400, 413, 422].includes(status)) return false;
  return /(context length|maximum context|max(?:imum)? token|too many tokens|token limit|request too large|payload too large|input too long|prompt too long)/i
    .test(`${error?.message || ""} ${error?.details || ""}`);
}

async function fetchLlmChunkTextWithRetry(requestJson, request, requestController) {
  const signal = requestController?.signal;
  let retryNumber = 0;
  while (true) {
    try {
      throwIfAborted(signal);
      return await requestJson(request);
    } catch (error) {
      throwIfAborted(signal);
      if (requestController?.isServerBusyError(error)) {
        await requestController.recordServerBusyError(error);
        continue;
      }
      retryNumber += 1;
      const delayMs = getTransientRetryDelayMs(error, retryNumber);
      if (delayMs === null || retryNumber >= LLM_TRANSIENT_RETRY_MAX_ATTEMPTS) throw error;
      await waitForAbortableDelay(delayMs, signal);
    }
  }
}

function createLlmRequestController({
  maxConcurrentRequests = LLM_PARALLEL_CHUNK_LIMIT,
  rateLimitFallbackThreshold = LLM_RATE_LIMIT_FALLBACK_THRESHOLD,
  waitForRateLimit = (delayMs, signal) => waitForAbortableDelay(delayMs, signal),
  serviceLimitFallbackThreshold = LLM_SERVICE_LIMIT_FALLBACK_THRESHOLD,
  serverBusyFallbackThreshold = LLM_SERVER_BUSY_FALLBACK_THRESHOLD,
  minRequestIntervalMs = llmRequestTiming.minIntervalMs,
  now = () => Date.now(),
  onLimitsLearned,
  onServerBusy,
  signal
} = {}) {
  let concurrentRequestLimit = Math.max(1, Number(maxConcurrentRequests) || 1);
  let activeRequestCount = 0;
  let startedRequestCount = 0;
  let rateLimitErrorCount = 0;
  let serviceLimitErrorCount = 0;
  let serverBusyErrorCount = 0;
  let terminalError = null;
  // Shared by every request: a 429 pushes it forward so queued requests wait too.
  let nextAllowedAt = 0;
  let lastStartAt = -Infinity;
  let requestIntervalMs = Math.max(0, Number(minRequestIntervalMs) || 0);
  const minimumIntervalMs = requestIntervalMs;
  let startGate = Promise.resolve();
  const waiters = [];

  // Starts are granted one at a time, so a cooldown ends with spaced requests rather than a burst.
  const waitForStartTurn = () => {
    const turn = startGate.then(async () => {
      while (true) {
        throwIfAborted(signal);
        if (terminalError) throw terminalError;
        const delayMs = Math.max(nextAllowedAt, lastStartAt + requestIntervalMs) - now();
        if (delayMs <= 0) break;
        const plannedAllowedAt = nextAllowedAt;
        await waitForRateLimit(delayMs, signal);
        if (nextAllowedAt <= plannedAllowedAt) break;
      }
      if (terminalError) throw terminalError;
      lastStartAt = now();
    });
    startGate = turn.catch(() => {});
    return turn;
  };

  const observeRateLimitHeaders = (headers) => {
    const intervalMs = Math.max(minimumIntervalMs, getRateLimitIntervalMs(headers));
    if (intervalMs <= requestIntervalMs) return;
    requestIntervalMs = intervalMs;
    onLimitsLearned?.({ requestIntervalMs });
  };

  const rejectWaitingRequests = (error) => {
    while (waiters.length > 0) {
      waiters.shift().reject(error);
    }
  };

  const releaseWaitingRequests = () => {
    if (terminalError) {
      rejectWaitingRequests(terminalError);
      return;
    }

    while (activeRequestCount < concurrentRequestLimit && waiters.length > 0) {
      activeRequestCount += 1;
      waiters.shift().resolve();
    }
  };

  const acquire = async () => {
    if (terminalError) throw terminalError;
    throwIfAborted(signal);
    if (activeRequestCount < concurrentRequestLimit) {
      activeRequestCount += 1;
      return;
    }

    await new Promise((resolve, reject) => waiters.push({ resolve, reject }));
    throwIfAborted(signal);
    if (terminalError) throw terminalError;
  };

  return {
    async run(request) {
      await acquire();
      let started = false;
      try {
        await waitForStartTurn();
        started = true;
        startedRequestCount += 1;
        const result = await request(observeRateLimitHeaders);
        // Only consecutive 429s point to a lasting limit.
        rateLimitErrorCount = 0;
        serviceLimitErrorCount = 0;
        return result;
      } catch (error) {
        if (started && Number(error?.status) === 429) {
          if (error.inFlightRequests === undefined) error.inFlightRequests = startedRequestCount;
          // Set before the slot is released: a queued request would otherwise start before the retry logic sees this 429.
          const cooldownMs = Math.max(providerRetryDelay(error) || 0, LLM_RATE_LIMIT_RETRY_BASE_DELAY_MS);
          nextAllowedAt = Math.max(nextAllowedAt, now() + cooldownMs);
        }
        throw error;
      } finally {
        if (started) startedRequestCount -= 1;
        activeRequestCount = Math.max(0, activeRequestCount - 1);
        releaseWaitingRequests();
      }
    },
    stop(error) {
      terminalError = error;
      rejectWaitingRequests(error);
    },
    // Retries wait in run() for the shared cooldown set here.
    async recordRateLimitError(error) {
      if (terminalError) throw terminalError;
      const serviceWide = isServiceWideRateLimit(error);
      let attempt;
      let threshold;
      if (serviceWide) {
        serviceLimitErrorCount += 1;
        attempt = serviceLimitErrorCount;
        threshold = serviceLimitFallbackThreshold;
      } else {
        rateLimitErrorCount += 1;
        attempt = rateLimitErrorCount;
        threshold = rateLimitFallbackThreshold;
        // N requests in flight were too many: keep one fewer from now on.
        const inFlight = Number(error?.inFlightRequests);
        const reducedLimit = Number.isFinite(inFlight) && inFlight > 1 ? inFlight - 1 : 1;
        if (reducedLimit < concurrentRequestLimit) {
          concurrentRequestLimit = reducedLimit;
          onLimitsLearned?.({ concurrency: concurrentRequestLimit });
        }
      }

      const delayMs = Math.max(providerRetryDelay(error) || 0, LLM_RATE_LIMIT_RETRY_BASE_DELAY_MS * (2 ** (attempt - 1)));
      nextAllowedAt = Math.max(nextAllowedAt, now() + delayMs);

      if (attempt >= threshold) {
        terminalError = error;
        rejectWaitingRequests(error);
        throw error;
      }
    },
    isServerBusyError(error) {
      if (error?.serverBusy) return true;
      const status = Number(error?.status);
      if (LLM_SERVER_BUSY_STATUS_CODES.has(status)) return true;
      // After an overload response, Chrome briefly refuses the extension's requests to that host,
      // and fetch rejects without a status. Those never reached the server, so they are the same outage.
      return serverBusyErrorCount > 0 && !Number.isFinite(status) && error?.name === "TypeError";
    },
    // An overloaded provider is shared by every chunk: slow down together and hand the rest to the fallback early.
    async recordServerBusyError(error) {
      if (terminalError) throw terminalError;
      error.serverBusy = true;
      concurrentRequestLimit = 1;
      serverBusyErrorCount += 1;
      if (serverBusyErrorCount === 1) onServerBusy?.();

      if (serverBusyErrorCount >= serverBusyFallbackThreshold) {
        error.retryAfterMs = Math.max(Number(error.retryAfterMs) || 0, LLM_SERVER_BUSY_RECOVERY_MS);
        terminalError = error;
        rejectWaitingRequests(error);
        throw error;
      }

      const delayMs = Math.max(providerRetryDelay(error) || 0, LLM_SERVER_BUSY_RETRY_BASE_DELAY_MS * (2 ** (serverBusyErrorCount - 1)));
      await waitForRateLimit(Math.round(delayMs * (0.8 + Math.random() * 0.4)), signal);
    },
    get concurrentRequestLimit() {
      return concurrentRequestLimit;
    },
    get rateLimitErrorCount() {
      return rateLimitErrorCount;
    },
    get serviceLimitErrorCount() {
      return serviceLimitErrorCount;
    },
    get nextAllowedAt() {
      return nextAllowedAt;
    },
    get requestIntervalMs() {
      return requestIntervalMs;
    },
    get serverBusyErrorCount() {
      return serverBusyErrorCount;
    },
    get signal() {
      return signal;
    }
  };
}

async function fetchLlmChunkTranslations(provider, settings, chunk, contextBefore = [], requestController) {
  const groupedPrompt = settings.sentenceGroupTranslation ? [
    "Translate each input sentence group naturally. Correct clear ASR errors; preserve facts, ambiguity, names and technical terms. Each ID is one sentence group: keep its meaning within that group. Context is reference only.",
    "Return only JSON: {\"translations\":[{\"id\":\"input ID\",\"text\":\"translation\"}]}. Return every input ID exactly once, nonempty; no extra IDs or commentary.",
    isCustomTranslationStyle(settings.translationStyle)
      ? extractStyleSystemPrompt(settings[getCustomSystemPromptSettingKey(settings.translationStyle)] || buildSystemPromptFromSettings({ ...settings, localizeUnits: false }))
      : buildStyleSystemPrompt(settings.translationStyle || "lecture"),
    ...buildUnitLocalizationPromptLines(settings),
    `Target language: ${settings.targetLanguage || "ko"}.`
  ].join("\n") : null;
  const requestOptions = {
    systemPrompt: groupedPrompt || `${buildSystemPromptFromSettings(settings)}\nMandatory alignment check: Translate every input cue, preserving its exact ID. Return no context entries or other IDs. Never combine cues or leave entries empty; translate fillers and fragments as fragments. Count the entries before returning.`,
    input: buildTranslationInput(chunk, { contextBefore })
  };
  const request = buildProviderRequest(provider, requestOptions);
  const requestJson = (payload) => requestController
    ? requestController.run((onRateLimitHeaders) => fetchProviderJson(provider, payload, requestController.signal, onRateLimitHeaders))
    : fetchProviderJson(provider, payload);

  try {
    const text = await fetchLlmChunkTextWithRetry(requestJson, request, requestController);
    return parseTranslationResponse(text);
  } catch (error) {
    const fallbackMode = getReasoningFallbackMode(provider, error);
    if (!fallbackMode) throw error;

    provider.reasoningProfile = createReasoningProfile(provider, fallbackMode);
    const compatibleRequest = buildProviderRequest(provider, requestOptions);
    const text = await fetchLlmChunkTextWithRetry(requestJson, compatibleRequest, requestController);
    return parseTranslationResponse(text);
  }
}

async function translateLlmChunkWithRetry(provider, settings, chunk, contextBefore = [], requestController, splitDepth = 0) {
  try {
    const chunkTranslations = await fetchLlmChunkTranslations(provider, settings, chunk, contextBefore, requestController);
    const analysis = analyzeChunkTranslations(chunk, chunkTranslations);
    if (analysis.ok) {
      return orderChunkTranslations(chunk, analysis.translationById);
    }

    throw buildChunkTranslationError(analysis);
  } catch (error) {
    if (isQuotaExceededError(error)) {
      requestController?.stop(error);
      throw error;
    }
    if (isRateLimitError(error)) {
      if (!requestController) throw error;
      await requestController.recordRateLimitError(error);
      return translateLlmChunkWithRetry(provider, settings, chunk, contextBefore, requestController, splitDepth);
    }
    if (!error?.retryWithSmallerChunk && !isChunkSizeError(error)) throw error;
    if (chunk.cues.length <= MIN_LLM_RETRY_CUES_PER_CHUNK || splitDepth >= LLM_ALIGNMENT_MAX_SPLIT_DEPTH) {
      throw error;
    }

    const middle = Math.ceil(chunk.cues.length / 2);
    const boundaries = [];
    for (let index = 1; index < chunk.cues.length; index += 1) {
      const previous = chunk.cues[index - 1];
      const next = chunk.cues[index];
      if (/[.!?。！？]["'”’」』)\]]*\s*$/u.test(previous.text)
        || next.start - previous.end >= 1.2) boundaries.push(index);
    }
    const midpoint = boundaries.length
      ? boundaries.reduce((best, candidate) => Math.abs(candidate - middle) < Math.abs(best - middle) ? candidate : best)
      : middle;
    const leftChunk = {
      ...chunk,
      cues: chunk.cues.slice(0, midpoint),
      contextAfter: chunk.cues.slice(midpoint, midpoint + CONTEXT_CUE_COUNT).map(({ id, text }) => ({ id, text }))
    };
    const rightChunk = {
      ...chunk,
      cues: chunk.cues.slice(midpoint)
    };
    const rightContext = leftChunk.cues.slice(-CONTEXT_CUE_COUNT).map((cue) => ({
      id: cue.id,
      text: cue.text
    }));

    const leftTranslations = await translateLlmChunkWithRetry(provider, settings, leftChunk, contextBefore, requestController, splitDepth + 1);
    const rightTranslations = await translateLlmChunkWithRetry(provider, settings, rightChunk, rightContext, requestController, splitDepth + 1);
    return [...leftTranslations, ...rightTranslations];
  }
}

async function translateSentenceGroups(provider, settings, chunk, contextBefore, requestController) {
  const request = async (document) => {
    while (true) {
      try { return await fetchLlmChunkTranslations(provider, settings, document, contextBefore, requestController); }
      catch (error) {
        if (!isRateLimitError(error) || !requestController) throw error;
        await requestController.recordRateLimitError(error);
      }
    }
  };
  const groups = chunk.sentenceGroups || buildSentenceGroups(chunk.cues);
  const cache = settings.groupCache;
  const cached = new Map();
  for (const group of groups) {
    const text = cache?.get(group.text);
    if (text) cached.set(group.id, text);
  }
  const translated = new Map();
  // A cut-off or malformed reply leaves part of the batch untranslated. Retrying that part in
  // halves costs a few requests; retrying it one sentence at a time costs one per sentence.
  const translateBatch = async (batch) => {
    const batchDocument = { ...chunk, cues: batch };
    let response = [];
    try {
      response = await request(batchDocument);
    } catch (error) {
      if (!error.retryWithSmallerChunk) throw error;
    }
    const analysis = analyzeChunkTranslations(batchDocument, response);
    // Any unknown or duplicate ID invalidates the batch; missing groups do not invalidate other sentences.
    const trusted = !analysis.invalidIds.length && !analysis.unexpectedIds.length && !analysis.duplicateIds.length;
    const accepted = trusted ? batch.filter((group) => analysis.translationById.has(group.id)) : [];
    for (const group of accepted) translated.set(group.id, analysis.translationById.get(group.id));
    // Persist every valid sentence before waiting on a retry or another chunk.
    if (accepted.length && cache) await cache.save(accepted.map((group) => ({ source: group.text, text: translated.get(group.id) })));
    const missing = batch.filter((group) => !translated.has(group.id));
    if (missing.length < 2) return;
    const middle = Math.ceil(missing.length / 2);
    // A single leftover sentence goes to the per-sentence retry below.
    for (const half of [missing.slice(0, middle), missing.slice(middle)]) {
      if (half.length > 1) await translateBatch(half);
    }
  };
  const pending = groups.filter((group) => !cached.has(group.id));
  if (pending.length) await translateBatch(pending);
  const result = [];
  const fallbackIds = [];
  for (const group of groups) {
    let text = cached.get(group.id) || translated.get(group.id);
    if (!text) {
      try {
        const retry = await request({ ...chunk, cues: [group] });
        const checked = analyzeChunkTranslations({ cues: [group] }, retry);
        if (!checked.ok) throw buildChunkTranslationError(checked);
        text = checked.translationById.get(group.id);
        if (cache) await cache.save([{ source: group.text, text }]);
      } catch (error) {
        throwIfAborted(requestController?.signal);
        if (!error.retryWithSmallerChunk || settings.allowAlignmentFallback === false) throw error;
        const fallback = settings.providers?.[GOOGLE_TRANSLATE_PROVIDER_ID];
        if (!fallback) throw error;
        result.push(...await translateWithMachineProvider({ ...chunk, cues: group.members }, settings, fallback, { signal: requestController?.signal }));
        fallbackIds.push(...group.members.map((cue) => String(cue.id)));
        continue;
      }
    }
    result.push(...distributeGroupTranslation(group, text));
  }
  result.fallbackCueIds = fallbackIds;
  return result;
}

async function translateLlmChunksWithPriority(provider, settings, document, chunks, onProgress, signal, getPriorityTime) {
  const translationsByChunk = new Array(chunks.length);
  const parallelLimit = settings.settingsMode === "advanced"
    ? normalizeLlmParallelRequests(settings.llmParallelRequests) : LLM_PARALLEL_CHUNK_LIMIT;
  let completedChunkCount = 0;
  const learnedLimit = await readLearnedLlmLimit(provider, parallelLimit);
  const startConcurrency = Math.max(1, Math.min(parallelLimit, Number(learnedLimit?.concurrency) || parallelLimit));
  const requestController = createLlmRequestController({
    signal,
    maxConcurrentRequests: startConcurrency,
    minRequestIntervalMs: Math.max(llmRequestTiming.minIntervalMs, Number(learnedLimit?.requestIntervalMs) || 0),
    onLimitsLearned: (update) => rememberLearnedLlmLimit(provider, parallelLimit, update),
    // Tell the page right away; the fallback notice only comes once retries are used up.
    onServerBusy: () => onProgress?.({
      chunkIndex: -1,
      chunkCount: chunks.length,
      completedChunkCount,
      isComplete: false,
      cues: [],
      providerNotice: "server_busy"
    })
  });
  const fallbackCueIds = new Set();
  let documentFallbackReason;
  const fallbackRetryPolicy = { fallbackRetryBlocked: false, fallbackRetryAfterMs: 0 };

  const translateChunkAt = async (index) => {
    const chunk = chunks[index];
    const contextBefore = getChunkContextBefore(document, chunk);
    const lastIndex = document.cues.findIndex((cue) => cue.id === chunk.cues.at(-1)?.id);
    chunk.contextAfter = document.cues.slice(lastIndex + 1, lastIndex + 1 + CONTEXT_CUE_COUNT)
      .map(({ id, text }) => ({ id, text }));
    let chunkTranslations;
    let fallbackProvider;
    let fallbackReason;
    try {
      chunkTranslations = settings.sentenceGroupTranslation
        ? await translateSentenceGroups(provider, settings, chunk, contextBefore, requestController)
        : await translateLlmChunkWithRetry(provider, settings, chunk, contextBefore, requestController);
      if (chunkTranslations.fallbackCueIds?.length) {
        fallbackProvider = settings.providers[GOOGLE_TRANSLATE_PROVIDER_ID];
        fallbackReason = ALIGNMENT_FALLBACK_REASON;
        for (const id of chunkTranslations.fallbackCueIds) fallbackCueIds.add(id);
        documentFallbackReason = fallbackReason;
      }
    } catch (error) {
      throwIfAborted(signal);
      fallbackProvider = settings.providers?.[GOOGLE_TRANSLATE_PROVIDER_ID];
      if (!fallbackProvider || settings.allowAlignmentFallback === false) throw error;
      fallbackReason = error.retryWithSmallerChunk ? ALIGNMENT_FALLBACK_REASON : isQuotaExceededError(error) ? QUOTA_EXCEEDED_FALLBACK_REASON : classifyProviderLimit(error) || "provider_error";
      fallbackRetryPolicy.fallbackRetryBlocked ||= isQuotaExceededError(error);
      fallbackRetryPolicy.fallbackRetryAfterMs = Math.max(fallbackRetryPolicy.fallbackRetryAfterMs, providerRetryDelay(error) || 0);
      // An invalid response is not a transient service error. Finish this range once,
      // without discarding valid translations from the rest of the video.
      const reusable = [];
      for (const group of chunk.sentenceGroups || []) {
        const text = settings.groupCache?.get(group.text);
        if (text) reusable.push(...distributeGroupTranslation(group, text));
      }
      const reusableIds = new Set(reusable.map((item) => String(item.id)));
      const missing = chunk.cues.filter((cue) => !reusableIds.has(String(cue.id)));
      chunkTranslations = [...reusable, ...await translateWithMachineProvider({ ...chunk, cues: missing }, settings, fallbackProvider, { signal })];
      chunkTranslations.fallbackCueIds = missing.map((cue) => String(cue.id));
      for (const id of chunkTranslations.fallbackCueIds) fallbackCueIds.add(id);
      documentFallbackReason = fallbackReason;
    }
    translationsByChunk[index] = chunkTranslations;
    completedChunkCount += 1;

    if (onProgress) {
      onProgress({
        chunkIndex: index,
        chunkCount: chunks.length,
        completedChunkCount,
        isComplete: completedChunkCount === chunks.length,
        cues: createTranslatedCues(chunk, chunkTranslations),
        ...(fallbackProvider ? { fallbackProviderId: fallbackProvider.id, fallbackReason, ...fallbackRetryPolicy, fallbackCueIds: chunkTranslations.fallbackCueIds || chunk.cues.map((cue) => String(cue.id)) } : {})
      });
    }
  };

  if (chunks.length === 0) return [];

  await translateChunkAt(0);
  const pendingChunks = chunks.slice(1).map((_, index) => index + 1);
  const worker = async () => {
    while (pendingChunks.length) {
      const time = getPriorityTime?.();
      if (Number.isFinite(time)) pendingChunks.sort((a, b) => {
        const activeCue = document.cues.findLast((cue) => cue.start <= time && cue.end > time);
        const rank = (index) => {
          if (activeCue && chunks[index].cues.some((cue) => cue.id === activeCue.id)) return -1;
          const start = chunks[index].cues[0].start;
          return start >= time ? start - time : 1e12 + start;
        };
        return rank(a) - rank(b);
      });
      const index = pendingChunks.shift();
      await translateChunkAt(index);
    }
  };
  const workerCount = Math.min(startConcurrency, chunks.length - 1);
  const results = await Promise.allSettled(Array.from({ length: workerCount }, worker));
  const failed = results.find((result) => result.status === "rejected");
  if (failed) throw failed.reason;

  const translations = translationsByChunk.flat();
  if (fallbackCueIds.size) {
    translations.fallbackProviderId = GOOGLE_TRANSLATE_PROVIDER_ID;
    translations.fallbackReason = documentFallbackReason;
    Object.assign(translations, fallbackRetryPolicy);
    translations.fallbackCueIds = [...fallbackCueIds];
  }
  return translations;
}

function normalizeTargetLanguage(targetLanguage) {
  return String(targetLanguage || "ko").trim();
}

function normalizeSourceLanguage(sourceLanguage) {
  const value = String(sourceLanguage || "auto").split("-")[0].trim();
  return value || "auto";
}

function splitCuesForGoogle(cues, maxChars = GOOGLE_MAX_CHARS_PER_CHUNK) {
  const chunks = [];
  let current = [];
  let currentSize = 0;

  for (const cue of cues) {
    const size = String(cue.text || "").length;
    if (current.length > 0 && currentSize + size > maxChars) {
      chunks.push({ cues: current });
      current = [];
      currentSize = 0;
    }

    current.push(cue);
    currentSize += size;
  }

  if (current.length > 0) {
    chunks.push({ cues: current });
  }

  return chunks;
}

function parseGoogleTranslateBody(body, expectedCount) {
  if (!Array.isArray(body) || body.length !== expectedCount) {
    throw new Error("Google Translate returned an invalid translation count.");
  }
  const translations = body.map((item) => typeof item === "string" ? item : Array.isArray(item) ? item[0] : null);
  if (translations.some((text) => typeof text !== "string" || !text.trim())) {
    throw new Error("Google Translate returned an empty or invalid translation.");
  }
  return translations;
}

async function translateGoogleBatch(cues, document, settings, provider, signal) {
  const url = new URL(provider.baseUrl);
  for (const [key, value] of Object.entries({
    client: "gtx",
    sl: normalizeSourceLanguage(document.sourceLanguage || settings.sourceLanguage || "en"),
    tl: normalizeTargetLanguage(settings.targetLanguage),
    dt: "t",
    format: "html"
  })) url.searchParams.set(key, value);
  const formData = new URLSearchParams();
  for (const cue of cues) formData.append("q", cue.text);
  let response;
  try {
    response = await fetch(url.toString(), {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
      body: formData,
      signal
    });
  } catch (error) {
    if (signal?.aborted) throw signal.reason || error;
    throw new Error("Google Translate request failed: network error or blocked redirect. Please try again later or select another provider.");
  }

  if (!response.ok) {
    throw new Error(`Google Translate failed: HTTP ${response.status}: ${response.statusText}`);
  }

  const body = await response.json().catch(() => null);
  return parseGoogleTranslateBody(body, cues.length);
}

async function translateCuesWithGoogle(document, settings, provider, { onProgress, chunkCount = 1, signal } = {}) {
  const translations = [];
  const chunks = splitCuesForGoogle(document.cues);

  for (let index = 0; index < chunks.length; index += 1) {
    throwIfAborted(signal);
    const chunk = chunks[index];
    const translatedParts = await translateGoogleBatch(chunk.cues, document, settings, provider, signal);
    const chunkTranslations = chunk.cues.map((cue, cueIndex) => ({
      id: cue.id,
      text: translatedParts[cueIndex]
    }));
    translations.push(...chunkTranslations);

    if (onProgress) {
      onProgress({
        chunkIndex: index,
        chunkCount: chunks.length || chunkCount,
        cues: createTranslatedCues({ ...document, cues: chunk.cues }, chunkTranslations)
      });
    }
  }
  return translations;
}

function buildDeepLRequestBody(cues, document, settings) {
  const body = new URLSearchParams();
  for (const cue of cues) {
    body.append("text", cue.text);
  }
  body.set("target_lang", normalizeTargetLanguage(settings.targetLanguage).toUpperCase());
  if (document.sourceLanguage) {
    body.set("source_lang", normalizeSourceLanguage(document.sourceLanguage).toUpperCase());
  }
  return body;
}

function measureRequestBodyBytes(body) {
  return new TextEncoder().encode(body.toString()).length;
}

function splitCuesForDeepL(document, settings, maxTexts = DEEPL_MAX_TEXTS_PER_REQUEST, maxBytes = DEEPL_MAX_REQUEST_BODY_BYTES) {
  const chunks = [];
  let current = [];

  for (const cue of document.cues) {
    const next = [...current, cue];
    const exceedsTextLimit = next.length > maxTexts;
    const exceedsByteLimit = measureRequestBodyBytes(buildDeepLRequestBody(next, document, settings)) > maxBytes;

    if (current.length > 0 && (exceedsTextLimit || exceedsByteLimit)) {
      chunks.push(current);
      current = [];
    }

    const singleCueBody = buildDeepLRequestBody([cue], document, settings);
    if (measureRequestBodyBytes(singleCueBody) > maxBytes) {
      throw new Error(`DeepL request for cue ${cue.id} exceeds the 128 KiB request body limit.`);
    }

    current.push(cue);
  }

  if (current.length > 0) {
    chunks.push(current);
  }

  return chunks.map((cues, index) => ({
    ...document,
    chunkIndex: index,
    chunkCount: chunks.length,
    cues
  }));
}

async function translateCuesWithDeepL(document, settings, provider, { onProgress, signal } = {}) {
  const apiKey = provider.apiKey?.trim();
  if (!apiKey) {
    throw new Error("DeepL API key is required.");
  }

  const chunks = splitCuesForDeepL(document, settings);
  const translations = [];

  for (const chunk of chunks) {
    throwIfAborted(signal);
    const body = buildDeepLRequestBody(chunk.cues, document, settings);
    const response = await fetch(getDeepLEndpoint(provider.plan), {
      method: "POST",
      redirect: "error",
      headers: {
        Authorization: `DeepL-Auth-Key ${apiKey}`,
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body,
      signal
    });
    const responseBody = await response.json().catch(() => ({}));

    if (!response.ok) {
      const detail = responseBody.message || response.statusText;
      const error = new Error(`DeepL failed: HTTP ${response.status}: ${detail}`);
      error.status = response.status;
      error.providerId = provider.id;
      throw error;
    }

    const chunkTranslations = chunk.cues.map((cue, index) => ({
      id: cue.id,
      text: responseBody.translations?.[index]?.text || cue.text
    }));
    translations.push(...chunkTranslations);

    if (onProgress) {
      onProgress({
        chunkIndex: chunk.chunkIndex,
        chunkCount: chunk.chunkCount,
        cues: createTranslatedCues(chunk, chunkTranslations)
      });
    }
  }

  return translations;
}

async function translateWithMachineProvider(document, settings, provider, { onProgress, chunkIndex = 0, chunkCount = 1, signal } = {}) {
  const translations = provider.apiStyle === "deepl"
    ? await translateCuesWithDeepL(document, settings, provider, { onProgress, signal })
    : await translateCuesWithGoogle(document, settings, provider, { onProgress, chunkCount, signal });

  return translations;
}

function isQuotaExceededError(error) {
  return classifyProviderLimit(error) === "quota_exceeded";
}

function isRateLimitError(error) {
  return Number(error?.status) === 429;
}

function buildQuotaFallbackMessage(activeProvider, fallbackProvider) {
  const activeLabel = activeProvider?.label || activeProvider?.id || "번역 provider";
  const fallbackLabel = fallbackProvider?.label || fallbackProvider?.id || "Google Translate";
  return `${activeLabel} 쿼터가 초과되어 ${fallbackLabel}로 대체 번역합니다.`;
}

function buildRateLimitFallbackMessage(activeProvider, fallbackProvider) {
  const activeLabel = activeProvider?.label || activeProvider?.id || "번역 provider";
  const fallbackLabel = fallbackProvider?.label || fallbackProvider?.id || "Google Translate";
  return `${activeLabel} 요청 한도 재시도에 실패하여 ${fallbackLabel}로 대체 번역합니다.`;
}

async function translateWithFallbackProvider(document, settings, activeProvider, originalError, { onProgress, signal } = {}) {
  throwIfAborted(signal);
  const quotaExceeded = isQuotaExceededError(originalError);
  const fallbackProviderId = GOOGLE_TRANSLATE_PROVIDER_ID;
  const fallbackProvider = settings.providers?.[fallbackProviderId];
  if (!fallbackProvider || fallbackProvider.id === activeProvider.id) {
    throw originalError;
  }
  const rateLimitExceeded = isRateLimitError(originalError);
  const fallbackReason = quotaExceeded
    ? QUOTA_EXCEEDED_FALLBACK_REASON
    : rateLimitExceeded
      ? classifyProviderLimit(originalError)
      : undefined;
  const fallbackMessage = quotaExceeded
    ? buildQuotaFallbackMessage(activeProvider, fallbackProvider)
    : rateLimitExceeded
      ? buildRateLimitFallbackMessage(activeProvider, fallbackProvider)
      : undefined;

  const translations = await translateWithMachineProvider(document, settings, fallbackProvider, {
    signal,
    onProgress: onProgress
      ? (progress) => onProgress({
        ...progress,
        fallbackProviderId: fallbackProvider.id,
        ...(fallbackReason ? { fallbackReason, fallbackMessage, fallbackRetryBlocked: quotaExceeded, fallbackRetryAfterMs: providerRetryDelay(originalError) } : {})
      })
      : undefined
  });
  return {
    ...mergeTranslations(document, translations),
    targetLanguage: settings.targetLanguage,
    providerId: activeProvider.id,
    fallbackProviderId: fallbackProvider.id,
    ...(fallbackReason ? { fallbackReason, fallbackMessage, fallbackRetryBlocked: quotaExceeded, fallbackRetryAfterMs: providerRetryDelay(originalError) } : {}),
    cacheHit: false
  };
}

export async function translateSubtitleDocument(document, {
  onProgress,
  providerId,
  forceNoCache = false,
  initialStartTime = 0,
  getPriorityTime,
  allowFallback = true,
  signal
} = {}) {
  throwIfAborted(signal);
  const settings = await getSettings();
  throwIfAborted(signal);
  const provider = settings.providers[providerId || settings.activeProvider];
  assertProviderEndpoint(provider);
  const cacheKey = buildCacheKey(document, settings, provider);
  // A live document is translated a few lines at a time while it grows, so a whole-document entry
  // would never be read again and would push other videos out of the cache. Its sentence
  // translations still go into the per-video sentence cache.
  const useDocumentCache = settings.cacheTranslations && !forceNoCache && document.live !== true;

  if (useDocumentCache) {
    const cached = await readCachedTranslation(cacheKey);
    const cachedDocument = getReusableCachedTranslation(document, cached?.document, provider);
    if (cachedDocument) {
      return {
        ...cachedDocument,
        cacheHit: true
      };
    }
  }

  const configuredChunkSize = DEFAULT_MAX_CUE_CHARS_PER_CHUNK;
  if (provider.apiStyle === "google-translate" || provider.apiStyle === "deepl") {
    try {
      const translations = await translateWithMachineProvider(document, settings, provider, { onProgress, signal });
      throwIfAborted(signal);
      const result = {
        ...mergeTranslations(document, translations),
        targetLanguage: settings.targetLanguage,
        providerId: provider.id,
        chunkCount: 1,
        cacheHit: false
      };

      if (useDocumentCache) {
        throwIfAborted(signal);
        await writeCachedTranslation(cacheKey, result);
      }
      return result;
    } catch (error) {
      if (!allowFallback || !isQuotaExceededError(error)) {
        throw error;
      }
      if (signal?.aborted) throw signal.reason || error;
      return translateWithFallbackProvider(document, settings, provider, error, { onProgress, signal });
    }
  }

  const effectiveChunkSize = isCustomLlmProviderId(provider.id)
    ? Math.min(configuredChunkSize, DEFAULT_MAX_CUE_CHARS_PER_CHUNK)
    : configuredChunkSize;
  const sentenceGroups = buildSentenceGroups(document.cues);
  const groupCache = settings.cacheTranslations && !forceNoCache
    ? await createGroupCache(document, settings, provider) : null;
  const cachedTranslations = [];
  for (const group of sentenceGroups) {
    const text = groupCache?.get(group.text);
    if (text) cachedTranslations.push(...distributeGroupTranslation(group, text));
  }
  if (cachedTranslations.length && onProgress) {
    onProgress({ chunkIndex: -1, chunkCount: 0, completedChunkCount: 0,
      isComplete: cachedTranslations.length === document.cues.length,
      cacheHit: true,
      cues: createTranslatedCues({ ...document, cues: document.cues.filter((cue) => cachedTranslations.some((item) => item.id === cue.id)) }, cachedTranslations) });
  }
  const groupedDocument = { ...document, cues: sentenceGroups };
  // Rates only matter for money amounts; without them the prompt says to leave money unconverted.
  const exchangeRates = settings.localizeUnits === true ? await getExchangeRates({ signal }) : null;
  throwIfAborted(signal);
  const chunks = splitLlmChunksAtSentenceBoundaries(splitDocumentIntoChunks(groupedDocument, Math.min(effectiveChunkSize, 3000), 40, {
    initialStartTime,
    maxDurationSeconds: settings.maxChunkDurationSeconds
  })).map((chunk) => ({ ...chunk, sentenceGroups: chunk.cues, cues: chunk.cues.flatMap((group) => group.members) }));
  try {
    const translations = await translateLlmChunksWithPriority(provider, { ...settings, exchangeRates, sentenceGroupTranslation: true, groupCache, allowAlignmentFallback: allowFallback }, document, chunks, onProgress, signal, getPriorityTime);
    throwIfAborted(signal);
    const translatedDocument = mergeTranslations(document, translations);
    const result = {
      ...translatedDocument,
      targetLanguage: settings.targetLanguage,
      providerId: provider.id,
      chunkCount: chunks.length,
      cachedCueCount: cachedTranslations.length,
      cacheMissCueCount: document.cues.length - cachedTranslations.length,
      cacheWriteFailed: Boolean(groupCache?.writeFailed),
      ...(translations.fallbackProviderId ? { fallbackProviderId: translations.fallbackProviderId, fallbackReason: translations.fallbackReason, fallbackRetryBlocked: translations.fallbackRetryBlocked, fallbackRetryAfterMs: translations.fallbackRetryAfterMs, fallbackCueIds: translations.fallbackCueIds } : {}),
      cacheHit: cachedTranslations.length === document.cues.length
    };

    if (useDocumentCache && !result.fallbackProviderId) {
      throwIfAborted(signal);
      await writeCachedTranslation(cacheKey, result);
    }
    return result;
  } catch (error) {
    if (signal?.aborted) throw signal.reason || error;
    throw error;
  }

}

export const translationInternals = {
  buildSystemPrompt: buildSystemPromptFromSettings,
  buildTranslationInput,
  buildGroupCacheKey,
  createGroupCache,
  translateSentenceGroups,
  selectSentenceContext,
  splitDocumentIntoChunks,
  splitLlmChunksAtSentenceBoundaries,
  stripReasoningBlocks,
  extractJsonText,
  parseTranslationResponse,
  parseLooseTranslations,
  validateChunkTranslations,
  createLlmRequestController,
  isServiceWideRateLimit,
  readRateLimitHeaders,
  readLearnedLlmLimit,
  resetLearnedLlmLimits,
  translateLlmChunkWithRetry,
  translateLlmChunksWithPriority,
  parseGoogleTranslateBody,
  splitCuesForGoogle,
  createTranslatedCues,
  sanitizeTranslatedText,
  sanitizeTranslatedDocument,
  getReusableCachedTranslation,
  mergeTranslations,
  buildCacheKey,
  estimateJsonBytes,
  pruneTranslationCache,
  hashString,
  isQuotaExceededError,
  translateCuesWithGoogle,
  translateCuesWithDeepL,
  translateWithFallbackProvider
};
