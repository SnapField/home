# SnapField Privacy Policy

**Effective date:** 27 December 2026

SnapField is a Chrome extension that fills web forms with values you save. This policy explains what SnapField does with your information. In short: **it keeps your data on your device and does not send it anywhere.**

## 1. Who this policy is for

This policy applies to:

- The SnapField browser extension, its popup, and its options page.
- The SnapField website at https://snapfield.github.io/home/.

It does not apply to websites where you use SnapField. Those websites have their own privacy policies.

**Publisher (data controller):** SnapField, the project at https://github.com/SnapField/home

**Contact:** https://github.com/SnapField/home/issues (public issue tracker), or the support email shown on the SnapField Chrome Web Store listing.

## 2. Information SnapField stores

When you add or edit data, SnapField saves the following in Chrome's local extension storage on your device (`chrome.storage.local`):

- Profile names and the profile you selected as active.
- Field labels and field values you enter, such as a name, email address, phone number, company, or other text.
- Settings: appearance theme, whether smart suggestions are on, and whether the example-data banner is hidden.

These values are provided by you. SnapField does not collect them automatically from web pages. SnapField does not use `chrome.storage.sync`, so this data is not synced to your Google account or to other devices.

Chrome extension local storage is not encrypted. It sits inside your Chrome profile on your computer. Anyone who can access your device or Chrome profile may be able to read it. Do not store passwords, payment card numbers, or other secrets you would not keep in a local file.

## 3. Information SnapField reads from web pages

SnapField works only on the tab where you invoke it. When you open the popup, use the page context menu, use the extension shortcut, or click a site's form field after enabling suggestions, SnapField may read the following from that page in order to fill forms:

- The focused or selected form field, its label, nearby text, input type, autocomplete hint, name, and placeholder.
- Whether a field is editable and its length limit.
- The labels of form fields on the page so it can offer to fill a field under your pointer.

This page information is used in memory to detect a field and match it to a saved value. It is not saved to storage, not sent to a server, and not used for advertising or profiling. It disappears when the page or extension context is closed.

SnapField's fill engine runs in a content script that is injected on demand into the active tab when you invoke the extension. The manifest has no `content_scripts` entry and no host permissions, so the script does not run automatically on websites you have not chosen to use it on.

## 4. What SnapField does with your information

SnapField uses your saved values only to:

- Display them in the popup and options page.
- Insert a value you choose into a form field on a page, by drag and drop, click, right-click menu, or an accepted suggestion.
- Copy a value you choose to your clipboard.
- Include your values in an export file when you click **Export a backup**.

SnapField does not:

- Sell or rent your data.
- Share your data with advertisers, data brokers, analytics providers, or any other third party.
- Use your data to determine creditworthiness or for lending purposes.
- Use your data for any purpose unrelated to filling forms at your request.
- Read or collect your browsing history, cookies, keystrokes, or clipboard contents.
- Send any network request. The extension contains no analytics, telemetry, tracking pixels, remote scripts, or remote configuration.
- Execute remote code. All code is included in the installed extension package.

These commitments apply to all information obtained through the extension and are consistent with the Chrome Web Store User Data Policy, including the Limited Use requirements.

## 5. Cookies, analytics, and consent

- The SnapField website sets no cookies, stores nothing in your browser, and runs no analytics or trackers. It loads no external fonts, scripts, or images.
- The SnapField website is hosted on GitHub Pages. GitHub may keep standard server logs, such as IP addresses, for security and operation under the [GitHub Privacy Statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).
- The extension makes no network requests and uses no cookies.
- The extension stores your values only when you ask it to, for example when you add a value or import a backup. SnapField does not track you, so the website does not show a cookie banner and the extension does not show a consent prompt.
- SnapField does not use your data for advertising, profiling, or any other purpose.

## 6. Legal bases in the EEA and the UK

If the GDPR or the UK GDPR applies to SnapField, this is how we handle it:

- We do not receive or keep your personal data on any server. Your saved values stay in your browser on your device.
- The extension stores and uses your values only to do what you ask: save them, show them to you, and fill a field you choose. Under the GDPR and the UK GDPR, this is processing needed to provide the service you request (Article 6(1)(b)).
- We do not use your data for advertising, profiling, or any other purpose.
- If you send us a message (for example, in a GitHub issue), we use it only to answer you and to fix the issue. GitHub hosts that discussion under its own privacy statement. Do not post personal data in a public issue.
- You can stop the processing at any time by deleting your values or uninstalling the extension. This does not affect processing that already happened.

