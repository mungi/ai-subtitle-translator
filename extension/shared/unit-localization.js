// Unit localization: LLM translations add values converted for the viewer's country next to
// money, temperature, length, weight, volume and area, and write dates and times that country's way.

// Countries offered in Settings, with the currency they use.
export const UNIT_COUNTRIES = [
  { code: "KR", currency: "KRW" },
  { code: "JP", currency: "JPY" },
  { code: "CN", currency: "CNY" },
  { code: "TW", currency: "TWD" },
  { code: "HK", currency: "HKD" },
  { code: "SG", currency: "SGD" },
  { code: "MY", currency: "MYR" },
  { code: "ID", currency: "IDR" },
  { code: "VN", currency: "VND" },
  { code: "TH", currency: "THB" },
  { code: "PH", currency: "PHP" },
  { code: "IN", currency: "INR" },
  { code: "US", currency: "USD" },
  { code: "CA", currency: "CAD" },
  { code: "MX", currency: "MXN" },
  { code: "BR", currency: "BRL" },
  { code: "AR", currency: "ARS" },
  { code: "GB", currency: "GBP" },
  { code: "IE", currency: "EUR" },
  { code: "DE", currency: "EUR" },
  { code: "FR", currency: "EUR" },
  { code: "ES", currency: "EUR" },
  { code: "IT", currency: "EUR" },
  { code: "PT", currency: "EUR" },
  { code: "NL", currency: "EUR" },
  { code: "BE", currency: "EUR" },
  { code: "AT", currency: "EUR" },
  { code: "FI", currency: "EUR" },
  { code: "CH", currency: "CHF" },
  { code: "SE", currency: "SEK" },
  { code: "NO", currency: "NOK" },
  { code: "DK", currency: "DKK" },
  { code: "PL", currency: "PLN" },
  { code: "CZ", currency: "CZK" },
  { code: "TR", currency: "TRY" },
  { code: "RU", currency: "RUB" },
  { code: "UA", currency: "UAH" },
  { code: "IL", currency: "ILS" },
  { code: "SA", currency: "SAR" },
  { code: "AE", currency: "AED" },
  { code: "EG", currency: "EGP" },
  { code: "IR", currency: "IRR" },
  { code: "ZA", currency: "ZAR" },
  { code: "AU", currency: "AUD" },
  { code: "NZ", currency: "NZD" }
];

const FALLBACK_COUNTRY = "US";

// Currencies most often named in videos. Their rates to the viewer's currency go into the prompt.
const PROMPT_SOURCE_CURRENCIES = ["USD", "EUR", "GBP", "JPY", "CNY", "KRW", "CAD", "AUD", "INR", "CHF"];

export function getUnitCountry(code) {
  return UNIT_COUNTRIES.find((country) => country.code === code) || null;
}

export function normalizeUnitCountry(value, fallback = FALLBACK_COUNTRY) {
  const code = String(value || "").trim().toUpperCase();
  return getUnitCountry(code) ? code : fallback;
}

function getLanguageTagRegion(tag) {
  try {
    const locale = new Intl.Locale(String(tag));
    // "ko" alone becomes "ko-Kore-KR", "en" becomes "en-Latn-US", "zh-Hant" becomes "zh-Hant-TW".
    return locale.region || locale.maximize().region || "";
  } catch {
    return "";
  }
}

// The country the browser's language points to: its region when it has one ("en-GB"), otherwise the
// usual country for the language ("ko" → KR). Countries not in the list fall back to the next language.
export function getBrowserUnitCountry(navigatorLike = globalThis.navigator) {
  const languages = [
    navigatorLike?.language,
    ...(Array.isArray(navigatorLike?.languages) ? navigatorLike.languages : [])
  ].filter(Boolean);
  for (const tag of languages) {
    const region = getLanguageTagRegion(tag);
    if (getUnitCountry(region)) return region;
  }
  return FALLBACK_COUNTRY;
}

export function getUnitCountryName(code, displayLanguage = "en") {
  try {
    return new Intl.DisplayNames([displayLanguage], { type: "region" }).of(code) || code;
  } catch {
    return code;
  }
}

function describeCustomaryUnits(code) {
  if (code === "US") {
    return "US customary units (miles, feet, inches, pounds, ounces, gallons, square feet) and Fahrenheit";
  }
  if (code === "GB") {
    return "metric units and Celsius, except miles and miles per hour for road distance and speed, pints for beer and milk, and stones and pounds for body weight";
  }
  return "metric units and Celsius";
}

function formatRate(value) {
  return value.toLocaleString("en-US", { maximumSignificantDigits: 4 });
}

// Rates from a { date, rates: { USD: 1, KRW: 1320.9, ... } } table (all against one base), as
// "1 USD ≈ 1,321 KRW" lines for the viewer's currency.
export function buildExchangeRateLines(exchangeRates, targetCurrency) {
  const rates = exchangeRates?.rates;
  const targetRate = Number(rates?.[targetCurrency]);
  if (!(targetRate > 0)) return [];
  return PROMPT_SOURCE_CURRENCIES
    .filter((currency) => currency !== targetCurrency && Number(rates[currency]) > 0)
    .map((currency) => `1 ${currency} ≈ ${formatRate(targetRate / Number(rates[currency]))} ${targetCurrency}`);
}

// Lines for the translation system prompt, or none when the option is off. Only an explicit
// `localizeUnits: true` turns it on, so callers that build a prompt from partial settings get none.
export function buildUnitLocalizationPromptLines(settings = {}) {
  if (settings.localizeUnits !== true) return [];
  const code = normalizeUnitCountry(settings.unitCountry);
  const country = getUnitCountry(code);
  const name = getUnitCountryName(code);
  const lines = [
    `Unit localization: the viewer lives in ${name}, where people use ${describeCustomaryUnits(code)}, and the currency is ${country.currency}.`,
    "When a cue states a measured quantity (length, distance, speed, weight, volume, area, or temperature) in a unit that is not customary there, keep the original value and add the converted value in parentheses, for example \"5 miles (about 8 km)\". Round to a natural, easy-to-read precision. Prefer the unit people there actually use for that kind of thing.",
    "Write clock times and dates in the format customary there.",
    "Do not convert figurative or idiomatic expressions (\"miles away\", \"inch by inch\", \"tons of work\"), names, product or model names, code, or specifications normally quoted in their original unit, such as screen sizes in inches. Leave values already in local units unchanged.",
    "Keep an added conversion short so the cue still fits its timing, and put it in the same cue as the original value."
  ];
  const rateLines = buildExchangeRateLines(settings.exchangeRates, country.currency);
  if (rateLines.length) {
    const date = settings.exchangeRates?.date ? ` on ${settings.exchangeRates.date}` : "";
    lines.push(
      `Exchange rates${date}: ${rateLines.join("; ")}.`,
      `For a money amount in one of these currencies, keep the original amount and add the approximate amount in ${country.currency} in parentheses, written the way people there usually write money. The video may be older than these rates, so always mark the converted amount as approximate. Leave amounts in other currencies as they are.`
    );
  } else {
    lines.push("No exchange rates are available: leave money amounts in their original currency.");
  }
  return lines;
}

export const unitLocalizationInternals = {
  FALLBACK_COUNTRY,
  PROMPT_SOURCE_CURRENCIES,
  getLanguageTagRegion
};
