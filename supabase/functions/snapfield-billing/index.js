const EXTENSION_ORIGIN = /^chrome-extension:\/\/[a-p]{32}$/;
const DEFAULT_API_URL = 'https://api.pocketsflow.com';
const SIGNATURE_TOLERANCE_SECONDS = 300;
const MAX_WEBHOOK_BYTES = 1024 * 1024;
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
  const headers = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  };
  const origin = request.headers.get('Origin');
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

function databaseCredentials() {
  const projectUrl = Deno.env.get('SUPABASE_URL');
  const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}');
  const secretKey = keys.default || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!projectUrl || !secretKey) throw new Error('Supabase database access is not configured.');
  return { projectUrl: projectUrl.replace(/\/+$/, ''), secretKey };
}

async function databaseRequest(path, init = {}) {
  const { projectUrl, secretKey } = databaseCredentials();
  const response = await fetch(`${projectUrl}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: secretKey,
      Authorization: `Bearer ${secretKey}`,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...init.headers
    }
  });
  if (!response.ok) {
    const detail = await response.text();
    console.error('[billing] Supabase request failed.', response.status, detail.slice(0, 500));
    throw new Error(`Supabase request returned HTTP ${response.status}.`);
  }
  return response;
}

async function createCheckout(installationId) {
  const apiKey = Deno.env.get('POCKETSFLOW_API_KEY');
  const subscriptionId = Deno.env.get('POCKETSFLOW_SUBSCRIPTION_ID');
  if (!apiKey || !subscriptionId) throw new Error('Pocketflow checkout is not configured.');

  const apiUrl = new URL('/checkout/sessions', Deno.env.get('POCKETSFLOW_API_URL') || DEFAULT_API_URL);
  if (apiUrl.protocol !== 'https:') throw new Error('Pocketflow API must use HTTPS.');
  const returnUrl = Deno.env.get('APP_URL') || 'https://snapfield.github.io/home/';
  const response = await fetch(apiUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      productId: subscriptionId,
      clientReferenceId: installationId,
      successUrl: `${returnUrl}?billing=success`,
      cancelUrl: `${returnUrl}?billing=cancel`,
      metadata: { product: 'snapfield' }
    })
  });
  if (!response.ok) throw new Error(`Pocketflow checkout returned HTTP ${response.status}.`);

  const payload = await response.json();
  const session = payload?.data && typeof payload.data === 'object' ? payload.data : payload;
  const checkoutUrl = safePocketsflowUrl(session?.url);
  if (!checkoutUrl) throw new Error('Pocketflow returned an invalid checkout URL.');
  return checkoutUrl;
}

function hexToBytes(value) {
  const bytes = new Uint8Array(value.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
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

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify']
  );
  const prefix = new TextEncoder().encode(`${timestamp}.`);
  const signedBody = new Uint8Array(prefix.length + rawBody.byteLength);
  signedBody.set(prefix);
  signedBody.set(new Uint8Array(rawBody), prefix.length);
  for (const signature of signatures) {
    if (await crypto.subtle.verify('HMAC', cryptoKey, hexToBytes(signature), signedBody)) return true;
  }
  return false;
}

async function readLimitedBody(request) {
  const declaredLength = Number(request.headers.get('Content-Length'));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_WEBHOOK_BYTES) {
    throw new RangeError('Webhook body is too large.');
  }
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > MAX_WEBHOOK_BYTES) {
      await reader.cancel();
      throw new RangeError('Webhook body is too large.');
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

async function handleCheckout(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'A valid JSON body is required.' }, 400);
  }
  if (!validInstallationId(body?.installationId)) {
    return json({ error: 'A valid installation ID is required.' }, 400);
  }
  try {
    const url = await createCheckout(body.installationId.toLowerCase());
    return json({ url });
  } catch (error) {
    console.error('[billing] Checkout session could not be created.', error?.message);
    return json({ error: 'Could not start Pocketflow checkout. Please try again.' }, 502);
  }
}

async function handleStatus(request) {
  const url = new URL(request.url);
  const installationId =
    url.searchParams.get('installationId') ||
    url.searchParams.get('installation_id') ||
    request.headers.get('X-SnapField-Installation-ID');
  if (!validInstallationId(installationId)) {
    return json({ active: false, status: 'inactive', portalUrl: null });
  }
  try {
    const query = new URLSearchParams({
      installation_id: `eq.${installationId.toLowerCase()}`,
      select: 'active,status,cancel_at_period_end,portal_url,updated_at',
      limit: '1'
    });
    const response = await databaseRequest(`billing_entitlements?${query.toString()}`);
    const rows = await response.json();
    const row = rows[0];
    if (!row) return json({ active: false, status: 'inactive', portalUrl: null });
    return json({
      active: row.active === true,
      status: typeof row.status === 'string' ? row.status : 'inactive',
      cancelAtPeriodEnd: row.cancel_at_period_end === true,
      portalUrl: safePocketsflowUrl(row.portal_url),
      updatedAt: row.updated_at || null
    });
  } catch (error) {
    console.error('[billing] Entitlement status could not be loaded.', error?.message);
    return json({ error: 'Could not verify subscription status.' }, 503);
  }
}

async function handleWebhook(request) {
  let rawBody;
  try {
    rawBody = await readLimitedBody(request);
  } catch (error) {
    if (error instanceof RangeError) return json({ error: 'Webhook payload is too large.' }, 413);
    throw error;
  }
  const secret = Deno.env.get('POCKETSFLOW_WEBHOOK_SECRET');
  if (!await verifyWebhookSignature(rawBody, request.headers.get('X-Pocketsflow-Signature-V2'), secret)) {
    return json({ error: 'Invalid Pocketflow webhook signature.' }, 400);
  }

  let event;
  try {
    event = JSON.parse(new TextDecoder().decode(rawBody));
  } catch {
    return json({ error: 'Invalid webhook JSON.' }, 400);
  }
  const subscriptionId = Deno.env.get('POCKETSFLOW_SUBSCRIPTION_ID');
  if (!subscriptionId) return json({ error: 'Webhook processing is not configured.' }, 503);

  try {
    const response = await databaseRequest('rpc/apply_pocketsflow_event', {
      method: 'POST',
      body: JSON.stringify({
        p_event: event,
        p_expected_subscription_id: subscriptionId
      })
    });
    const result = await response.json();
    return json({ ok: true, ...(result && typeof result === 'object' ? result : {}) });
  } catch (error) {
    console.error('[billing] Signed webhook could not be applied.', error?.message);
    return json({ error: 'Webhook processing failed; Pocketflow may retry.' }, 503);
  }
}

Deno.serve(async (request) => {
  const headers = corsHeaders(request);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });

  const pathname = new URL(request.url).pathname.replace(/\/+$/, '');
  let response;
  if (pathname.endsWith('/checkout') && request.method === 'POST') {
    response = await handleCheckout(request);
  } else if (pathname.endsWith('/status') && request.method === 'GET') {
    response = await handleStatus(request);
  } else if (pathname.endsWith('/webhook') && request.method === 'POST') {
    response = await handleWebhook(request);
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
});
