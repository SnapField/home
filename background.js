/*
 * SnapField - background service worker
 * ---------------------------------------------------------------------------
 * Responsibilities:
 *   1. Create first-run example data and keep the context menu in sync.
 *   2. Fill the right-clicked field from the page context menu.
 *   3. Answer label-matching requests from content scripts.
 *   4. Tell other frames to forget their old focus when a new field is focused.
 *
 * Saved values are read from chrome.storage.local. Subscription status is
 * checked with the billing backend before filling is allowed.
 */
'use strict';

importScripts('lib/common.js');
importScripts('lib/billing.js');

const C = self.SnapFieldCommon;
const Billing = self.SnapFieldBilling;

/** IDs used by chrome.contextMenus. */
const MENU_ROOT_ID = 'snapfield-root';
const MENU_OPEN_OPTIONS_ID = 'snapfield-open-options';
const MENU_FIELD_PREFIX = 'sf:';
const ENTITLEMENT_CACHE_MS = 15_000;

let cachedEntitlement = null;
let entitlementCheckedAt = 0;

async function checkEntitlement(forceRefresh) {
  if (!forceRefresh && cachedEntitlement && Date.now() - entitlementCheckedAt < ENTITLEMENT_CACHE_MS) {
    return cachedEntitlement;
  }
  cachedEntitlement = null;
  const entitlement = await Billing.getStatus();
  cachedEntitlement = entitlement;
  entitlementCheckedAt = Date.now();
  return entitlement;
}

/** Files injected on demand through the activeTab permission. */
const CONTENT_FILES = ['lib/common.js', 'content.js'];

/* -------------------------------------------------------------------------
 * Small logging and promise wrappers
 * ---------------------------------------------------------------------- */

/** Log a short message. Never pass field values to this function. */
function warn(...args) {
  console.warn('[SnapField]', ...args);
}

/** Promise wrapper for chrome.contextMenus.create (callback based API). */
function createMenu(properties) {
  return new Promise((resolve, reject) => {
    chrome.contextMenus.create(properties, () => {
      const error = chrome.runtime.lastError;
      if (error) reject(new Error(error.message));
      else resolve();
    });
  });
}

/** Promise wrapper for chrome.contextMenus.removeAll. */
function removeAllMenus() {
  return new Promise((resolve) => {
    chrome.contextMenus.removeAll(() => {
      // Reading lastError stops Chrome from logging it as unchecked.
      void chrome.runtime.lastError;
      resolve();
    });
  });
}

/* -------------------------------------------------------------------------
 * Context menu
 * ---------------------------------------------------------------------- */

let menuRebuildChain = Promise.resolve();
let menuRebuildTimer = null;

/**
 * Rebuild the "SnapField" submenu that appears when the user right-clicks
 * an editable field. One level of submenu is used because Chrome does not
 * support deeper nested menus. With several profiles the profile name is
 * added to each item title.
 */
async function buildContextMenus() {
  let entitlement;
  try {
    entitlement = await checkEntitlement(false);
  } catch (error) {
    await removeAllMenus();
    warn('Subscription status could not be verified; context-menu filling is disabled.', error && error.message);
    return;
  }
  if (!entitlement.active) {
    await removeAllMenus();
    return;
  }

  const data = await C.ensureData();

  // Build the list before touching the existing menu so a storage error
  // does not leave the user with no menu at all.
  const items = [];
  data.profiles.forEach((profile) => {
    (profile.fields || []).forEach((field) => {
      if (typeof field.value === 'string' && field.value.trim().length > 0) {
        items.push({ profile, field });
      }
    });
  });

  await removeAllMenus();
  await createMenu({
    id: MENU_ROOT_ID,
    title: 'SnapField',
    contexts: ['editable']
  });

  if (items.length === 0) {
    await createMenu({
      id: MENU_OPEN_OPTIONS_ID,
      parentId: MENU_ROOT_ID,
      title: 'Add saved values in Options',
      contexts: ['editable']
    });
    return;
  }

  const hasSeveralProfiles = data.profiles.length > 1;
  let previousProfileId = null;
  let separatorCount = 0;

  for (const item of items) {
    const { profile, field } = item;

    // A separator between profile groups keeps long menus readable.
    if (previousProfileId !== null && previousProfileId !== profile.id) {
      try {
        await createMenu({
          id: `sf-sep-${separatorCount}`,
          parentId: MENU_ROOT_ID,
          type: 'separator',
          contexts: ['editable']
        });
        separatorCount += 1;
      } catch (error) {
        warn('Could not add a menu separator.', error && error.message);
      }
    }
    previousProfileId = profile.id;

    const fieldLabel = C.truncateText(C.displayFieldLabel(field), 42);
    const title = hasSeveralProfiles
      ? `${C.truncateText(C.displayProfileName(profile), 24)} \u2014 ${fieldLabel}`
      : fieldLabel;

    // IDs are encoded so profile and field IDs can contain any character.
    const menuId = `${MENU_FIELD_PREFIX}${encodeURIComponent(profile.id)}:${encodeURIComponent(field.id)}`;
    try {
      await createMenu({
        id: menuId,
        parentId: MENU_ROOT_ID,
        title,
        contexts: ['editable']
      });
    } catch (error) {
      // One bad item should not stop the rest of the menu from working.
      warn('Could not add a field to the context menu.', error && error.message);
    }
  }
}

