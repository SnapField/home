'use strict';

async function command(parts) {
  const url = process.env.KV_REST_API_URL;
  const token = process.env.KV_REST_API_TOKEN;
  if (!url || !token) throw new Error('Billing storage is not configured.');

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(parts)
  });
  if (!response.ok) throw new Error(`Billing storage returned HTTP ${response.status}.`);

  const result = await response.json();
  if (result && result.error) throw new Error('Billing storage rejected the request.');
  return result ? result.result : null;
}

async function get(key) {
  const result = await command(['GET', key]);
  if (typeof result !== 'string') return null;
  try {
    return JSON.parse(result);
  } catch {
    return result;
  }
}

async function set(key, value) {
  await command(['SET', key, JSON.stringify(value)]);
}

async function evalScript(script, keys, args) {
  return command(['EVAL', script, String(keys.length), ...keys, ...args]);
}

module.exports = { get, set, evalScript };
