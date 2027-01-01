const EXTENSION_ORIGIN = /^chrome-extension:\/\/[a-p]{32}$/;
const DEFAULT_API_URL = 'https://api.pocketsflow.com';
const SIGNATURE_TOLERANCE_SECONDS = 300;
const EVENT_TTL_SECONDS = 2678400;
const SUBSCRIPTION_EVENTS = new Set([
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.pause',
  'customer.subscription.resumed',
  'customer.subscription.deleted'
]);

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers }
  });
}

function corsHeaders(request) {
  const origin = request.headers.get('Origin');
  const headers = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  };
  if (origin && EXTENSION_ORIGIN.test(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers.Vary = 'Origin';
  }
  return headers;
}

function validInstallationId(value) {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function validCustomerId(value) {
  return typeof value === 'string' &&
    value.length <= 256 &&
    /^[a-zA-Z0-9_-]+$/.test(value);
}

function validEventId(value) {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]+$/.test(value);
}

function safePocketsflowUrl(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname.endsWith('.pocketsflow.com')
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

async function verifyWebhookSignature(rawBody, header, secret) {
  if (!header || !secret) return false;
  let timestamp;
  const signatures = [];
  for (const item of header.split(',')) {
    const [key, ...parts] = item.split('=');
    const value = parts.join('=').trim();
    if (key.trim() === 't' && /^\d+$/.test(value)) timestamp = Number(value);
    if (key.trim() === 'v1' && /^[0-9a-f]{64}$/i.test(value)) signatures.push(value);
  }
  if (!Number.isSafeInteger(timestamp) ||
      Math.abs(Math.floor(Date.now() / 1000) - timestamp) > SIGNATURE_TOLERANCE_SECONDS) {
    return false;
  }

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify']
  );
  const message = new Uint8Array(new TextEncoder().encode(`${timestamp}.`).length + rawBody.byteLength);
  const prefix = new TextEncoder().encode(`${timestamp}.`);
  message.set(prefix, 0);
  message.set(new Uint8Array(rawBody), prefix.length);
  for (const signature of signatures) {
    const bytes = Uint8Array.from(signature.match(/.{2}/g), byte => parseInt(byte, 16));
    if (await crypto.subtle.verify('HMAC', key, bytes, message)) return true;
  }
  return false;
}

function storeStub(env) {
  const id = env.BILLING_STORE.idFromName('snapfield-subscriptions');
  return env.BILLING_STORE.get(id);
}

async function handleCheckout(request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'A valid JSON body is required.' }, 400);
  }
  if (!body || !validInstallationId(body.installationId)) {
    return json({ error: 'A valid installation ID is required.' }, 400);
  }
  if (!env.POCKETSFLOW_API_KEY || !env.POCKETSFLOW_SUBSCRIPTION_ID) {
    console.error('[billing] Pocketflow checkout is not configured.');
    return json({ error: 'Checkout is not configured.' }, 503);
  }

  try {
    const apiUrl = new URL('/checkout/sessions', env.POCKETSFLOW_API_URL || DEFAULT_API_URL);
    if (apiUrl.protocol !== 'https:') throw new Error('Pocketflow API must use HTTPS.');
    const appUrl = env.APP_URL || 'https://snapfield.github.io/home/';
    const response = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.POCKETSFLOW_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        productId: env.POCKETSFLOW_SUBSCRIPTION_ID,
        clientReferenceId: body.installationId.toLowerCase(),
        successUrl: `${appUrl}?billing=success`,
        cancelUrl: `${appUrl}?billing=cancel`,
        metadata: { product: 'snapfield' }
      })
    });
    if (!response.ok) throw new Error(`Pocketflow checkout returned HTTP ${response.status}.`);
    const payload = await response.json();
    const session = payload?.data && typeof payload.data === 'object' ? payload.data : payload;
    const checkoutUrl = safePocketsflowUrl(session?.url);
    if (!checkoutUrl) throw new Error('Pocketflow returned an invalid checkout URL.');
    return json({ url: checkoutUrl });
  } catch (error) {
    console.error('[billing] Checkout session could not be created.', error?.message);
    return json({ error: 'Could not start Pocketflow checkout. Please try again.' }, 502);
  }
}

async function handleStatus(request, env) {
  const installationId = new URL(request.url).searchParams.get('installationId');
  if (!validInstallationId(installationId)) {
    return json({ error: 'A valid installation ID is required.' }, 400);
  }
  const store = storeStub(env);
  return store.fetch(`https://billing-store/entitlement?installationId=${encodeURIComponent(installationId.toLowerCase())}`);
}

async function readLimitedBody(request, maxBytes) {
  const declaredLength = Number(request.headers.get('Content-Length'));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw new RangeError('Request body is too large.');
  }
  if (!request.body) return new Uint8Array();

  const reader = request.body.getReader();
  const chunks = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > maxBytes) {
      await reader.cancel();
      throw new RangeError('Request body is too large.');
    }
    chunks.push(value);
  }
  const body = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

async function handleWebhook(request, env) {
  let rawBody;
  try {
    rawBody = await readLimitedBody(request, 1024 * 1024);
  } catch (error) {
    if (error instanceof RangeError) return json({ error: 'Webhook payload is too large.' }, 413);
    throw error;
  }
  const signature = request.headers.get('X-Pocketsflow-Signature-V2');
  if (!await verifyWebhookSignature(rawBody, signature, env.POCKETSFLOW_WEBHOOK_SECRET)) {
    return json({ error: 'Invalid Pocketflow webhook signature.' }, 400);
  }

  let event;
  try {
    event = JSON.parse(new TextDecoder().decode(rawBody));
  } catch {
    return json({ error: 'Invalid webhook JSON.' }, 400);
  }
  const store = storeStub(env);
  return store.fetch('https://billing-store/apply-event', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(event)
  });
}

