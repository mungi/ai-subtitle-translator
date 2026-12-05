import assert from "node:assert/strict";
import test from "node:test";
import { buildSystemPromptFromSettings, DEFAULT_SETTINGS } from "../extension/shared/defaults.js";
import { normalizeSettings } from "../extension/shared/storage.js";
import { translationInternals } from "../extension/shared/translation.js";
import {
  buildExchangeRateLines,
  buildUnitLocalizationPromptLines,
  getBrowserUnitCountry,
  normalizeUnitCountry,
  UNIT_COUNTRIES
} from "../extension/shared/unit-localization.js";
import { buildExchangeRatesUrl, exchangeRateInternals, getExchangeRates, parseExchangeRatesBody } from "../extension/shared/exchange-rates.js";

const RATES = { base: "USD", date: "2026-12-05", rates: { USD: 1, KRW: 1320, EUR: 0.92, JPY: 160, GBP: 0.8 } };

test("unit localization is on by default and follows the browser language's country", () => {
  assert.equal(DEFAULT_SETTINGS.localizeUnits, true);
  const settings = normalizeSettings();
  assert.equal(settings.localizeUnits, true);
  assert.equal(settings.unitCountry, getBrowserUnitCountry());
  assert.equal(normalizeSettings({ localizeUnits: false }).localizeUnits, false);
  assert.equal(normalizeSettings({ unitCountry: "gb" }).unitCountry, "GB");
  assert.equal(normalizeSettings({ unitCountry: "XX" }).unitCountry, getBrowserUnitCountry());
});

test("the browser language gives the country: its region first, otherwise the language's usual country", () => {
  assert.equal(getBrowserUnitCountry({ language: "ko-KR" }), "KR");
  assert.equal(getBrowserUnitCountry({ language: "ko" }), "KR");
  assert.equal(getBrowserUnitCountry({ language: "ja" }), "JP");
  assert.equal(getBrowserUnitCountry({ language: "en-GB" }), "GB");
  assert.equal(getBrowserUnitCountry({ language: "en" }), "US");
  assert.equal(getBrowserUnitCountry({ language: "pt-BR" }), "BR");
  assert.equal(getBrowserUnitCountry({ language: "zh-TW" }), "TW");
  assert.equal(getBrowserUnitCountry({ language: "zh-Hant" }), "TW");
  // A country not offered falls through to the next browser language.
  assert.equal(getBrowserUnitCountry({ language: "en-KE", languages: ["en-KE", "de-DE"] }), "DE");
  assert.equal(getBrowserUnitCountry({ language: "not a tag" }), "US");
  assert.equal(getBrowserUnitCountry({}), "US");
  assert.equal(normalizeUnitCountry("kr"), "KR");
  assert.equal(normalizeUnitCountry("", "JP"), "JP");
  assert.equal(new Set(UNIT_COUNTRIES.map((country) => country.code)).size, UNIT_COUNTRIES.length);
});

test("the prompt names the country's units and adds exchange rates for its currency", () => {
  const lines = buildUnitLocalizationPromptLines({ localizeUnits: true, unitCountry: "KR", exchangeRates: RATES });
  const text = lines.join("\n");
  assert.match(text, /South Korea/);
  assert.match(text, /metric units and Celsius/);
  assert.match(text, /currency is KRW/);
  assert.match(text, /"5 miles \(about 8 km\)"/);
  assert.match(text, /Exchange rates on 2026-12-05: 1 USD ≈ 1,320 KRW; 1 EUR ≈ 1,435 KRW; 1 GBP ≈ 1,650 KRW; 1 JPY ≈ 8\.25 KRW\./);
  assert.match(text, /approximate/);
  assert.doesNotMatch(text, /1 KRW/);

  const us = buildUnitLocalizationPromptLines({ localizeUnits: true, unitCountry: "US", exchangeRates: RATES }).join("\n");
  assert.match(us, /US customary units/);
  assert.match(us, /Fahrenheit/);
  assert.match(us, /1 KRW ≈ 0\.0007576 USD/);
});

test("without rates, money stays in its original currency", () => {
  const text = buildUnitLocalizationPromptLines({ localizeUnits: true, unitCountry: "KR" }).join("\n");
  assert.match(text, /No exchange rates are available/);
  assert.doesNotMatch(text, /Exchange rates on/);
  // A currency missing from the table also gets no rates.
  assert.deepEqual(buildExchangeRateLines(RATES, "TWD"), []);
});

test("the unit block goes into the translation prompt only when the option is on", () => {
  const on = buildSystemPromptFromSettings({ translationStyle: "lecture", targetLanguage: "ko", localizeUnits: true, unitCountry: "KR" });
  const off = buildSystemPromptFromSettings({ translationStyle: "lecture", targetLanguage: "ko", localizeUnits: false, unitCountry: "KR" });
  const partial = buildSystemPromptFromSettings({ translationStyle: "lecture", targetLanguage: "ko" });
  assert.match(on, /Unit localization:/);
  assert.ok(on.indexOf("Unit localization:") < on.indexOf("Target language: ko."));
  assert.doesNotMatch(off, /Unit localization:/);
  assert.doesNotMatch(partial, /Unit localization:/);

  const custom = buildSystemPromptFromSettings({ translationStyle: "custom", targetLanguage: "ko", customSystemPrompt: "Style: Mine.", localizeUnits: true, unitCountry: "JP" });
  assert.match(custom, /Style: Mine\.\nUnit localization: the viewer lives in Japan/);
});

