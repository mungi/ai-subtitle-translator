import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PROVIDERS } from "../extension/shared/defaults.js";

const APP_NAME = "AST - AI Subtitle Translator";
const OLD_APP_NAME = "LLM Subtitle Translator";
const PREVIOUS_APP_NAME = ["Context", "Subtitle", "Translator"].join(" ");

const manifest = JSON.parse(readFileSync(new URL("../extension/manifest.json", import.meta.url), "utf8"));
const englishMessages = JSON.parse(readFileSync(new URL("../extension/_locales/en/messages.json", import.meta.url), "utf8"));
const japaneseMessages = JSON.parse(readFileSync(new URL("../extension/_locales/ja/messages.json", import.meta.url), "utf8"));
const koreanMessages = JSON.parse(readFileSync(new URL("../extension/_locales/ko/messages.json", import.meta.url), "utf8"));
const optionsJs = readFileSync(new URL("../extension/options/options.js", import.meta.url), "utf8");
const optionsHtml = readFileSync(new URL("../extension/options/options.html", import.meta.url), "utf8");
const popupJs = readFileSync(new URL("../extension/popup/popup.js", import.meta.url), "utf8");
const popupHtml = readFileSync(new URL("../extension/popup/popup.html", import.meta.url), "utf8");
const popupCss = readFileSync(new URL("../extension/popup/popup.css", import.meta.url), "utf8");
const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
const chromeStoreKo = readFileSync(new URL("../docs/chrome-web-store-ko.txt", import.meta.url), "utf8");
const chromeStoreEn = readFileSync(new URL("../docs/chrome-web-store-en.txt", import.meta.url), "utf8");
const chromeStoreJa = readFileSync(new URL("../docs/chrome-web-store-ja.txt", import.meta.url), "utf8");

test("extension app name uses AST - AI Subtitle Translator", () => {
  assert.equal(manifest.default_locale, "en");
  assert.equal(manifest.name, "__MSG_extensionName__");
  assert.equal(englishMessages.extensionName.message, APP_NAME);
  assert.equal(
    englishMessages.extensionDescription.message,
    "Translate subtitles naturally across various platforms, including Udemy, YouTube, and TED, with a context-aware LLM."
  );
  assert.equal(
    japaneseMessages.extensionDescription.message,
    "文脈を理解するLLMを活用し、Udemy、YouTube、TEDなど、さまざまなプラットフォームの字幕を自然に翻訳します。"
  );
  assert.equal(
    koreanMessages.extensionDescription.message,
    "문맥을 이해하는 LLM으로 Udemy, YouTube, TED 등 다양한 플랫폼의 자막을 자연스럽게 번역합니다."
  );
  assert.equal(PROVIDERS.openrouter.appTitle, APP_NAME);
  assert.match(optionsJs, new RegExp(`"appTitle", "fieldXTitle", "${APP_NAME}"`));
  assert.match(optionsHtml, /<title data-i18n="optionsPageTitle"><\/title>/);
  assert.match(optionsHtml, /class="settings-app-icon" src="\.\.\/icons\/icon128\.png"/);
  assert.match(popupHtml, /<title data-i18n="popupTitle"><\/title>/);
  assert.match(popupJs, /function formatTargetLanguage\(code\)/);
  assert.ok(popupJs.includes("function formatTranslationStyle(style, currentSettings = {})"));
  // A named custom style shows its name in brackets, as in the player menu.
  assert.ok(popupJs.includes("if (typeof customLabel === \"string\" && customLabel.trim()) return `[${customLabel.trim()}]`;"));
  assert.match(popupJs, /return t\(STYLE_MESSAGE_KEYS\[style\] \|\| "styleNatural"\)\.split\(\/\\s\+-\\s\+\/, 1\)\[0\];/);
  assert.match(popupJs, /getTargetLanguageLabel\(language, getExtensionUiLanguage\(\)\)/);
  assert.match(popupJs, /formatTargetLanguage\(settings\.targetLanguage\)/);
  assert.match(popupHtml, /<dd id="translationStyle">-<\/dd>/);
  assert.match(popupHtml, /class="summary-card"/);
  assert.match(popupHtml, /class="brand-mark" src="\.\.\/icons\/icon48\.png"/);
  assert.match(popupCss, /\.summary-card\s*\{/);
  assert.match(popupCss, /\.brand-mark\s*\{/);
  assert.match(readme, new RegExp(`^# ${APP_NAME}\\n`));
  // The store listing is plain text (the store does not render Markdown), so the name is the first line.
  for (const listing of [chromeStoreKo, chromeStoreEn, chromeStoreJa]) {
    assert.match(listing, new RegExp(`^${APP_NAME}\\n`));
    assert.doesNotMatch(listing, /^#|`|\]\(http/m, "no Markdown headings, code spans or links");
  }
});

test("store listing copy describes multi-provider support without keyword lists", () => {
  for (const listing of [chromeStoreKo, chromeStoreEn, chromeStoreJa]) {
    assert.doesNotMatch(listing, /Google Gemini, OpenAI GPT, Anthropic Claude, DeepL, NVIDIA NIM, OpenRouter, (and )?Custom LLM/);
  }

  assert.match(chromeStoreKo, /여러 LLM 제공업체/);
  assert.match(chromeStoreEn, /multiple LLM providers/);
  assert.match(chromeStoreJa, /複数の LLM プロバイダー/);
});

test("store listing simple settings describe the automatic Gemini model setup", () => {
  for (const listing of [chromeStoreKo, chromeStoreEn, chromeStoreJa]) {
    assert.match(listing, /gemini-3\.1-flash-lite/);
  }

  assert.doesNotMatch(chromeStoreKo, /# 처음 시작할 때 LLM 선택 가이드/);
  assert.doesNotMatch(chromeStoreEn, /# LLM Selection Guide For First-Time Users/);
  assert.doesNotMatch(chromeStoreJa, /# 初めて使う場合の LLM 選択ガイド/);
});

test("popup headings keep AI subtitle translation branding in every locale", () => {
  assert.deepEqual({
    en: englishMessages.popupHeading.message,
    ja: japaneseMessages.popupHeading.message,
    ko: koreanMessages.popupHeading.message
  }, {
    en: "AI Subtitle Translation",
    ja: "AI 字幕翻訳",
    ko: "AI 자막 번역"
  });
});

test("previous app name is not left in user-facing app metadata", () => {
  assert.notEqual(manifest.name, OLD_APP_NAME);
  assert.notEqual(manifest.name, PREVIOUS_APP_NAME);
  assert.notEqual(PROVIDERS.openrouter.appTitle, OLD_APP_NAME);
  assert.notEqual(PROVIDERS.openrouter.appTitle, PREVIOUS_APP_NAME);
  assert.doesNotMatch(optionsJs, new RegExp(OLD_APP_NAME));
  assert.doesNotMatch(optionsJs, new RegExp(PREVIOUS_APP_NAME));
  assert.doesNotMatch(optionsHtml, new RegExp(OLD_APP_NAME));
  assert.doesNotMatch(popupHtml, new RegExp(OLD_APP_NAME));
  assert.doesNotMatch(readme, new RegExp(OLD_APP_NAME));
  assert.doesNotMatch(readme, new RegExp(PREVIOUS_APP_NAME));
  assert.doesNotMatch(chromeStoreKo, new RegExp(OLD_APP_NAME));
  assert.doesNotMatch(chromeStoreEn, new RegExp(OLD_APP_NAME));
  assert.doesNotMatch(chromeStoreJa, new RegExp(OLD_APP_NAME));
});
