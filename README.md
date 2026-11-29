# AST - AI Subtitle Translator

[English](README.md) · [한국어](README_ko.md) · [日本語](README_ja.md)

A Chrome Manifest V3 extension that translates subtitles from Udemy, YouTube, TED, NVIDIA Academy, Vimeo, Coursera, LinkedIn Learning, O'Reilly, NVIDIA On-Demand, DeepLearning.AI, and edX and displays them over the video. Use Google Translate right away, or connect an LLM provider for context-aware translations.

Product page: <https://mungi.github.io/ai-subtitle-translator/>

Chrome 102 or later is required.

## Key features

- Collects subtitles from Udemy, YouTube, TED, NVIDIA Academy, Vimeo, Coursera, LinkedIn Learning, O'Reilly, NVIDIA On-Demand, DeepLearning.AI, and edX and displays the original or translated subtitles.
- For Vimeo live events (`vimeo.com/event`, including ones embedded in other sites), fetches the captions that grow during the broadcast again every few seconds and keeps translating them. Translation runs forward from the playback position, and moving back to an earlier part translates that part.
- Sites that use the Vimeo player (embedded in other sites, such as conference pages) work automatically, for both recorded videos and live events. There is no need to add the site to the generic player list. This is turned on and off together with Vimeo itself by the Vimeo option under "Supported sites" in Settings (or the Vimeo switch in the toolbar popup opened on that page). Decorative background videos (`background=1`) and very small players are skipped.
- Generic video player (Technical Preview): also finds and translates captions for HTML5 videos on other websites (`<track>` files, the player's caption tracks, and HLS subtitles). It is on by default but works only on sites you add to the generic player list with "Add" in the toolbar popup on a video page; listed sites show "Remove" in the same place.
- Lets you choose a source subtitle language and translation style directly from the AST menu.
- On YouTube, prioritizes native player caption responses and changes source words from dark gray to the configured text color as speech progresses. When word timing is unavailable, progress is estimated from cue timing. Translations use cue-level display, and AST subtitles are hidden during ads.
- Supports Google Translate, DeepL, OpenAI, Anthropic, Google AI, OpenRouter, NVIDIA NIM, and Custom LLM.
- Uses the full subtitle context and current playback position for LLM translation, splitting long videos into manageable parts.
- Provides Natural, Lecture, Technical, and custom translation styles.
- Instead of translating, shows YouTube's subtitles in the target language, whatever the original subtitles are: uploaded subtitles first, then auto-generated ones, then YouTube's auto-translation. Turn off "Prefer YouTube-provided subtitles" under Translation style in the player menu or in settings to translate with your selected style.
- Regroups choppy auto-generated captions and subtitles split mid-sentence into phrases. Auto-generated captions keep each word's original time, so word progress display follows the speech. Restructuring into phrases, the exception for subtitles uploaded by people on YouTube, and word progress display (YouTube only) can each be turned on or off in settings.
- Lets you adjust subtitle position, size, font, color, shadow, outline, and background.
- Caches translations and falls back to Google Translate when an LLM quota is exceeded.
- Provides provider connection tests, model discovery, and settings backup and restore.

## Installation

1. Open `chrome://extensions` in Chrome.
2. Turn on **Developer mode**.
3. Select **Load unpacked**.
4. Choose this repository's `extension/` folder.
5. Set a translation provider and target language in the extension options.

After reloading the extension, also refresh any open YouTube pages to activate caption capture. The `scripting` permission lets the extension observe the native player's caption responses from the start of the YouTube page.

## Quick start

1. Open the extension options. **Simple Settings** is shown by default.
2. You can translate subtitles with Google Translate without entering an API key.
3. To use Google Gemini, create a key in [Google AI Studio API Keys](https://aistudio.google.com/api-keys), paste it into **Google AI API key**, and select **Check API key**. On success, Gemini 3.1 Flash Lite is configured automatically.
4. Use **Advanced Settings** for other translation providers, subtitle appearance, and backup or restore.

## Usage

1. Open a Udemy course, YouTube video, TED video, NVIDIA Academy course, Vimeo video, Coursera lecture, LinkedIn Learning course, O'Reilly video, NVIDIA On-Demand session, DeepLearning.AI lesson, or edX course video with subtitles.
2. Select the AST icon in the video toolbar to open the menu.
3. Choose a source subtitle language, translation provider, and translation style from the menu, or open the settings page.
4. Under **Subtitle display**, choose **Dual subtitles**, **Source subtitles**, or **Translated subtitles**. **Translated subtitles** is the default. **Source subtitles** shows the selected source language, and **Dual subtitles** shows the source above its translation. The source remains visible while translation is pending or if it fails. The display mode is shared across supported sites and saved for future use.

Persian, Arabic, and Hebrew subtitles use right-to-left text direction. Dual subtitles handle the source and translation directions independently while remaining centered over the video. Translations in the Udemy transcript align to the start of their language's text direction.

When you select an LLM provider, the extension translates subtitles near the current playback position first, then processes the remainder. You can continue viewing the original or temporary translated subtitles while translation is in progress.

See [Chrome built-in translation and Google Translate comparison](docs/translation-comparison-en.md) for the translation quality trial. The Chrome Translator API is not currently integrated into the extension.

## Custom LLM setup

Custom LLM supports both local LLMs and user-operated OpenAI-compatible `chat/completions` servers. Enter only the part of the final request URL before `/chat/completions` as the Base URL. `localhost`, `127.0.0.1`, private network addresses (RFC 1918: `10.x.x.x`, `172.16–31.x.x`, `192.168.x.x`), and `.local` names can use HTTP or HTTPS; all other external custom servers must use HTTPS. HTTP is not encrypted, so use it only on a trusted local network. Subtitle text and the API key, if entered, are sent directly to that server.

```text
Base URL: http://localhost:1234/v1
Request URL: http://localhost:1234/v1/chat/completions
```

## Privacy and limitations

- Google Translate uses an unofficial web translation endpoint without an API key. It differs from the official Google Cloud Translation API and may fail due to request limits or service changes.
- Subtitle text may be sent to the translation provider you choose. Please review each provider's terms and pricing.
- Access to Udemy subtitles depends on your signed-in state and course enrollment.
- API keys are encrypted in local storage and are not sent to content scripts. This is a convenience-focused design that does not require a master password, so it does not provide the same security as a dedicated secret manager.
- Never put an API key in screen shares or public documents. If you suspect exposure, revoke the key in the provider console immediately and create a replacement.

For details, see the privacy policy in [English](PRIVACY.md), [Korean](PRIVACY_ko.md), or [Japanese](PRIVACY_ja.md).

## Development and verification

```text
npm test
npm run check
```

`npm run check` uses Unix `find` and `xargs`; on Windows, run it in Git Bash or WSL.

For design and implementation details, see [ARCHITECTURE.md](ARCHITECTURE.md), [code analysis](docs/code-analysis.md), and [TASKS.md](TASKS.md).

## Release package

Create the Chrome Web Store ZIP package while the release tag points at the current commit. The script creates the ZIP, creates or updates the GitHub Release, and attaches the ZIP.

```text
./release.sh
```

The generated `release/ai-subtitle-translator-v<tag>.zip` file is used as the GitHub Release asset and Chrome Web Store package.

## License

This project is licensed under the [MIT License](LICENSE).
