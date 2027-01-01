/*
 * SnapField billing client.
 * The origin must match the Supabase project and the
 * optional host permission in manifest.json.
 */
(function attachSnapFieldBilling(global) {
  'use strict';

  const API_ORIGIN = 'https://fccoquosjbxrripjozql.supabase.co/functions/v1/snapfield-billing';
  const API_HOST = new URL(API_ORIGIN).origin;
  const INSTALLATION_ID_KEY = 'snapfieldInstallationId';
  const ORIGIN_PERMISSION = `${API_HOST}/*`;

  function validInstallationId(value) {
    return typeof value === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
  }

  async function ensureInstallationId() {
    const stored = await chrome.storage.local.get(INSTALLATION_ID_KEY);
    if (validInstallationId(stored[INSTALLATION_ID_KEY])) return stored[INSTALLATION_ID_KEY];
    if (!global.crypto || typeof global.crypto.randomUUID !== 'function') {
      throw new Error('This browser cannot create a secure billing identifier.');
    }

    const installationId = global.crypto.randomUUID().toLowerCase();
    await chrome.storage.local.set({ [INSTALLATION_ID_KEY]: installationId });
    return installationId;
  }

  async function hasPermission() {
    return chrome.permissions.contains({ origins: [ORIGIN_PERMISSION] });
  }

  async function requestPermission() {
    return chrome.permissions.request({ origins: [ORIGIN_PERMISSION] });
  }

  async function apiRequest(path, options) {
    if (!await hasPermission()) throw new Error('Billing permission has not been granted.');
    const response = await fetch(`${API_ORIGIN}${path}`, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...(options && options.headers) },
      signal: AbortSignal.timeout(10000)
    });

    let body;
    try {
      body = await response.json();
    } catch {
      throw new Error('Billing service returned an unreadable response.');
    }
    if (!response.ok) {
      throw new Error(typeof body.error === 'string' ? body.error : 'Billing service request failed.');
    }
    return body;
  }

  async function getStatus() {
    if (!await hasPermission()) {
      return { active: false, status: 'not-configured', portalUrl: null };
    }
    const installationId = await ensureInstallationId();
    const query = new URLSearchParams({ installationId });
    const status = await apiRequest(`/status?${query.toString()}`, { method: 'GET' });
    if (!status || typeof status.active !== 'boolean') {
      throw new Error('Billing service returned an invalid subscription status.');
    }
    return status;
  }

  async function startCheckout() {
    const granted = await requestPermission();
    if (!granted) throw new Error('Billing permission is required to start checkout.');

    const installationId = await ensureInstallationId();
    const session = await apiRequest('/checkout', {
      method: 'POST',
      body: JSON.stringify({ installationId })
    });
    let checkoutUrl;
    try {
      checkoutUrl = new URL(session.url);
    } catch {
      throw new Error('Billing service returned an invalid checkout link.');
    }
    if (checkoutUrl.protocol !== 'https:' || !checkoutUrl.hostname.endsWith('.pocketsflow.com')) {
      throw new Error('Billing service returned an untrusted checkout link.');
    }

    await chrome.tabs.create({ url: checkoutUrl.toString() });
  }

  async function openPortal(portalUrl) {
    let url;
    try {
      url = new URL(portalUrl);
    } catch {
      throw new Error('No valid billing portal link is available yet.');
    }
    if (url.protocol !== 'https:' || !url.hostname.endsWith('.pocketsflow.com')) {
      throw new Error('Billing service returned an untrusted portal link.');
    }
    await chrome.tabs.create({ url: url.toString() });
  }

  global.SnapFieldBilling = Object.freeze({
    getStatus,
    openPortal,
    requestPermission,
    startCheckout
  });
})(globalThis);