test("LLM cache keys change with the unit option and country; machine translation keys do not", () => {
  const document = { platform: "youtube", videoId: "v", sourceLanguage: "en", cues: [{ id: "1", start: 0, end: 1, text: "5 miles" }] };
  const llm = { id: "openai", apiStyle: "openai-responses", model: "m" };
  const base = { targetLanguage: "ko", translationStyle: "lecture" };
  const offKey = translationInternals.buildCacheKey(document, { ...base, localizeUnits: false, unitCountry: "KR" }, llm);
  const krKey = translationInternals.buildCacheKey(document, { ...base, localizeUnits: true, unitCountry: "KR" }, llm);
  const usKey = translationInternals.buildCacheKey(document, { ...base, localizeUnits: true, unitCountry: "US" }, llm);
  assert.equal(offKey, translationInternals.buildCacheKey(document, base, llm));
  assert.notEqual(offKey, krKey);
  assert.notEqual(krKey, usKey);

  const google = { id: "googleTranslate", apiStyle: "google-translate", model: "" };
  assert.equal(
    translationInternals.buildCacheKey(document, { ...base, localizeUnits: true, unitCountry: "KR" }, google),
    translationInternals.buildCacheKey(document, base, google)
  );
});

function createStorage(initial = {}) {
  const data = { ...initial };
  return {
    data,
    async get(key) {
      return { [key]: data[key] };
    },
    async set(values) {
      Object.assign(data, values);
    }
  };
}

function ratesResponse(items, ok = true) {
  return { ok, status: ok ? 200 : 503, json: async () => items };
}

const V2_BODY = [
  { date: "2026-12-04", base: "USD", quote: "EUR", rate: 0.92 },
  { date: "2026-12-05", base: "USD", quote: "KRW", rate: 1320 },
  { date: "2026-12-05", base: "USD", quote: "BAD", rate: -1 }
];

test("exchange rates come from the Frankfurter v2 API with only the offered currencies", () => {
  const url = new URL(buildExchangeRatesUrl());
  assert.equal(url.origin + url.pathname, "https://api.frankfurter.dev/v2/rates");
  assert.equal(url.searchParams.get("base"), "USD");
  const quotes = url.searchParams.get("quotes").split(",");
  assert.ok(quotes.includes("KRW") && quotes.includes("TWD") && quotes.includes("EUR"));
  assert.ok(!quotes.includes("USD"));
  assert.deepEqual(parseExchangeRatesBody(V2_BODY), { base: "USD", date: "2026-12-05", rates: { USD: 1, EUR: 0.92, KRW: 1320 } });
  assert.equal(parseExchangeRatesBody({ rates: {} }), null);
  assert.equal(parseExchangeRatesBody([]), null);
});

test("exchange rates are fetched once, reused for 12 hours, and refreshed after", async () => {
  exchangeRateInternals.reset();
  const storage = createStorage();
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return ratesResponse(V2_BODY);
  };
  const now = Date.parse("2026-12-05T00:00:00Z");
  const first = await getExchangeRates({ fetchImpl, storage, now });
  assert.equal(first.rates.KRW, 1320);
  assert.equal(storage.data[exchangeRateInternals.CACHE_KEY].fetchedAt, now);
  await getExchangeRates({ fetchImpl, storage, now: now + 60_000 });
  assert.equal(calls, 1);

  // A new service worker reads the stored table instead of fetching.
  exchangeRateInternals.reset();
  await getExchangeRates({ fetchImpl, storage, now: now + 60_000 });
  assert.equal(calls, 1);

  await getExchangeRates({ fetchImpl, storage, now: now + exchangeRateInternals.REFRESH_AFTER_MS });
  assert.equal(calls, 2);
});

test("a failed fetch uses rates up to a week old, otherwise none, and never throws", async () => {
  exchangeRateInternals.reset();
  const fetchedAt = Date.parse("2026-12-01T00:00:00Z");
  const storage = createStorage({ [exchangeRateInternals.CACHE_KEY]: { base: "USD", date: "2026-11-30", rates: { USD: 1, KRW: 1300 }, fetchedAt } });
  let calls = 0;
  const failing = async () => {
    calls += 1;
    throw new Error("offline");
  };
  const stale = await getExchangeRates({ fetchImpl: failing, storage, now: fetchedAt + 2 * 24 * 60 * 60 * 1000 });
  assert.deepEqual(stale, { base: "USD", date: "2026-11-30", rates: { USD: 1, KRW: 1300 } });
  assert.equal(calls, 1);
  // Right after a failure it does not ask again.
  await getExchangeRates({ fetchImpl: failing, storage, now: fetchedAt + 2 * 24 * 60 * 60 * 1000 + 1000 });
  assert.equal(calls, 1);

  exchangeRateInternals.reset();
  assert.equal(await getExchangeRates({ fetchImpl: failing, storage, now: fetchedAt + exchangeRateInternals.MAX_STALE_MS }), null);

  exchangeRateInternals.reset();
  assert.equal(await getExchangeRates({ fetchImpl: async () => ratesResponse([], false), storage: createStorage(), now: fetchedAt }), null);
  exchangeRateInternals.reset();
});

test("canceling a translation stops waiting for exchange rates without counting it as a failure", async () => {
  exchangeRateInternals.reset();
  const storage = createStorage();
  let calls = 0;
  let resolveFetch;
  const fetchImpl = () => {
    calls += 1;
    return new Promise((resolve) => { resolveFetch = resolve; });
  };
  const controller = new AbortController();
  const now = Date.parse("2026-12-05T00:00:00Z");
  const waiting = getExchangeRates({ fetchImpl, storage, now, signal: controller.signal });
  controller.abort(new Error("canceled"));
  assert.equal(await waiting, null);

  // The shared fetch finishes for the next translation, which does not start another one.
  resolveFetch(ratesResponse(V2_BODY));
  const next = await getExchangeRates({ fetchImpl, storage, now: now + 1000 });
  assert.equal(next.rates.KRW, 1320);
  assert.equal(calls, 1);
  exchangeRateInternals.reset();
});
