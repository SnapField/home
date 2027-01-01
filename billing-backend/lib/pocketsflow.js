'use strict';

const { createHmac, timingSafeEqual } = require('node:crypto');

const DEFAULT_API_URL = 'https://api.pocketsflow.com';
const SIGNATURE_TOLERANCE_SECONDS = 300;

function safeEqualHex(expected, received) {
  if (typeof received !== 'string' || !/^[0-9a-f]+$/i.test(received) || received.length !== expected.length) {
    return false;
  }
  return timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(received, 'hex'));
}

function verifyWebhookSignature(rawBody, header, secret, now = Math.floor(Date.now() / 1000)) {
  if (!Buffer.isBuffer(rawBody) || typeof header !== 'string' || !secret) return false;

  let timestamp;
  const signatures = [];
  for (const item of header.split(',')) {
    const [key, ...parts] = item.split('=');
    const value = parts.join('=').trim();
    if (key.trim() === 't' && /^\d+$/.test(value)) timestamp = Number(value);
    if (key.trim() === 'v1' && value) signatures.push(value);
  }

  if (!Number.isSafeInteger(timestamp) || Math.abs(now - timestamp) > SIGNATURE_TOLERANCE_SECONDS) return false;

  const expected = createHmac('sha256', secret)
    .update(`${timestamp}.`)
    .update(rawBody)
    .digest('hex');
  return signatures.some((signature) => safeEqualHex(expected, signature));
}

async function createCheckout({ installationId, successUrl, cancelUrl }) {
  const apiKey = process.env.POCKETSFLOW_API_KEY;
  const subscriptionId = process.env.POCKETSFLOW_SUBSCRIPTION_ID;
  if (!apiKey || !subscriptionId) throw new Error('Pocketflow checkout is not configured.');

  const apiUrl = new URL('/checkout/sessions', process.env.POCKETSFLOW_API_URL || DEFAULT_API_URL);
  if (apiUrl.protocol !== 'https:') throw new Error('Pocketflow API must use HTTPS.');

  const response = await fetch(apiUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      productId: subscriptionId,
      clientReferenceId: installationId,
      successUrl,
      cancelUrl,
      metadata: { product: 'snapfield' }
    })
  });
  if (!response.ok) throw new Error(`Pocketflow checkout returned HTTP ${response.status}.`);

  const payload = await response.json();
  const session = payload && payload.data && typeof payload.data === 'object' ? payload.data : payload;
  const checkoutUrl = typeof session.url === 'string' ? new URL(session.url) : null;
  if (
    !checkoutUrl ||
    checkoutUrl.protocol !== 'https:' ||
    !checkoutUrl.hostname.endsWith('.pocketsflow.com')
  ) {
    throw new Error('Pocketflow returned an invalid checkout URL.');
  }

  return checkoutUrl.toString();
}

module.exports = { createCheckout, verifyWebhookSignature };
