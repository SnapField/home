# SnapField — Private Form Filler

SnapField is a privacy-first, drag-and-drop form filler for Chrome. Save the values you type into web forms once, then drop them into any form field from the extension popup. Saved profiles and values stay in local browser storage. Billing is optional and handled through a separate backend; no form data is sent to it.

The extension is Manifest V3, uses no runtime libraries, and asks for four core permissions plus an optional permission for its billing backend.

> **Status:** ready to load as an unpacked extension. It has not been submitted to the Chrome Web Store yet. The store listing copy, privacy policy, reviewer notes, and all required images are in this repository.

**Links:** [Project home](https://snapfield.github.io/home/) · [Source code on GitHub](https://github.com/SnapField/home) · [Privacy policy](https://github.com/SnapField/home/blob/main/PRIVACY.md)

---

## Screenshots

These are the store-ready images from [`store-assets/`](store-assets). They were composed from real captures of the extension. Replace them with fresh captures if you change the UI.

**1. Fill any form. Keep your data.**

![SnapField popup over a filled job application form](store-assets/screenshot-1.png)

**2. Drag it. Drop it. Done.**

![Dragging a value onto a form field with a drop highlight and toast](store-assets/screenshot-2.png)

**3. Smart suggestions when a field is focused**

![A suggestion chip below a focused Company field](store-assets/screenshot-3.png)

**4. Your data stays in your browser**

![SnapField options page in dark mode](store-assets/screenshot-4.png)

Store images:

| File | Size | Use |
| --- | --- | --- |
| `store-assets/screenshot-1.png` … `screenshot-4.png` | 1280 × 800 PNG, RGB | Chrome Web Store screenshots (up to five allowed) |
| `store-assets/promo-small-440x280.png` | 440 × 280 PNG, RGB | Small promo tile |
| `store-assets/promo-marquee-1400x560.png` | 1400 × 560 PNG, RGB | Marquee promo tile |
| `store-assets/icon-128.png` | 128 × 128 PNG | Store icon (same file as `icons/icon128.png`) |

---

## Features

- **Local-only form data.** Profiles, values, and settings live in `chrome.storage.local` under one key, `snapfieldData`. No form data is sent to SnapField's billing service. There are no analytics, telemetry, or remote code.
- **Optional billing.** Start a 7-day free trial followed by $5/month. Pocketflow-hosted checkout handles recurring payments; a separate Vercel backend verifies signed subscription webhooks. Billing access is checked only after you grant its optional host permission.
- **Multiple profiles, unlimited fields.** Keep Personal, Work, and other sets of values. Each profile has unlimited custom fields with your own labels and values.
- **Drag and drop.** Grab the handle on any value card and drop it on a form field. The target field is outlined while you drag, and a success toast confirms the fill.
- **Click to insert or copy.** Click a card to insert it into the field you last focused, or click the copy icon to put the value on your clipboard. Right-click a card for *Insert*, *Copy*, and *Manage fields*.
- **Right-click on the page.** Right-click an editable field, open **SnapField**, and choose any saved value. Values from every profile are listed.
- **Drag window.** The toolbar popup closes when focus leaves it. **Open drag window** creates a small window that stays open while you drag or fill several fields.
- **Smart suggestions.** When you focus an empty field, SnapField compares the field's label with the active profile. If there is a confident match, a small chip offers **Insert**. This is optional and can be switched off.
- **Keyboard shortcut.** `Ctrl+Shift+Y` on Windows/Linux and `Command+Shift+Y` on macOS opens the popup. Users can change or remove it at `chrome://extensions/shortcuts`.
- **Light, dark, and system themes.** The popup and options page follow the system theme or your chosen setting.
- **Search.** Filter values in the popup. Matches are highlighted.
- **Options page.** Add, rename, and delete profiles; add, edit, reorder, and delete fields; choose the popup profile; change appearance and suggestion settings; export and import JSON backups; reset all data.
- **Modern forms.** Works with shadow DOM inputs, same-origin iframes, fields added after page load, date/number inputs, single dropdowns, checkboxes, radio groups, textareas, and `contenteditable` areas.
- **Safe by default.** Password and file inputs are never filled. Values are checked against `maxlength`. Suggestions never overwrite text you already entered.

---

## Install the unpacked extension

1. Download or clone this folder. Keep the files together. The folder that contains `manifest.json` is the extension folder.
2. Open `chrome://extensions` in Chrome.
3. Turn on **Developer mode** (top-right corner).
4. Click **Load unpacked**.
5. Select this project folder (the one with `manifest.json`, `background.js`, `popup.html`, and so on). Do not select `dist/`, `store-assets/`, or a subfolder.
6. Pin SnapField: click the puzzle-piece icon in the toolbar, then the pin next to **SnapField**.
7. On first install, the options page opens. If it does not, open it from the extension's **Details** page → **Extension options**, or click **Manage fields** in the popup.
8. Optional: open `chrome://extensions/shortcuts` to confirm or change the **Open SnapField** shortcut. Chrome leaves it unassigned if another extension already uses `Ctrl+Shift+Y`.

No general website access or sign-in is required. The billing backend permission is optional and requested only when you start a trial or subscription. SnapField does nothing on a page until you open the popup, use the page context menu, or trigger a fill on the current tab.

### Configure and deploy billing

The extension's billing endpoints are set in `lib/billing.js` and `manifest.json`. Deploy [`billing-backend/`](billing-backend/README.md) to Vercel, configure Vercel KV and Pocketflow server-only secrets, register the signed webhook, and update the backend origin in both extension files to your actual Vercel HTTPS domain. Confirm the Pocketflow offer itself is set to **$5/month with a 7-day trial**. Rotate the API key shared in chat before using it. Until deployed and configured, billing and form filling will remain unavailable.

The no-account trial is tied to a random browser-installation identifier. Clearing extension data or reinstalling may create a new identifier; this is not an identity-grade trial-abuse prevention mechanism.

### Load from a packed ZIP

Run `npm run build` and upload `dist/snapfield-1.0.0.zip` to the Chrome Web Store, or drag that ZIP onto `chrome://extensions` in Developer mode. For local development, load the folder instead.

---

## How to use SnapField

### 1. Save your values

Open the options page:

- **Profiles** are listed in the left sidebar. Use **Add profile** to create one. Rename the selected profile in **Profile name**.
- **Saved values** has one row per field with **Label** and **Value** inputs. Click **Add field** for each new value. Changes save automatically; the header shows **Saving…** and then **All changes saved**.
- Use the up and down arrows to reorder fields and the trash button to delete one.
- Click **Use in popup** to make a profile active. The popup shows the active profile. Switch to another profile inside the popup with the dropdown.
- The first-run **Example profile** shows six sample fields. Editing it turns it into a normal profile. **Reset SnapField** in the Data & backup card brings the example back.

Field values are stored as plain text. Dates should be written as `YYYY-MM-DD` (for example `1990-04-12`) so native date inputs accept them.

### 2. Fill a field from the popup

1. Click into a form field on the page. For example, click the **Email address** field.
2. Open SnapField: click the toolbar icon or press `Ctrl+Shift+Y` (`Command+Shift+Y` on macOS). The **Insert target** bar shows the label of the focused field.
3. Do one of these:
   - **Drag:** press and drag the dotted handle on a value card onto a form field. The field is outlined, and a toast confirms the fill when you drop.
   - **Click to insert:** click the value text. It is written into the remembered field.
   - **Click to copy:** click the copy icon on the card. The icon turns into a check mark and the value is on your clipboard.
   - **Right-click a card:** choose **Insert**, **Copy**, or **Manage fields**.
   - **Drag window:** click **Open drag window** (the small window icon in the header). A small window opens that stays open while you drag. The toolbar popup closes automatically.

In the toolbar popup, a successful click insert closes the popup after about half a second so you can see the page. The drag window stays open for more values.

If the page changes or the focused field disappears, SnapField remembers the last usable field where possible. If it cannot find a target, the popup stays open and shows a short message.

### 3. Fill a field from the page right-click menu

1. Right-click an editable field on a web page.
2. Open the **SnapField** submenu.
3. Choose a value. With several profiles, each item starts with the profile name.

The value is written into the field you right-clicked, including a field inside a frame when Chrome reports that frame to the extension. The menu lists every saved value from every profile, even if a profile is not active. After editing data, the menu rebuilds automatically.

### 4. Smart suggestions

When **Suggest a value when I click a field** is on (the default):

1. Focus an empty field on a page.
2. SnapField reads the field's label and nearby hints in the page.
3. If a saved value in the **active profile** matches with enough confidence, a dark chip appears just below the field, for example **Use "Company"?** with **Insert** and dismiss buttons.
4. Click **Insert** to fill the field, or ignore or dismiss the chip.

Suggestions:

- Use only the active profile.
- Are skipped for fields that already contain text, and for password, file, checkbox, radio, dropdown, read-only, and disabled fields.
- Are skipped when the label is ambiguous. For example, **First name** does not match **Full name**, and **Company** does not match **Job title**.
- Work inside open shadow roots, same-origin iframes, and fields added after page load.
- Are only shown while the page has focus and are cleaned up when you switch tabs.

Turn suggestions off in **Options → Appearance and suggestions**. The chip and all matching stop immediately.

### 5. Supported fields

| Field kind | Behavior |
| --- | --- |
| Text-like inputs (`text`, `email`, `tel`, `url`, `search`, `number`, and similar) | Value is written with the native setter, then `input` and `change` events fire. |
| Date, time, month, and week inputs | Value must be in the browser's expected format, for example `2026-12-26` for a date input. Invalid values are rejected with a short message. |
| Textareas and `contenteditable` areas | Text is written as plain text. |
| Single `<select>` | The option whose visible text or value matches the saved value (ignoring case and spacing) is selected. |
| Checkbox | Checked for values such as `yes`, `true`, `1`, `on`, or `checked`; cleared for `no`, `false`, `0`, `off`, or empty. |
| Radio group | The radio whose label or value matches the saved value is selected. |
| Password and file inputs | Never filled. A message explains why. |
| Disabled or read-only fields | Not offered as targets. |
| Fields shorter than the value (`maxlength`) | The fill is refused instead of silently truncating your value. |

### 6. Pages where filling is unavailable

Chrome does not let extensions fill fields on its own pages. SnapField shows a notice and keeps copy and search available on:

- `chrome://` pages, including `chrome://extensions` and the New Tab page
- The Chrome Web Store and other extensions' pages
- Built-in PDF viewers and some browser-internal frames
- Cross-origin frames that `activeTab` does not cover (top-frame filling still works)

After the extension is installed, reloaded, or updated, the first fill on an already-open tab injects the content script on demand. That first fill can take a moment.

---

## Privacy and permissions

Saved form values are stored on this device, in the browser profile's local extension storage. The separate billing backend stores only a random installation identifier and subscription status. Standard Chrome extension storage is not encrypted; treat the browser profile as you would any other local file.

| Permission | Why SnapField needs it |
| --- | --- |
| `storage` | Save profiles, fields, and settings in `chrome.storage.local`, and watch for changes so open views stay in sync. |
| `activeTab` | Get temporary access to the current tab only after you open the popup, use the page context menu, or invoke the extension shortcut. This is what lets SnapField read a focused field and fill it without asking for access to every website. |
| `scripting` | Inject `content.js` on demand into the active tab (and its frames where allowed) to find fields, show the drag highlight, and fill values. |
| `contextMenus` | Add the **SnapField** submenu to the right-click menu of editable fields. |
| Optional host `https://billing-backend.thankslp05.workers.dev/*` | Contact the billing backend to start checkout or verify subscription status, requested only after you choose the billing action. |

SnapField does **not** request broad website access, `webRequest`, `cookies`, or `clipboardRead`. It has no `content_scripts` entry in the manifest and does not run on pages until you invoke it.

Read the full policy in [`PRIVACY.md`](PRIVACY.md).

### What data is stored

One key in `chrome.storage.local`:

```json
{
  "version": 1,
  "settings": {
    "theme": "system",
    "smartSuggestions": true,
    "activeProfileId": "profile_...",
    "hideSampleBanner": false
  },
  "profiles": [
    {
      "id": "profile_...",
      "name": "Work",
      "isSample": false,
      "fields": [
        { "id": "field_...", "label": "Work email", "value": "alex@example.com" }
      ]
    }
  ]
}
```

Backups exported from the options page wrap the same data in an envelope with `app: "SnapField"`, `version: 1`, and `exportedAt`. Import validates the file, limits sizes, replaces current data only after confirmation, and shows a summary before you confirm.

To erase everything, use **Reset SnapField** in options or uninstall the extension. Resetting keeps no copy of your old values.

---

## Project structure

```text
.
├── manifest.json            Manifest V3 definition (minimal permissions)
├── background.js            Service worker: context menus, injection helpers, suggestion requests
├── content.js               Page-side engine: field detection, fill logic, overlay, drag/suggestion UI
├── popup.html/.css/.js      Toolbar popup and drag window
├── options.html/.css/.js    Profile, field, preference, and backup management
├── lib/common.js            Shared data model, storage helpers, matching algorithm
├── icons/
│   ├── icon.svg             Source icon
│   └── icon16/32/48/128.png Raster icons
├── store-assets/            Store screenshots, promo tiles, store icon
├── docs/
│   ├── store-listing.md     Copy-ready Chrome Web Store listing text
│   └── reviewer-notes.md    Single purpose, permission justifications, test steps
├── PRIVACY.md               Privacy policy
├── tests/common.test.mjs    Unit tests for the shared data and matching library
├── scripts/check.mjs        Static checks (manifest, references, safety, assets)
├── scripts/build.mjs        Builds dist/snapfield-1.0.0.zip
├── package.json             Convenience scripts (no runtime dependencies)
└── dist/                    Store upload ZIP (created by npm run build)
```

### How it works

1. `lib/common.js` defines the data schema, normalization, import/export validation, and the label-matching algorithm. It is loaded by the service worker (`importScripts`), the popup, the options page, and the tests through `globalThis.SnapFieldCommon`.
2. `background.js` builds the page context menu from stored data. When the user picks an item, it injects `content.js` into that frame and sends a fill message. It also answers suggestion requests from the content script by matching the field description against the active profile in memory.
3. `popup.js` asks the content script for the focused field, remembers the target tab, and sends one of a small set of messages: fill, copy is handled locally with the Clipboard API, drag start/cancel, focus claim. The saved value is sent in the message, never in the drag-and-drop payload; `dataTransfer` carries only a marker so page scripts cannot read the value during a drag.
4. `content.js` finds fillable fields, reads labels from `label`, `aria-label`, `aria-labelledby`, `placeholder`, `name`, `autocomplete`, and nearby text, and writes values with native setters so framework-controlled inputs see the change. The drag highlight, suggestion chip, and toast live in a closed shadow root with inline `!important` styles, so page CSS cannot break or impersonate them.
5. Pages never receive stored data before a fill. The content script reads a field's label and attributes only in the page where the user is working, and that description is not stored or transmitted.

---

## Development and verification

Requirements: Node.js 18 or newer for the scripts and tests. Chrome 116 or newer for the extension at runtime. The extension has no runtime dependencies and no build step for loading it unpacked.

```bash
# Run the unit and billing tests
npm test

# Run static checks: manifest, permissions, local references, syntax, image sizes
npm run check

# Check everything needed before publishing
npm run verify

# Build dist/snapfield-1.0.0.zip (runs the static checks first)
npm run build
```

### What was checked

- **Unit tests:** 15/15 pass for normalization, sample data creation, export/import validation, active profile resolution, theme fallback, and label matching.
- **Static checks:** manifest core permissions are exactly storage, activeTab, scripting, and contextMenus; only the billing backend is requested as an optional host permission; all referenced files exist; all JavaScript parses; no unexpected network, eval, or remote-code APIs; no inline scripts or inline event handlers; store images have the required dimensions and RGB format.
- **Browser checks (Chromium + Playwright, headless):**
  - Popup, drag and drop, copy, search, card menu, shadow DOM, iframe, dynamic fields, password/maxlength guards, Escape cancel, smart suggestion on/off, and focus switching: 55/55 checks.
  - Options page: initial state, profile and field add/edit/reorder/delete, active profile, theme, suggestions switch, persistence after reload, export, invalid and valid import, profile delete, reset: 100/100 checks.
  - Background context-menu fill (top frame and iframe), drag window opened from the toolbar popup, and restricted-page fallback: 30/30 checks.
  - The production manifest was loaded unpacked in Chromium; the service worker, options page, and action popup started correctly.
- **Important testing note:** headless Chromium cannot click the real toolbar icon, so a temporary test copy of the extension with `host_permissions: ["http://127.0.0.1/*"]` was used for the fill flows above. The production `manifest.json` keeps the four core permissions plus its single optional billing origin. In a normal Chrome window, the real toolbar click grants `activeTab` for that tab.

### What you should check by hand after loading unpacked

- Click the toolbar icon on a real website with a form and confirm the popup shows the focused field as the target. This grants `activeTab` in a way that automation cannot.
- Drag from the **drag window** onto a field in another window, especially on macOS where window focus behaves differently.
- Try the page right-click menu on a field inside a cross-origin iframe; Chrome's `activeTab` rules decide whether that frame is reachable. If it is not, the top-frame field still works.
- Confirm the shortcut at `chrome://extensions/shortcuts`, or assign another one.
- If you change the UI, replace the store images and update the screenshots in this README and in `docs/store-listing.md`.

---

## Store publishing

1. Read [`docs/store-listing.md`](docs/store-listing.md) and paste the prepared answers into the Chrome Web Store Developer Dashboard. It includes the short description, detailed description, category, permission justifications, remote-code answer, and screenshot captions.
2. Use the public copy of [`PRIVACY.md`](https://github.com/SnapField/home/blob/main/PRIVACY.md) as the privacy policy URL, or host your own copy at a public HTTPS URL (for example GitHub Pages or your website). If you host your own copy, keep the publisher and contact details current.
3. Upload `dist/snapfield-1.0.0.zip` from `npm run build`.
4. Upload the four screenshots, the two promo tiles, and `store-assets/icon-128.png`.
5. Use the test steps in [`docs/reviewer-notes.md`](docs/reviewer-notes.md) for the reviewer notes or test instructions field.
6. Set the support email and developer contact details in the dashboard.

The listing text, privacy policy, and all images are drafts for this repository; review them under your own developer account before publishing.

---

## Customizing

- **Name and text:** search the project for `SnapField` and replace as needed. Update `manifest.json`, both HTML pages, aria labels, error text, README, and the privacy policy together.
- **Colors:** light and dark tokens live at the top of `popup.css` and `options.css`. The overlay colors are set in `createOverlay()` in `content.js`.
- **Icon:** edit `icons/icon.svg`, then rasterize it:
  ```bash
  npx --yes sharp-cli -i icons/icon.svg -o icons/icon128.png resize 128 128
  ```
  Repeat for 16, 32, and 48. Copy the 128 file to `store-assets/icon-128.png`.
- **Shortcut:** change `commands._execute_action.suggested_key` in `manifest.json`. Chrome may still leave it unassigned if the combination is taken.
- **Store images:** `store-assets/` contains the finished PNGs. Regenerate them from fresh UI captures if the product changes.

### Deliberate limits and possible next steps

- **No `chrome.storage.sync` yet.** All storage access is isolated in `lib/common.js`, so a sync mode can be added later. It needs merge and quota handling and a privacy review update, which is why it is not enabled now.
- **No rich-text frameworks.** Editors that use canvas or custom non-DOM widgets (for example some online document editors) are not supported beyond plain `contenteditable`.
- **No automatic submission.** SnapField fills fields; it never clicks Submit or sends anything.
- **No cloud backup.** Use **Export a backup** and store the JSON file wherever you keep sensitive data.
- **No auto-save of typed page values.** Values are saved only when you add or edit them in the options page.
- **No cross-origin frame access beyond `activeTab`.** That is a deliberate consequence of not requesting broad host permissions.

---

## License

No license file is included in this repository. Add a license before redistributing or publishing under your own name.
