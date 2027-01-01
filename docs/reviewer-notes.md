# Reviewer and developer notes — SnapField

This document explains the extension's design for Chrome Web Store reviewers and for developers who maintain the code. It matches the submitted package.

## Single purpose

SnapField saves user-entered form values on the device and inserts a selected value into a form field on a web page. The user can drag a value, click a value, right-click a value card, or use a page context-menu item. The extension does nothing else.

## Package contents

`dist/snapfield-1.0.0.zip` contains only runtime files:

```text
manifest.json
background.js
content.js
popup.html
popup.css
popup.js
options.html
options.css
options.js
lib/common.js
lib/billing.js
icons/icon16.png
icons/icon32.png
icons/icon48.png
icons/icon128.png
```

Tests, documentation, store images, and build scripts are not in the ZIP.

## Permissions and why they are needed

| Permission | Use in the code |
| --- | --- |
| `storage` | `lib/common.js` reads and writes `chrome.storage.local` under the key `snapfieldData`. `popup.js` and `options.js` listen to `chrome.storage.onChanged`; `background.js` watches the same key to rebuild the context menu. |
| `activeTab` | Grants temporary access to the current tab when the user opens the popup, uses the context menu, or uses the keyboard command. `popup.js` finds the active normal-window tab, checks that the content script responds, and sends fill or drag messages. `background.js` uses the tab from the context-menu click. |
| `scripting` | `popup.js` and `background.js` call `chrome.scripting.executeScript` to inject the bundled `content.js` into the current tab on demand, first with `allFrames: true` and then with a top-frame fallback when Chrome rejects a frame. |
| `contextMenus` | `background.js` creates the **SnapField** submenu for `editable` fields and handles clicks. |
| Optional host `https://billing-backend.thankslp05.workers.dev/*` | `lib/billing.js` calls the billing backend for checkout and entitlement status. Requested only after the user chooses the trial/subscription action. |

No general website access is requested. No `host_permissions`, `optional_permissions`, `content_scripts`, `web_accessible_resources`, or `externally_connectable` entries exist. Chrome shows no "read and change your data on all websites" warning.

### Why `activeTab` is enough for the core flow

The popup and the context menu are user gestures that grant `activeTab` for the current tab. That lets the extension inject `content.js`, read the focused field, detect drop targets during a drag, and write a value. Access ends when the user navigates or closes the tab, which matches the single purpose and avoids persistent site access.

Headless browser automation cannot click the real toolbar icon, so the project's development-only test harness used a temporary copy of the extension with `host_permissions: ["http://127.0.0.1/*"]`. The submitted `manifest.json` does not contain that change.

## Remote code and network use

- `lib/billing.js` uses `fetch` only for the configured backend after the optional host permission is granted. There are no `XMLHttpRequest`, `WebSocket`, `sendBeacon`, `eval`, or `new Function` calls.
- No remote code is loaded; the extension contacts only its own billing API and opens Pocketflow-hosted checkout links.
- The extension's Content Security Policy for extension pages is `script-src 'self'; object-src 'self'`.
- `background.js` loads `lib/common.js` with `importScripts`, which is a local package file.
- All HTML and CSS assets are local. Pages use external `<script src>` files; there are no inline scripts or inline event handler attributes.

## Data flow

1. The user enters values in the options page. `options.js` normalizes them through `SnapFieldCommon` and saves them to `chrome.storage.local` under `snapfieldData`.
2. On starting a trial, the extension stores a random installation UUID and sends only that ID to the billing backend. The backend uses a fixed Pocketflow offer and stores subscription status from signed webhook events.
3. The popup reads the local key, shows the active profile, and asks the content script for the focused field (`SNAPFIELD_GET_CONTEXT`).
4. When the user clicks a value, the popup sends `SNAPFIELD_FILL` with the selected value to the tab. When the user drags, it sends `SNAPFIELD_DRAG_START` with the value and places only `application/x-snapfield = "1"` in `dataTransfer`, so page scripts cannot read the value from the drag payload.
5. The content script writes the value using the native value setter and dispatches `input` and `change` events. It reports success or a specific reason (no target, password field, file field, value too long, disabled field).
6. For smart suggestions, the content script sends the focused field's label and hints to the service worker. The service worker matches it in memory against the active profile and returns at most one suggestion. Page labels and saved form values are never sent to the billing backend.
7. Pocketflow sends signed subscription events to the backend, which verifies their signatures and stores subscription state. The extension asks the backend for status before allowing fills. The page context menu is available only while entitlement is active.

Page text and field descriptions are never persisted. Stored data is written only when the user edits it, imports a backup, or resets.

## Security and privacy properties

