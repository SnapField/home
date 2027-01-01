import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, webcrypto } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../supabase/functions/snapfield-billing/index.js', import.meta.url), 'utf8');

function createWorker(fetchMock, env = {}) {
  let handler;
  const context = {
    Deno: {
      env: { get: (name) => env[name] ?? null },
      serve: (value) => { handler = value; }
    },
    fetch: fetchMock,
    crypto: webcrypto,
    console,
    Request,
    Response,
    Headers,
    URL,
    URLSearchParams,
    TextEncoder,
    TextDecoder,
    Uint8Array,
    Number,
    JSON,
    Math,
    Set,
    Error,
    RangeError
  };
  vm.runInNewContext(source, context, { filename: 'supabase-billing.js' });
  return handler;
}

const installationId = '51dd9f6b-bd56-4d4d-a1a8-19b08577dcef';
const projectUrl = 'https://fccoquosjbxrripjozql.supabase.co';

test('Supabase status route reads only the matching installation entitlement', async () => {
  let url;
  const handler = createWorker(async (input) => {
    url = String(input);
    return Response.json([]);
  }, {
    SUPABASE_URL: projectUrl,
    SUPABASE_SECRET_KEYS: JSON.stringify({ default: 'service-secret' })
  });

  const response = await handler(new Request(
    `https://project.supabase.co/functions/v1/snapfield-billing/status?installationId=${installationId}`
  ));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    active: false,
    status: 'inactive',
    portalUrl: null
  });
  assert.match(url, /\/rest\/v1\/billing_entitlements\?/);
  assert.match(url, new RegExp(`installation_id=eq\\.${installationId}`));
});

test('checkout uses the fixed server-side Pocketflow offer', async () => {
  let checkoutBody;
  const handler = createWorker(async (input, init) => {
    assert.equal(String(input), 'https://api.pocketsflow.com/checkout/sessions');
    checkoutBody = JSON.parse(init.body);
    return Response.json({ url: 'https://snapfield.pocketsflow.com/checkout/session' });
  }, {
    POCKETSFLOW_API_KEY: 'test-pocketflow-key',
    POCKETSFLOW_SUBSCRIPTION_ID: 'offer-from-server',
    APP_URL: 'https://snapfield.github.io/home/'
  });

  const response = await handler(new Request(
    'https://project.supabase.co/functions/v1/snapfield-billing/checkout',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ installationId })
    }
  ));
  assert.equal(response.status, 200);
  assert.equal(checkoutBody.productId, 'offer-from-server');
  assert.equal(checkoutBody.clientReferenceId, installationId);
  assert.equal('price' in checkoutBody, false);
  assert.equal('trialDays' in checkoutBody, false);
  assert.equal((await response.json()).url, 'https://snapfield.pocketsflow.com/checkout/session');
});

test('webhook requires a valid timestamped signature before calling Postgres RPC', async () => {
  let databaseCalled = false;
  const handler = createWorker(async (input, init) => {
    databaseCalled = true;
    assert.equal(String(input), `${projectUrl}/rest/v1/rpc/apply_pocketsflow_event`);
    const body = JSON.parse(init.body);
    assert.equal(body.p_expected_subscription_id, 'offer-from-server');
    assert.equal(body.p_event.id, 'evt_test_1');
    return Response.json({ applied: true });
  }, {
    SUPABASE_URL: projectUrl,
    SUPABASE_SECRET_KEYS: JSON.stringify({ default: 'service-secret' }),
    POCKETSFLOW_SUBSCRIPTION_ID: 'offer-from-server',
    POCKETSFLOW_WEBHOOK_SECRET: 'webhook-secret'
  });
  const payload = JSON.stringify({ id: 'evt_test_1', type: 'customer.subscription.created' });
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createHmac('sha256', 'webhook-secret')
    .update(`${timestamp}.${payload}`)
    .digest('hex');
  const request = () => new Request(
    'https://project.supabase.co/functions/v1/snapfield-billing/webhook',
    {
      method: 'POST',
      headers: { 'X-Pocketsflow-Signature-V2': `t=${timestamp},v1=${signature}` },
      body: payload
    }
  );

  const response = await handler(request());
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, applied: true });
  assert.equal(databaseCalled, true);

  databaseCalled = false;
  const rejected = await handler(new Request(
    'https://project.supabase.co/functions/v1/snapfield-billing/webhook',
    {
      method: 'POST',
      headers: { 'X-Pocketsflow-Signature-V2': `t=${timestamp},v1=${'0'.repeat(64)}` },
      body: payload
    }
  ));
  assert.equal(rejected.status, 400);
  assert.equal(databaseCalled, false);
});