## 7. Your privacy rights

Depending on where you live, you may have rights over your personal data:

- **EEA (GDPR) and UK (UK GDPR):** access, correction, deletion, restriction, objection, data portability, and the right to withdraw consent. You also have the right to complain to a data protection authority. In the UK, this is the Information Commissioner's Office (ICO) at https://ico.org.uk/. In the EEA, it is the authority in your country.
- **California (CCPA/CPRA) and other US states:** to know, access, correct, or delete personal information, and to opt out of sale or sharing. SnapField does not sell or share personal information, does not use it for targeted advertising, and does not treat you differently if you use your rights. We hold no personal data on a server, so there is no data for us to sell or share, and no financial incentive is offered for your data.
- **How to use your rights:** Most rights you can use directly in the options page. You can view, change, or delete any value, export a copy, or click **Reset SnapField**. Uninstalling the extension removes its local storage. You can also contact us through the link in section 1. We may need to confirm what data we hold. In practice, we hold none.

## 8. Clipboard

When you click the copy button on a value card, SnapField writes that value to your system clipboard. SnapField does not read from your clipboard. The clipboard is managed by your operating system and other applications.

## 9. Permissions

SnapField requests four permissions:

| Permission | Purpose |
| --- | --- |
| `storage` | Store profiles, saved values, and settings locally on your device. |
| `activeTab` | Allow access to the current tab only when you invoke SnapField. This lets the extension inspect the focused field and fill it. Access ends when you navigate away or close the tab. |
| `scripting` | Inject the form-filling script into the active tab on demand. |
| `contextMenus` | Add the SnapField submenu when you right-click an editable form field. |

SnapField does not request host permissions, `tabs`, `cookies`, `history`, `webRequest`, or other browsing permissions.

## 10. Data sharing and disclosure

SnapField does not transmit your data, so it has nothing to share or disclose to third parties. It does not sell or share personal information, as "sale" and "share" are defined under California law. It does not disclose data to law enforcement or other authorities because it holds no server-side data.

Your browser or device provider may process data according to its own policies. Chrome may keep extension storage as part of your local browser profile and may include extension data in browser backups or sync features you enable at the browser level.

## 11. Retention and deletion

Your SnapField data stays in local extension storage until you delete it. You can:

- Edit or delete individual fields and profiles in the options page.
- Click **Reset SnapField** to erase all profiles and settings and restore the example profile.
- Uninstall the extension. Chrome removes local extension storage when an extension is uninstalled.
- Clear extension data through Chrome's site and extension settings.

Exported backup files are created only when you click **Export a backup**. They are saved wherever you choose. You control those files and should delete them when no longer needed.

SnapField has no server-side copies, so there is nothing to request from the developer after you delete your local data.

## 12. Children's privacy and age requirements

SnapField is a general-purpose form-filling tool for a general audience. It is not directed to children.

- **United States (COPPA):** SnapField is not directed to children under 13, and we do not knowingly collect personal information from children under 13. We do not collect personal information from anyone on a server.
- **EEA and the UK:** In the UK, the age at which a child can agree to an online service on their own is 13. In most EEA countries it is 16, unless the country has lowered it to 13, 14, or 15. SnapField is not aimed at children. If you are below that age, use SnapField only with the agreement and help of a parent or guardian.
- **What a parent or guardian can do:** You can delete everything SnapField saved in the options page with **Reset SnapField**, or uninstall the extension. We keep no copies.
- SnapField shows no ads, does not use tracking, and does not profile users of any age.

## 13. Security

SnapField is designed to reduce risk: it uses the minimum permissions needed for its single purpose, makes no network requests, loads no remote code, and includes a strict Content Security Policy for extension pages. No method of storage is completely secure. Protect access to your device and Chrome profile, and keep backups in a safe place.

## 14. International users and EU and UK representation

SnapField does not transfer data across borders because it does not send data off your device. The project is run from outside the EEA and the UK. It has not appointed an EU or UK data protection representative, because the extension keeps your data on your device and does not send it to us. If you use a managed browser profile whose administrator controls extension data, that administrator's policies may apply.

## 15. Changes to this policy

If this policy changes, the updated version will show a new effective date above. A material change will also be noted in the extension's release notes or listing before it takes effect. Continued use after an update means you accept the updated policy.

## 16. Contact

For privacy questions, use the contact shown in section 1: https://github.com/SnapField/home/issues, or the support email on the SnapField Chrome Web Store listing.