- **Local form data.** `chrome.storage.local` stores profile values and the installation identifier. Subscription state is held by the billing backend; `chrome.storage.sync` is not used.
- **No page access before invocation.** There is no manifest `content_scripts` entry. The content script is injected only into the tab the user invokes.
- **Password and file fields are never filled.** `content.js` rejects them with an explicit message; they are also excluded from target detection.
- **Read-only, disabled, hidden, and button-like inputs are not offered as targets.**
- **Length checks.** A value longer than an input's `maxlength` results in a refusal instead of silent truncation.
- **Existing text is protected from suggestions.** A suggestion is only requested when the focused field is empty.
- **Closed shadow DOM overlay.** The highlight, suggestion chip, banner, and toast live in a closed shadow root with inline `!important` styles. Page styles cannot restyle or impersonate them, and page scripts cannot reach their nodes.
- **DOM-safe rendering in extension pages.** Popup and options build user-data rows with `textContent` and DOM APIs. The only static `innerHTML` assignments are trusted, fixed SVG icons for the field cards and overlay icons.
- **Import validation.** Imported JSON must have the SnapField envelope, a supported version, object shape, and bounded profile/field/value sizes. Import replaces data only after a confirmation dialog that shows a summary.
- **No remote code.** The package executes only its own files.

## Restricted pages and graceful handling

- On `chrome://` pages, the Chrome Web Store, other extensions' pages, and the built-in PDF viewer, injection fails. The popup catches this, shows a plain-language notice, disables dragging, and keeps search and copy working. A click on a card explains why filling is unavailable and leaves the popup open.
- `executeScript` first targets all frames, then falls back to the top frame. This handles cross-origin iframes that Chrome will not inject into under `activeTab`.
- Shadow DOM: open shadow roots are traversed when finding targets and labels. Closed shadow roots cannot be inspected by any extension script and are not supported.
- Dynamic forms: target information is refreshed when the remembered field is no longer connected to the document. The user can click another field or use the refresh button in the popup.
- Drag window: the toolbar popup normally closes when the pointer leaves it. **Open drag window** creates a small popup window (`popup.html?mode=window`) that stays open while the user drags into the page or fills several fields.
- Content script injection is idempotent. A global flag prevents duplicate listeners if the script is injected twice into the same frame.
- Multiple frames: the service worker broadcasts focus claims so only one frame owns the click-to-insert target at a time.

## Quick review test

No SnapField account or login is needed. The first-run example profile contains six values. The test backend and Pocketflow offer must be configured in test mode; reviewers can start the trial through the extension and refresh after the signed webhook arrives.

1. Install the package and open the options page. Confirm profiles and fields are editable and **All changes saved** appears after edits.
2. Open any normal `http://` or `https://` page with a form and focus a text field.
3. Click the SnapField toolbar icon (or press `Ctrl+Shift+Y` / `Command+Shift+Y`). Confirm the target bar shows the field label.
4. Drag a value handle onto another field. Confirm the outline while dragging and the toast after dropping.
5. Click a value card to insert it, and click the copy icon to copy it. Right-click a card for its small menu.
6. Open the drag window from the header button and confirm it stays open after an insert and after a drop.
7. Focus an empty **Company** field on a page. Confirm the suggestion chip appears. Click **Insert**. Turn suggestions off in Options and confirm the chip no longer appears.
8. Right-click an editable field, open **SnapField**, and choose a value.
9. In Options, export a backup, import it, add/delete a profile and field, and use **Reset SnapField**.
10. Open `chrome://extensions` and confirm the core permissions are storage, activeTab, scripting, and contextMenus. The billing origin is optional and requested only after the user starts billing.

## Known limitations

- Chrome-internal pages, the Chrome Web Store, and PDF viewers cannot be filled by any extension.
- Cross-origin iframes are reachable only when Chrome's `activeTab` grant covers them; otherwise the top-frame content still works.
- Internal `chrome.storage.local` data is not encrypted; it relies on the security of the local Chrome profile.
- Native date/time inputs accept only valid browser-formatted values. SnapField rejects invalid formats instead of guessing.
- Custom rich-text editors that do not use standard inputs, textareas, selects, or `contenteditable` are not supported.
- Smart suggestions are a heuristic. Ambiguous labels are skipped on purpose; some sites use labels that do not match any saved field.
- `chrome.storage.sync` is not implemented in version 1.0.0.

## Verification summary

| Check | Result |
| --- | --- |
| Unit tests (`npm test`) | 15 / 15 passed |
| Static checks (`npm run check`) | All passed |
| Popup, drag/drop, search, copy, shadow DOM, iframe, suggestions (`55` checks) | 55 / 55 passed |
| Options page flows and persistence (`100` checks) | 100 / 100 passed |
| Context-menu fill, drag window, restricted page (`30` checks) | 30 / 30 passed |

Browser checks ran in Chromium with Playwright in headless mode against the unpacked extension using the local test harness described above. The manual items that need a real browser window are listed in the README section "What you should check by hand after loading unpacked".
