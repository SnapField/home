/*
 * SnapField - Options page logic
 * ---------------------------------------------------------------------------
 * Manages profiles, unlimited custom fields, appearance, smart suggestions,
 * JSON export/import, and reset. Form data is saved to chrome.storage.local;
 * billing requests are handled separately by lib/billing.js.
 */
(function initSnapFieldOptions() {
  'use strict';

  const C = globalThis.SnapFieldCommon;
  if (!C) {
    console.error('[SnapField] Shared library did not load.');
    return;
  }

  /* -----------------------------------------------------------------------
   * DOM references and state
   * --------------------------------------------------------------------- */

  const $ = (id) => document.getElementById(id);

  const dom = {
    saveStatus: $('saveStatus'),
    saveStatusText: $('saveStatusText'),
    profileCount: $('profileCount'),
    profileList: $('profileList'),
    addProfileBtn: $('addProfileBtn'),
    sampleBadge: $('sampleBadge'),
    profileActivePill: $('profileActivePill'),
    profileNameInput: $('profileNameInput'),
    useProfileBtn: $('useProfileBtn'),
    useProfileBtnText: $('useProfileBtnText'),
    deleteProfileBtn: $('deleteProfileBtn'),
    editorMeta: $('editorMeta'),
    addFieldBtn: $('addFieldBtn'),
    fieldsEmpty: $('fieldsEmpty'),
    addFirstFieldBtn: $('addFirstFieldBtn'),
    fieldsList: $('fieldsList'),
    themeInputs: Array.from(document.querySelectorAll('input[name="theme"]')),
    smartToggle: $('smartToggle'),
    shortcutKbd: $('shortcutKbd'),
    changeShortcutBtn: $('changeShortcutBtn'),
    dataStats: $('dataStats'),
    exportBtn: $('exportBtn'),
    importBtn: $('importBtn'),
    importInput: $('importInput'),
    importError: $('importError'),
    resetBtn: $('resetBtn'),
    confirmDialog: $('confirmDialog'),
    confirmIcon: $('confirmIcon'),
    confirmIconUse: $('confirmIconUse'),
    confirmTitle: $('confirmTitle'),
    confirmMessage: $('confirmMessage'),
    confirmCancel: $('confirmCancel'),
    confirmOk: $('confirmOk'),
    toast: $('toast'),
    billingMessage: $('billingMessage'),
    billingError: $('billingError'),
    billingActionBtn: $('billingActionBtn'),
    billingRefreshBtn: $('billingRefreshBtn')
  };

  /** Accent colors cycled through profile avatars. */
  const AVATAR_TONES = 6;
  const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

  const state = {
    data: null,
    selectedProfileId: null,
    saveTimer: null,
    saveInFlight: false,
    pendingSave: false,
    confirmAction: null,
    toastTimer: null
  };
  let entitlement = null;

  /* -----------------------------------------------------------------------
   * Small helpers
   * --------------------------------------------------------------------- */

  /** Return the plural form for a count. */
  function plural(count, singular, pluralForm) {
    return count === 1 ? singular : (pluralForm || `${singular}s`);
  }

  /** Create an SVG <use> icon from the inline sprite in options.html. */
  function iconElement(id, extraClass) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', extraClass ? `icon ${extraClass}` : 'icon');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', `#${id}`);
    svg.appendChild(use);
    return svg;
  }

  /** Show a short toast at the bottom of the page. */
  function showToast(message, isError) {
    if (state.toastTimer !== null) clearTimeout(state.toastTimer);
    dom.toast.textContent = message;
    dom.toast.classList.toggle('is-error', isError === true);
    dom.toast.hidden = false;

    // Restart the entrance animation for a second toast.
    dom.toast.style.animation = 'none';
    void dom.toast.offsetWidth;
    dom.toast.style.animation = '';

    state.toastTimer = setTimeout(() => {
      state.toastTimer = null;
      dom.toast.hidden = true;
    }, 2700);
  }

  function renderBillingStatus(status, error) {
    entitlement = status;
    dom.billingError.hidden = !error;
    dom.billingError.textContent = error
      ? 'Could not verify your subscription. Form filling stays locked until verification works.'
      : '';

    if (error) {
      dom.billingMessage.textContent = 'Subscription status is unavailable.';
      dom.billingActionBtn.textContent = 'Try again';
      dom.billingActionBtn.dataset.action = 'refresh';
    } else if (status.active) {
      const trial = /trial/i.test(status.status);
      dom.billingMessage.textContent = trial
        ? 'Your 7-day free trial is active. It renews at $5/month unless canceled.'
        : status.cancelAtPeriodEnd ? 'Your subscription remains active through the current billing period.' : 'Your $5/month subscription is active.';
      dom.billingActionBtn.textContent = status.portalUrl ? 'Manage billing' : 'Refresh status';
      dom.billingActionBtn.dataset.action = status.portalUrl ? 'portal' : 'refresh';
    } else {
      dom.billingMessage.textContent = '7 days free, then $5/month. Cancel anytime.';
      dom.billingActionBtn.textContent = 'Start free trial';
      dom.billingActionBtn.dataset.action = 'checkout';
    }
  }

  async function refreshBillingStatus() {
    dom.billingRefreshBtn.disabled = true;
    try {
      renderBillingStatus(await globalThis.SnapFieldBilling.getStatus(), null);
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
      if (dom.billingActionBtn.dataset.action === 'portal' && entitlement && entitlement.portalUrl) {
        await globalThis.SnapFieldBilling.openPortal(entitlement.portalUrl);
      } else if (dom.billingActionBtn.dataset.action === 'refresh') {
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

  /** Update the header save indicator. */
  function setSaveStatus(status) {
    dom.saveStatus.classList.remove('is-saved', 'is-saving', 'is-error');
    dom.saveStatus.classList.add(`is-${status}`);
    dom.saveStatusText.textContent = status === 'saved'
      ? 'All changes saved'
      : status === 'saving' ? 'Saving\u2026' : 'Not saved';
  }

  /** Two-letter initials for a profile avatar. */
  function getInitials(name) {
    const words = C.displayProfileName({ name }).split(/\s+/).filter(Boolean);
    if (words.length === 0) return '?';
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }

  /** Count total and filled fields in a profile. */
  function getProfileCounts(profile) {
    const fields = profile && Array.isArray(profile.fields) ? profile.fields : [];
    const filled = fields.filter((field) => typeof field.value === 'string' && field.value.trim().length > 0).length;
    return { total: fields.length, filled };
  }

  /** Resolve the currently edited profile, repairing the selection if needed. */
  function getSelectedProfile() {
    const profiles = state.data.profiles;
    let profile = profiles.find((candidate) => candidate.id === state.selectedProfileId);
    if (!profile) {
      profile = C.getActiveProfile(state.data) || profiles[0] || null;
      state.selectedProfileId = profile ? profile.id : null;
    }
    return profile;
  }

  /* -----------------------------------------------------------------------
   * Theme
   * --------------------------------------------------------------------- */

  /** Apply "system", "light", or "dark" by resolving system to a real theme. */
  function applyTheme(theme) {
    document.documentElement.dataset.theme = C.resolveTheme(theme);
  }

  /** Follow OS theme changes while "System" is selected. */
  function watchSystemTheme() {
    if (typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      if (state.data && state.data.settings.theme === 'system') applyTheme('system');
    };
    if (typeof media.addEventListener === 'function') media.addEventListener('change', onChange);
  }

  /* -----------------------------------------------------------------------
   * Saving
   * --------------------------------------------------------------------- */

  /**
   * Save the latest state. If another save starts while this one is waiting
   * on storage, the loop runs once more so the newest edits are not lost.
   */
  async function flushSave() {
    if (!state.data) return;
    if (state.saveInFlight) {
      state.pendingSave = true;
      return;
    }

    state.saveInFlight = true;
    try {
      do {
        state.pendingSave = false;
        if (state.saveTimer !== null) {
          clearTimeout(state.saveTimer);
          state.saveTimer = null;
        }
        setSaveStatus('saving');
        await C.saveData(C.normalizeData(state.data));
      } while (state.pendingSave);
      setSaveStatus('saved');
    } catch (error) {
      setSaveStatus('error');
      showToast('Could not save changes. Chrome storage may be full.', true);
    } finally {
      state.saveInFlight = false;
    }
  }

  /** Debounce fast typing so storage is not written on every key press. */
  function scheduleSave() {
    state.pendingSave = true;
    setSaveStatus('saving');
    if (state.saveTimer !== null) clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(() => {
      state.saveTimer = null;
      void flushSave();
    }, 300);
  }

  /** Save right away (used after structural changes and setting toggles). */
  function saveNow() {
    state.pendingSave = true;
    if (state.saveTimer !== null) {
      clearTimeout(state.saveTimer);
      state.saveTimer = null;
    }
    void flushSave();
  }

  /** Best-effort save when the tab is closing. */
  function flushPendingOnExit() {
    if (!state.data) return;
    if (state.saveTimer !== null) {
      clearTimeout(state.saveTimer);
      state.saveTimer = null;
    }
    if (!state.pendingSave) return;
    state.pendingSave = false;
    try {
      // storage.local.set is dispatched immediately; the browser normally
      // finishes it even while the page is unloading.
      chrome.storage.local.set({ [C.STORAGE_KEY]: C.normalizeData(state.data) }).catch(() => {});
    } catch (error) {
      // Nothing else can be done during unload.
    }
  }

  /* -----------------------------------------------------------------------
   * Profile sidebar
   * --------------------------------------------------------------------- */

  /** Build the clickable profile list in the sidebar. */
  function renderProfileList() {
    const data = state.data;
    dom.profileList.replaceChildren();
    dom.profileCount.textContent = String(data.profiles.length);

    data.profiles.forEach((profile, index) => {
      const selected = profile.id === state.selectedProfileId;
      const active = profile.id === data.settings.activeProfileId;
      const counts = getProfileCounts(profile);

      const item = document.createElement('button');
      item.type = 'button';
      item.className = `profile-item${selected ? ' is-selected' : ''}`;
      item.dataset.profileId = profile.id;
      item.setAttribute('aria-current', selected ? 'true' : 'false');

      const avatar = document.createElement('span');
      avatar.className = `profile-avatar tone-${index % AVATAR_TONES}`;
      avatar.setAttribute('aria-hidden', 'true');
      avatar.textContent = getInitials(C.displayProfileName(profile));

      const copy = document.createElement('span');
      copy.className = 'profile-item-copy';
      const name = document.createElement('span');
      name.className = 'profile-item-name';
      name.textContent = C.displayProfileName(profile);
      const meta = document.createElement('span');
      meta.className = 'profile-item-meta';
      if (counts.total === 0) {
        meta.textContent = 'No fields yet';
      } else if (counts.filled === 0) {
        meta.textContent = `${counts.total} ${plural(counts.total, 'field')} \u00b7 No values yet`;
      } else {
        meta.textContent = `${counts.filled} ${plural(counts.filled, 'value')}` +
          (counts.total > counts.filled ? ` \u00b7 ${counts.total - counts.filled} empty` : '');
      }
      copy.append(name, meta);

      item.append(avatar, copy);
      if (active) {
        const tag = document.createElement('span');
        tag.className = 'profile-active-tag';
        tag.textContent = 'Active';
        item.appendChild(tag);
      }

      item.addEventListener('click', () => selectProfile(profile.id));
      dom.profileList.appendChild(item);
    });
  }

  /** Switch the profile shown in the editor. */
  function selectProfile(profileId) {
    state.selectedProfileId = profileId;
    renderProfileList();
    renderEditor();

    // The sidebar buttons were rebuilt, so restore keyboard focus to the
    // profile that was just chosen.
    const chosen = Array.from(dom.profileList.querySelectorAll('.profile-item'))
      .find((item) => item.dataset.profileId === profileId);
    if (chosen) chosen.focus({ preventScroll: true });
  }

  /** Add a new, empty profile and start editing it. */
  function addProfile() {
    const profile = { id: C.createId('p'), name: 'New profile', isSample: false, fields: [] };
    state.data.profiles.push(profile);
    state.selectedProfileId = profile.id;
    saveNow();
    renderAll();

    dom.profileNameInput.focus({ preventScroll: true });
    dom.profileNameInput.scrollIntoView({ block: 'nearest' });
    dom.profileNameInput.select();
  }

  /** Clear the example marker as soon as the user edits the example data. */
  function markSampleEdited(profile) {
    if (!profile || !profile.isSample) return;
    profile.isSample = false;
    dom.sampleBadge.hidden = true;
  }

  /* -----------------------------------------------------------------------
   * Profile editor
   * --------------------------------------------------------------------- */

  /** Show the selected profile in the editor without rebuilding fields. */
  function renderEditor() {
    const profile = getSelectedProfile();
    if (!profile) return;

    dom.profileNameInput.value = profile.name;

    const isActive = profile.id === state.data.settings.activeProfileId;
    dom.profileActivePill.hidden = !isActive;
    dom.sampleBadge.hidden = !profile.isSample;

    dom.useProfileBtn.disabled = isActive;
    dom.useProfileBtnText.textContent = isActive ? 'Active in popup' : 'Use in popup';

    const onlyProfile = state.data.profiles.length <= 1;
    dom.deleteProfileBtn.disabled = onlyProfile;
    dom.deleteProfileBtn.title = onlyProfile ? 'Keep at least one profile.' : 'Delete this profile';

    updateEditorMeta(profile);
    renderFields(profile);
  }

  /** Update the "N fields · N filled" line below the profile name. */
  function updateEditorMeta(profile) {
    const counts = getProfileCounts(profile);
    if (counts.total === 0) {
      dom.editorMeta.textContent = 'No fields yet';
      return;
    }
    let text = `${counts.total} ${plural(counts.total, 'field')} \u00b7 ${counts.filled} filled`;
    if (counts.total > counts.filled) {
      text += ` \u00b7 ${counts.total - counts.filled} empty`;
    }
    dom.editorMeta.textContent = text;
  }

  /** Grow a textarea to fit its content, up to the CSS max-height. */
  function autoGrow(textarea) {
    textarea.style.height = 'auto';
    const fullHeight = textarea.scrollHeight + 2; // +2px for the top/bottom border
    const nextHeight = Math.max(37, Math.min(180, fullHeight));
    textarea.style.height = `${nextHeight}px`;
    textarea.style.overflowY = fullHeight > 180 ? 'auto' : 'hidden';
  }

  /** Find a rendered field row by its field ID. */
  function findFieldRow(fieldId) {
    return Array.from(dom.fieldsList.querySelectorAll('.field-row'))
      .find((row) => row.dataset.fieldId === fieldId) || null;
  }

  /** Build one editable field row. All stored text is set with .value/textContent. */
  function buildFieldRow(profile, field, index) {
    const row = document.createElement('div');
    row.className = 'field-row';
    row.dataset.fieldId = field.id;

    const indexEl = document.createElement('span');
    indexEl.className = 'field-index';
    indexEl.setAttribute('aria-hidden', 'true');
    indexEl.textContent = String(index + 1).padStart(2, '0');

    const inputs = document.createElement('div');
    inputs.className = 'field-inputs';

    // Label input.
    const labelGroup = document.createElement('label');
    labelGroup.className = 'input-group';
    const labelCaption = document.createElement('span');
    labelCaption.className = 'input-label';
    labelCaption.textContent = 'Label';
    const labelInput = document.createElement('input');
    labelInput.type = 'text';
    labelInput.className = 'text-input field-label-input';
    labelInput.placeholder = 'e.g. Work email';
    labelInput.maxLength = 120;
    labelInput.autocomplete = 'off';
    labelInput.spellcheck = false;
    labelInput.value = field.label;
    labelInput.setAttribute('aria-label', `Label for field ${index + 1}`);
    labelGroup.append(labelCaption, labelInput);

    // Value textarea.
    const valueGroup = document.createElement('label');
    valueGroup.className = 'input-group';
    const valueCaption = document.createElement('span');
    valueCaption.className = 'input-label';
    valueCaption.textContent = 'Value';
    const valueInput = document.createElement('textarea');
    valueInput.className = 'text-input field-value-input';
    valueInput.rows = 1;
    valueInput.placeholder = 'Value to insert';
    valueInput.spellcheck = false;
    valueInput.value = field.value;
    valueInput.setAttribute('aria-label', `Value for field ${index + 1}`);
    valueGroup.append(valueCaption, valueInput);

    inputs.append(labelGroup, valueGroup);

    // Row actions: move up, move down, delete.
    const actions = document.createElement('div');
    actions.className = 'row-actions';

    const upBtn = document.createElement('button');
    upBtn.type = 'button';
    upBtn.className = 'icon-btn row-up';
    upBtn.appendChild(iconElement('i-arrow-up'));
    upBtn.disabled = index === 0;
    upBtn.title = index === 0 ? 'Already first' : 'Move up';
    upBtn.setAttribute('aria-label', `Move ${C.displayFieldLabel(field)} up`);
    upBtn.addEventListener('click', () => moveField(profile, field.id, -1));

    const downBtn = document.createElement('button');
    downBtn.type = 'button';
    downBtn.className = 'icon-btn row-down';
    downBtn.appendChild(iconElement('i-arrow-down'));
    downBtn.disabled = index === profile.fields.length - 1;
    downBtn.title = index === profile.fields.length - 1 ? 'Already last' : 'Move down';
    downBtn.setAttribute('aria-label', `Move ${C.displayFieldLabel(field)} down`);
    downBtn.addEventListener('click', () => moveField(profile, field.id, 1));

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'icon-btn row-delete';
    deleteBtn.appendChild(iconElement('i-trash'));
    deleteBtn.title = 'Delete field';
    deleteBtn.setAttribute('aria-label', `Delete ${C.displayFieldLabel(field)}`);
    deleteBtn.addEventListener('click', () => requestDeleteField(profile, field.id));

    actions.append(upBtn, downBtn, deleteBtn);

    // Live edit: update state, metadata, sidebar counts, and queue a save.
    labelInput.addEventListener('input', () => {
      field.label = labelInput.value;
      markSampleEdited(profile);
      updateEditorMeta(profile);
      renderProfileList();
      scheduleSave();
    });

    labelInput.addEventListener('blur', () => {
      const trimmed = labelInput.value.trim();
      if (trimmed !== labelInput.value) {
        labelInput.value = trimmed;
        field.label = trimmed;
      }
      deleteBtn.setAttribute('aria-label', `Delete ${C.displayFieldLabel(field)}`);
      scheduleSave();
    });

    valueInput.addEventListener('input', () => {
      field.value = valueInput.value;
      autoGrow(valueInput);
      markSampleEdited(profile);
      updateEditorMeta(profile);
      renderProfileList();
      scheduleSave();
    });

    row.append(indexEl, inputs, actions);
    return row;
  }

  /** Rebuild the field rows for one profile. */
  function renderFields(profile) {
    const fields = profile.fields || [];
    dom.fieldsList.replaceChildren();
    dom.fieldsList.hidden = fields.length === 0;
    dom.fieldsEmpty.hidden = fields.length !== 0;

    fields.forEach((field, index) => {
      dom.fieldsList.appendChild(buildFieldRow(profile, field, index));
    });

    // Size each textarea after it is attached so scrollHeight is accurate.
    dom.fieldsList.querySelectorAll('textarea').forEach(autoGrow);
  }

  /** Append a new empty field, save, and focus its label input. */
  function addField() {
    const profile = getSelectedProfile();
    if (!profile) return;

    const field = { id: C.createId('f'), label: '', value: '' };
    profile.fields.push(field);
    markSampleEdited(profile);
    saveNow();

    updateEditorMeta(profile);
    renderFields(profile);
    renderProfileList();
    renderDataStats();

    const row = findFieldRow(field.id);
    if (!row) return;
    const input = row.querySelector('.field-label-input');
    if (input) {
      input.focus({ preventScroll: true });
      input.scrollIntoView({ block: 'nearest' });
    }
  }

  /** Move a field up or down by one position and keep keyboard focus nearby. */
  function moveField(profile, fieldId, delta) {
    const index = profile.fields.findIndex((field) => field.id === fieldId);
    const target = index + delta;
    if (index < 0 || target < 0 || target >= profile.fields.length) return;

    [profile.fields[index], profile.fields[target]] = [profile.fields[target], profile.fields[index]];
    saveNow();
    renderFields(profile);

    const row = findFieldRow(fieldId);
    if (!row) return;
    const movedButton = row.querySelector(delta < 0 ? '.row-up' : '.row-down');
    const otherButton = row.querySelector(delta < 0 ? '.row-down' : '.row-up');
    const focusTarget = movedButton && !movedButton.disabled ? movedButton : otherButton;
    if (focusTarget) focusTarget.focus();
  }

  /** Ask before deleting a field that contains text; remove blank rows at once. */
  function requestDeleteField(profile, fieldId) {
    const field = profile.fields.find((candidate) => candidate.id === fieldId);
    if (!field) return;

    const remove = () => {
      const current = state.data.profiles.find((candidate) => candidate.id === profile.id);
      if (!current) return;
      markSampleEdited(current);
      current.fields = current.fields.filter((candidate) => candidate.id !== fieldId);
      saveNow();
      updateEditorMeta(current);
      renderFields(current);
      renderProfileList();
      renderDataStats();
      showToast('Field deleted.');
    };

    if (!field.label.trim() && field.value.length === 0) {
      remove();
      return;
    }

    confirmDialog({
      title: 'Delete this field?',
      message: `\u201C${C.displayFieldLabel(field)}\u201D and its saved value will be removed from \u201C${C.displayProfileName(profile)}\u201D.`,
      confirmLabel: 'Delete field',
      danger: true,
      icon: 'trash',
      onConfirm: remove
    });
  }

  /** Make the selected profile the one shown in the popup. */
  function useSelectedProfile() {
    const profile = getSelectedProfile();
    if (!profile || profile.id === state.data.settings.activeProfileId) return;

    state.data.settings.activeProfileId = profile.id;
    saveNow();
    renderProfileList();
    renderEditor();
    showToast(`\u201C${C.truncateText(C.displayProfileName(profile), 28)}\u201D is now active in the popup.`);
  }

  /** Delete the selected profile after confirmation. */
  function requestDeleteProfile() {
    const profile = getSelectedProfile();
    if (!profile || state.data.profiles.length <= 1) return;

    const counts = getProfileCounts(profile);
    confirmDialog({
      title: 'Delete this profile?',
      message: `\u201C${C.displayProfileName(profile)}\u201D and its ${counts.filled} saved ${plural(counts.filled, 'value')} will be removed. This cannot be undone.`,
      confirmLabel: 'Delete profile',
      danger: true,
      icon: 'trash',
      onConfirm: () => {
        const index = state.data.profiles.findIndex((candidate) => candidate.id === profile.id);
        if (index < 0) return;
        state.data.profiles.splice(index, 1);

        if (state.data.settings.activeProfileId === profile.id) {
          state.data.settings.activeProfileId = state.data.profiles[0].id;
        }
        if (state.selectedProfileId === profile.id) {
          state.selectedProfileId = state.data.settings.activeProfileId;
        }

        saveNow();
        renderAll();
        showToast('Profile deleted.');
      }
    });
  }

  /* -----------------------------------------------------------------------
   * Preferences and data summary
   * --------------------------------------------------------------------- */

  /** Reflect saved preferences in the form controls. */
  function renderPreferences() {
    const theme = state.data.settings.theme;
    dom.themeInputs.forEach((input) => {
      input.checked = input.value === theme;
    });
    dom.smartToggle.checked = state.data.settings.smartSuggestions !== false;
  }

  /** Update the profile/field summary above the backup actions. */
  function renderDataStats() {
    const stats = C.getDataStats(state.data);
    dom.dataStats.textContent =
      `${stats.profiles} ${plural(stats.profiles, 'profile')} \u00b7 ` +
      `${stats.fields} ${plural(stats.fields, 'field')} \u00b7 ` +
      `${stats.filled} ready to insert`;
  }

  /** Rebuild the whole page from state.data. */
  function renderAll() {
    getSelectedProfile(); // Repair selection before the sidebar renders.
    renderProfileList();
    renderEditor();
    renderPreferences();
    renderDataStats();
  }

  /** Load and display the assigned keyboard shortcut. */
  async function renderShortcut() {
    try {
      const commands = await chrome.commands.getAll();
      const command = commands.find((item) => item.name === '_execute_action');
      const shortcut = command && command.shortcut ? command.shortcut : '';
      dom.shortcutKbd.textContent = shortcut || 'Not set';
    } catch (error) {
      dom.shortcutKbd.textContent = 'Not set';
    }
  }

  /* -----------------------------------------------------------------------
   * Export and import
   * --------------------------------------------------------------------- */

  /** Download all data as a pretty-printed JSON backup. */
  function exportBackup() {
    try {
      const payload = C.buildExportPayload(state.data);
      const json = JSON.stringify(payload, null, 2);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const stamp = new Date().toISOString().slice(0, 10);

      const link = document.createElement('a');
      link.href = url;
      link.download = `snapfield-backup-${stamp}.json`;
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);

      showToast('Backup downloaded.');
    } catch (error) {
      showToast('Could not create the backup file.', true);
    }
  }

  /** Show an import validation error next to the import controls. */
  function showImportError(message) {
    dom.importError.textContent = message;
    dom.importError.hidden = false;
  }

  /** Clear the import validation message. */
  function hideImportError() {
    dom.importError.hidden = true;
    dom.importError.textContent = '';
  }

  /** Validate a chosen backup file and ask for confirmation before replacing data. */
  async function handleImportFile(file) {
    hideImportError();
    if (!file) return;

    if (file.size > MAX_IMPORT_BYTES) {
      showImportError('That file is larger than 5 MB. Choose a smaller SnapField backup.');
      return;
    }

    let parsed;
    try {
      parsed = JSON.parse(await file.text());
    } catch (error) {
      showImportError('That file is not valid JSON. Choose a SnapField backup.');
      return;
    }

    const result = C.validateImportData(parsed);
    if (!result.ok) {
      showImportError(result.error);
      showToast(result.error, true);
      return;
    }

    const stats = C.getDataStats(result.data);
    const message =
      `This backup has ${stats.profiles} ${plural(stats.profiles, 'profile')} and ` +
      `${stats.fields} ${plural(stats.fields, 'field')} (${stats.filled} ready to insert). ` +
      'Importing it replaces all current profiles, values, and preferences.';

    confirmDialog({
      title: 'Replace your SnapField data?',
      message,
      confirmLabel: 'Import backup',
      danger: false,
      icon: 'upload',
      onConfirm: async () => {
        if (state.saveTimer !== null) {
          clearTimeout(state.saveTimer);
          state.saveTimer = null;
        }
        state.pendingSave = false;

        try {
          await C.saveData(result.data);
          state.data = await C.ensureData();
        } catch (error) {
          showToast('Could not import the backup. Chrome storage may be full.', true);
          return;
        }

        state.selectedProfileId = state.data.settings.activeProfileId ||
          (state.data.profiles[0] && state.data.profiles[0].id) || null;
        applyTheme(state.data.settings.theme);
        renderAll();
        setSaveStatus('saved');
        showToast(`Imported ${stats.profiles} ${plural(stats.profiles, 'profile')} with ${stats.filled} ${plural(stats.filled, 'value')}.`);
      }
    });
  }

  /* -----------------------------------------------------------------------
   * Reset
   * --------------------------------------------------------------------- */

  /** Confirm, then erase everything and restore the example profile. */
  function requestReset() {
    confirmDialog({
      title: 'Reset all SnapField data?',
      message: 'This deletes every profile, saved value, and preference, then restores the example profile. This cannot be undone.',
      confirmLabel: 'Reset everything',
      danger: true,
      icon: 'refresh',
      onConfirm: async () => {
        if (state.saveTimer !== null) {
          clearTimeout(state.saveTimer);
          state.saveTimer = null;
        }
        state.pendingSave = false;

        try {
          state.data = await C.resetData();
        } catch (error) {
          showToast('Could not reset data. Try again.', true);
          return;
        }

        state.selectedProfileId = state.data.settings.activeProfileId ||
          (state.data.profiles[0] && state.data.profiles[0].id) || null;
        applyTheme(state.data.settings.theme);
        hideImportError();
        renderAll();
        setSaveStatus('saved');
        showToast('SnapField was reset to the example profile.');
      }
    });
  }

  /* -----------------------------------------------------------------------
   * Confirmation dialog
   * --------------------------------------------------------------------- */

  /**
   * Open the shared confirmation dialog. The callback runs only after the
   * dialog is closed, so it can show toasts or start async work safely.
   */
  function confirmDialog(options) {
    const config = options && typeof options === 'object' ? options : {};
    state.confirmAction = typeof config.onConfirm === 'function' ? config.onConfirm : null;

    dom.confirmTitle.textContent = config.title || 'Confirm';
    dom.confirmMessage.textContent = config.message || '';
    dom.confirmOk.textContent = config.confirmLabel || 'Confirm';
    dom.confirmOk.className = config.danger ? 'btn btn-danger' : 'btn btn-primary';
    dom.confirmIcon.classList.toggle('is-danger', config.danger === true);

    const iconName = config.icon || (config.danger ? 'warning' : 'upload');
    dom.confirmIconUse.setAttribute('href', `#i-${iconName}`);

    if (dom.confirmDialog.open) dom.confirmDialog.close();
    dom.confirmDialog.showModal();

    // Cancel is the safe default for destructive actions.
    try {
      dom.confirmCancel.focus();
    } catch (error) {
      // Focus is optional.
    }
  }

  /** Close the dialog without running its action. */
  function cancelConfirm() {
    state.confirmAction = null;
    if (dom.confirmDialog.open) dom.confirmDialog.close();
  }

  /** Run the dialog's action after closing it. */
  function acceptConfirm() {
    const action = state.confirmAction;
    state.confirmAction = null;
    if (dom.confirmDialog.open) dom.confirmDialog.close();
    if (!action) return;

    Promise.resolve()
      .then(action)
      .catch(() => showToast('Something went wrong. Try again.', true));
  }

  /* -----------------------------------------------------------------------
   * Navigation helpers
   * --------------------------------------------------------------------- */

  /** Open Chrome's shortcut editor. Show instructions if Chrome blocks it. */
  function openShortcutSettings() {
    const url = 'chrome://extensions/shortcuts';
    try {
      chrome.tabs.create({ url }, () => {
        const error = chrome.runtime.lastError;
        if (error) {
          showToast('Open chrome://extensions/shortcuts in a new tab to change the shortcut.');
        }
      });
    } catch (error) {
      showToast('Open chrome://extensions/shortcuts in a new tab to change the shortcut.');
    }
  }

  /** Scroll to or focus the part of the page named by the opening hash. */
  function handleInitialHash() {
    const hash = window.location.hash;
    if (!hash) return;

    const reducedMotion = typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const behavior = reducedMotion ? 'auto' : 'smooth';

    if (hash === '#fields') {
      setTimeout(() => {
        dom.profileNameInput.scrollIntoView({ behavior, block: 'center' });
        dom.profileNameInput.focus({ preventScroll: true });
        dom.profileNameInput.select();
      }, 80);
      return;
    }

    if (hash === '#data') {
      setTimeout(() => {
        $('data-section').scrollIntoView({ behavior, block: 'start' });
      }, 80);
      return;
    }

    // Any real element ID (for example #preferences-section) can also be used.
    const target = document.getElementById(hash.slice(1));
    if (target) {
      setTimeout(() => target.scrollIntoView({ behavior, block: 'start' }), 80);
    }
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
    dom.addProfileBtn.addEventListener('click', addProfile);
    dom.addFieldBtn.addEventListener('click', addField);
    dom.addFirstFieldBtn.addEventListener('click', addField);

    // Profile name.
    dom.profileNameInput.addEventListener('input', () => {
      const profile = getSelectedProfile();
      if (!profile) return;
      profile.name = dom.profileNameInput.value;
      markSampleEdited(profile);
      renderProfileList();
      scheduleSave();
    });

    dom.profileNameInput.addEventListener('blur', () => {
      const profile = getSelectedProfile();
      if (!profile) return;
      const trimmed = dom.profileNameInput.value.trim() || 'Untitled profile';
      if (trimmed !== profile.name || dom.profileNameInput.value !== trimmed) {
        profile.name = trimmed;
        dom.profileNameInput.value = trimmed;
        renderProfileList();
        saveNow();
      } else if (state.saveTimer !== null) {
        saveNow();
      }
    });

    dom.profileNameInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        dom.profileNameInput.blur();
      }
    });

    dom.useProfileBtn.addEventListener('click', useSelectedProfile);
    dom.deleteProfileBtn.addEventListener('click', requestDeleteProfile);

    // Flush pending text edits as soon as focus leaves the editor.
    dom.fieldsList.addEventListener('focusout', (event) => {
      if (event.target && event.target.matches && event.target.matches('.text-input') && state.saveTimer !== null) {
        saveNow();
      }
    });

    // Appearance.
    dom.themeInputs.forEach((input) => {
      input.addEventListener('change', () => {
        if (!input.checked || !state.data) return;
        state.data.settings.theme = input.value;
        applyTheme(input.value);
        saveNow();
      });
    });

    // Smart suggestions.
    dom.smartToggle.addEventListener('change', () => {
      if (!state.data) return;
      state.data.settings.smartSuggestions = dom.smartToggle.checked;
      saveNow();
    });

    dom.changeShortcutBtn.addEventListener('click', openShortcutSettings);

    // Backup actions.
    dom.exportBtn.addEventListener('click', exportBackup);
    dom.importBtn.addEventListener('click', () => dom.importInput.click());
    dom.importInput.addEventListener('change', () => {
      const file = dom.importInput.files && dom.importInput.files[0] ? dom.importInput.files[0] : null;
      // Reset the input so choosing the same file again still fires "change".
      dom.importInput.value = '';
      void handleImportFile(file);
    });
    dom.resetBtn.addEventListener('click', requestReset);

    // Confirmation dialog.
    dom.confirmOk.addEventListener('click', acceptConfirm);
    dom.confirmCancel.addEventListener('click', cancelConfirm);
    dom.confirmDialog.addEventListener('close', () => {
      state.confirmAction = null;
    });
    dom.confirmDialog.addEventListener('click', (event) => {
      // A click on the backdrop targets the dialog element itself.
      if (event.target === dom.confirmDialog) cancelConfirm();
    });

    // Make sure typed edits are flushed when the tab is hidden or closed.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && state.saveTimer !== null) {
        clearTimeout(state.saveTimer);
        state.saveTimer = null;
        state.pendingSave = true;
        void flushSave();
      }
    });
    window.addEventListener('beforeunload', flushPendingOnExit);
    window.addEventListener('pagehide', flushPendingOnExit);
  }

  /* -----------------------------------------------------------------------
   * Start
   * --------------------------------------------------------------------- */

  async function start() {
    bindEvents();
    watchSystemTheme();

    try {
      state.data = await C.ensureData();
    } catch (error) {
      state.data = C.createDefaultData();
      showToast('Could not read saved data. Reload the extension.', true);
    }

    state.selectedProfileId = state.data.settings.activeProfileId ||
      (state.data.profiles[0] && state.data.profiles[0].id) || null;
    applyTheme(state.data.settings.theme);
    renderAll();
    setSaveStatus('saved');
    await refreshBillingStatus();
    void renderShortcut();
    handleInitialHash();
  }

  void start();
})();
