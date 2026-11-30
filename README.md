# VoiceTab

Offline-first, voice-first Chrome MV3 tab manager built for Indian students and developers on 8GB RAM laptops.

- **Zero build step:** Pure vanilla JavaScript with ES modules.
- **Zero API keys or backend:** Runs locally using Chrome's Web Speech API (`en-IN`), `speechSynthesis`, and a deterministic rule-based Hinglish/English pipeline.
- **Adapter architecture:** STT, TTS, and intent parsing sit behind replaceable adapter contracts (`adapters/`).
- **Safety & Undo:** Protects pinned, audible, and active tabs; flags risky editor/form tabs; and stores closed sessions in a 24h local vault with 15-second Undo.

---

## Load Unpacked in Chrome

1. Open `chrome://extensions` in Chrome.
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select the `VoiceTab` project root folder (containing `manifest.json`).
4. Press `Alt+Shift+V` (or click the **VoiceTab** extension icon) to open the capture window (`ui/listen.html`).
5. Click **Start** once to grant microphone permission for the extension origin, or use the **typed-command fallback** input directly.
6. Right-click the extension icon → **Options** (or click **Settings**) to inspect local metrics, recently closed sessions, and the optional on-device Prompt API toggle.

---

## Permission Justifications

VoiceTab requests no `<all_urls>` host network permissions and makes zero external API calls.

| Permission | Justification |
| --- | --- |
| `tabs` | Query open tabs in the current window (`core/snapshot.js`), activate/focus tabs, close matched tabs, and recreate tabs on Undo (`core/execute.js`, `core/undo.js`). |
| `tabGroups` | Group tabs by category/query and set group titles and colors (`chrome.tabs.group`, `chrome.tabGroups.update`), and regroup restored tabs on Undo. |
| `storage` | Store settings, custom domain-category overrides, the 20-session / 24h Undo vault, and local-only usage metrics in `chrome.storage.local`. |
| `offscreen` | Reserved MV3 capability (`ui/offscreen.html`) for offscreen audio/speech helpers when needed without keeping background pages resident. |
| `activeTab` | Interact safely with the user's currently active tab when VoiceTab is invoked via shortcut or action button. |
| `scripting` | Inject `ui/overlay.js` and `ui/overlay.css` into already-open tabs when showing the Shadow DOM status toast and 15-second Undo button. |

---

## Privacy Note

- **Audio handling:** Microphone speech recognition is handled by Chrome's built-in Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition` in `adapters/stt-webspeech.js`), and spoken replies use `window.speechSynthesis` (`adapters/tts-webspeech.js`). VoiceTab does not record, store, or upload raw audio anywhere.
- **Tab data never leaves your device:** All tab snapshots (`core/snapshot.js`), transcript normalization (`core/normalize.js`), intent parsing (`core/parse.js`), safety planning (`core/plan.js`), Undo vault entries (`core/execute.js`, `core/undo.js`), and metrics (`core/metrics.js`) run locally in the browser and are persisted only in `chrome.storage.local`.
- **Optional on-device AI:** If enabled in Options and already available locally, `adapters/intent-llm.js` uses Chrome's built-in on-device Prompt API (`LanguageModel` / `ai.languageModel`) and never triggers off-device requests or model downloads.

---

## Known Limits

- **Restricted browser URLs:** Chrome disallows content-script injection on `chrome://`, `edge://`, `about:`, and Chrome Web Store pages; the `ui/listen.html` popup window still works on those tabs, while the in-page Shadow DOM overlay only renders on normal web/file pages.
- **One-time mic permission & environment:** Many content-script contexts block microphone prompts, so STT runs inside `ui/listen.html`. Offline devices or browsers without Web Speech STT support can use the built-in typed-command input.
- **Speech recognition thresholds:** `WebSpeechSttAdapter` uses `lang = 'en-IN'`, `continuous = false`, a `6s` silence timeout, and rejects final transcripts below `0.55` confidence.
- **On-device Prompt API availability:** Chrome's `LanguageModel` API is hardware- and flag-dependent; whenever unavailable or invalid, VoiceTab falls back automatically to the deterministic rule-based parser.
- **Undo fidelity:** The local vault keeps the last 20 closed sessions for 24 hours. Restored tabs reopen inactive in their original order and group structure, without restoring unsaved in-page form state or scroll history.

---

## Roadmap: Adding Wispr Flow and Gemini via Adapters

Every external capability sits behind a base class in `adapters/` so keyed cloud services can be added later as opt-in modules without rewriting `core/` or `ui/`:

1. **Wispr Flow STT (`adapters/stt-wispr.js` → extends `SttAdapter` in `adapters/stt-adapter.js`)**
   - Implement `isSupported()`, `start()`, and `stop()` matching the `onResult(text, isFinal, meta)`, `onError(err)`, and `onStateChange(listening)` callbacks.
   - Improves Hinglish/Indian-English recognition in noisy dorm/cafe environments when the user opts in with their own key in `chrome.storage.local`.
2. **Gemini Intent Planner (`adapters/intent-gemini.js` → extends `IntentAdapter` in `adapters/intent-adapter.js`)**
   - Implement `parse(transcript, { tabs })` sending only the compact tab list (`buildCompactTabList()`), requesting strict JSON matching the 8-key planner schema.
   - Pass every response through `validatePlannerOutput()` (`adapters/intent-llm.js`) so pinned/audible/active guards, risky-tab confirmation, and `keep`-beats-`close` invariants still hold, falling back to `core/parse.js` + `core/plan.js` on any error.

---

## Running Tests

VoiceTab uses Node's built-in test runner with zero third-party packages:

```bash
node --test tests/*.test.mjs
```
