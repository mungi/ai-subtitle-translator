import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const optionsHtml = readFileSync(new URL("../extension/options/options.html", import.meta.url), "utf8");
const optionsCss = readFileSync(new URL("../extension/options/options.css", import.meta.url), "utf8");
const optionsJs = readFileSync(new URL("../extension/options/options.js", import.meta.url), "utf8");
const localeMessages = Object.fromEntries(["en", "ko", "ja"].map((locale) => [
  locale,
  JSON.parse(readFileSync(new URL(`../extension/_locales/${locale}/messages.json`, import.meta.url), "utf8"))
]));

function message(locale, key) {
  return localeMessages[locale][key]?.message;
}

function extractBlock(html, marker) {
  const start = html.indexOf(marker);
  assert.notEqual(start, -1, `${marker} should exist`);
  const end = html.indexOf("</div>", start);
  assert.notEqual(end, -1, `${marker} should close`);
  return html.slice(start, end);
}

function extractCssBlock(css, selector) {
  const match = css.match(new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`));
  assert.ok(match, `${selector} should exist`);
  return match[1];
}

test("top actions only expose reset all when settings save automatically", () => {
  const headerActions = extractBlock(optionsHtml, '<div class="header-actions">');
  assert.doesNotMatch(headerActions, /id="testProvider"/);
  assert.match(headerActions, /<button id="resetSettings" type="button" class="ghost" data-i18n="allReset"><\/button>/);
  assert.doesNotMatch(headerActions, /id="saveSettings"/);
  assert.equal(message("ko", "allReset"), "전체 초기화");
  assert.equal(message("en", "allReset"), "Reset all");
});

test("page header displays the current manifest version beside the settings title", () => {
  assert.match(
    optionsHtml,
    /<div class="page-title-row">\s*<h1 data-i18n="title"><\/h1>\s*<span id="extensionVersion" class="extension-version"><\/span>\s*<\/div>/
  );
  assert.match(optionsCss, /\.page-title-row\s*\{[\s\S]*display: flex;/);
  assert.match(optionsCss, /\.extension-version\s*\{[\s\S]*white-space: nowrap;/);
  assert.match(optionsJs, /const extensionVersion = document\.getElementById\("extensionVersion"\);/);
  assert.match(
    optionsJs,
    /function renderExtensionVersion\(\) \{\s*const version = chrome\.runtime\.getManifest\(\)\.version;\s*extensionVersion\.textContent = `v\$\{version\}`;/
  );
  assert.match(optionsJs, /applyLocaleText\(\);\s*renderExtensionVersion\(\);/);
});

test("settings mode tabs default to a focused Google API key simple panel", () => {
  const headerEnd = optionsHtml.indexOf("</header>");
  const tabsIndex = optionsHtml.indexOf('id="settingsModeTabs"');
  const simpleIndex = optionsHtml.indexOf('id="simpleSettingsPanel"');
  const advancedIndex = optionsHtml.indexOf('id="advancedSettingsPanel"');

  assert.ok(tabsIndex > headerEnd);
  assert.ok(simpleIndex > tabsIndex);
  assert.ok(advancedIndex > simpleIndex);
  assert.match(optionsHtml, /id="simpleSettingsTab"[^>]*role="tab"[^>]*aria-selected="true"/);
  assert.match(optionsHtml, /id="advancedSettingsTab"[^>]*role="tab"[^>]*aria-selected="false"/);
  assert.match(optionsHtml, /id="simpleGoogleApiKey"[^>]*class="api-key-input"[^>]*type="password"[^>]*autocomplete="off"/);
  assert.match(optionsHtml, /id="toggleSimpleGoogleApiKeyVisibility"[^>]*class="secret-visibility-button"[^>]*aria-pressed="false"/);
  assert.match(optionsHtml, /id="simpleSettingsStatus"[^>]*role="status"/);
  assert.match(optionsHtml, /id="advancedSettingsPanel"[^>]*hidden/);
  assert.match(optionsCss, /\.settings-mode-tabs\s*\{/);
  assert.match(optionsCss, /\.settings-mode-tabs button\.active\s*\{/);
  assert.equal(message("ko", "simpleSettingsTitle"), "Google Gemini로 무료 AI 자막 번역 시작하기");
  assert.match(
    optionsHtml,
    /<div class="section-title-row">\s*<h2 data-i18n="simpleSettingsTitle"><\/h2>\s*<\/div>\s*<p class="section-description" data-i18n="simpleSettingsDescription"><\/p>\s*<div class="simple-google-key-row">/
  );
  assert.equal(
    message("ko", "simpleSettingsDescription"),
    "API 키를 입력하지 않으면 Google 번역으로 자막 번역이 진행됩니다."
  );
});

test("simple settings retain the existing Google guide and show the API key guide only there", () => {
  const simpleStart = optionsHtml.indexOf('id="simpleSettingsPanel"');
  const simpleEnd = optionsHtml.indexOf('<div id="advancedSettingsPanel"', simpleStart);
  const simpleHtml = optionsHtml.slice(simpleStart, simpleEnd);
  const advancedStart = optionsHtml.indexOf('id="advancedSettingsPanel"');
  const advancedHtml = optionsHtml.slice(advancedStart);

  assert.match(simpleHtml, /id="simpleGoogleGuide"/);
  assert.match(
    simpleHtml,
    /<div class="simple-google-key-row">\s*<div class="simple-google-key-field">[\s\S]*id="simpleGoogleApiKey"[\s\S]*id="toggleSimpleGoogleApiKeyVisibility"[\s\S]*<\/div>\s*<button id="testSimpleGoogleApiKey"[^>]*data-i18n="simpleGoogleTestApiKey"[^>]*><\/button>\s*<\/div>\s*<p id="simpleSettingsStatus"[^>]*role="status"><\/p>/
  );
  assert.ok(simpleHtml.indexOf('id="simpleSettingsStatus"') < simpleHtml.indexOf('id="simpleGoogleGuide"'));
  assert.match(simpleHtml, /<p id="simpleGooglePaidApiNotice"[^>]*data-i18n="simpleGooglePaidApiNotice"[^>]*><\/p>\s*<section id="simpleTranslationUsageGuide"/);
  assert.match(simpleHtml, /id="simpleGoogleKeyGuide"/);
  assert.match(simpleHtml, /data-i18n="simpleGoogleKeyGuideTitle"/);
  assert.match(
    simpleHtml,
    /<li><span data-i18n="simpleGoogleKeyGuideStep1Prefix"><\/span><a href="https:\/\/aistudio\.google\.com\/api-keys" target="_blank" rel="noreferrer" data-i18n="simpleGoogleKeyGuideStep1Link"><\/a><span data-i18n="simpleGoogleKeyGuideStep1Suffix"><\/span><\/li>/
  );
  assert.match(simpleHtml, /data-i18n="simpleGoogleKeyGuideStep2"/);
  assert.match(simpleHtml, /data-i18n="simpleGoogleKeyGuideStep3"/);
  assert.match(simpleHtml, /data-i18n="simpleGoogleKeyGuideStep4"/);
  assert.match(simpleHtml, /data-i18n="simpleGoogleKeyGuideStep5"/);
  assert.match(simpleHtml, /data-i18n="simpleGoogleFreeTierNotice"/);
  assert.match(simpleHtml, /data-i18n="simpleGoogleKeySecurityNotice"/);
  assert.match(simpleHtml, /id="simpleGoogleGuideLinks"/);
  assert.doesNotMatch(simpleHtml, /simple-google-actions/);
  assert.doesNotMatch(simpleHtml, /id="providerTabs"/);
  assert.doesNotMatch(advancedHtml, /simpleGoogleKeyGuide/);
  assert.match(optionsCss, /\.simple-google-key-row\s*\{[\s\S]*display: flex;/);
  assert.match(extractCssBlock(optionsCss, ".simple-google-key-field"), /flex: 1;/);
  assert.match(
    optionsCss,
    /@media \(max-width: 420px\) \{[\s\S]*\.simple-google-key-row\s*\{[\s\S]*flex-direction: column;/
  );
});

test("simple settings use the Google helper, test the key, and retain the current provider on failure", () => {
  assert.match(
    optionsJs,
    /import \{[\s\S]*stageSimpleGoogleApiKey[\s\S]*applySimpleGoogleTestResult[\s\S]*\} from "\.\.\/shared\/simple-google-settings\.js"/
  );
  assert.match(optionsJs, /function setSettingsMode\(mode\)/);
  assert.match(optionsJs, /function renderSimpleGoogleSettings\(\)/);
  assert.match(optionsJs, /async function testSimpleGoogleApiKey\(\)/);
  assert.match(optionsJs, /function handleSettingsModeTabsKeydown\(event\)/);
  assert.match(optionsJs, /case "ArrowRight":/);
  assert.match(optionsJs, /case "ArrowLeft":/);
  assert.match(optionsJs, /case "Home":/);
  assert.match(optionsJs, /case "End":/);
  assert.match(optionsJs, /settingsModeTabs\.addEventListener\("keydown", handleSettingsModeTabsKeydown\);/);
  assert.match(optionsJs, /function prepareSimpleGoogleApiKey\(\)/);
  assert.match(optionsJs, /function clearPendingSimpleGoogleApiKey\(\)/);
  assert.match(optionsJs, /function setSimpleGoogleTestControlsDisabled\(disabled\)/);
  assert.match(optionsJs, /let simpleGoogleTestRunId = 0;/);
  assert.match(optionsJs, /let simpleGoogleTestInProgress = false;/);
  assert.match(optionsJs, /let backupRestoreOperationDepth = 0;/);
  assert.match(optionsJs, /function updateBackupRestoreControlState\(\)/);
  assert.match(optionsJs, /backupRestoreOperationDepth \+= 1;/);
  assert.match(optionsJs, /backupRestoreOperationDepth = Math\.max\(0, backupRestoreOperationDepth - 1\);/);
  assert.match(optionsJs, /async function testSimpleGoogleApiKey\(\) \{\s*const testRunId = \+\+simpleGoogleTestRunId;\s*setSimpleGoogleTestControlsDisabled\(true\);/);
  assert.match(optionsJs, /const stagedSettings = stageSimpleGoogleApiKey\(settings, pendingSimpleGoogleApiKey\);/);
  assert.match(optionsJs, /settings = stageSimpleGoogleApiKey\(settings, pendingSimpleGoogleApiKey \?\? simpleGoogleApiKeyInput\.value\);/);
  assert.match(optionsJs, /pendingSimpleGoogleActiveBackup \?\? captureActiveGoogleBackup\(settings\)/);
  assert.match(optionsJs, /type: "llm\.testActiveProvider",\s*providerId: "google"/);
  assert.match(optionsJs, /settings = applySimpleGoogleTestResult\(settings, response\?\.ok, activeGoogleBackup\);/);
  assert.match(optionsJs, /simpleGoogleApiKeyInput\.addEventListener\("change", prepareSimpleGoogleApiKey\);/);
  assert.match(optionsJs, /testSimpleGoogleApiKeyButton\.addEventListener\("click"/);
  assert.match(optionsJs, /const simpleGoogleTestLockedControls = \[/);
  assert.match(optionsJs, /const testRunId = \+\+simpleGoogleTestRunId;/);
  assert.match(optionsJs, /setSimpleGoogleTestControlsDisabled\(true\);\s*try \{\s*await flushAutomaticSave\(\);/);
  assert.match(optionsJs, /if \(testRunId !== simpleGoogleTestRunId\) return;/);
  assert.match(optionsJs, /function clearPendingSimpleGoogleApiKey\(\) \{\s*simpleGoogleTestRunId \+= 1;/);
  assert.match(optionsJs, /finally \{\s*setSimpleGoogleTestControlsDisabled\(false\);\s*\}/);
  assert.match(optionsJs, /async function resetProviderSettingsSection\(\) \{[\s\S]*clearPendingSimpleGoogleApiKey\(\);/);
  assert.match(optionsJs, /async function resetAllSettings\(\) \{[\s\S]*clearPendingSimpleGoogleApiKey\(\);/);
  assert.match(optionsJs, /document\.getElementById\("resetSettings"\)\.addEventListener\("click", \(\) => \{\s*resetAllSettings\(\)/);
  assert.match(optionsJs, /async function restoreSettingsFromFile\(file\) \{[\s\S]*if \(!globalThis\.confirm\(t\("restoreConfirm"\)\)\) return;\s*clearPendingSimpleGoogleApiKey\(\);/);
  assert.match(optionsJs, /settings = await getSettings\(\);\s*rememberPlayerOwnedValues\(settings\);\s*selectedProviderId = settings\.activeProvider;\s*renderAll\(\);/);
  const renderAllBlock = optionsJs.match(/function renderAll\(\) \{([\s\S]*?)\n\}/)?.[1] || "";
  assert.match(renderAllBlock, /setSettingsMode\(settings\.settingsMode\)/);
  assert.match(optionsJs, /SIMPLE_GOOGLE_GUIDE_LINKS/);
  assert.match(optionsJs, /simpleGoogleGuide\.textContent = t\("simpleGoogleIntroGuide"\);/);
});

test("simple settings messages are synchronized in Korean, English, and Japanese", () => {
  assert.equal(message("ko", "advancedSettingsTab"), "고급 설정");
  assert.equal(message("en", "advancedSettingsTab"), "Advanced Settings");
  assert.equal(message("ja", "advancedSettingsTab"), "詳細設定");

  for (const locale of ["ko", "en", "ja"]) {
    for (const key of [
      "settingsModeLabel",
      "simpleSettingsTab",
      "simpleSettingsTitle",
      "simpleSettingsDescription",
      "simpleGoogleApiKey",
      "showApiKey",
      "hideApiKey",
      "simpleGoogleIntroGuide",
      "simpleGoogleTestApiKey",
      "simpleGoogleApiKeyReady",
      "simpleGoogleGetApiKey",
      "simpleGoogleYoutubeGuide",
      "simpleGoogleKeyGuideTitle",
      "simpleGoogleKeyGuideStep1Prefix",
      "simpleGoogleKeyGuideStep1Link",
      "simpleGoogleKeyGuideStep1Suffix",
      "simpleGoogleKeyGuideStep2",
      "simpleGoogleKeyGuideStep3",
      "simpleGoogleKeyGuideStep4",
      "simpleGoogleKeyGuideStep5",
      "simpleGoogleFreeTierNotice",
      "simpleGoogleKeySecurityNotice",
      "simpleGoogleApiKeyRequired",
      "simpleGoogleTesting",
      "simpleGoogleTestSuccess",
      "simpleGoogleTestFailed"
    ]) {
      assert.ok(message(locale, key), `${locale} should define ${key}`);
    }
  }

  assert.equal(
    message("ko", "simpleGoogleKeyGuideStep1Prefix"),
    "Google 계정으로 "
  );
  assert.equal(
    message("ko", "simpleGoogleKeyGuideStep1Link"),
    "Google AI Studio"
  );
  assert.equal(
    message("ko", "simpleGoogleKeyGuideStep1Suffix"),
    "에 로그인하세요."
  );
  assert.equal(
    message("ko", "simpleGoogleKeyGuideStep2"),
    "처음이라면 API Keys 페이지에서 사용할 프로젝트를 생성하세요. 이름은 'Gemini Project'처럼 영어로 입력하세요."
  );
  assert.equal(
    message("ko", "simpleGoogleKeyGuideStep4"),
    "생성한 프로젝트의 결제 등급과 사용 한도를 확인하세요. 무료·유료 API 이용 안내는 아래를 참고하세요."
  );
  assert.equal(
    message("ko", "simpleGoogleIntroGuide"),
    "Google AI로 자막을 번역합니다. 아래 안내대로 API 키를 만든 뒤 입력하면 Gemini 3.1 Flash Lite가 자동으로 설정됩니다. API 키 확인을 눌러 연결을 확인하세요."
  );
  assert.equal(
    message("ko", "simpleGooglePaidApiNotice"),
    "최근 Google AI 무료 API는 사용량이 많은 시간대에 오류가 잦습니다. 안정적인 번역이 필요하면 고급 설정에서 OpenAI gpt-6-luna나 Anthropic claude-haiku-5-5 유료 API를 권장합니다(문장 10,000개당 약 $$0.2~$$0.5, API 키는 각 제공업체에서 발급)."
  );
  assert.equal(
    message("ko", "simpleGoogleFreeTierNotice"),
    "무료 등급에는 사용 한도가 있습니다. 일일 요청 한도는 미국 태평양 시간 자정에 초기화됩니다."
  );
});

test("each settings section has its own reset button on the title row", () => {
  for (const id of [
    "resetGeneralSettings",
    "resetProviderSettings",
    "resetSummarySettings",
    "resetSubtitleStyleSettings"
  ]) {
    assert.match(
      optionsHtml,
      new RegExp(`<button id="${id}" type="button" class="ghost" data-i18n="reset"></button>`)
    );
  }

  const resetIndex = optionsHtml.indexOf('id="resetProviderSettings"');
  const testIndex = optionsHtml.indexOf('id="testProvider"');
  assert.ok(testIndex > resetIndex, "testProvider should be placed after provider section reset");
  assert.match(
    optionsHtml,
    /id="resetProviderSettings"[\s\S]*<\/button>\s*<button id="testProvider" type="button" class="primary" data-i18n="testProvider">/
  );
  assert.doesNotMatch(optionsHtml, /class="test-provider-actions"/);
  const sectionActions = extractBlock(optionsHtml, '<div class="section-actions">');
  const sectionActionsCss = extractCssBlock(optionsCss, ".section-actions");
  assert.doesNotMatch(sectionActions, /id="statusLine"/);
  assert.match(sectionActionsCss, /display: flex;/);
  assert.doesNotMatch(sectionActionsCss, /status/);
  assert.match(optionsCss, /#testProvider\s*\{[\s\S]*margin-left: 16px;/);
});

test("section reset handlers reset only their own settings group", () => {
  assert.match(optionsJs, /function captureCurrentFormState\(\)/);
  assert.match(optionsJs, /async function resetGeneralSettingsSection\(\)/);
  assert.match(optionsJs, /activeProvider: DEFAULT_SETTINGS\.activeProvider/);
  assert.match(optionsJs, /customSystemPrompt: buildDefaultCustomStyleSystemPrompt\(getBrowserTargetLanguage\(\)\)/);
  assert.match(optionsJs, /maxChunkDurationSeconds: DEFAULT_SETTINGS\.maxChunkDurationSeconds/);
  assert.match(optionsJs, /async function resetProviderSettingsSection\(\)/);
  assert.match(optionsJs, /settings\.providers = clone\(DEFAULT_SETTINGS\.providers\);/);
  assert.match(optionsJs, /settings\.providerTestStatus = clone\(DEFAULT_SETTINGS\.providerTestStatus\);/);
  assert.match(optionsJs, /async function resetSubtitleStyleSettingsSection\(\)/);
  assert.match(optionsJs, /getSettings, normalizeSettings, resetSettings, saveSettings/);
  assert.match(optionsJs, /settings\.subtitleStyle = clone\(normalizeSettings\(\)\.subtitleStyle\);/);
  assert.match(optionsJs, /subtitleStylePreview\.textContent = getDefaultPreviewText\(\);/);
});

test("cache controls are part of general settings instead of provider actions", () => {
  const generalStart = optionsHtml.lastIndexOf('<section class="settings-section">', optionsHtml.indexOf('<h2 data-i18n="generalSettings">'));
  const providerStart = optionsHtml.indexOf('<h2 data-i18n="providerSettings">');
  const generalHtml = optionsHtml.slice(generalStart, optionsHtml.indexOf('</section>', generalStart));
  assert.ok(providerStart < generalStart);
  const sectionActions = extractBlock(optionsHtml, '<div class="section-actions">');

  // The cache option takes the right half of the word progress row.
  assert.match(generalHtml, /class="wide split-option-row">\s*<label class="checkbox-field">\s*<input id="wordProgressHighlight"[\s\S]*?<div class="cache-action-row">[\s\S]*id="cacheTranslations"[\s\S]*id="clearCache"/);
  assert.match(optionsCss, /\.split-option-row\s*\{[\s\S]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
  assert.doesNotMatch(sectionActions, /id="clearCache"/);
  assert.match(optionsCss, /\.cache-action-row\s*\{[\s\S]*display: flex;/);
});

test("chunk duration uses a two-to-fifteen minute slider with one-minute steps", () => {
  assert.match(optionsHtml, /id="maxChunkDurationMinutes" type="range" min="2" max="15" step="1" value="7"/);
  assert.match(optionsHtml, /id="maxChunkDurationValue" for="maxChunkDurationMinutes">7<\/output>/);
  assert.equal(message("ko", "durationMinutes"), "$minutes$분");
  assert.match(optionsJs, /function getChunkDurationMinutes/);
  assert.match(optionsJs, /maxChunkDurationMinutesInput\.addEventListener\("input", \(\) => \{\s*updateChunkDurationValue\(\);\s*scheduleAutomaticSave\(\);/);
  assert.match(optionsJs, /maxChunkDurationMinutesInput\.addEventListener\("change", \(\) => \{\s*scheduleAutomaticSave\(\{ immediate: true \}\);/);
});

test("provider test result is shown in a separate container below provider settings actions", () => {
  const headerStart = optionsHtml.indexOf("<header");
  const headerEnd = optionsHtml.indexOf("</header>", headerStart);
  const headerHtml = optionsHtml.slice(headerStart, headerEnd);
  assert.doesNotMatch(headerHtml, /id="statusLine"/);

  assert.match(
    optionsHtml,
    /<div class="section-actions">[\s\S]*id="testProvider"[\s\S]*<\/div>\s*<div class="provider-status-row">\s*<p id="statusLine" class="status-line" role="status"><\/p>\s*<\/div>/
  );
  assert.match(optionsCss, /\.provider-status-row\s*\{[\s\S]*justify-content: flex-end;/);
  assert.doesNotMatch(optionsCss, /\.status-line\s*\{[\s\S]*grid-area: status;/);
});

test("provider tab turns light green after a successful provider test", () => {
  assert.doesNotMatch(optionsCss, /button\.primary\.connection-success/);
  assert.match(optionsCss, /\.provider-tabs button\.connection-success/);
  assert.match(optionsJs, /persistProviderTestStatus\(providerId, "success", \{ activate: true \}\)/);
  assert.match(optionsJs, /getProviderTestStatus\(provider\.id\)/);
  assert.match(optionsJs, /providerTestStatus/);
  assert.match(optionsJs, /classList\.toggle\("connection-success"/);
  assert.doesNotMatch(optionsJs, /testProviderButton\.classList\.toggle\("connection-success"/);
});

test("Google Translate tab is always light green because it needs no test", () => {
  assert.match(optionsJs, /classList\.toggle\("connection-success", isActiveProviderAvailable\(provider\)\)/);
  assert.match(optionsJs, /function isActiveProviderAvailable\(provider\) \{\s*return provider\.apiStyle === "google-translate"/);
});

test("Base URL is read-only except for the local LLM server", () => {
  assert.match(optionsJs, /if \(key === "baseUrl" && !isCustomLlmProviderId\(provider\.id\)\) \{[^}]*input\.readOnly = true;/);
  assert.match(optionsCss, /input\.readonly \{/);
});

test("DeepL plan select switches the read-only Base URL between Free and Pro endpoints", () => {
  assert.match(optionsJs, /if \(provider\.apiStyle === "deepl"\) \{\s*provider\.baseUrl = getDeepLEndpoint\(provider\.plan\);/);
  assert.match(optionsJs, /if \(provider\.apiStyle === "deepl"\) input\.value = getDeepLEndpoint\(provider\.plan\);/);
});

test("a successful connection test activates the tested provider", () => {
  assert.match(optionsJs, /if \(activate && state === "success"\) \{\s*settings\.activeProvider = providerId;\s*\}/);
  assert.match(optionsJs, /persistProviderTestStatus\(providerId, "success", \{ activate: true \}\)/);
});

test("active provider select only shows providers that pass connection tests", () => {
  assert.match(
    optionsJs,
    /import \{ getOrderedProviders, PROVIDER_TAB_SEPARATOR_AFTER_ID \} from "\.\.\/shared\/provider-order\.js";/
  );
  assert.match(optionsJs, /function isActiveProviderAvailable\(provider\)/);
  assert.match(optionsJs, /provider\.apiStyle === "google-translate" \|\| getProviderTestStatus\(provider\.id\) === "success"/);
  assert.match(optionsJs, /const activeProviders = getOrderedProviders\(settings\.providers\)\.filter\(isActiveProviderAvailable\);/);
  assert.match(optionsJs, /activeProviderSelect\.disabled = activeProviders\.length === 0;/);
  assert.match(optionsJs, /providerTestRequired/);
  assert.match(optionsJs, /for \(const provider of getOrderedProviders\(settings\.providers\)\)/);
  assert.match(optionsJs, /function renderProviderTabSeparator\(\)/);
  assert.match(optionsJs, /separator\.className = "provider-tab-separator";/);
  assert.match(optionsJs, /provider\.id === PROVIDER_TAB_SEPARATOR_AFTER_ID/);
  assert.match(optionsCss, /\.provider-tabs\s*\{[\s\S]*flex-wrap: nowrap;/);
  assert.match(optionsCss, /\.provider-tab-separator\s*\{[\s\S]*margin: 4px 8px 0;/);
});

test("active provider guide uses the full row above translation style", () => {
  assert.match(
    optionsHtml,
    /<p class="wide active-provider-guide" data-i18n="activeProviderGuide"><\/p>\s*<div class="wide translation-style-row">\s*<label>\s*<span data-i18n="translationStyle">/
  );
  assert.match(message("ko", "activeProviderGuide"), /Google Translate는 항상 사용할 수 있으며/);
  assert.match(optionsCss, /\.active-provider-guide\s*\{[\s\S]*color: var\(--muted\);/);
});

test("settings no longer show a temporary translation section", () => {
  assert.doesNotMatch(optionsHtml, /fallbackTitle|fallbackProvider|resetFallbackSettings/);
  assert.doesNotMatch(optionsJs, /fallbackProviderSelect|resetFallbackSettingsSection/);
  assert.equal(message("ko", "fallbackTitle"), undefined);
});

test("summary section names the LLM requirement and the provider section is about subtitle translation", () => {
  assert.match(message("ko", "summarySettingsDescription"), /LLM 공급자를 선택한 경우에만 사용할 수 있습니다/);
  assert.match(message("en", "summarySettingsDescription"), /only when an LLM provider is selected/);
  assert.match(message("ja", "summarySettingsDescription"), /LLM プロバイダーを選択した場合にのみ/);
  assert.equal(message("ko", "providerSettings"), "자막 번역 공급자 설정");
  assert.equal(message("en", "providerSettings"), "Subtitle Translation Provider Settings");
});

test("settings are saved automatically with delayed text input and immediate selections", () => {
  assert.match(optionsJs, /const AUTO_SAVE_DELAY_MS = 800;/);
  assert.match(optionsJs, /function scheduleAutomaticSave\(\{ immediate = false \} = \{\}\)/);
  assert.match(optionsJs, /function flushAutomaticSave\(\)/);
  assert.match(
    optionsJs,
    /activeProviderSelect\.addEventListener\("change", \(\) => \{\s*scheduleAutomaticSave\(\{ immediate: true \}\);/
  );
  assert.match(optionsJs, /systemPromptTextarea\.addEventListener\("input", \(event\) => \{\s*if \(!event\.isComposing\) scheduleAutomaticSave\(\);/);
  assert.match(optionsJs, /systemPromptTextarea\.addEventListener\("blur", \(\) => \{\s*flushAutomaticSave\(\);/);
  assert.doesNotMatch(optionsJs, /function persistActiveProviderChange/);
});

test("system prompt editor is a full-width general setting and custom-only editable", () => {
  assert.match(optionsHtml, /<label class="wide system-prompt-field">\s*<textarea id="systemPrompt"[\s\S]*readonly/);
  // The prompt sits right under the style row: the select on the left half, the Custom 1/2 label box on the right.
  assert.match(optionsHtml, /<div class="wide translation-style-row">\s*<label>\s*<span data-i18n="translationStyle"><\/span>\s*<select id="translationStyle"><\/select>\s*<\/label>\s*<label>[\s\S]*?<input id="customStyleLabel"[^>]* disabled[^>]*>\s*<\/label>\s*<\/div>\s*<label class="wide system-prompt-field">/);
  assert.match(optionsCss, /\.translation-style-row\s*\{[\s\S]*?grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
  assert.match(optionsJs, /customStyleLabelInput\.disabled = !isCustom/);
  assert.match(optionsJs, /settings\[customStyleConfig\.labelSettingKey\] = normalizeCustomStyleLabel\(customStyleLabelInput\.value\)/);
  assert.doesNotMatch(optionsHtml, /data-i18n="systemPrompt"/);
  assert.match(optionsCss, /\.form-grid \.wide\s*\{[\s\S]*grid-column: 1 \/ -1;/);
  assert.equal(message("ko", "styleCustom"), "Custom 1 - 사용자 번역 스타일 1");
  assert.equal(message("ko", "styleCustom2"), "Custom 2 - 사용자 번역 스타일 2");
  assert.match(optionsJs, /systemPromptTextarea\.readOnly = !isCustom/);
  assert.match(optionsJs, /systemPromptTextarea\.value = buildStyleSystemPrompt\(selectedStyle\)/);
  assert.match(optionsJs, /settings\[customStyleConfig\.settingKey\] = extractStyleSystemPrompt\(systemPromptTextarea\.value\)/);
  assert.doesNotMatch(optionsJs, /buildSystemPromptFromSettings/);
});

test("Custom LLM check is rendered only in its provider settings", () => {
  assert.doesNotMatch(optionsHtml, /<h2 data-i18n="localExample">/);
  assert.doesNotMatch(optionsHtml, /Local LLM 예시/);
  assert.equal(message("ko", "localCheckTitle"), "Custom LLM 확인 방법");
  assert.match(optionsJs, /if \(isCustomLlmProviderId\(provider\.id\)\) \{[\s\S]*renderLocalLlmCheck\(provider\)/);
  assert.match(optionsJs, /buildLocalChatCompletionsUrl\(draft\.baseUrl\)/);
  assert.match(optionsJs, /draft\.model/);
  assert.match(optionsJs, /draft\.apiKey/);
  assert.match(optionsJs, /updateLocalLlmCheck\(\)/);
  assert.match(optionsCss, /\.local-llm-check h3\s*\{/);
  assert.match(optionsJs, /local: \[[\s\S]*\["model", "fieldModel", "google\/gemma-4-e4b", "model-select"\]/);
});

test("API key fields render masked saved values and preserve untouched secrets", () => {
  assert.match(optionsJs, /import \{ maskSecretValue, resolveSecretFieldValue \} from "\.\.\/shared\/secret-fields\.js";/);
  assert.match(optionsJs, /input\.type = isApiKey \? "password" : type;/);
  assert.match(optionsJs, /input\.value = isApiKey \? maskSecretValue\(provider\[key\]\) : \(provider\[key\] \?\? ""\);/);
  assert.match(optionsJs, /if \(key === "apiKey"\) \{\s*provider\[key\] = resolveSecretFieldValue\(value, provider\[key\]\);/);
  assert.doesNotMatch(optionsJs, /input\.value = provider\[key\] \?\? "";/);
});

test("API key fields provide an accessible reveal control and a code-friendly font", () => {
  assert.match(optionsJs, /function bindSecretVisibilityButton\(input, button\)/);
  assert.match(optionsJs, /input\.type = revealed \? "text" : "password";/);
  assert.match(optionsJs, /button\.setAttribute\("aria-pressed", String\(revealed\)\);/);
  assert.match(optionsJs, /t\(revealed \? "hideApiKey" : "showApiKey"\)/);
  assert.match(optionsJs, /button\.replaceChildren\(createSecretVisibilityIcon\(revealed\)\);/);
  assert.match(optionsJs, /setSecretVisibility\(simpleGoogleApiKeyInput, simpleGoogleApiKeyVisibilityButton, false\);/);
  assert.match(optionsCss, /\.api-key-input\s*\{[\s\S]*font-family: ui-monospace,[\s\S]*font-variant-ligatures: none;/);
  assert.match(optionsCss, /\.secret-field\s*\{[\s\S]*display: grid;[\s\S]*gap: 7px;/);
  assert.match(optionsCss, /\.secret-visibility-button\s*\{[\s\S]*position: absolute;/);
  assert.equal(message("ko", "showApiKey"), "API 키 표시");
  assert.equal(message("ko", "hideApiKey"), "API 키 숨기기");
  assert.equal(message("en", "showApiKey"), "Show API key");
  assert.equal(message("ja", "hideApiKey"), "API キーを非表示");
});

test("Custom LLM curl preview never includes the entered API key", () => {
  assert.match(optionsJs, /Authorization: Bearer \\\$\{API_KEY\}/);
  assert.doesNotMatch(optionsJs, /Authorization: Bearer \$\{apiKey\}/);
});

test("provider API key row is placed before model and keeps fetch models button", () => {
  for (const providerId of ["openai", "anthropic", "google", "openrouter", "nvidiaNim"]) {
    const block = optionsJs.match(new RegExp(`${providerId}: \\[([\\s\\S]*?)\\n  \\]`))?.[1] || "";
    assert.ok(block.indexOf('["apiKey", "fieldApiKey"') < block.indexOf('["model", "fieldModel"'), `${providerId} should render API Key before Model`);
  }

  assert.match(optionsJs, /if \(isApiKey && canFetchModelsForProvider\(provider\)\) \{/);
  assert.match(optionsJs, /row\.className = "api-key-row";/);
  assert.match(optionsJs, /row\.append\(createSecretInputControl\(input\), button\);/);
  assert.doesNotMatch(optionsJs, /row\.append\(select, button\);/);
  assert.match(optionsCss, /\.api-key-row\s*\{[\s\S]*grid-template-columns: minmax\(0, 1fr\) auto;/);
});

test("OpenRouter renders a checked Nitro setting next to its model", () => {
  assert.match(optionsJs, /function renderOpenRouterNitroField\(provider\)/);
  assert.match(optionsJs, /input\.name = "nitro";/);
  assert.match(optionsJs, /input\.checked = provider\.nitro !== false;/);
  assert.equal(message("ko", "openRouterNitro"), "Nitro 사용 (고속 제공업체 우선)");
  assert.match(optionsJs, /provider\.id === "openrouter" && field\[0\] === "model"/);
});

test("fetching models selects the recommended lightweight model and automatically tests it", () => {
  assert.match(optionsJs, /import \{ selectRecommendedModel \} from "\.\.\/shared\/model-recommendations\.js";/);
  assert.match(optionsJs, /const recommendedModel = selectRecommendedModel\(provider\.id, provider\.models\);/);
  assert.match(optionsJs, /provider\.model = provider\.id === "openrouter"/);
  assert.match(optionsJs, /withOpenRouterNitro\(recommendedModel\.id, provider\.nitro !== false\)/);
  assert.match(optionsJs, /settings = await saveOptionsSettings\(settings\);/);
  assert.match(optionsJs, /setStatus\(formatMessage\("recommendedModelTesting"/);
  assert.match(optionsJs, /type: "llm\.testActiveProvider",\s*providerId: provider\.id/);
  assert.match(optionsJs, /updateProviderTestStatus\(provider\.id, testResponse\?\.ok \? "success" : "idle"\);/);
  assert.match(message("ko", "modelsLoadedAndTested"), /\$provider\$: \$model\$ 선택 및 연결 테스트 성공/);
  assert.match(message("en", "modelsLoadedAndTested"), /\$provider\$: Selected \$model\$ and passed the connection test/);
  assert.match(message("ja", "modelsLoadedAndTested"), /\$provider\$: \$model\$ を選択し、接続テストに成功しました/);
  assert.match(optionsJs, /if \(isCustomLlmProviderId\(provider\.id\)\) \{[\s\S]*localModelSelected[\s\S]*return;/);
  assert.match(message("ko", "localModelSelected"), /\$provider\$: \$model\$ 선택 완료 \(모델 \$count\$개, 연결 테스트는 실행하지 않음\)/);
});

test("subtitle background controls include opacity and temporary fallback color", () => {
  assert.doesNotMatch(optionsHtml, /배경 투명도/);
  assert.match(optionsHtml, /data-i18n="backgroundOpacity"><\/span>/);
  // The opacity slider shows its value as a percentage, like the chunk duration slider.
  assert.match(optionsHtml, /<div class="range-control">\s*<input id="subtitleBackgroundOpacity" type="range"[^>]*aria-describedby="subtitleBackgroundOpacityValue">\s*<output id="subtitleBackgroundOpacityValue" for="subtitleBackgroundOpacity">80%<\/output>/);
  assert.ok(optionsJs.includes("subtitleBackgroundOpacityValue.textContent = `${Math.round(backgroundOpacity * 100)}%`"));
  assert.match(optionsHtml, /data-i18n="pendingBackgroundColor"><\/span>/);
  assert.match(optionsHtml, /id="subtitlePendingBackgroundColor" type="color"/);
  assert.equal(message("ko", "pendingBackgroundColor"), "임시·대체 번역 배경색");
  assert.match(optionsJs, /pendingBackgroundColor: document\.getElementById\("subtitlePendingBackgroundColor"\)/);
});

test("subtitle style preview gradient runs from dark navy to a near-white bright color", () => {
  const block = extractCssBlock(optionsCss, ".subtitle-preview-frame");

  assert.match(block, /#05004d\s+0%/);
  assert.match(block, /rgba\(255,\s*255,\s*255,\s*0\)\s+100%/);
  assert.match(block, /#f8fafc\s+100%/);
});

test("encrypted settings backup and restore controls are the final settings section", () => {
  const backupSectionIndex = optionsHtml.indexOf('<section class="settings-section backup-restore-section"');
  const lastSectionIndex = optionsHtml.lastIndexOf('<section class="settings-section');
  const backupSectionEnd = optionsHtml.indexOf("</section>", backupSectionIndex);
  const backupSection = optionsHtml.slice(backupSectionIndex, backupSectionEnd);

  assert.equal(backupSectionIndex, lastSectionIndex);
  assert.match(optionsHtml, /data-i18n="backupRestoreTitle"><\/h2>/);
  assert.match(optionsHtml, /data-i18n="backupSeedLabel"><\/span>/);
  assert.doesNotMatch(optionsHtml, />[^<]*Seed[^<]*</);
  assert.doesNotMatch(backupSection, /id="backupSeed"/);
  assert.match(optionsHtml, /id="backupSeed" type="password" minlength="8"/);
  assert.match(optionsHtml, /id="backupSeedConfirmationField" hidden/);
  assert.match(optionsHtml, /id="backupSeedConfirmation" type="password" minlength="8"/);
  assert.match(optionsHtml, /data-i18n-placeholder="backupSeedPlaceholder"/);
  assert.match(optionsHtml, /id="backupSettings"[^>]*><\/button>/);
  assert.match(optionsHtml, /id="restoreSettings"[^>]*><\/button>/);
  assert.match(optionsHtml, /id="restoreSettingsFile"[^>]*type="file" accept="\.astbackup"/);
  assert.doesNotMatch(optionsHtml, /accept="[^"]*(?:\.json|application\/json)/);
  assert.match(optionsHtml, /id="backupStatusLine"[^>]*role="status"/);
  assert.match(optionsHtml, /<dialog id="backupPasswordDialog" class="backup-password-dialog"[^>]*aria-labelledby="backupPasswordDialogTitle"/);
  assert.match(optionsHtml, /<form id="backupPasswordForm" class="backup-password-form">/);
  assert.match(optionsHtml, /id="cancelBackupPassword"[^>]*data-i18n="cancel"/);
  assert.match(optionsHtml, /id="confirmBackupPassword"[^>]*data-i18n="confirm"/);
});

test("supported site toggles are shown in one row below the settings header, not in the popup", () => {
  const popupHtml = readFileSync(new URL("../extension/popup/popup.html", import.meta.url), "utf8");
  const popupJs = readFileSync(new URL("../extension/popup/popup.js", import.meta.url), "utf8");
  const headerEnd = optionsHtml.indexOf("</header>");
  const supportedSitesIndex = optionsHtml.indexOf('class="settings-section supported-sites-section"');
  const generalSettingsIndex = optionsHtml.indexOf('<section class="settings-section">', supportedSitesIndex);

  assert.ok(supportedSitesIndex > headerEnd);
  assert.ok(generalSettingsIndex > supportedSitesIndex);
  assert.match(optionsHtml, /<h2 data-i18n="supportedSites"><\/h2>/);
  assert.match(optionsHtml, /id="toggleUdemy" type="checkbox"/);
  assert.match(optionsHtml, /id="toggleYoutube" type="checkbox"/);
  assert.match(optionsHtml, /id="toggleNvidia" type="checkbox"/);
  assert.match(optionsHtml, /id="toggleVimeo" type="checkbox"/);
  assert.match(optionsHtml, /id="toggleCoursera" type="checkbox"/);
  assert.match(optionsHtml, /id="toggleLinkedin" type="checkbox"/);
  assert.match(optionsHtml, /id="toggleOreilly" type="checkbox"/);
  assert.doesNotMatch(optionsHtml, /id="toggleNvidiaOnDemand"/);
  assert.match(optionsJs, /nvidia: \["nvidia", "nvidiaOnDemand"\]/);
  assert.match(optionsHtml, /id="toggleDeeplearningai" type="checkbox"/);
  assert.match(optionsCss, /\.supported-sites-toggles\s*\{[\s\S]*display: flex/);
  assert.match(optionsJs, /Object\.entries\(platformToggleInputs\)\.forEach\(\(\[platform, input\]\) => \{/);
  assert.match(optionsJs, /getTogglePlatforms\(platform\)\.map\(\(key\) => \[key, input\.checked\]\)[\s\S]*scheduleAutomaticSave\(\{ immediate: true \}\)/);
  assert.match(optionsJs, /getTogglePlatforms\(platform\)\.every\(\(key\) => settings\.platforms\?\.\[key\] !== false\)/);
  assert.doesNotMatch(popupHtml, /toggle(?:Udemy|Youtube|Nvidia|Vimeo|Coursera|Linkedin)/);
  assert.doesNotMatch(popupJs, /savePlatformToggle/);
  assert.equal(message("ko", "supportedSites"), "지원 사이트");
});

test("settings backup UI requests a popup password and encrypts backup files", () => {
  assert.match(optionsJs, /import \{ createEncryptedSettingsBackup, decryptSettingsBackup, settingsBackupInternals, validateBackupSeed \}/);
  assert.match(optionsJs, /function getValidatedBackupSeed\(\)/);
  assert.match(optionsJs, /function requestBackupPassword\(mode\)/);
  assert.match(optionsJs, /backupSeedConfirmationField\.hidden = !requiresConfirmation/);
  assert.match(optionsJs, /backupSeedConfirmationInput\.disabled = !requiresConfirmation/);
  assert.match(optionsJs, /backupPasswordMode === "backup" && backupSeedConfirmationInput\.value !== seed/);
  assert.match(optionsJs, /backupPasswordDialog\.showModal\(\)/);
  assert.match(optionsJs, /const seed = await requestBackupPassword\("backup"\)/);
  assert.match(optionsJs, /const seed = await requestBackupPassword\("restore"\)/);
  assert.match(optionsJs, /backupPasswordForm\.addEventListener\("submit"/);
  assert.match(optionsJs, /cancelBackupPasswordButton\.addEventListener\("click"/);
  assert.match(optionsJs, /const validation = validateBackupSeed\(seed\);/);
  assert.match(optionsJs, /await flushAutomaticSave\(\);\s*const backup = await createEncryptedSettingsBackup/);
  assert.match(optionsJs, /createEncryptedSettingsBackup\(settings, seed\)/);
  assert.match(optionsJs, /application\/x-astbackup/);
  assert.match(optionsJs, /function getLocalBackupDate\(date = new Date\(\)\)/);
  assert.match(optionsJs, /date\.getFullYear\(\)/);
  assert.match(optionsJs, /date\.getMonth\(\) \+ 1/);
  assert.match(optionsJs, /date\.getDate\(\)/);
  assert.doesNotMatch(optionsJs, /new Date\(\)\.toISOString\(\)\.slice\(0, 10\)/);
  assert.match(optionsJs, /ai-subtitle-translator-settings-\$\{date\}\.astbackup/);
  assert.match(optionsJs, /if \(!\/\\\.astbackup\$\/i\.test\(file\.name\)\)/);
  assert.match(optionsJs, /globalThis\.showOpenFilePicker\(\{/);
  assert.match(optionsJs, /id: "ast-settings-restore"/);
  assert.match(optionsJs, /startIn: "downloads"/);
  assert.match(optionsJs, /excludeAcceptAllOption: true/);
  assert.match(optionsJs, /"application\/x-astbackup": \["\.astbackup"\]/);
  assert.match(optionsJs, /if \(error\?\.name === "AbortError"\) return/);
  assert.match(optionsJs, /typeof globalThis\.showOpenFilePicker !== "function"[\s\S]*restoreSettingsFileInput\.click\(\)/);
  assert.match(optionsJs, /decryptSettingsBackup\(await file\.text\(\), seed\)/);
  assert.match(optionsJs, /settings = await saveSettings\(restoredSettings\);/);
  assert.match(optionsJs, /backupSettingsButton\.addEventListener\("click", backupCurrentSettings\)/);
  assert.match(optionsJs, /restoreSettingsFileInput\.addEventListener\("change"/);
  assert.equal(message("en", "backupRestoreTitle"), "Back Up / Restore Current Settings");
  assert.equal(message("ja", "backupRestoreTitle"), "現在の設定をバックアップ／復元");
  assert.equal(message("ko", "backupSeedLabel"), "백업 비밀번호");
  assert.equal(message("ko", "backupSeedConfirmLabel"), "백업 비밀번호 확인");
  assert.equal(message("en", "backupSeedLabel"), "Backup password");
  assert.equal(message("ja", "backupSeedLabel"), "バックアップパスワード");
  assert.match(optionsCss, /\.backup-restore-grid\s*\{[\s\S]*grid-template-columns:/);
  assert.match(optionsCss, /\.backup-status-line\.error\s*\{[\s\S]*var\(--danger\)/);
  assert.match(optionsCss, /\.backup-password-dialog\s*\{[\s\S]*box-shadow:/);
  assert.match(optionsCss, /\.backup-password-dialog::backdrop\s*\{/);
  assert.match(optionsCss, /#backupSeedConfirmationField\[hidden\]\s*\{[\s\S]*display: none !important/);
});

test("settings restore can validate every configured API key and update provider status", () => {
  assert.match(message("ko", "restoreTestKeysConfirm"), /복원된 설정의 API 키로 지금 연결을 확인할까요/);
  assert.match(message("en", "restoreTestKeysConfirm"), /Test the API keys in the restored settings/);
  assert.match(message("ja", "restoreTestKeysConfirm"), /復元した設定の API キー接続を今すぐ確認しますか/);
  assert.match(optionsJs, /import \{ getConfiguredKeyProviders, validateConfiguredProviderKeys \} from "\.\.\/shared\/provider-key-validation\.js";/);
  assert.match(optionsJs, /getConfiguredKeyProviders\(settings\)/);
  assert.match(optionsJs, /async function testRestoredProviderKeys\(\)/);
  assert.match(optionsJs, /validateConfiguredProviderKeys\(settings/);
  assert.match(optionsJs, /type: "llm\.testActiveProvider",\s*providerId/);
  assert.match(optionsJs, /settings\.providerTestStatus = result\.providerTestStatus/);
  assert.match(optionsJs, /settings = await saveOptionsSettings\(settings\);/);
  assert.match(optionsJs, /result\.results\.map\(\(providerResult\)/);
  assert.match(optionsJs, /providerResult\.ok \? "restoreKeyTestSuccessItem" : "restoreKeyTestFailureItem"/);
  assert.match(optionsJs, /\[summary, \.\.\.details\]\.join\("\\n"\)/);
  assert.equal(message("ko", "restoreKeyTestSuccessItem"), "✓ $provider$: 성공");
  assert.equal(message("ko", "restoreKeyTestFailureItem"), "✕ $provider$: 실패 - $error$");
  assert.match(optionsCss, /\.backup-status-line\s*\{[\s\S]*white-space: pre-wrap;/);
  assert.match(optionsJs, /if \(globalThis\.confirm\(t\("restoreTestKeysConfirm"\)\)\) \{\s*await testRestoredProviderKeys\(\);/);
});

test("options page exposes the YouTube-provided subtitle preference", () => {
  assert.match(optionsHtml, /<input id="preferYoutubeProvidedTranslation" type="checkbox"/);
  assert.match(optionsJs, /settings.preferYoutubeProvidedTranslation = preferYoutubeProvidedTranslationInput.checked;/);
  assert.match(optionsJs, /preferYoutubeProvidedTranslationInput.checked = settings.preferYoutubeProvidedTranslation !== false;/);
});

test("options page exposes phrase segmentation, its YouTube exception, and word progress highlighting", () => {
  for (const id of ["phraseSegmentation", "phraseSegmentationSkipYoutubeManual", "wordProgressHighlight"]) {
    assert.match(optionsHtml, new RegExp(`<input id="${id}" type="checkbox"`));
    assert.match(optionsJs, new RegExp(`settings\.${id} = ${id}Input\.checked;`));
  }
  assert.match(optionsHtml, /class="wide checkbox-field nested-checkbox-field">\s*<input id="phraseSegmentationSkipYoutubeManual"/);
  assert.match(optionsJs, /phraseSegmentationSkipYoutubeManualInput\.disabled = !phraseSegmentationInput\.checked;/);
});

test("subtitle style has a source font group above a translation font group, each with size, font and color", () => {
  const sourceGroup = optionsHtml.indexOf('<legend data-i18n="sourceFontGroup"></legend>');
  const translationGroup = optionsHtml.indexOf('<legend data-i18n="translationFontGroup"></legend>');
  assert.ok(sourceGroup > 0 && translationGroup > sourceGroup);
  const sourceHtml = optionsHtml.slice(sourceGroup, translationGroup);
  const translationHtml = optionsHtml.slice(translationGroup, optionsHtml.indexOf("</fieldset>", translationGroup));
  for (const id of ["subtitleSourceFontSize", "subtitleSourceFontFamily", "subtitleSourceTextColor", "subtitleSourceCustomWebFontCss", "subtitleSourceLocalFont", "sourceLoadLocalFonts"]) {
    assert.match(sourceHtml, new RegExp(`id="${id}"`));
  }
  for (const id of ["subtitleFontSize", "subtitleFontFamily", "subtitleTextColor", "subtitleCustomWebFontCss", "subtitleLocalFont", "translationLoadLocalFonts"]) {
    assert.match(translationHtml, new RegExp(`id="${id}"`));
  }
  assert.ok(optionsJs.includes("sourceFontSize: Number(subtitleStyleInputs.sourceFontSize.value || 24),"));
  assert.ok(optionsJs.includes("sourceTextColor: subtitleStyleInputs.sourceTextColor.value,"));
  assert.ok(optionsJs.includes('keys: { fontPreset: "sourceFontPreset", fontFamily: "sourceFontFamily", webFontCss: "sourceWebFontCss", customWebFontCss: "sourceCustomWebFontCss", localFontName: "sourceLocalFontName" }'));
});

test("a font installed on this PC can be chosen when Chrome can list local fonts", () => {
  // The list loads on a click (Chrome asks for permission then), and the option only appears where
  // the API exists or a local font was saved before.
  assert.ok(optionsJs.includes('const canListLocalFonts = typeof globalThis.queryLocalFonts === "function";'));
  assert.ok(optionsJs.includes("const fonts = await globalThis.queryLocalFonts();"));
  assert.ok(optionsJs.includes('slot.localButton.addEventListener("click", () => loadLocalFonts(slot));'));
  assert.ok(optionsJs.includes("const showLocal = canListLocalFonts || Object.values(fontSlots).some("));
  // The chosen font comes first, with Arial behind it for PCs that do not have it.
  assert.ok(optionsJs.includes('return name ? `"${name.replace(/["\\\\]/g, "\\\\$&")}", Arial, sans-serif` : "Arial, sans-serif";'));
  for (const locale of ["ko", "en", "ja"]) {
    for (const key of ["localFontOption", "localFont", "loadLocalFonts", "localFontPlaceholder", "localFontGuide", "localFontsLoaded", "localFontsUnavailable"]) {
      assert.ok(message(locale, key), `${locale}:${key}`);
    }
  }
});

