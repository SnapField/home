# SnapField Privacy Policy

**Effective date:** 30 December 2026

SnapField is a Chrome extension that fills web forms with values you save. Your saved form values stay on your device. If you choose to start a trial or subscription, SnapField sends a random installation identifier and billing requests to its billing service; Pocketflow processes checkout and subscription payments.

## 1. Who this policy is for

This policy applies to:

- The SnapField browser extension, its popup, and its options page.
- The SnapField website at https://snapfield.github.io/home/.

It does not apply to websites where you use SnapField. Those websites have their own privacy policies.

**Publisher (data controller):** SnapField, the project at https://github.com/SnapField/home

**Contact:** thankslp05@gmail.com, or https://github.com/SnapField/home/issues (public issue tracker).

## 2. Information SnapField stores

When you add or edit data, SnapField saves the following in Chrome's local extension storage on your device (`chrome.storage.local`):

- Profile names and the profile you selected as active.
- Field labels and field values you enter, such as a name, email address, phone number, company, or other text.
- Settings: appearance theme, whether smart suggestions are on, and whether the example-data banner is hidden.

These values are provided by you. SnapField does not collect them automatically from web pages. SnapField does not use `chrome.storage.sync`, so this data is not synced to your Google account or to other devices.

After you choose **Start free trial**, the extension also saves a random installation identifier in `chrome.storage.local` to associate your browser installation with its subscription. The extension stores the subscription status and billing portal link only in memory; it does not store payment card details.

Chrome extension local storage is not encrypted. It sits inside your Chrome profile on your computer. Anyone who can access your device or Chrome profile may be able to read it. Do not store passwords, payment card numbers, or other secrets you would not keep in a local file.

## 3. Information SnapField reads from web pages

SnapField works only on the tab where you invoke it. When you open the popup, use the page context menu, use the extension shortcut, or click a site's form field after enabling suggestions, SnapField may read the following from that page in order to fill forms:

- The focused or selected form field, its label, nearby text, input type, autocomplete hint, name, and placeholder.
- Whether a field is editable and its length limit.
- The labels of form fields on the page so it can offer to fill a field under your pointer.

This page information is used in memory to detect a field and match it to a saved value. It is not saved to storage, not sent to a server, and not used for advertising or profiling. It disappears when the page or extension context is closed.

SnapField's fill engine runs in a content script that is injected on demand into the active tab when you invoke the extension. The manifest has no `content_scripts` entry or general website permissions, so the script does not run automatically on websites you have not chosen to use it. A separate optional billing origin is requested only when you choose the billing action.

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
- Send your saved profile names, field labels, field values, browsing history, or page contents to SnapField's billing service or Pocketflow.
- Use analytics, telemetry, tracking pixels, remote scripts, or remote configuration.
- Execute remote code. All code is included in the installed extension package.

When you start checkout or refresh billing status, the extension contacts the SnapField billing backend. It sends a random installation identifier, not your saved form data. The backend creates a Pocketflow-hosted checkout session and receives signed subscription status events from Pocketflow. The backend stores the installation identifier, Pocketflow subscription reference, subscription state, event identifiers, and (when provided) a Pocketflow billing-portal URL. Pocketflow processes checkout, payment details, recurring charges, and renewals under its own privacy terms. SnapField does not receive your card number.

The backend runs as a Supabase Edge Function and stores subscription records in the project's Supabase Postgres database. These records are retained while needed to manage and verify subscriptions; contact SnapField to request access or deletion. The extension checks this service before allowing form filling. If status cannot be verified, form filling remains disabled. Copying, editing, and exporting locally stored data remain available.

These commitments apply to all information obtained through the extension and are consistent with the Chrome Web Store User Data Policy, including the Limited Use requirements.

## 5. Cookies, analytics, and consent

- The SnapField website sets no cookies, stores nothing in your browser, and runs no analytics or trackers. It loads no external fonts, scripts, or images.
- The SnapField website is hosted on GitHub Pages. GitHub may keep standard server logs, such as IP addresses, for security and operation under the [GitHub Privacy Statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).
- The extension makes billing requests only after you opt in to starting a trial or subscription. It contacts only the configured SnapField billing backend; it does not use cookies, analytics, or remote code.
- The extension stores your values only when you ask it to, for example when you add a value or import a backup. SnapField does not track you, so the website does not show a cookie banner and the extension does not show a consent prompt.
- SnapField does not use your data for advertising, profiling, or any other purpose.

## 6. Legal bases in the EEA and the UK

If the GDPR or the UK GDPR applies to SnapField, this is how we handle it:

- We do not receive or keep your saved form values on any server. Billing records associated with a random installation identifier are processed by our Supabase-hosted billing backend; Pocketflow processes payment and subscription data.
- The extension stores and uses your values only to do what you ask: save them, show them to you, and fill a field you choose. Under the GDPR and the UK GDPR, this is processing needed to provide the service you request (Article 6(1)(b)).
- We do not use your data for advertising, profiling, or any other purpose.
- If you send us a message (for example, in a GitHub issue), we use it only to answer you and to fix the issue. GitHub hosts that discussion under its own privacy statement. Do not post personal data in a public issue.
- You can stop the processing at any time by deleting your values or uninstalling the extension. This does not affect processing that already happened.

