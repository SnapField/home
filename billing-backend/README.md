# SnapField billing backend

This is a dependency-free set of Vercel serverless functions for the Chrome extension. It creates Pocketflow checkout sessions, verifies signed subscription webhooks, and stores entitlements in Vercel KV. The Pocketflow API key and webhook secret remain server-side.

## Configure Pocketflow

Use the subscription offer from the hosted checkout link provided for SnapField. Confirm in Pocketflow that it is **$5 USD per month with a 7-day free trial**. The trial length and price are configured on the Pocketflow offer; the extension cannot override them.

Register a webhook in Pocketflow for:

- `customer.subscription.created`
- `customer.subscription.updated`
- `customer.subscription.pause`
- `customer.subscription.resumed`
- `customer.subscription.deleted`

Point it to `https://<your-vercel-domain>/api/pocketsflow/webhook`, then save its signing secret in Vercel.

## Deploy to Vercel

1. Create a Vercel project from this repository and set its **Root Directory** to `billing-backend`.
2. Add a Vercel KV store and connect it to the project. The runtime expects `KV_REST_API_URL` and `KV_REST_API_TOKEN`.
3. Add these server-only environment variables:

   | Variable | Value |
   | --- | --- |
   | `POCKETSFLOW_API_KEY` | A newly rotated Pocketflow API key. Never use the key previously shared in chat. |
   | `POCKETSFLOW_SUBSCRIPTION_ID` | `6b3371b9e6fd155dae501390` |
   | `POCKETSFLOW_WEBHOOK_SECRET` | The secret for the webhook configured above |
   | `KV_REST_API_URL` | Vercel KV REST URL |
   | `KV_REST_API_TOKEN` | Vercel KV REST token |
   | `APP_URL` | `https://snapfield.github.io/home/` (optional return page) |

4. Deploy. Set `lib/billing.js` in the extension to the project's HTTPS origin, and set that same origin in `manifest.json` and `scripts/check.mjs`. The current source uses `https://snapfield-billing.vercel.app` as the project domain.
5. Add the webhook URL in Pocketflow after the domain is live. Confirm that test checkout, trial activation, renewal/update, cancellation, and status refresh all work before enabling live payments.

The checkout endpoint always selects the configured offer server-side; it accepts only a random installation ID from the extension. It does not accept a client-supplied product, price, trial, or redirect URL.

## Endpoints

- `POST /api/billing/checkout` with `{ "installationId": "<UUID>" }` returns a Pocketflow-hosted checkout URL.
- `GET /api/billing/status?installationId=<UUID>` returns verified entitlement state.
- `POST /api/pocketsflow/webhook` accepts only timestamped `X-Pocketsflow-Signature-V2` signatures over the raw request body. Events are deduplicated and stale updates are ignored.

No profile labels or saved form values are sent to the billing backend.
