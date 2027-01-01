'use strict';

const { preflight, validInstallationId } = require('../../lib/http');
const { getEntitlement } = require('../../lib/subscriptions');

module.exports = async function handler(req, res) {
  if (preflight(req, res, ['GET'])) return;

  const installationId = req.query && req.query.installationId;
  if (!validInstallationId(installationId)) {
    res.status(400).json({ error: 'A valid installation ID is required.' });
    return;
  }

  try {
    const entitlement = await getEntitlement(installationId.toLowerCase());
    res.status(200).json(entitlement);
  } catch (error) {
    console.error('[billing] Subscription status could not be read.', error && error.message);
    res.status(503).json({ error: 'Subscription status is temporarily unavailable.' });
  }
};