export default {
  async fetch(request, env) {
    const headers = corsHeaders(request);
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });

    let response;
    if (url.pathname === '/api/billing/checkout' && request.method === 'POST') {
      response = await handleCheckout(request, env);
    } else if (url.pathname === '/api/billing/status' && request.method === 'GET') {
      response = await handleStatus(request, env);
    } else if (url.pathname === '/api/pocketsflow/webhook' && request.method === 'POST') {
      response = await handleWebhook(request, env);
    } else {
      response = json({ error: 'Not found.' }, 404);
    }
    const responseHeaders = new Headers(response.headers);
    for (const [key, value] of Object.entries(headers)) responseHeaders.set(key, value);
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: responseHeaders
    });
  }
};

export class BillingStore {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/entitlement' && request.method === 'GET') {
      const installationId = url.searchParams.get('installationId');
      const state = await this.ctx.storage.get(`entitlement:${installationId}`);
      if (!state || typeof state !== 'object') {
        return json({ active: false, status: 'inactive', portalUrl: null });
      }
      return json({
        active: state.active === true,
        status: typeof state.status === 'string' ? state.status : 'inactive',
        cancelAtPeriodEnd: state.cancelAtPeriodEnd === true,
        portalUrl: safePocketsflowUrl(state.portalUrl),
        updatedAt: state.updatedAt || null
      });
    }
    if (url.pathname === '/apply-event' && request.method === 'POST') {
      let event;
      try {
        event = await request.json();
      } catch {
        return json({ error: 'Invalid webhook JSON.' }, 400);
      }
      try {
        const result = await this.applySubscriptionEvent(event);
        return json({ ok: true, ...result });
      } catch (error) {
        console.error('[billing] Signed webhook could not be applied.', error?.message);
        return json({ error: 'Webhook processing failed; Pocketflow may retry.' }, 503);
      }
    }
    return json({ error: 'Not found.' }, 404);
  }

  async applySubscriptionEvent(event) {
    if (!event || event.test === true || !SUBSCRIPTION_EVENTS.has(event.type)) {
      return { ignored: true };
    }
    const expectedSubscriptionId = this.env.POCKETSFLOW_SUBSCRIPTION_ID;
    const customerId = typeof event.subscriptionCustomerId === 'string'
      ? event.subscriptionCustomerId
      : event.subscription?.customerId;
    if (
      !expectedSubscriptionId ||
      event.subscription?.id !== expectedSubscriptionId ||
      !validCustomerId(customerId) ||
      !validEventId(event.id) ||
      !Number.isSafeInteger(event.created) ||
      event.created <= 0
    ) {
      return { ignored: true };
    }

    const installationId = validInstallationId(event.clientReferenceId)
      ? event.clientReferenceId.toLowerCase()
      : null;
    const eventKey = `event:${event.id}`;
    const subscriptionKey = `subscription:${customerId}`;
    const eventInstallationId = installationId;

    return this.ctx.storage.transaction(async transaction => {
      if (await transaction.get(eventKey)) return { applied: false };
      const previous = await transaction.get(subscriptionKey);
      const resolvedInstallationId = eventInstallationId || previous?.installationId;
      if (!validInstallationId(resolvedInstallationId)) return { ignored: true };
      if (previous?.final || (previous && Number(previous.eventCreated || 0) > event.created)) {
        await transaction.put(eventKey, '1', { expirationTtl: EVENT_TTL_SECONDS });
        return { applied: false };
      }

      let active;
      let status;
      switch (event.type) {
        case 'customer.subscription.created':
        case 'customer.subscription.updated':
          if (typeof event.subscriptionCustomer?.active !== 'boolean') return { ignored: true };
          active = event.subscriptionCustomer.active;
          status = typeof event.subscriptionCustomer.status === 'string'
            ? event.subscriptionCustomer.status
            : typeof event.status === 'string'
              ? event.status
              : active ? 'active' : 'inactive';
          break;
        case 'customer.subscription.pause':
          active = previous ? previous.active : true;
          status = 'paused';
          break;
        case 'customer.subscription.resumed':
          active = true;
          status = 'active';
          break;
        case 'customer.subscription.deleted':
          active = false;
          status = 'canceled';
          break;
        default:
          return { ignored: true };
      }

      if (
        previous &&
        Number(previous.eventCreated || 0) === event.created &&
        active &&
        !previous.active
      ) {
        await transaction.put(eventKey, '1', { expirationTtl: EVENT_TTL_SECONDS });
        return { applied: false };
      }
      if (previous && previous.installationId !== resolvedInstallationId) {
        await transaction.put(eventKey, '1', { expirationTtl: EVENT_TTL_SECONDS });
        return { applied: false };
      }

      const state = {
        installationId: resolvedInstallationId,
        subscriptionCustomerId: customerId,
        active,
        status,
        cancelAtPeriodEnd: event.subscriptionCustomer?.cancelAtPeriodEnd === true,
        portalUrl: safePocketsflowUrl(event.portalUrl) || previous?.portalUrl || null,
        eventCreated: event.created,
        updatedAt: new Date(event.created * 1000).toISOString(),
        final: event.type === 'customer.subscription.deleted'
      };
      await transaction.put(eventKey, '1', { expirationTtl: EVENT_TTL_SECONDS });
      await transaction.put(subscriptionKey, state);
      await transaction.put(`entitlement:${resolvedInstallationId}`, state);
      return { applied: true };
    });
  }
}
