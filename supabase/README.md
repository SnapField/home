# SnapField billing on Supabase

The Supabase project origin is `https://fccoquosjbxrripjozql.supabase.co`. The `/rest/v1/` suffix you shared is the PostgREST API route; the Edge Function URL uses `/functions/v1/`.

## Dashboard setup from a phone

1. In Supabase, open **SQL Editor → New query**. Copy all of `migrations/20270101000000_billing.sql` from this repository's `deploy/supabase-billing` branch and run it. It creates private entitlement/event tables and a transactional webhook function.
2. Open **Edge Functions → Deploy a new function → Via Editor**. Name it `snapfield-billing`, replace the starter source with all of `functions/snapfield-billing/index.js`, and deploy.
3. In the function's settings, turn off **Verify JWT**. Pocketflow's webhook and the extension use signed/validated application requests, not Supabase user login JWTs.
4. Open **Edge Function Secrets** in the project dashboard and add:

   | Name | Value |
   | --- | --- |
   | `POCKETSFLOW_API_KEY` | A newly rotated Pocketflow API key. Keep it private; do not send it in chat. |
   | `POCKETSFLOW_SUBSCRIPTION_ID` | `6b3371b9e6fd155dae501390` |
   | `POCKETSFLOW_WEBHOOK_SECRET` | The signing secret shown by Pocketflow when configuring the webhook |
   | `APP_URL` | `https://snapfield.github.io/home/` |

   Supabase provides the function's own database URL and server-only secret API key automatically; this function reads those only inside the Edge Function. It does not need a Supabase key pasted into source code.

5. In Pocketflow, set the webhook endpoint to:
   `https://fccoquosjbxrripjozql.supabase.co/functions/v1/snapfield-billing/webhook`

   Select `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.pause`, `customer.subscription.resumed`, and `customer.subscription.deleted`.
6. Confirm the Pocketflow offer itself is **$5 USD/month with a 7-day free trial**.
7. Test this URL in a browser:
   `https://fccoquosjbxrripjozql.supabase.co/functions/v1/snapfield-billing/status?installationId=123e4567-e89b-42d3-a456-426614174000`

   Expected response for a new ID: `{"active":false,"status":"inactive","portalUrl":null}`. A “Hello World” or Supabase JWT error means the deployed function/configuration is not ready yet.

The extension expects the same project origin and function route. Update the website/download only after status verification, signed webhook delivery, test checkout, and cancellation have all worked.

## Function routes

- `POST /checkout` with `{ "installationId": "<UUID>" }` creates a Pocketflow checkout session using the fixed server-side offer.
- `GET /status?installationId=<UUID>` reads the server-verified entitlement.
- `POST /webhook` verifies Pocketflow's timestamped V2 signature, then calls the transactional Postgres function for deduplication and stale-event protection.

Saved form values and labels never leave the extension.
