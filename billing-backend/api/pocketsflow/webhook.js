'use strict';

const { preflight } = require('../../lib/http');
const { verifyWebhookSignature } = require('../../lib/pocketsflow');
const { applySubscriptionEvent } = require('../../lib/subscriptions');

async function rawBody(req) {
  if (Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === 'string') return Buffer.from(req.body);
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 1024 * 1024) throw new Error('Webhook body is too large.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

module.exports = async function handler(req, res) {
  if (preflight(req, res, ['POST'])) return;

  const secret = process.env.POCKETSFLOW_WEBHOOK_SECRET;
  let raw;
  try {
    raw = await rawBody(req);
  } catch {
    res.status(413).json({ error: 'Webhook payload is too large.' });
    return;
  }

  if (!verifyWebhookSignature(raw, req.headers['x-pocketsflow-signature-v2'], secret)) {
    res.status(400).json({ error: 'Invalid Pocketflow webhook signature.' });
    return;
  }

  let event;
  try {
    event = JSON.parse(raw.toString('utf8'));
  } catch {
    res.status(400).json({ error: 'Invalid webhook JSON.' });
    return;
  }

  try {
    const result = await applySubscriptionEvent(event);
    res.status(200).json({ ok: true, ...result });
  } catch (error) {
    console.error('[billing] Signed webhook could not be applied.', error && error.message);
    res.status(503).json({ error: 'Webhook processing failed; Pocketflow may retry.' });
  }
};

module.exports.config = { api: { bodyParser: false } };
