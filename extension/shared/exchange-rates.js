import { UNIT_COUNTRIES } from "./unit-localization.js";

// Exchange rates for unit localization, from the Frankfurter API (no key, no personal data sent).
// Fetched at most every 12 hours and kept in chrome.storage.local; a failed fetch falls back to a
// stored table up to a week old, and otherwise translation goes on without currency conversion.
const RATES_URL = "https://api.frankfurter.dev/v2/rates";
const BASE_CURRENCY = "USD";
const CACHE_KEY = "exchangeRateCache";
const REFRESH_AFTER_MS = 12 * 60 * 60 * 1000;
const MAX_STALE_MS = 7 * 24 * 60 * 60 * 1000;
const RETRY_AFTER_FAILURE_MS = 10 * 60 * 1000;
const FETCH_TIMEOUT_MS = 3000;

const QUOTE_CURRENCIES = [...new Set(UNIT_COUNTRIES.map((country) => country.currency))]
  .filter((currency) => currency !== BASE_CURRENCY)
  .sort();

let memoryTable = null;
let lastFailureAt = 0;
let pendingFetch = null;

export function buildExchangeRatesUrl() {
  return `${RATES_URL}?base=${BASE_CURRENCY}&quotes=${QUOTE_CURRENCIES.join(",")}`;
}

// The v2 API answers with [{ date, base, quote, rate }, ...].
export function parseExchangeRatesBody(body) {
  if (!Array.isArray(body)) return null;
  const rates = { [BASE_CURRENCY]: 1 };
  let date = "";
  for (const item of body) {
    const rate = Number(item?.rate);
    if (item?.base !== BASE_CURRENCY || typeof item?.quote !== "string" || !(rate > 0) || !Number.isFinite(rate)) continue;
    rates[item.quote] = rate;
    if (typeof item.date === "string" && item.date > date) date = item.date;
  }
  return Object.keys(rates).length > 1 ? { base: BASE_CURRENCY, date, rates } : null;
}

function isUsableTable(table, now, maxAgeMs) {
  return Boolean(table?.rates) && Number.isFinite(table.fetchedAt) && now - table.fetchedAt < maxAgeMs;
}

async function readStoredTable(storage) {
  try {
    const stored = await storage.get(CACHE_KEY);
    return stored?.[CACHE_KEY] || null;
  } catch {
    return null;
  }
}

async function fetchTable(fetchImpl, storage, now) {
  const response = await fetchImpl(buildExchangeRatesUrl(), {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    credentials: "omit",
    cache: "no-store"
  });
  if (!response.ok) throw new Error(`Exchange rates request failed: ${response.status}`);
  const parsed = parseExchangeRatesBody(await response.json());
  if (!parsed) throw new Error("Exchange rates response was not understood.");
  const table = { ...parsed, fetchedAt: now };
  try {
    await storage.set({ [CACHE_KEY]: table });
  } catch {
    // The rates still serve this translation; the next one fetches again.
  }
  return table;
}

// Resolves with the promise, or rejects as soon as the signal aborts. The shared fetch itself goes on,
// so another translation waiting for the same rates is not canceled with this one.
function waitUnlessAborted(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

// Returns { base, date, rates } or null. Never throws: translation must not fail because of rates.
export async function getExchangeRates({
  fetchImpl = globalThis.fetch,
  storage = globalThis.chrome?.storage?.local,
  now = Date.now(),
  signal
} = {}) {
  if (!storage || typeof fetchImpl !== "function" || signal?.aborted) return null;
  if (!memoryTable) memoryTable = await readStoredTable(storage);
  if (isUsableTable(memoryTable, now, REFRESH_AFTER_MS)) return toPublicTable(memoryTable);

  if (now - lastFailureAt >= RETRY_AFTER_FAILURE_MS) {
    if (!pendingFetch) {
      pendingFetch = fetchTable(fetchImpl, storage, now);
      pendingFetch.then((table) => {
        memoryTable = table;
      }, () => {
        lastFailureAt = now;
      }).finally(() => {
        pendingFetch = null;
      });
    }
    try {
      return toPublicTable(await waitUnlessAborted(pendingFetch, signal));
    } catch {
      // Canceled or failed: use what is stored, if it is recent enough.
    }
  }
  return isUsableTable(memoryTable, now, MAX_STALE_MS) ? toPublicTable(memoryTable) : null;
}

function toPublicTable(table) {
  return { base: table.base, date: table.date, rates: table.rates };
}

export const exchangeRateInternals = {
  CACHE_KEY,
  REFRESH_AFTER_MS,
  MAX_STALE_MS,
  RETRY_AFTER_FAILURE_MS,
  QUOTE_CURRENCIES,
  reset() {
    memoryTable = null;
    lastFailureAt = 0;
    pendingFetch = null;
  }
};
