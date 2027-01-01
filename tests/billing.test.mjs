import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createCheckout, verifyWebhookSignature } = require('../billing-backend/lib/pocketsflow.js');
const { applySubscriptionEvent, getEntitlement } = require('../billing-backend/lib/subscriptions.js');

test('Pocketflow V2 signatures require a matching body and recent timestamp', () => {
  const secret = 'whsec_test_secret';
  const body = Buffer.from('{"id":"evt_1"}');
  const timestamp = 1_800_000_000;
  const signature = createHmac('sha256', secret)
    .update(`${timestamp}.`)
    .update(body)
    .digest('hex');
  const header = `t=${timestamp},v1=${signature}`;

  assert.equal(verifyWebhookSignature(body, header, secret, timestamp), true);
  assert.equal(verifyWebhookSignature(Buffer.from('{"id":"evt_2"}'), header, secret, timestamp), false);
  assert.equal(verifyWebhookSignature(body, header, secret, timestamp + 301), false);
  assert.equal(verifyWebhookSignature(body, `t=${timestamp},v1=deadbeef`, secret, timestamp), false);
});

test('checkout uses the server-configured offer and installation reference', async () => {
  const originalFetch = globalThis.fetch;
  const originalApiKey = process.env.POCKETSFLOW_API_KEY;
  const originalOfferId = process.env.POCKETSFLOW_SUBSCRIPTION_ID;
  let requestUrl;
  let requestInit;

  process.env.POCKETSFLOW_API_KEY = 'pk_test_example';
  process.env.POCKETSFLOW_SUBSCRIPTION_ID = 'offer_server_selected';
  globalThis.fetch = async (url, init) => {
    requestUrl = url.toString();
    requestInit = init;
    return new Response(JSON.stringify({ url: 'https://snapfield.pocketsflow.com/checkout/session' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  };

  try {
    const url = await createCheckout({
      installationId: '51dd9f6b-bd56-4d4d-a1a8-19b08577dcef',
      successUrl: 'https://snapfield.github.io/home/?billing=success',
      cancelUrl: 'https://snapfield.github.io/home/?billing=cancel'
    });

    assert.equal(url, 'https://snapfield.pocketsflow.com/checkout/session');
    assert.equal(requestUrl, 'https://api.pocketsflow.com/checkout/sessions');
    assert.equal(requestInit.headers.Authorization, 'Bearer pk_test_example');
    const body = JSON.parse(requestInit.body);
    assert.equal(body.productId, 'offer_server_selected');
    assert.equal(body.clientReferenceId, '51dd9f6b-bd56-4d4d-a1a8-19b08577dcef');
    assert.equal('price' in body, false);
    assert.equal('trialDays' in body, false);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalApiKey === undefined) delete process.env.POCKETSFLOW_API_KEY;
    else process.env.POCKETSFLOW_API_KEY = originalApiKey;
    if (originalOfferId === undefined) delete process.env.POCKETSFLOW_SUBSCRIPTION_ID;
    else process.env.POCKETSFLOW_SUBSCRIPTION_ID = originalOfferId;
  }
});

test('signed subscription events grant, revoke, and cannot revive canceled access', async () => {
  const originalFetch = globalThis.fetch;
  const originalUrl = process.env.KV_REST_API_URL;
  const originalToken = process.env.KV_REST_API_TOKEN;
  const originalOfferId = process.env.POCKETSFLOW_SUBSCRIPTION_ID;
  const records = new Map();
  process.env.KV_REST_API_URL = 'https://kv.example.test';
  process.env.KV_REST_API_TOKEN = 'test-token';
  process.env.POCKETSFLOW_SUBSCRIPTION_ID = 'offer_server_selected';

  globalThis.fetch = async (_url, init) => {
    const command = JSON.parse(init.body);
    if (command[0] === 'GET') {
      return new Response(JSON.stringify({ result: records.get(command[1]) || null }), { status: 200 });
    }
    if (command[0] === 'EVAL') {
      const eventKey = command[3];
      const subscriptionKey = command[4];
      const entitlementKey = command[5];
      const incoming = JSON.parse(command[7]);
      if (records.has(eventKey)) return new Response(JSON.stringify({ result: 0 }), { status: 200 });
      const existingRaw = records.get(subscriptionKey);
      const existing = existingRaw ? JSON.parse(existingRaw) : null;
      if (
        existing &&
        (existing.final ||
          Number(existing.eventCreated) > Number(incoming.eventCreated) ||
          (Number(existing.eventCreated) === Number(incoming.eventCreated) && incoming.active && !existing.active) ||
          existing.installationId !== incoming.installationId)
      ) {
        records.set(eventKey, '1');
        return new Response(JSON.stringify({ result: 0 }), { status: 200 });
      }
      records.set(eventKey, '1');
      records.set(subscriptionKey, command[7]);
      records.set(entitlementKey, command[7]);
      return new Response(JSON.stringify({ result: 1 }), { status: 200 });
    }
    throw new Error(`Unexpected KV command: ${command[0]}`);
  };

  const created = {
    id: 'evt_created',
    type: 'customer.subscription.created',
    created: 1_800_000_000,
    clientReferenceId: '51dd9f6b-bd56-4d4d-a1a8-19b08577dcef',
    subscriptionCustomerId: 'sub_customer_1',
    subscription: { id: 'offer_server_selected' },
    subscriptionCustomer: { active: true, status: 'trialing' }
  };
  const deleted = {
    id: 'evt_deleted',
    type: 'customer.subscription.deleted',
    created: 1_800_000_100,
    subscriptionCustomerId: 'sub_customer_1',
    subscription: { id: 'offer_server_selected' }
  };

  try {
    assert.deepEqual(await applySubscriptionEvent(created), { applied: true });
    assert.deepEqual(await getEntitlement('51dd9f6b-bd56-4d4d-a1a8-19b08577dcef'), {
      active: true,
      status: 'trialing',
      cancelAtPeriodEnd: false,
      portalUrl: null,
      updatedAt: new Date(created.created * 1000).toISOString()
    });

    assert.deepEqual(await applySubscriptionEvent(deleted), { applied: true });
    assert.deepEqual(await getEntitlement('51dd9f6b-bd56-4d4d-a1a8-19b08577dcef'), {
      active: false,
      status: 'canceled',
      cancelAtPeriodEnd: false,
      portalUrl: null,
      updatedAt: new Date(deleted.created * 1000).toISOString()
    });
    assert.deepEqual(await applySubscriptionEvent({
      ...created,
      id: 'evt_late_recovery',
      created: 1_800_000_200,
      subscriptionCustomer: { active: true, status: 'active' }
    }), { applied: false });
  } finally {
    globalThis.fetch = originalFetch;
    if (originalUrl === undefined) delete process.env.KV_REST_API_URL;
    else process.env.KV_REST_API_URL = originalUrl;
    if (originalToken === undefined) delete process.env.KV_REST_API_TOKEN;
    else process.env.KV_REST_API_TOKEN = originalToken;
    if (originalOfferId === undefined) delete process.env.POCKETSFLOW_SUBSCRIPTION_ID;
    else process.env.POCKETSFLOW_SUBSCRIPTION_ID = originalOfferId;
  }
});