test("subtitle preview draws one background box around both lines, like the player", () => {
  assert.ok(optionsJs.includes("subtitleStylePreview.parentElement.style.background = "));
  assert.doesNotMatch(optionsJs, /subtitleStylePreview\.style\.background = /);
  assert.match(optionsCss, /\.subtitle-preview-stack \.subtitle-style-preview \{[^}]*padding: 0;/);
});

test("the line order checkbox sits under the subtitle preview, with the display choice at its right", () => {
  assert.match(optionsHtml, /<\/div>\s*<\/div>\s*<div class="subtitle-order-row">\s*<label class="checkbox-field subtitle-order-field">\s*<input id="subtitleTranslationOnTop" type="checkbox">[\s\S]*?<\/label>\s*<div id="subtitleDisplayMode" class="subtitle-display-modes" role="radiogroup" data-i18n-aria-label="subtitleDisplayMode"><\/div>\s*<\/div>/);
  assert.ok(optionsJs.includes('{ id: "dual", messageKey: "contentDualSubtitles" }'));
  assert.ok(optionsJs.includes('<input type="radio" name="subtitleDisplayMode" value="${mode.id}">'));
  assert.ok(optionsJs.includes("settings.subtitleDisplayMode = normalizeSubtitleDisplayMode(checkedDisplayMode.value);"));
  // Line order only matters while both lines are shown.
  assert.ok(optionsJs.includes('subtitleStyleInputs.translationOnTop.disabled = displayMode !== "dual";'));
  assert.ok(optionsJs.includes("translationOnTop: subtitleStyleInputs.translationOnTop.checked"));
  assert.equal(JSON.parse(readFileSync("extension/_locales/ko/messages.json", "utf8")).translationOnTop.message, "번역 자막을 원문 자막 상단에 표시");
  assert.ok(optionsJs.includes('subtitleSourcePreview.style.order = style.translationOnTop ? "1" : "";'));
});