/** Run menu rebuilds one after another so two rebuilds never interleave. */
function queueMenuRebuild() {
  menuRebuildChain = menuRebuildChain
    .then(buildContextMenus)
    .catch((error) => warn('Context menu rebuild failed.', error && error.message));
  return menuRebuildChain;
}

/** Coalesce several storage changes into one rebuild. */
function scheduleMenuRebuild() {
  if (menuRebuildTimer !== null) clearTimeout(menuRebuildTimer);
  menuRebuildTimer = setTimeout(() => {
    menuRebuildTimer = null;
    void queueMenuRebuild();
  }, 160);
}

/* -------------------------------------------------------------------------
 * Content script injection and tab messages
 * ---------------------------------------------------------------------- */

/**
 * Inject the content script into every frame Chrome lets us reach.
 * activeTab normally covers the main frame and same-origin frames. If the
 * all-frames call fails because of a cross-origin frame or a restricted
 * page, fall back to the top frame only.
 */
async function injectIntoFrames(tabId) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      files: CONTENT_FILES
    });
  } catch (allFramesError) {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: CONTENT_FILES
    });
  }
}

/** Inject into one exact frame (used by the right-click menu). */
async function injectIntoFrame(tabId, frameId) {
  await chrome.scripting.executeScript({
    target: { tabId, frameIds: [frameId] },
    files: CONTENT_FILES
  });
}

/** Show a red "!" on the toolbar icon when no in-page toast is possible. */
async function flashBadge(tabId) {
  try {
    await chrome.action.setBadgeBackgroundColor({ tabId, color: '#DC2626' });
    await chrome.action.setBadgeText({ tabId, text: '!' });
    setTimeout(() => {
      chrome.action.setBadgeText({ tabId, text: '' }).catch(() => {});
    }, 5000);
  } catch (error) {
    warn('Could not set the toolbar badge.', error && error.message);
  }
}

/** Remove an error badge. */
function clearBadge(tabId) {
  chrome.action.setBadgeText({ tabId, text: '' }).catch(() => {});
}

/** Try to show an in-page toast in the top frame; fall back to the badge. */
async function notifyTab(tabId, message, variant) {
  try {
    await injectIntoFrames(tabId);
    const response = await chrome.tabs.sendMessage(
      tabId,
      { type: 'SNAPFIELD_TOAST', message, variant: variant || 'error' },
      { frameId: 0 }
    );
    if (response && response.ok) return;
  } catch (error) {
    // Fall through to the badge below.
  }
  await flashBadge(tabId);
}

/**
 * Fill the field that was right-clicked. Chrome grants activeTab on a
 * context menu click, so injection is allowed at this moment.
 */
async function fillContextTarget(tabId, frameId, field) {
  try {
    await injectIntoFrame(tabId, frameId);
  } catch (error) {
    warn('Could not access the right-clicked frame.', error && error.message);
    await flashBadge(tabId);
    return;
  }

  let result = null;
  try {
    result = await chrome.tabs.sendMessage(
      tabId,
      {
        type: 'SNAPFIELD_FILL_ACTIVE',
        value: field.value,
        label: C.displayFieldLabel(field)
      },
      { frameId }
    );
  } catch (error) {
    // No frame had a usable focused field, so the message port closed.
    result = null;
  }

  if (result && result.ok) {
    clearBadge(tabId);
    return;
  }

  const message = result && result.message
    ? result.message
    : 'SnapField could not fill that field. Click the field, then open SnapField again.';
  await notifyTab(tabId, message, 'error');
}

/* -------------------------------------------------------------------------
 * Context menu click handler
 * ---------------------------------------------------------------------- */

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab || !Number.isInteger(tab.id)) return;

  if (info.menuItemId === MENU_OPEN_OPTIONS_ID) {
    chrome.runtime.openOptionsPage().catch(() => {});
    return;
  }

  const menuId = typeof info.menuItemId === 'string' ? info.menuItemId : '';
  if (!menuId.startsWith(MENU_FIELD_PREFIX)) return;

  // Parse "sf:<encoded profile id>:<encoded field id>".
  const payload = menuId.slice(MENU_FIELD_PREFIX.length);
  const separator = payload.indexOf(':');
  if (separator < 1) return;

  let profileId;
  let fieldId;
  try {
    profileId = decodeURIComponent(payload.slice(0, separator));
    fieldId = decodeURIComponent(payload.slice(separator + 1));
  } catch (error) {
    warn('Menu item ID could not be decoded.');
    return;
  }

  const tabId = tab.id;
  const frameId = Number.isInteger(info.frameId) ? info.frameId : 0;

  void (async () => {
    try {
      const entitlement = await checkEntitlement(true);
      if (!entitlement.active) {
        await notifyTab(tabId, 'An active SnapField trial or subscription is required to fill forms.', 'error');
        return;
      }

      // Always read fresh data: the menu may have been built before an edit.
      const data = await C.ensureData();
      const profile = data.profiles.find((candidate) => candidate.id === profileId);
      const field = profile
        ? (profile.fields || []).find((candidate) => candidate.id === fieldId)
        : null;

      if (!field || typeof field.value !== 'string' || field.value.trim().length === 0) {
        await notifyTab(tabId, 'That saved value is empty. Add one in SnapField options.', 'error');
        return;
      }

      await fillContextTarget(tabId, frameId, field);
    } catch (error) {
      warn('Context menu fill failed.', error && error.message);
      await flashBadge(tabId);
    }
  })();
});

