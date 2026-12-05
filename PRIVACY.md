# AST - AI Subtitle Translator Privacy Policy

[English](PRIVACY.md) · [한국어](PRIVACY_ko.md) · [日本語](PRIVACY_ja.md)

Effective date: July 21, 2026

AST - AI Subtitle Translator is a Chrome extension that translates subtitles from Udemy, YouTube, TED, NVIDIA Academy, Vimeo, Coursera, LinkedIn Learning, O'Reilly, NVIDIA On-Demand, DeepLearning.AI, and edX through a translation service selected by the user. The developer does not operate a separate backend server and does not collect user data for advertising, tracking, or analytics.

## Data handled

- Subtitle text and cue timing from Udemy, YouTube, TED, NVIDIA Academy, Vimeo, Coursera, LinkedIn Learning, O'Reilly, NVIDIA On-Demand, DeepLearning.AI, and edX
- URLs, video IDs, course IDs, lecture IDs, and subtitle language information needed to identify the current video or lecture
- Sites the user adds to the generic video player (Technical Preview) list: the site address (host name), and information about video elements on that site's pages and those videos' subtitle text and timing
- Translation provider API keys, endpoints, models, translation settings, and subtitle settings entered by the user
- Cached translation results and encrypted settings backup files created by the user

## Purpose

This data is used only to retrieve subtitles, request translations, display translated results, retain user settings, and provide settings backup and restore. It is not used for personalized advertising, user profiling, or data sales.

## Storage and retention

- Settings, translation cache entries, and API keys are stored in the user's browser through `chrome.storage.local`.
- API keys are stored as provider-specific AES-GCM ciphertext and are not stored in plaintext in general settings. Because the decryption fragments are also present in the same browser profile, this does not independently protect keys if that browser profile storage is compromised and is not equivalent to a secure operating system store or a vault protected by a user-supplied master password.
- Storage access is restricted to trusted extension contexts. Content scripts cannot directly access API keys or their decryption fragments.
- Settings backups are encrypted with AES-GCM using a password supplied by the user. The password is not stored.
- Users can clear the translation cache or reset all settings. Chrome removes extension-local storage when the extension is uninstalled. Downloaded `.astbackup` files must be deleted by the user.

## External transmission

- Subtitle text and translation settings may be sent to the user-selected Google Translate, DeepL, OpenAI, Anthropic, Google AI, OpenRouter, NVIDIA NIM, or Custom LLM endpoint.
- API keys are sent directly to the selected provider when authentication is required. They are not sent to a developer-operated server.
- Requests to retrieve subtitles from supported sites may include video or lecture identifiers and the user's login cookies. The extension does not separately store cookie values.
- When a default or custom web font is used, font requests may be sent to Google Fonts, jsDelivr, or a font host specified in user-provided CSS.
- To look up exchange rates that improve translation quality, requests are sent to the Frankfurter exchange rate API (`api.frankfurter.dev`) at most twice a day while country-based unit localization is on for LLM translation. They carry only a base currency and the list of currencies to look up, with no subtitle text, video information, API keys, or cookies.
- Data handled by each external service is governed by that service's privacy policy and terms.

## Permissions

- `storage`: Stores settings, encrypted API keys, and translation cache entries locally.
- `scripting`: Runs a script from the start of YouTube pages to capture the player's caption responses. Only subtitle text, language, and timing data are passed to the extension, excluding cookies, authentication headers, and signed URLs.
- Host permissions: The extension requests access to all sites (`<all_urls>`) once instead of listing each site, and the code limits what it actually does. The subtitle script is injected only into Udemy, YouTube, TED, NVIDIA Academy, Vimeo, Coursera, LinkedIn Learning, O'Reilly, NVIDIA On-Demand, DeepLearning.AI, and edX pages (a Vimeo player embedded in another site runs only inside Vimeo's player frame, not in that site's page), and network requests go only to those sites to retrieve subtitles, to the translation provider the user selects (its official HTTPS address or the Custom LLM address the user entered), and to the Frankfurter API for exchange rates. The extension does not read or send page content from other sites. However, on sites the user adds to the generic video player (Technical Preview) list from the toolbar popup, a small video detection script runs, and the subtitle script is injected only into frames with a captioned video to request that video's caption files. When the extension requests caption files itself, it sends no cookies and does not request private-network or local addresses. It does not run on sites that are not on the list.

## Google API Limited Use

The use of information received from Google APIs will adhere to the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/limited-use), including the Limited Use requirements.

## Security

All remote provider requests use HTTPS. Custom LLM supports both a local LLM and a user-operated custom server. A local LLM may use an HTTP endpoint on `localhost`, `127.0.0.1`, a private network address (RFC 1918: `10.x.x.x`, `172.16–31.x.x`, `192.168.x.x`), or a `.local` name (HTTP is not encrypted, so use it only on a trusted local network); any other custom server requires HTTPS and the user's runtime approval for its domain. Base URLs for hosted providers are restricted to each provider's official HTTPS origin, and redirect responses are not followed automatically.

## Contact and changes

Use [GitHub Issues](https://github.com/mungi/ai-subtitle-translator/issues) for privacy questions and security reports. Material changes will be reflected in the effective date above and in the repository history.