test("each font group has a weight slider that moves from 100 to 900 in steps of 100", () => {
  for (const [id, weight] of [["subtitleSourceFontWeight", 400], ["subtitleFontWeight", 700]]) {
    assert.match(optionsHtml, new RegExp(`<input id="${id}" type="range" min="100" max="900" step="100" aria-describedby="${id}Value">\\s*<output id="${id}Value" for="${id}">${weight}</output>`));
  }
  // No stops per font: every weight can be picked and judged by eye in the preview.
  assert.ok(optionsJs.includes("function updateFontWeightLabels()"));
  assert.doesNotMatch(optionsJs, /snapFontWeight|getSlotFontWeights/);
  assert.ok(optionsJs.includes("fontWeight: Number(subtitleStyleInputs.fontWeight.value) || 700,"));
  assert.ok(optionsJs.includes("sourceFontWeight: Number(subtitleStyleInputs.sourceFontWeight.value) || 400,"));
  for (const locale of ["ko", "en", "ja"]) assert.ok(message(locale, "fontWeight"), locale);
});

test("both preview lines are editable as plain text, so pasted formatting cannot override the style", () => {
  for (const id of ["subtitleSourcePreview", "subtitleStylePreview"]) {
    assert.match(optionsHtml, new RegExp(`id="${id}"[^>]*contenteditable="plaintext-only"[^>]*role="textbox"`));
  }
  // The sample text is set on load and on a style reset only, so edits survive style changes.
  const preview = optionsJs.slice(optionsJs.indexOf("function applySubtitlePreview()"), optionsJs.indexOf("function readProviderForm()"));
  assert.doesNotMatch(preview, /subtitleSourcePreview\.textContent =/);
  assert.equal(optionsJs.split('subtitleSourcePreview.textContent = t("sourcePreviewText");').length - 1, 2);
});