/* -------------------------------------------------------------------------
 * Smart suggestion requests
 * ---------------------------------------------------------------------- */

/**
 * Match one page-field description against the active profile and answer
 * with at most one suggestion. The description is used in memory only and
 * is never stored or sent anywhere.
 */
async function handleSuggestionRequest(message, sendResponse) {
  try {
    const entitlement = await checkEntitlement(false);
    if (!entitlement.active) {
      sendResponse({ ok: true, suggestion: null });
      return;
    }

    const data = await C.ensureData();

    if (!data.settings.smartSuggestions) {
      sendResponse({ ok: true, suggestion: null });
      return;
    }

    const profile = C.getActiveProfile(data);
    const descriptor = message.field && typeof message.field === 'object' ? message.field : {};
    const match = profile ? C.findBestField(descriptor, profile.fields) : null;

    if (!match) {
      sendResponse({ ok: true, suggestion: null });
      return;
    }

    sendResponse({
      ok: true,
      suggestion: {
        fieldId: match.field.id,
        label: C.displayFieldLabel(match.field),
        value: match.field.value,
        profileName: C.displayProfileName(profile),
        score: Math.round(match.score * 100) / 100
      }
    });
  } catch (error) {
    warn('Suggestion lookup failed.', error && error.message);
    sendResponse({ ok: false, error: 'Suggestion lookup failed.' });
  }
}

/* -------------------------------------------------------------------------
 * Runtime messages
 * ---------------------------------------------------------------------- */

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== 'object') return undefined;

  // When a field in one frame gets focus, clear "last focused field" in
  // other frames so a click-to-insert can never fill two fields at once.
  if (message.type === 'SNAPFIELD_FOCUS_CLAIM') {
    const tabId = sender.tab && Number.isInteger(sender.tab.id) ? sender.tab.id : null;
    if (tabId !== null) {
      const nonce = typeof message.nonce === 'string' ? message.nonce.slice(0, 80) : '';
      chrome.tabs.sendMessage(tabId, {
        type: 'SNAPFIELD_FOCUS_CLEAR',
        exceptNonce: nonce
      }).catch(() => {
        // Frames without a content script simply do not answer.
      });
    }
    sendResponse({ ok: true });
    return undefined;
  }

  if (message.type === 'SNAPFIELD_REQUEST_SUGGESTION') {
    void handleSuggestionRequest(message, sendResponse);
    return true; // Keep the message channel open for the async response.
  }

  if (message.type === 'SNAPFIELD_BILLING_REFRESH') {
    cachedEntitlement = null;
    void queueMenuRebuild().then(() => sendResponse({ ok: true }));
    return true;
  }

  return undefined;
});

/* -------------------------------------------------------------------------
 * Lifecycle
 * ---------------------------------------------------------------------- */

chrome.runtime.onInstalled.addListener((details) => {
  void (async () => {
    try {
      await C.ensureData();
      await queueMenuRebuild();
      // Open the options page once after a fresh install so the user can
      // replace the example values straight away.
      if (details.reason === 'install') {
        await chrome.runtime.openOptionsPage();
      }
    } catch (error) {
      warn('Install setup failed.', error && error.message);
    }
  })();
});

chrome.runtime.onStartup.addListener(() => {
  void (async () => {
    try {
      await C.ensureData();
      await queueMenuRebuild();
    } catch (error) {
      warn('Startup setup failed.', error && error.message);
    }
  })();
});

// Editing profiles in Options writes storage and wakes the worker if needed.
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local') return;
  if (!Object.prototype.hasOwnProperty.call(changes, C.STORAGE_KEY)) return;
  scheduleMenuRebuild();
});

chrome.permissions.onAdded.addListener(() => {
  cachedEntitlement = null;
  void queueMenuRebuild();
});

chrome.permissions.onRemoved.addListener(() => {
  cachedEntitlement = null;
  void queueMenuRebuild();
});

// Clear an old error badge when the tab starts loading a new page.
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo && changeInfo.status === 'loading') clearBadge(tabId);
});
