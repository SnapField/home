# Chrome Web Store listing — SnapField

Copy-ready text and answers for the Chrome Web Store Developer Dashboard. Review each item under your own developer account before submitting.

---

## 1. Store listing fields

| Field | Value |
| --- | --- |
| Item name | `SnapField — Private Form Filler` |
| Short name (manifest) | `SnapField` |
| Category | Productivity |
| Language | English (United States) |
| Pricing | Free to install; 7-day trial, then $5/month for form filling |
| Visibility | Public (or Unlisted while testing) |
| Support email | thankslp05@gmail.com |
| Website (optional) | https://snapfield.github.io/home/ |
| Privacy policy URL | https://github.com/SnapField/home/blob/main/PRIVACY.md |

### Short description (max 132 characters)

```text
Fill forms by dragging, clicking, or right-clicking saved values. Your data stays on your device.
```

### Detailed description

```text
Stop retyping the same details into every web form. SnapField saves the values you use most and puts them one drag away from any form field.

Saved form values stay on your device. Start with a 7-day free trial, then $5/month. Billing is handled by Pocketflow through a secure SnapField backend; no saved form values are sent to it.

FILL FORMS YOUR WAY
• Drag a saved value by its handle and drop it on any form field. The target is outlined while you drag.
• Click a value to insert it into the field you last focused, or click the copy icon to copy it.
• Right-click a value in the popup for Insert, Copy, and Manage fields.
• Right-click an editable field on a page, open SnapField, and pick a saved value.
• Open the small drag window when you want to fill several fields without the popup closing.
• A success toast confirms every fill.

SMART SUGGESTIONS
• Focus an empty field and SnapField reads its label.
• When a value in your active profile is a confident match, a small chip offers Insert.
• Suggestions never overwrite text you already entered. Turn them off at any time.

PROFILES AND FIELDS
• Keep separate profiles for Personal, Work, or anything else.
• Add unlimited custom fields with your own labels and values.
• Search and filter values in the popup. Reorder fields in Options.
• Switch profiles from the popup dropdown or the Options page.

WORKS WITH MODERN FORMS
• Text, email, phone, number, date, and time inputs.
• Textareas, dropdowns, checkboxes, radio groups, and contenteditable areas.
• Fields inside open shadow roots, same-origin iframes, and forms that add fields after the page loads.

PRIVATE BY DESIGN
• Values are stored in Chrome's local extension storage on this device.
• The billing service receives only a random installation ID and subscription status data; saved values remain local.
• No analytics or remote code. A narrow, optional billing permission is requested only when you start checkout.
• No general website access: SnapField works only on the tab where you invoke it.
• Password and file fields are never filled. Values are checked against field length limits.
• Export your data as JSON, import a backup, or reset everything in one place.

MINIMAL PERMISSIONS
SnapField asks for storage, activeTab, scripting, and contextMenus, plus a user-granted optional host permission for the billing backend. Each is explained in the listing's privacy section.

LIGHT AND DARK
Follow the system theme or pick Light or Dark in Options. The popup and Options page adapt.

GOOD TO KNOW
• SnapField fills fields; it never clicks Submit or sends saved values to SnapField's billing service.
• Chrome does not allow extensions to fill fields on chrome:// pages, the Chrome Web Store, or the built-in PDF viewer. Copy and search still work there.
• After installing or updating the extension, reload an already-open tab if the first fill does not respond.
```

Keep the listing free of keyword lists, competitor names, unverifiable claims, and time-sensitive promises. Mention only features that the submitted package contains.

---

## 2. Screenshots

Upload in this order. All are 1280 × 800 PNG, 24-bit RGB, no transparency, in `store-assets/`.

| Order | File | Caption |
| --- | --- | --- |
| 1 | `screenshot-1.png` | Fill any form. Keep your data on your device. |
| 2 | `screenshot-2.png` | Drag a value onto a field. The target is outlined as you drag. |
| 3 | `screenshot-3.png` | Focus an empty field and get a smart suggestion for the active profile. |
| 4 | `screenshot-4.png` | Your data stays in local browser storage. Export, import, or erase it any time. |

The captions are for your records; the Chrome Web Store does not show per-screenshot captions in the gallery.

Screenshot notes:

- Screenshot 1 shows the popup, a filled demo application form, and the success toast.
- Screenshot 2 shows the real drop-target highlight on a Company field while dragging a value from the popup.
- Screenshot 3 shows the suggestion chip **Use "Company"?** below the focused field.
- Screenshot 4 shows the Options page in dark mode with the privacy and backup controls visible.
- The demo employer "Northwind Studio" and the sample person "Alex Morgan" are fictional. Replace the captures if you localize or rebrand.

---

## 3. Promotional images and icon

| Asset | File | Size | Notes |
| --- | --- | --- | --- |
| Store icon | `store-assets/icon-128.png` | 128 × 128 PNG | Same file as `icons/icon128.png` |
| Small promo tile | `store-assets/promo-small-440x280.png` | 440 × 280 PNG, RGB | Used in store collections |
| Marquee promo tile | `store-assets/promo-marquee-1400x560.png` | 1400 × 560 PNG, RGB | Used on the store home page and category carousels |

All store images are original artwork created for this project. No stock photos, third-party logos, or trademarked characters are used.

---

## 4. Permission justifications (Privacy practices tab)

Paste the matching text into each justification field.

### `storage`

```text
SnapField stores the user's saved form values (profile names, field labels and values, and display/suggestion settings) in chrome.storage.local so the popup, options page, and service worker can show and insert them. The data stays on the device and is never transmitted. The storage permission is also used to watch for changes so open views stay in sync.
```

### `activeTab`

