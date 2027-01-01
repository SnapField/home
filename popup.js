/*
 * SnapField - popup logic
 * ---------------------------------------------------------------------------
 * The popup is a normal extension page used in two ways:
 *   - as the toolbar action popup (392 x 600)
 *   - as a small "drag window" (popup.html?mode=window) that stays open
 *     while the user drags a value onto the page
 *
 * Form values are read from chrome.storage.local. Billing requests contain
 * only a random installation ID and never include saved values.
 */
(function initSnapFieldPopup() {
  'use strict';

  const C = globalThis.SnapFieldCommon;
  if (!C) {
    console.error('[SnapField] Shared library did not load.');
    return;
  }

  const params = new URLSearchParams(window.location.search);
  const isWindowMode = params.get('mode') === 'window';
  if (isWindowMode) document.body.classList.add('mode-window');

  /* -----------------------------------------------------------------------
   * DOM references and state
   * --------------------------------------------------------------------- */

  const $ = (id) => document.getElementById(id);

  const dom = {
    windowModeBadge: $('windowModeBadge'),
    brandSub: $('brandSub'),
    profileSelect: $('profileSelect'),
    openDragWindowBtn: $('openDragWindowBtn'),
    searchInput: $('searchInput'),
    clearSearchBtn: $('clearSearchBtn'),
    sampleBanner: $('sampleBanner'),
    editSampleBtn: $('editSampleBtn'),
    dismissSampleBtn: $('dismissSampleBtn'),
    pageNotice: $('pageNotice'),
    pageNoticeText: $('pageNoticeText'),
    targetBar: $('targetBar'),
    targetLabel: $('targetLabel'),
    refreshTargetBtn: $('refreshTargetBtn'),
    fieldArea: $('fieldArea'),
    fieldList: $('fieldList'),
    billingBanner: $('billingBanner'),
    billingTitle: $('billingTitle'),
    billingMessage: $('billingMessage'),
    billingActionBtn: $('billingActionBtn'),
    billingRefreshBtn: $('billingRefreshBtn'),
    emptyState: $('emptyState'),
    emptyTitle: $('emptyTitle'),
    emptyText: $('emptyText'),
    emptyActionBtn: $('emptyActionBtn'),
    dragHint: $('dragHint'),
    dragHintText: $('dragHintText'),
    shortcutKbd: $('shortcutKbd'),
    manageBtn: $('manageBtn'),
    openOptionsBtn: $('openOptionsBtn'),
    toast: $('toast'),
    contextMenu: $('contextMenu'),
    menuInsert: $('menuInsert'),
    menuCopy: $('menuCopy'),
    menuOptions: $('menuOptions')
  };

  const DEFAULT_HINT = 'Drag the handle onto any form field. Click a card to insert.';
  const UNAVAILABLE_HINT = 'Filling is unavailable on this page. You can still search and copy values.';

  const state = {
    data: null,
    query: '',
    targetTabId: null,
    targetReady: false,
    targetField: null,
    pageMessage: '',
    emptyAction: 'options',
    contextField: null,
    inserting: false,
    entitlement: null,
    toastTimer: null,
    closeTimer: null
  };

  /* -----------------------------------------------------------------------
   * Theme
   * --------------------------------------------------------------------- */

  /** Apply the saved theme. "system" is resolved to light or dark here. */
  function applyTheme(theme) {
    const resolved = C.resolveTheme(theme);
    document.documentElement.dataset.theme = resolved;
  }

  /** Re-apply "system" theme when the OS preference changes. */
  function watchSystemTheme() {
    if (typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      if (state.data && state.data.settings.theme === 'system') applyTheme('system');
    };
    if (typeof media.addEventListener === 'function') media.addEventListener('change', onChange);
  }

  /* -----------------------------------------------------------------------
   * Small UI helpers
   * --------------------------------------------------------------------- */

  /** Create an SVG <use> icon from the inline sprite in popup.html. */
  function iconElement(id, extraClass) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', extraClass ? `icon ${extraClass}` : 'icon');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', `#${id}`);
    svg.appendChild(use);
    return svg;
  }

  /** Show a short message at the bottom of the popup. */
  function showToast(message, isError) {
    if (state.toastTimer !== null) clearTimeout(state.toastTimer);
    dom.toast.textContent = message;
    dom.toast.classList.toggle('is-error', isError === true);
    dom.toast.classList.toggle('is-success', isError !== true);
    dom.toast.hidden = false;

    // Restart the entrance animation when a second toast replaces the first.
    dom.toast.style.animation = 'none';
    void dom.toast.offsetWidth;
    dom.toast.style.animation = '';

    state.toastTimer = setTimeout(() => {
      state.toastTimer = null;
      dom.toast.hidden = true;
    }, 2300);
  }

  function renderBillingStatus(status, error) {
    state.entitlement = status;
    if (error) {
      dom.billingTitle.textContent = 'Could not verify subscription';
      dom.billingMessage.textContent = 'Try refreshing. Form filling stays locked until verification works.';
      dom.billingActionBtn.textContent = 'Try again';
      dom.billingActionBtn.dataset.action = 'refresh';
      return;
    }

    if (status.active) {
      const trial = /trial/i.test(status.status);
      dom.billingTitle.textContent = trial ? 'Your free trial is active' : 'Your subscription is active';
      dom.billingMessage.textContent = trial
        ? '7-day trial, then $5/month. Cancel anytime.'
        : status.cancelAtPeriodEnd ? 'Subscription ends at the current billing period.' : '$5/month. Manage billing anytime.';
      dom.billingActionBtn.textContent = status.portalUrl ? 'Manage billing' : 'Refresh';
      dom.billingActionBtn.dataset.action = status.portalUrl ? 'portal' : 'refresh';
      return;
    }

    dom.billingTitle.textContent = 'Start your 7-day free trial';
    dom.billingMessage.textContent = 'Then $5/month. Cancel anytime.';
    dom.billingActionBtn.textContent = 'Start free trial';
    dom.billingActionBtn.dataset.action = 'checkout';
  }

  async function refreshBillingStatus() {
    dom.billingRefreshBtn.disabled = true;
    try {
      const status = await globalThis.SnapFieldBilling.getStatus();
      renderBillingStatus(status, null);
      chrome.runtime.sendMessage({ type: 'SNAPFIELD_BILLING_REFRESH' }).catch(() => {});
    } catch (error) {
      renderBillingStatus(null, error);
    } finally {
      dom.billingRefreshBtn.disabled = false;
    }
  }

  async function handleBillingAction() {
    dom.billingActionBtn.disabled = true;
    try {
      const action = dom.billingActionBtn.dataset.action;
      if (action === 'portal' && state.entitlement && state.entitlement.portalUrl) {
        await globalThis.SnapFieldBilling.openPortal(state.entitlement.portalUrl);
      } else if (action === 'refresh') {
        await refreshBillingStatus();
      } else {
        await globalThis.SnapFieldBilling.startCheckout();
        showToast('Checkout opened in a new tab.');
      }
    } catch (error) {
      showToast(error.message || 'Billing action failed. Try again.', true);
    } finally {
      dom.billingActionBtn.disabled = false;
    }
  }

  /** Draw attention to the target bar when no field can be filled. */
  function shakeTargetBar() {
    dom.targetBar.classList.remove('shake');
    void dom.targetBar.offsetWidth;
    dom.targetBar.classList.add('shake');
    setTimeout(() => dom.targetBar.classList.remove('shake'), 380);
  }

  /** Add text to a container and wrap case-insensitive search hits in <mark>. */
  function appendHighlighted(container, text, query) {
    const value = String(text == null ? '' : text);
    const needle = query.toLowerCase();
    if (!needle) {
      container.textContent = value;
      return;
    }

    const haystack = value.toLowerCase();
    let cursor = 0;
    let found = haystack.indexOf(needle, cursor);
    if (found === -1) {
      container.textContent = value;
      return;
    }

    while (found !== -1) {
      if (found > cursor) container.appendChild(document.createTextNode(value.slice(cursor, found)));
      const mark = document.createElement('mark');
      mark.textContent = value.slice(found, found + needle.length);
      container.appendChild(mark);
      cursor = found + needle.length;
      found = haystack.indexOf(needle, cursor);
    }
    if (cursor < value.length) container.appendChild(document.createTextNode(value.slice(cursor)));
  }

  /** Copy text with a textarea fallback for pages where Clipboard fails. */
  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (error) {
      // Fall through to the legacy path.
    }

    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.cssText = 'position:fixed;top:-1000px;left:-1000px;opacity:0;';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      return ok === true;
    } catch (error) {
      return false;
    }
  }

  /* -----------------------------------------------------------------------
   * Rendering
   * --------------------------------------------------------------------- */

  /** Fill the profile dropdown from saved data. */
  function renderProfileSelect() {
    const data = state.data;
    const active = C.getActiveProfile(data);
    dom.profileSelect.replaceChildren();

    data.profiles.forEach((profile) => {
      const option = document.createElement('option');
      option.value = profile.id;
      const filled = (profile.fields || []).filter((field) => field.value && field.value.trim()).length;
      option.textContent = `${C.displayProfileName(profile)} \u00b7 ${filled} ${filled === 1 ? 'value' : 'values'}`;
      dom.profileSelect.appendChild(option);
    });

    if (active) dom.profileSelect.value = active.id;
  }

  /** Show the sample-data banner only for the untouched example profile. */
  function renderSampleBanner() {
    const active = C.getActiveProfile(state.data);
    const show = Boolean(active && active.isSample && !state.data.settings.hideSampleBanner);
    dom.sampleBanner.hidden = !show;
  }

  /** Update the page notice and the toolbar hint for unavailable pages. */
  function renderPageNotice() {
    const hasMessage = state.pageMessage.length > 0;
    dom.pageNotice.hidden = !hasMessage;
    dom.pageNoticeText.textContent = state.pageMessage;
  }

  /** Update the insert target bar to match the current page state. */
  function updateTargetUI() {
    if (!state.targetReady) {
      dom.refreshTargetBtn.disabled = true;
      dom.targetBar.classList.remove('has-target');
      dom.targetLabel.textContent = state.pageMessage ? 'Not available on this page' : 'Checking the page\u2026';
      return;
    }

    dom.refreshTargetBtn.disabled = false;
    if (state.targetField) {
      dom.targetLabel.textContent = state.targetField.label || 'Focused form field';
      dom.targetBar.classList.add('has-target');
    } else {
      dom.targetLabel.textContent = 'No form field selected';
      dom.targetBar.classList.remove('has-target');
    }
  }

  /** Keep drag handles and the hint in sync with page availability. */
  function syncDragAvailability() {
    const handles = document.querySelectorAll('.drag-handle');
    handles.forEach((handle) => {
      handle.draggable = state.targetReady;
      handle.classList.toggle('is-disabled', !state.targetReady);
      handle.setAttribute('aria-disabled', state.targetReady ? 'false' : 'true');
      handle.title = state.targetReady
        ? 'Drag onto a form field'
        : 'Filling is not available on this page';
    });

    dom.dragHint.classList.toggle('is-muted', !state.targetReady);
    dom.dragHintText.textContent = state.targetReady ? DEFAULT_HINT : UNAVAILABLE_HINT;
  }

  /** Build one draggable field card. All user text goes through textContent. */
  function buildFieldCard(field, profile) {
    const label = C.displayFieldLabel(field);
    const displayValue = field.value.replace(/\s+/g, ' ').trim();

    const card = document.createElement('div');
    card.className = 'field-card';
    card.setAttribute('role', 'listitem');
    card.dataset.fieldId = field.id;
    card.dataset.profileId = profile.id;

    // Drag handle. Only this element starts a drag, so buttons stay clickable.
    const handle = document.createElement('span');
    handle.className = 'drag-handle';
    handle.setAttribute('role', 'img');
    handle.setAttribute('aria-label', `Drag ${label} to a form field`);
    handle.title = state.targetReady ? 'Drag onto a form field' : 'Filling is not available on this page';
    handle.draggable = state.targetReady;
    if (!state.targetReady) {
      handle.classList.add('is-disabled');
      handle.setAttribute('aria-disabled', 'true');
    }
    handle.appendChild(iconElement('i-grip'));
    handle.addEventListener('dragstart', (event) => handleDragStart(event, field, card));
    handle.addEventListener('dragend', (event) => handleDragEnd(event, card));

    // Main click target: a real button, so Enter and Space work by default.
    const main = document.createElement('button');
    main.type = 'button';
    main.className = 'field-main';
    main.title = 'Click to insert into the target field';
    main.setAttribute('aria-label', `Insert ${label}: ${displayValue}`);

    const labelEl = document.createElement('span');
    labelEl.className = 'field-label';
    appendHighlighted(labelEl, label, state.query);

    const valueEl = document.createElement('span');
    valueEl.className = 'field-value';
    appendHighlighted(valueEl, displayValue, state.query);

    main.append(labelEl, valueEl);
    main.addEventListener('click', () => {
      void insertField(field);
    });

    // Copy button.
    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'copy-btn';
    copyBtn.title = 'Copy value';
    copyBtn.setAttribute('aria-label', `Copy ${label}`);
    copyBtn.appendChild(iconElement('i-copy'));
    copyBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      void copyField(copyBtn, field);
    });

    card.append(handle, main, copyBtn);

    // Right-click opens the popup's own small menu. The page context menu
    // (background.js) is separate and works on form fields in web pages.
    card.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      event.stopPropagation();
      openContextMenu(field, event.clientX, event.clientY, card);
    });

    return card;
  }

  /** Render the filtered field list and the right empty state. */
  function renderFields() {
    const data = state.data;
    const active = C.getActiveProfile(data);
    const query = state.query.trim();
    const allFilled = active
      ? (active.fields || []).filter((field) => typeof field.value === 'string' && field.value.trim().length > 0)
      : [];

    const needle = query.toLowerCase();
    const visible = !needle
      ? allFilled
      : allFilled.filter((field) => {
          const label = C.displayFieldLabel(field).toLowerCase();
          return label.includes(needle) || field.value.toLowerCase().includes(needle);
        });

    dom.fieldList.replaceChildren();
    visible.forEach((field) => {
      dom.fieldList.appendChild(buildFieldCard(field, active));
    });

    dom.clearSearchBtn.hidden = state.query.length === 0;

    if (visible.length > 0) {
      dom.emptyState.hidden = true;
      return;
    }

    dom.emptyState.hidden = false;

    if (allFilled.length === 0) {
      state.emptyAction = 'options';
      dom.emptyTitle.textContent = active
        ? 'No values in this profile yet'
        : 'No profiles yet';
      dom.emptyText.textContent = 'Add fields and values in Options. They will show up here right away.';
      dom.emptyActionBtn.textContent = 'Open Options';
    } else if (needle) {
      state.emptyAction = 'clear';
      dom.emptyTitle.textContent = `No matches for \u201C${C.truncateText(query, 28)}\u201D`;
      dom.emptyText.textContent = 'Try a different word, or clear the search to see every value.';
      dom.emptyActionBtn.textContent = 'Clear search';
    } else {
      state.emptyAction = 'options';
      dom.emptyTitle.textContent = 'No values to show';
      dom.emptyText.textContent = 'Add fields and values in Options. They will show up here right away.';
      dom.emptyActionBtn.textContent = 'Open Options';
    }
  }

  /** Show the shortcut assigned to the action, if the user has set one. */
  async function renderShortcut() {
    try {
      const commands = await chrome.commands.getAll();
      const command = commands.find((item) => item.name === '_execute_action');
      const shortcut = command && command.shortcut ? command.shortcut : '';
      dom.shortcutKbd.textContent = shortcut || 'Not set';
      dom.shortcutKbd.title = shortcut
        ? 'Change this shortcut at chrome://extensions/shortcuts'
        : 'Set a shortcut at chrome://extensions/shortcuts';
    } catch (error) {
      dom.shortcutKbd.textContent = 'Not set';
    }
  }

  /* -----------------------------------------------------------------------
   * Data loading and saving
   * --------------------------------------------------------------------- */

  /** Load saved data and apply it to the whole popup. */
  async function loadData() {
    try {
      state.data = await C.ensureData();
    } catch (error) {
      // Show the UI in a safe read-only state if storage is unavailable.
      state.data = C.createDefaultData();
      showToast('Could not read saved data. Reload the extension.', true);
    }
    applyTheme(state.data.settings.theme);
    renderProfileSelect();
    renderSampleBanner();
    renderFields();
  }

  /** Switch the active profile and save the choice. */
  async function setActiveProfile(profileId) {
    state.data.settings.activeProfileId = profileId;
    try {
      state.data = await C.saveData(state.data);
    } catch (error) {
      showToast('Could not save the active profile.', true);
    }
    renderProfileSelect();
    renderSampleBanner();
    renderFields();
  }

  /** Hide the sample notice and remember that choice. */
  async function dismissSampleBanner() {
    state.data.settings.hideSampleBanner = true;
    dom.sampleBanner.hidden = true;
    try {
      state.data = await C.saveData(state.data);
    } catch (error) {
      showToast('Could not save that preference.', true);
    }
  }

  /** React to edits made in Options or another popup context. */
  function handleStorageChange(changes, areaName) {
    if (areaName !== 'local') return;
    const change = changes[C.STORAGE_KEY];
    if (!change || change.newValue == null) return;

    state.data = C.normalizeData(change.newValue);
    applyTheme(state.data.settings.theme);
    renderProfileSelect();
    renderSampleBanner();
    renderFields();
  }

  /* -----------------------------------------------------------------------
   * Target tab, content script injection, and messages
   * --------------------------------------------------------------------- */

  /** Find the tab the user is filling. */
  async function resolveTargetTab() {
    try {
      if (isWindowMode) {
        // A drag window is its own browser window. Use the active tab of the
        // last focused normal browser window instead.
        try {
          const normalWindow = await chrome.windows.getLastFocused({ windowTypes: ['normal'] });
          if (normalWindow && Number.isInteger(normalWindow.id)) {
            const tabs = await chrome.tabs.query({ active: true, windowId: normalWindow.id });
            if (tabs && tabs[0]) return tabs[0];
          }
        } catch (error) {
          // Fall back to the current window query below.
        }
      }
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      return tabs && tabs[0] ? tabs[0] : null;
    } catch (error) {
      return null;
    }
  }

  /** Return a plain message for the most common injection failures. */
  function friendlyPageError(error) {
    const message = String(error && error.message ? error.message : '');
    if (/no tab with id/i.test(message)) {
      return 'The page was closed. Open SnapField on an open website tab.';
    }
    if (/cannot access|extensions gallery|chrome:\/\/|host permission|activetab|permission|missing host/i.test(message)) {
      return 'SnapField cannot fill fields on this page. Open a regular website tab and try again.';
    }
    return 'SnapField cannot run on this page. Reload the page and try again.';
  }

  /** Check whether a content script already answers in this tab. */
  async function pingTab(tabId) {
    try {
      const response = await chrome.tabs.sendMessage(tabId, { type: 'SNAPFIELD_PING' });
      return Boolean(response && response.ok);
    } catch (error) {
      return false;
    }
  }

  /**
   * Make sure the content script is present. The first call tries all frames
   * so drag/drop and click-to-insert work inside same-origin iframes too.
   * If a cross-origin frame blocks that call, inject into the top frame only.
   */
  async function ensureContentScript(tabId) {
    if (!Number.isInteger(tabId)) {
      return { ok: false, message: 'No active browser tab was found. Open a website and try again.' };
    }
    if (await pingTab(tabId)) return { ok: true };

    const files = ['lib/common.js', 'content.js'];
    try {
      await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files });
    } catch (allFramesError) {
      try {
        await chrome.scripting.executeScript({ target: { tabId }, files });
      } catch (topFrameError) {
        return { ok: false, message: friendlyPageError(topFrameError) };
      }
    }

    if (await pingTab(tabId)) return { ok: true };
    return { ok: false, message: 'SnapField could not start on this page. Reload the page and try again.' };
  }

  /** Mark the page as unavailable and update everything that depends on it. */
  function setPageUnavailable(message) {
    state.targetReady = false;
    state.targetField = null;
    state.pageMessage = message;
    renderPageNotice();
    updateTargetUI();
    syncDragAvailability();
  }

  /** Ask the page which field was focused last and update the target bar. */
  async function refreshTarget() {
    if (!state.targetReady || !Number.isInteger(state.targetTabId)) {
      updateTargetUI();
      return;
    }

    dom.refreshTargetBtn.disabled = true;
    dom.targetLabel.textContent = 'Checking the page\u2026';
    dom.targetBar.classList.remove('has-target');

    let field = null;
    try {
      // No frameId: every frame is asked, and only the frame that owns a
      // remembered field answers.
      const response = await chrome.tabs.sendMessage(state.targetTabId, { type: 'SNAPFIELD_GET_CONTEXT' });
      if (response && response.ok && response.field) field = response.field;
    } catch (error) {
      // No frame answered. Check whether the page navigated and the content
      // script is gone; if so, try once to inject it again.
      if (!(await pingTab(state.targetTabId))) {
        const ready = await ensureContentScript(state.targetTabId);
        if (!ready.ok) {
          setPageUnavailable(ready.message);
          return;
        }
        try {
          const retry = await chrome.tabs.sendMessage(state.targetTabId, { type: 'SNAPFIELD_GET_CONTEXT' });
          if (retry && retry.ok && retry.field) field = retry.field;
        } catch (retryError) {
          field = null;
        }
      }
    }

    state.targetField = field;
    updateTargetUI();
  }

  /** Connect to the active tab on popup open. */
  async function initTarget() {
    const tab = await resolveTargetTab();
    if (!tab || !Number.isInteger(tab.id)) {
      setPageUnavailable('No active browser tab was found. Open a website and try again.');
      return;
    }

    state.targetTabId = tab.id;
    const ready = await ensureContentScript(tab.id);
    if (!ready.ok) {
      setPageUnavailable(ready.message);
      return;
    }

    state.targetReady = true;
    state.pageMessage = '';
    renderPageNotice();
    syncDragAvailability();
    await refreshTarget();
  }

  /**
   * Fill the remembered field. Frames without a remembered field stay
   * silent, so exactly one frame answers on success. A closed message port
   * while the content script is still alive means "no field was focused".
   */
  async function fillActive(field) {
    const payload = {
      type: 'SNAPFIELD_FILL_ACTIVE',
      value: field.value,
      label: C.displayFieldLabel(field)
    };

    let response = null;
    try {
      response = await chrome.tabs.sendMessage(state.targetTabId, payload);
    } catch (error) {
      if (await pingTab(state.targetTabId)) {
        return { ok: false, error: 'NO_TARGET' };
      }

      // The page may have navigated since the popup opened. Re-arm once.
      const ready = await ensureContentScript(state.targetTabId);
      if (!ready.ok) {
        setPageUnavailable(ready.message);
        return { ok: false, error: 'PAGE_UNAVAILABLE', message: ready.message };
      }
      state.targetReady = true;
      state.pageMessage = '';
      renderPageNotice();
      syncDragAvailability();

      try {
        response = await chrome.tabs.sendMessage(state.targetTabId, payload);
      } catch (retryError) {
        return { ok: false, error: 'NO_TARGET' };
      }
    }

    if (response && response.ok) return response;
    return response || { ok: false, error: 'NO_TARGET' };
  }

  /* -----------------------------------------------------------------------
   * Insert, copy, and drag actions
   * --------------------------------------------------------------------- */

  /** Insert one field into the remembered page field. */
  async function insertField(field) {
    if (state.inserting) return;
    closeContextMenu();

    if (!state.targetReady) {
      showToast(state.pageMessage || 'Filling is unavailable on this page.', true);
      shakeTargetBar();
      return;
    }
    if (typeof field.value !== 'string' || field.value.trim().length === 0) {
      showToast('That saved value is empty. Add one in Options.', true);
      return;
    }

    state.inserting = true;
    try {
      const entitlement = await globalThis.SnapFieldBilling.getStatus();
      renderBillingStatus(entitlement, null);
      if (!entitlement.active) {
        showToast('Start a free trial or subscribe to fill forms.', true);
        return;
      }
      const result = await fillActive(field);
      if (result && result.ok) {
        state.targetField = { label: result.fieldLabel || C.displayFieldLabel(field) };
        updateTargetUI();
        showToast(`Filled ${C.truncateText(result.fieldLabel || 'the field', 32)}`);

        // The toolbar popup closes after a successful insert so the filled
        // page is visible. A drag window stays open for more values.
        if (!isWindowMode) {
          state.closeTimer = setTimeout(() => window.close(), 520);
        }
      } else if (result && result.error === 'NO_TARGET') {
        showToast('Click a form field on the page first, then pick a value.', true);
        shakeTargetBar();
        void refreshTarget();
      } else {
        showToast(result && result.message ? result.message : 'Could not fill that field.', true);
        shakeTargetBar();
      }
    } catch (error) {
      renderBillingStatus(null, error);
      showToast('Could not verify your subscription. Filling is disabled.', true);
    } finally {
      state.inserting = false;
    }
  }

  /** Copy a value to the clipboard and briefly turn the button into a check. */
  async function copyField(button, field) {
    closeContextMenu();
    const ok = await copyText(field.value);
    if (!ok) {
      showToast('Could not copy. Select the value and copy it manually.', true);
      return;
    }

    if (button) {
      button.classList.add('copied');
      button.replaceChildren(iconElement('i-check', 'icon-check'));
      const originalTitle = button.title;
      button.title = 'Copied';
      if (button._snapfieldTimer) clearTimeout(button._snapfieldTimer);
      button._snapfieldTimer = setTimeout(() => {
        if (!button.isConnected) return;
        button.classList.remove('copied');
        button.title = originalTitle;
        button.replaceChildren(iconElement('i-copy'));
      }, 1250);
    }

    showToast(`Copied ${C.truncateText(C.displayFieldLabel(field), 34)}`);
  }

  /**
   * Tell the content script that a drag started. The value is passed in
   * this message and stays in page memory; dataTransfer only gets a marker,
   * so the page never sees the saved value in the drag payload.
   */
  async function armPageDrag(field) {
    try {
      const entitlement = await globalThis.SnapFieldBilling.getStatus();
      renderBillingStatus(entitlement, null);
      if (!entitlement.active) {
        showToast('Start a free trial or subscribe to fill forms.', true);
        return;
      }
    } catch (error) {
      renderBillingStatus(null, error);
      showToast('Could not verify your subscription. Filling is disabled.', true);
      return;
    }

    const tabId = state.targetTabId;
    if (!Number.isInteger(tabId)) return;

    const message = {
      type: 'SNAPFIELD_DRAG_START',
      value: field.value,
      label: C.displayFieldLabel(field)
    };

    try {
      await chrome.tabs.sendMessage(tabId, message);
      return;
    } catch (error) {
      // The content script may be missing after a navigation. Inject and retry.
    }

    const ready = await ensureContentScript(tabId);
    if (!ready.ok) {
      state.targetReady = false;
      setPageUnavailable(ready.message);
      return;
    }
    try {
      await chrome.tabs.sendMessage(tabId, message);
    } catch (error) {
      // The drag cannot be armed; the user can still click or copy.
    }
  }

  /** Start dragging a value from its handle. */
  function handleDragStart(event, field, card) {
    closeContextMenu();

    if (!state.targetReady) {
      event.preventDefault();
      showToast(state.pageMessage || 'Filling is unavailable on this page.', true);
      return;
    }
    if (typeof field.value !== 'string' || field.value.trim().length === 0) {
      event.preventDefault();
      return;
    }

    const transfer = event.dataTransfer;
    if (!transfer) {
      event.preventDefault();
      return;
    }

    try {
      transfer.effectAllowed = 'copy';
      // Marker only. Do not put the saved value in dataTransfer.
      transfer.setData('application/x-snapfield', '1');
    } catch (error) {
      // Continue: the session message carries the real value.
    }

    try {
      // Use the whole card as the drag image, so the user sees what they move.
      transfer.setDragImage(card, 24, 28);
    } catch (error) {
      // A custom drag image is a nice-to-have.
    }

    card.classList.add('is-dragging');
    void armPageDrag(field);
  }

  /** Clean up a finished drag. */
  function handleDragEnd(event, card) {
    card.classList.remove('is-dragging');

    // In a drag window the native drag result is reliable. Cancel the page
    // session only when nothing was dropped. In the toolbar popup, leave the
    // session alone so the pointer fallback in content.js can finish the job.
    if (!isWindowMode) return;
    if (!Number.isInteger(state.targetTabId)) return;
    const dropEffect = event.dataTransfer ? event.dataTransfer.dropEffect : 'none';
    if (dropEffect === 'none') {
      chrome.tabs.sendMessage(state.targetTabId, { type: 'SNAPFIELD_DRAG_CANCEL' }).catch(() => {});
    }
  }

  /** Open the small popup window that stays open while dragging. */
  function openDragWindow() {
    try {
      chrome.windows.create(
        {
          url: chrome.runtime.getURL('popup.html?mode=window'),
          type: 'popup',
          width: 408,
          height: 672,
          focused: true
        },
        () => {
          // Read lastError to avoid an unchecked runtime error if creation failed.
          const error = chrome.runtime.lastError;
          if (error) {
            showToast('Could not open the drag window. Try again.', true);
            return;
          }
          window.close();
        }
      );
    } catch (error) {
      showToast('Could not open the drag window. Try again.', true);
    }
  }

  /* -----------------------------------------------------------------------
   * Popup right-click menu
   * --------------------------------------------------------------------- */

  /** Open the small field actions menu at the pointer. */
  function openContextMenu(field, clientX, clientY, card) {
    state.contextField = field;

    dom.menuInsert.disabled = !state.targetReady || !field.value.trim();
    dom.menuCopy.disabled = !field.value.length;
    dom.contextMenu.hidden = false;

    let x = clientX;
    let y = clientY;
    // Keyboard context menu events (Shift+F10 / Menu key) may report 0,0.
    if (!x && !y && card) {
      const cardRect = card.getBoundingClientRect();
      x = cardRect.left + 48;
      y = cardRect.bottom - 8;
    }

    const menuRect = dom.contextMenu.getBoundingClientRect();
    const margin = 8;
    x = Math.max(margin, Math.min(x, window.innerWidth - menuRect.width - margin));
    y = Math.max(margin, Math.min(y, window.innerHeight - menuRect.height - margin));
    dom.contextMenu.style.left = `${Math.round(x)}px`;
    dom.contextMenu.style.top = `${Math.round(y)}px`;

    try {
      dom.menuInsert.focus({ preventScroll: true });
    } catch (error) {
      // Focus is optional for the menu to work.
    }
  }

  /** Close the popup's field actions menu. */
  function closeContextMenu() {
    if (dom.contextMenu.hidden) return;
    dom.contextMenu.hidden = true;
    state.contextField = null;
  }

  /* -----------------------------------------------------------------------
   * Options, search, and navigation
   * --------------------------------------------------------------------- */

  /** Open the Options page in a new tab and close this popup/window. */
  function openOptions(hash) {
    const url = chrome.runtime.getURL(`options.html${hash ? `#${hash}` : ''}`);
    const close = () => {
      if (state.closeTimer !== null) clearTimeout(state.closeTimer);
      window.close();
    };

    try {
      chrome.tabs.create({ url, active: true }, () => {
        const error = chrome.runtime.lastError;
        if (error) {
          chrome.runtime.openOptionsPage().catch(() => {});
        }
        close();
      });
    } catch (error) {
      chrome.runtime.openOptionsPage().catch(() => {});
      close();
    }
  }

  /** Clear the search field and show every value again. */
  function clearSearch() {
    state.query = '';
    dom.searchInput.value = '';
    dom.clearSearchBtn.hidden = true;
    renderFields();
    dom.searchInput.focus();
  }

  /* -----------------------------------------------------------------------
   * Event wiring
   * --------------------------------------------------------------------- */

  function bindEvents() {
    dom.billingActionBtn.addEventListener('click', () => {
      void handleBillingAction();
    });
    dom.billingRefreshBtn.addEventListener('click', () => {
      void refreshBillingStatus();
    });
    dom.profileSelect.addEventListener('change', () => {
      void setActiveProfile(dom.profileSelect.value);
    });

    dom.openDragWindowBtn.addEventListener('click', openDragWindow);
    dom.openOptionsBtn.addEventListener('click', () => openOptions());
    dom.editSampleBtn.addEventListener('click', () => openOptions('fields'));
    dom.dismissSampleBtn.addEventListener('click', () => {
      void dismissSampleBanner();
    });
    dom.manageBtn.addEventListener('click', () => openOptions('fields'));
    dom.emptyActionBtn.addEventListener('click', () => {
      if (state.emptyAction === 'clear') clearSearch();
      else openOptions('fields');
    });

    dom.refreshTargetBtn.addEventListener('click', () => {
      void refreshTarget();
    });

    dom.searchInput.addEventListener('input', () => {
      state.query = dom.searchInput.value;
      dom.clearSearchBtn.hidden = state.query.length === 0;
      renderFields();
    });

    dom.clearSearchBtn.addEventListener('click', clearSearch);

    dom.searchInput.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (state.query) clearSearch();
        else dom.searchInput.blur();
      } else if (event.key === 'Enter' && state.query && state.emptyAction === 'clear') {
        clearSearch();
      }
    });

    dom.menuInsert.addEventListener('click', () => {
      const field = state.contextField;
      closeContextMenu();
      if (field) void insertField(field);
    });

    dom.menuCopy.addEventListener('click', () => {
      const field = state.contextField;
      closeContextMenu();
      if (field) void copyField(null, field);
    });

    dom.menuOptions.addEventListener('click', () => {
      closeContextMenu();
      openOptions('fields');
    });

    // Close the popup menu on an outside press, Escape, resize, or blur.
    document.addEventListener('pointerdown', (event) => {
      if (dom.contextMenu.hidden) return;
      if (!dom.contextMenu.contains(event.target)) closeContextMenu();
    }, true);

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !dom.contextMenu.hidden) {
        event.preventDefault();
        closeContextMenu();
        const card = dom.fieldList.querySelector('.field-card');
        const main = card ? card.querySelector('.field-main') : null;
        if (main) main.focus();
      }
    });

    window.addEventListener('resize', closeContextMenu);
    window.addEventListener('blur', closeContextMenu);
    dom.fieldArea.addEventListener('scroll', closeContextMenu, true);

    chrome.storage.onChanged.addListener(handleStorageChange);
  }

  /* -----------------------------------------------------------------------
   * Start
   * --------------------------------------------------------------------- */

  async function start() {
    if (isWindowMode) {
      dom.windowModeBadge.hidden = false;
      dom.brandSub.textContent = 'Stays open while you drag';
    } else {
      dom.windowModeBadge.hidden = true;
    }

    bindEvents();
    watchSystemTheme();
    updateTargetUI();
    void renderShortcut();
    await loadData();
    await refreshBillingStatus();
    await initTarget();
  }

  void start();
})();
