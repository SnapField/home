'use strict';

const kv = require('./kv');
const { validInstallationId } = require('./http');

const APPLY_EVENT_SCRIPT = `
local processed = redis.call('GET', KEYS[1])
if processed then return 0 end

local currentRaw = redis.call('GET', KEYS[2])
local current = nil
if currentRaw then current = cjson.decode(currentRaw) end
local nextState = cjson.decode(ARGV[2])

if current and current.final then
  redis.call('SET', KEYS[1], '1', 'EX', 2678400)
  return 0
end
if current and tonumber(current.eventCreated or 0) > tonumber(nextState.eventCreated) then
  redis.call('SET', KEYS[1], '1', 'EX', 2678400)
  return 0
end
if current and tonumber(current.eventCreated or 0) == tonumber(nextState.eventCreated)
  and nextState.active and not current.active then
  redis.call('SET', KEYS[1], '1', 'EX', 2678400)
  return 0
end
if current and current.installationId ~= nextState.installationId then
  redis.call('SET', KEYS[1], '1', 'EX', 2678400)
  return 0
end

redis.call('SET', KEYS[1], '1', 'EX', 2678400)
redis.call('SET', KEYS[2], ARGV[2])
redis.call('SET', KEYS[3], ARGV[2])
return 1
`;

const SUBSCRIPTION_EVENTS = new Set([
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.pause',
  'customer.subscription.resumed',
  'customer.subscription.deleted'
]);

function subscriptionCustomerId(event) {
  if (typeof event.subscriptionCustomerId === 'string') return event.subscriptionCustomerId;
  if (event.subscription && typeof event.subscription.customerId === 'string') {
    return event.subscription.customerId;
  }
  return null;
}

function safePortalUrl(value) {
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

async function applySubscriptionEvent(event) {
  if (!event || event.test === true || !SUBSCRIPTION_EVENTS.has(event.type)) return { ignored: true };

  const expectedSubscriptionId = process.env.POCKETSFLOW_SUBSCRIPTION_ID;
  const customerId = subscriptionCustomerId(event);
  if (
    !expectedSubscriptionId ||
    !event.subscription ||
    event.subscription.id !== expectedSubscriptionId ||
    !customerId ||
    customerId.length > 256 ||
    !/^[a-zA-Z0-9_-]+$/.test(customerId) ||
    typeof event.id !== 'string' ||
    !/^[a-zA-Z0-9_-]+$/.test(event.id) ||
    !Number.isSafeInteger(event.created) ||
    event.created <= 0
  ) {
    return { ignored: true };
  }

  const referenceId = event.clientReferenceId;
  let installationId = validInstallationId(referenceId) ? referenceId.toLowerCase() : null;
  if (!installationId) {
    const previous = await kv.get(`subscription:${customerId}`);
    installationId = previous && previous.installationId;
  }
  if (!validInstallationId(installationId)) return { ignored: true };

  let active;
  let status;
  const previous = await kv.get(`subscription:${customerId}`);
  switch (event.type) {
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
      if (!event.subscriptionCustomer || typeof event.subscriptionCustomer.active !== 'boolean') {
        return { ignored: true };
      }
      active = event.subscriptionCustomer.active;
      status = typeof event.subscriptionCustomer.status === 'string'
        ? event.subscriptionCustomer.status
        : typeof event.status === 'string' ? event.status : (active ? 'active' : 'inactive');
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

  const state = {
    installationId,
    subscriptionCustomerId: customerId,
    active,
    status,
    cancelAtPeriodEnd: event.subscriptionCustomer?.cancelAtPeriodEnd === true,
    portalUrl: safePortalUrl(event.portalUrl) || (previous && previous.portalUrl) || null,
    eventCreated: event.created,
    updatedAt: new Date(event.created * 1000).toISOString(),
    final: event.type === 'customer.subscription.deleted'
  };
  const keySuffix = `${customerId}`;
  const result = await kv.evalScript(
    APPLY_EVENT_SCRIPT,
    [
      `event:${event.id}`,
      `subscription:${keySuffix}`,
      `entitlement:${installationId}`
    ],
    [installationId, JSON.stringify(state)]
  );

  return { applied: Number(result) === 1 };
}

async function getEntitlement(installationId) {
  const state = await kv.get(`entitlement:${installationId}`);
  if (!state || typeof state !== 'object') {
    return { active: false, status: 'inactive', portalUrl: null };
  }
  return {
    active: state.active === true,
    status: typeof state.status === 'string' ? state.status : 'inactive',
    cancelAtPeriodEnd: state.cancelAtPeriodEnd === true,
    portalUrl: safePortalUrl(state.portalUrl),
    updatedAt: state.updatedAt || null
  };
}

module.exports = { applySubscriptionEvent, getEntitlement };
