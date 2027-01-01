# SnapField billing backend on Cloudflare

This Worker provides the Pocketflow checkout, status, and signed-webhook endpoints. A single SQLite-backed Durable Object serializes subscription updates and stores entitlements without an external KV provider.

## Deploy

1. Install Node.js, then install Wrangler: `npm install --global wrangler`.
2. From this directory, authenticate: `wrangler login`.
3. Create and deploy the Worker: `wrangler deploy`.
4. Set the server-side secrets:

   ```sh
   wrangler secret put POCKETSFLOW_API_KEY
   wrangler secret put POCKETSFLOW_SUBSCRIPTION_ID
   wrangler secret put POCKETSFLOW_WEBHOOK_SECRET
   wrangler secret put APP_URL
   ```

   For `POCKETSFLOW_SUBSCRIPTION_ID`, use `6b3371b9e6fd155dae501390`. Use a newly rotated API key; never reuse the key previously shared in chat. Set `APP_URL` to `https://snapfield.github.io/home/`.

5. In Pocketflow, confirm the subscription offer is **$5 USD/month with a 7-day free trial**. Configure its webhook to:
   `https://<your-worker-domain>/api/pocketsflow/webhook`

   Subscribe to `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.pause`, `customer.subscription.resumed`, and `customer.subscription.deleted`.
6. Put the webhook signing secret into Cloudflare with `wrangler secret put POCKETSFLOW_WEBHOOK_SECRET`, then deploy again.

The Worker URL is the `*.workers.dev` URL shown after deployment. Before releasing the extension, update its billing API origin and matching optional host permission from the Vercel placeholder to that URL. Test trial activation, renewal/update, cancellation, and status refresh before enabling live checkout.

Do not add API keys or webhook secrets to source files. The checkout endpoint chooses the subscription offer server-side; the extension can send only its random installation ID. No saved form values are sent to this backend.
