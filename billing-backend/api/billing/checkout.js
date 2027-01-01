'use strict';

const { preflight, validInstallationId, jsonBody } = require('../../lib/http');
const { createCheckout } = require('../../lib/pocketsflow');

const DEFAULT_RETURN_URL = 'https://snapfield.github.io/home/';

module.exports = async function handler(req, res) {
  if (preflight(req, res, ['POST'])) return;

  const body = jsonBody(req);
  if (!body || !validInstallationId(body.installationId)) {
    res.status(400).json({ error: 'A valid installation ID is required.' });
    return;
  }

  try {
    const returnUrl = process.env.APP_URL || DEFAULT_RETURN_URL;
    const checkoutUrl = await createCheckout({
      installationId: body.installationId.toLowerCase(),
      successUrl: `${returnUrl}?billing=success`,
      cancelUrl: `${returnUrl}?billing=cancel`
    });
    res.status(200).json({ url: checkoutUrl });
  } catch (error) {
    console.error('[billing] Checkout session could not be created.', error && error.message);
    res.status(502).json({ error: 'Could not start Pocketflow checkout. Please try again.' });
  }
};