test("clearing the translation cache asks for confirmation first and can be cancelled", () => {
  const handler = optionsJs.slice(optionsJs.indexOf('document.getElementById("clearCache").addEventListener'));
  assert.ok(handler.indexOf('if (!globalThis.confirm(t("clearCacheConfirm"))) return;') < handler.indexOf('type: "translation.clearCache"'));
  assert.ok(handler.includes('if (!globalThis.confirm(t("clearCacheConfirm"))) return;'));
  for (const locale of ["ko", "en", "ja"]) assert.ok(message(locale, "clearCacheConfirm"), locale);
  assert.match(message("ko", "clearCacheConfirm"), /^번역 캐시를 삭제할까요\?/);
});

test("supported sites are listed in one aligned grid in the chosen order on the options page, and under \"also supported\" on the intro site", () => {
  const siteHtml = readFileSync(new URL("../site/index.html", import.meta.url), "utf8");
  const siteScript = readFileSync(new URL("../site/script.js", import.meta.url), "utf8");
  const listStart = optionsHtml.indexOf('class="supported-sites-toggles supported-sites-list"');
  const listEnd = optionsHtml.indexOf('class="supported-sites-generic"');
  assert.ok(listStart > 0 && listEnd > listStart);
  const order = [...optionsHtml.slice(listStart, listEnd).matchAll(/id="(toggle\w+)"/g)].map((match) => match[1]);
  assert.deepEqual(order, [
    "toggleYoutube", "toggleUdemy", "toggleCoursera", "toggleLinkedin", "toggleEdx", "toggleTed",
    "toggleVimeo", "toggleOreilly", "toggleNvidia", "toggleDeeplearningai"
  ]);
  // The generic player sits in the free cells at the right of the last row of sites.
  assert.match(optionsHtml, /<span>DeepLearning\.AI<\/span>\s*<\/label>\s*<div class="supported-sites-generic" role="group"[^>]*>\s*<label class="checkbox-field">\s*<input id="toggleGeneric"[\s\S]*?<\/div>\s*<\/div>/);
  assert.match(optionsCss, /\.supported-sites-generic \{\s*grid-column: 5 \/ -1;\s*contain: inline-size;/);
  assert.match(optionsHtml, /<input id="toggleNvidia" type="checkbox">\s*<span>NVIDIA<\/span>/);
  assert.match(optionsCss, /\.supported-sites-toggles\.supported-sites-list \{\s*display: grid;\s*grid-template-columns: repeat\(6, max-content\);/);
  assert.match(optionsCss, /@media \(max-width: 820px\) \{\s*\.supported-sites-toggles\.supported-sites-list \{\s*grid-template-columns: repeat\(3, max-content\);/);
  assert.match(optionsCss, /@media \(max-width: 500px\) \{\s*\.supported-sites-toggles\.supported-sites-list \{\s*grid-template-columns: max-content;/);
  assert.doesNotMatch(optionsHtml, /supportedSitesMore/);

  const list = siteHtml.slice(siteHtml.indexOf('class="support-more-list"'));
  for (const name of ["Coursera", "LinkedIn Learning", "O'Reilly", "NVIDIA On-Demand", "DeepLearning.AI"]) {
    assert.ok(list.includes(`<li>${name}</li>`), `${name} is listed on the intro site`);
  }
  assert.equal((siteScript.match(/supportMoreLabel:/g) || []).length, 3);
  assert.match(siteHtml, /Supports Udemy course players, YouTube video pages, TED video pages, NVIDIA Academy courses, and Vimeo videos\./);
});

test("the options header links to the project website without listing supported platforms", () => {
  const header = optionsHtml.slice(optionsHtml.indexOf('class="page-header"'), optionsHtml.indexOf("</header>"));
  const subtitle = header.indexOf('data-i18n="subtitle"');
  const link = header.indexOf('href="https://mungi.github.io/ai-subtitle-translator/"');
  assert.ok(subtitle > 0 && link > subtitle);
  assert.doesNotMatch(header, /supportedPlatformsDescription/);
  for (const language of ["en", "ko", "ja"]) assert.equal(localeMessages[language].supportedPlatformsDescription, undefined);
  assert.ok(header.includes('<a class="page-website-link" href="https://mungi.github.io/ai-subtitle-translator/" target="_blank" rel="noreferrer">'));
  for (const language of ["en", "ko", "ja"]) assert.ok(localeMessages[language].websiteLabel.message);
});