```text
SnapField reads and fills form fields only on the tab the user is viewing, and only after the user opens the popup, uses the page context menu, or uses the extension shortcut. activeTab provides temporary access to that tab, so SnapField does not need broad host permissions or access to every website. Access is used to find the focused field, detect drop targets, show the drag highlight and suggestion chip, and write the selected value.
```

### `scripting`

```text
SnapField injects its own bundled content script (content.js) into the active tab on demand. The script detects form fields, draws the drag highlight and suggestion chip, and writes the user-selected value into the chosen field using native DOM setters and input/change events. No remote code is loaded or executed.
```

### `contextMenus`

```text
SnapField adds a "SnapField" submenu to the right-click menu of editable form fields. The submenu lists the user's saved values so the user can fill the field they right-clicked with one selection. The menu is rebuilt locally when the user's data changes.
```

### Host permissions

No general host permissions are requested. The single optional billing backend origin is requested only after the user starts billing. The extension relies on activeTab, granted only when the user invokes it on the current tab.

---

## 5. Remote code

**Does the extension use remote code?** No.

Ready explanation:

```text
No. All JavaScript, HTML, CSS, and images are included in the extension package. Billing API requests go only to the configured SnapField backend; no remote scripts or styles load, and the extension does not use eval, new Function, or dynamic code generation. Its Content Security Policy for extension pages allows scripts only from 'self'.
```

---

## 6. Privacy practices tab — data usage

Recommended answers, consistent with `PRIVACY.md` and the actual code:

- **Does this extension collect user data?** Yes: a random installation identifier and subscription status are processed for billing. Saved form values remain local.
- **Data types collected:** disclose financial/payment and account/subscription data as applicable in the Dashboard. Pocketflow processes payment details; the extension does not receive card numbers. Saved profiles and field values are not collected or transmitted.
- **Certifications:** check all three Limited Use certifications:
  - Data is not sold or transferred to third parties outside the approved use cases.
  - Data is not used or transferred for purposes unrelated to the item's single purpose.
  - Data is not used or transferred to determine creditworthiness or for lending purposes.
- **Privacy policy URL:** `https://github.com/SnapField/home/blob/main/PRIVACY.md`. The policy explains local form-data storage, billing metadata processed by the backend, and how to contact the publisher.
- **Chrome Web Store update (from January 2027):** Google announced that the Dashboard will offer an "I do not collect any user data" option and will ask for a privacy policy URL even when that option is selected. Select that option if the Dashboard shows it, and still add the privacy policy URL.

### Single purpose description

```text
SnapField lets a user save form values such as name, email, phone, company, and address on their device, then insert a saved value into a form field on a web page by drag and drop, by clicking, or from a right-click menu.
```

### Storage justification on the privacy tab

```text
The extension stores saved form values locally. A random installation identifier and subscription status are processed for billing; Pocketflow processes payment details. The extension does not receive card numbers or send saved form values to the billing service.
```

---

## 7. Test instructions for reviewers

```text
No account or sign-in is needed.

1. Install SnapField from the test package. The options page opens on first install with an example profile (six sample values).
2. Optionally add or edit values in Options. Changes save automatically.
3. In Options, click **Start free trial** and grant the optional billing permission. Complete the Pocketflow test checkout and wait for the signed webhook to update subscription status; use **Refresh status** if needed.
4. Open any normal http:// or https:// page that has a form, for example a simple contact form on a test site, and click into a text field.
5. Click the SnapField toolbar icon (or press Ctrl+Shift+Y on Windows/Linux, Command+Shift+Y on macOS). The "Insert target" bar shows the label of the focused field.
6. Click a value card to fill that field, drag the card's handle onto another field, or click the copy icon. A toast confirms each fill.
7. Right-click a value card to see Insert, Copy, and Manage fields.
8. Click the small drag-window button in the popup header to open a window that stays open while dragging.
9. Focus an empty field whose label matches a value in the active profile (for example "Company"). A chip offers Insert. Toggle suggestions in Options to turn this off.
10. Right-click an editable field on a page, open the SnapField submenu, and pick a value.
11. Open Options to add, rename, or delete profiles and fields, change theme and suggestions, export a JSON backup, import it, and use Reset SnapField.

The Pocketflow offer and backend must be configured for test mode before this checkout test. On chrome:// pages, the Chrome Web Store, or the built-in PDF viewer, the popup explains that filling is unavailable and keeps copy and search usable. This is expected Chrome behavior, not a defect.
```

---

## 8. Pre-submission checklist

- [ ] Upload `dist/snapfield-1.0.0.zip` from `npm run build` (the ZIP contains only runtime files).
- [ ] Confirm the uploaded package has version `1.0.0` and only its single optional billing backend origin.
- [ ] Host `PRIVACY.md` at a public HTTPS URL and fill in the publisher/contact placeholders.
- [ ] Paste the short and detailed descriptions above.
- [ ] Upload the four 1280 × 800 screenshots in order, plus the 440 × 280 small promo tile and the 1400 × 560 marquee tile.
- [ ] Upload `store-assets/icon-128.png` as the store icon.
- [ ] Paste each permission justification, the remote-code answer, the single purpose statement, and the privacy practices answers.
- [ ] Select the Productivity category, English (US), Free.
- [ ] Add a support email and privacy policy URL.
- [ ] Set the mature content setting to No (SnapField has no mature content and is not directed to children under 13).
- [ ] Run `npm run verify` one last time and load the unpacked folder in a fresh Chrome profile.
- [ ] Do a manual toolbar-click test on a real website (activeTab is granted by that click).
- [ ] Check screenshots and listing text one final time for accurate claims and no placeholder text.
- [ ] Submit for review.