## 7. Your privacy rights

Depending on where you live, you may have rights over your personal data:

- **EEA (GDPR) and UK (UK GDPR):** access, correction, deletion, restriction, objection, data portability, and the right to withdraw consent. You also have the right to complain to a data protection authority. In the UK, this is the Information Commissioner's Office (ICO) at https://ico.org.uk/. In the EEA, it is the authority in your country.
- **California (CCPA/CPRA) and other US states:** to know, access, correct, or delete personal information, and to opt out of sale or sharing. SnapField does not sell personal information or use it for targeted advertising.
- **How to use your rights:** You can view, change, or delete saved values and export a copy from Options. Contact SnapField through the link in section 1 for requests about billing records; we may need the installation identifier to locate them.

## 8. Clipboard

When you click the copy button on a value card, SnapField writes that value to your system clipboard. SnapField does not read from your clipboard. The clipboard is managed by your operating system and other applications.

## 9. Permissions

SnapField requests four core permissions and one optional billing host permission:

| Permission | Purpose |
| --- | --- |
| `storage` | Store profiles, saved values, and settings locally on your device. |
| `activeTab` | Allow access to the current tab only when you invoke SnapField. This lets the extension inspect the focused field and fill it. Access ends when you navigate away or close the tab. |
| `scripting` | Inject the form-filling script into the active tab on demand. |
| `contextMenus` | Add the SnapField submenu when you right-click an editable form field. |
| Optional host `https://fccoquosjbxrripjozql.supabase.co/*` | Contact the billing backend to start checkout or verify subscription status. Chrome asks for this permission only when you choose the trial/subscription action. |

SnapField does not request general website access, `tabs`, `cookies`, `history`, `webRequest`, or other browsing permissions.

## 10. Data sharing and disclosure

SnapField does not transmit saved form values. Billing requests and subscription records are processed by the SnapField billing backend hosted on Supabase, while Pocketflow handles checkout, payment details, recurring billing, and subscription webhooks. SnapField does not sell personal information or share it for targeted advertising.

Your browser or device provider may process data according to its own policies. Chrome may keep extension storage as part of your local browser profile and may include extension data in browser backups or sync features you enable at the browser level.

## 11. Retention and deletion

Your SnapField data stays in local extension storage until you delete it. You can:

- Edit or delete individual fields and profiles in the options page.
- Click **Reset SnapField** to erase all profiles and settings and restore the example profile.
- Uninstall the extension. Chrome removes local extension storage when an extension is uninstalled.
- Clear extension data through Chrome's site and extension settings.

Exported backup files are created only when you click **Export a backup**. They are saved wherever you choose. You control those files and should delete them when no longer needed.

Deleting local extension data or uninstalling the extension removes the local installation identifier, but does not delete the server-side billing record or cancel an active subscription. Cancel through the billing portal, and contact SnapField to request deletion of billing records after subscription administration is no longer required.

## 12. Children's privacy and age requirements

SnapField is a general-purpose form-filling tool for a general audience. It is not directed to children.

- **United States (COPPA):** SnapField is not directed to children under 13, and we do not knowingly collect personal information from children under 13.
- **EEA and the UK:** In the UK, the age at which a child can agree to an online service on their own is 13. In most EEA countries it is 16, unless the country has lowered it to 13, 14, or 15. SnapField is not aimed at children. If you are below that age, use SnapField only with the agreement and help of a parent or guardian.
- **What a parent or guardian can do:** You can delete everything SnapField saved in the options page with **Reset SnapField**, or uninstall the extension. We keep no copies.
- SnapField shows no ads, does not use tracking, and does not profile users of any age.

## 13. Security

SnapField is designed to reduce risk: it uses the minimum permissions needed for its single purpose, requests billing-server access only after user action, loads no remote code, and includes a strict Content Security Policy for extension pages. The billing backend verifies timestamped Pocketflow webhook signatures and keeps the Pocketflow API key server-side. No method of storage is completely secure. Protect access to your device and Chrome profile, and keep backups in a safe place.

## 14. International users and EU and UK representation

Saved form values stay on your device. Billing identifiers and subscription records may be processed by Supabase and Pocketflow in the regions where their services operate. See their privacy terms for details. The project is run from outside the EEA and the UK. It has not appointed an EU or UK data protection representative. If you use a managed browser profile whose administrator controls extension data, that administrator's policies may apply.

## 15. Changes to this policy

If this policy changes, the updated version will show a new effective date above. A material change will also be noted in the extension's release notes or listing before it takes effect. Continued use after an update means you accept the updated policy.

## 16. Contact

For privacy questions, email thankslp05@gmail.com, or use the issue tracker at https://github.com/SnapField/home/issues.
