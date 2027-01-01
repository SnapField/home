/*
 * SnapField - content script
 * ---------------------------------------------------------------------------
 * This script is injected on demand (activeTab + scripting) into the page the
 * user is filling. It never runs in the background on every website.
 *
 * It handles:
 *   - inserting a value into inputs, textareas, selects, and contenteditable
 *   - remembering the last focused field for click-to-insert
 *   - drag-and-drop from the popup (native drag events + pointer fallback)
 *   - smart field suggestions with a small in-page chip
 *   - drop highlight, drag banner, and success/error toasts
 *
 * Every visual element lives inside a closed shadow root so page styles
 * cannot break it and page scripts cannot easily alter it.
 */
(function initSnapFieldContent() {
  'use strict';

  // A page can be injected more than once (for example, popup + drag).
  // This guard in the isolated world keeps a single set of listeners.
  if (window.__snapfieldContentLoaded) return;
  window.__snapfieldContentLoaded = true;

  const C = globalThis.SnapFieldCommon;
  if (!C) {
    console.error('[SnapField] Shared library did not load.');
    return;
  }

  /* -----------------------------------------------------------------------
   * Constants and state
   * --------------------------------------------------------------------- */

  const DRAG_IDLE_MS = 12000;          // end a drag session with no movement
  const SUGGEST_DELAY_MS = 260;        // wait for focus to settle before asking
  const CHIP_HIDE_DELAY_MS = 140;      // lets a click on the chip finish first
  const TOAST_DURATION_MS = 2600;
  const MAX_HINT_LENGTH = 120;

  const BLOCKED_INPUT_TYPES = new Set([
    'hidden', 'button', 'submit', 'reset', 'image', 'file', 'password', 'range', 'color'
  ]);
  const FILLABLE_SELECTOR = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

  /** The most recent fillable field in this frame; survives the page blur. */
  let lastFocusedField = null;

  /** The field that currently has focus in this frame (used for suggestions). */
  let focusedField = null;

  /** Random token used to coordinate focus between frames. */
  let focusNonce = '';

  /** Active suggestion: { field, data } or null. */
  let suggestion = null;
  let suggestionTimer = null;
  let suggestionSequence = 0;
  let chipHideTimer = null;

  /** Active drag: { value, label, timer, nativeActive, target, pointerTarget }. */
  let dragSession = null;

  /** Closed shadow root UI: { host, shadow, ...elements }. */
  let overlay = null;
  let toastTimer = null;

  /* -----------------------------------------------------------------------
   * Element checks and lookup
   * --------------------------------------------------------------------- */

  /** True for an element node. Avoids cross-realm instanceof surprises. */
  function isElementNode(node) {
    return Boolean(node && node.nodeType === 1);
  }

  /** Return the lower-case input type, or an empty string for other tags. */
  function getInputType(el) {
    if (!isElementNode(el) || el.tagName !== 'INPUT') return '';
    return String(el.type || 'text').toLowerCase();
  }

  /**
   * True when a field can accept a value. Password, file, hidden, button,
   * range, and color inputs are excluded on purpose. Read-only and disabled
   * fields are excluded too. The page body itself is never a target, even if
   * the whole body is made contenteditable.
   */
  function isFillable(el) {
    if (!isElementNode(el)) return false;
    const tag = el.tagName;

    if (tag === 'TEXTAREA') {
      return !el.disabled && !el.readOnly;
    }

    if (tag === 'SELECT') {
      return !el.disabled;
    }

    if (tag === 'INPUT') {
      const type = getInputType(el);
      if (BLOCKED_INPUT_TYPES.has(type)) return false;
      return !el.disabled && !el.readOnly;
    }

    if (el.isContentEditable) {
      return tag !== 'BODY' && tag !== 'HTML';
    }

    return false;
  }

  /** True for text-like fields where a smart suggestion makes sense. */
  function isSuggestible(el) {
    if (!isFillable(el)) return false;
    if (el.tagName === 'TEXTAREA') return true;
    if (el.tagName === 'INPUT') {
      const type = getInputType(el);
      return type !== 'checkbox' && type !== 'radio';
    }
    return el.isContentEditable === true;
  }

  /** Walk up through open shadow roots to find the nearest fillable field. */
  function closestFillable(node) {
    let el = node;
    if (el && el.nodeType === 3) el = el.parentElement;

    while (isElementNode(el)) {
      if (isFillable(el)) return el;

      // Check ancestors inside the same tree (document or shadow root).
      try {
        const inside = el.closest ? el.closest(FILLABLE_SELECTOR) : null;
        if (inside && isFillable(inside)) return inside;
      } catch (error) {
        // An unusual selector context (for example XML) - keep walking.
      }

      let root = null;
      try {
        root = el.getRootNode ? el.getRootNode() : null;
      } catch (error) {
        root = null;
      }
      el = root && root.host ? root.host : null;
    }
    return null;
  }

  /**
   * Find the real element under a viewport point, including inside open
   * shadow roots. Closed shadow roots cannot be inspected by design, so the
   * host element is returned and the drop is treated as "not a form field".
   */
  function deepElementFromPoint(x, y) {
    let el = null;
    try {
      el = document.elementFromPoint(x, y);
    } catch (error) {
      return null;
    }

    let guard = 0;
    while (isElementNode(el) && guard < 10) {
      guard += 1;
      let shadow = null;
      try {
        shadow = el.shadowRoot;
      } catch (error) {
        shadow = null;
      }
      if (!shadow || typeof shadow.elementFromPoint !== 'function') break;

      let inner = null;
      try {
        inner = shadow.elementFromPoint(x, y);
      } catch (error) {
        inner = null;
      }
      if (!inner || inner === el) break;
      el = inner;
    }
    return el;
  }

  /** Return the fillable field under a viewport point, or null. */
  function findFillableAt(x, y) {
    const el = deepElementFromPoint(x, y);
    return el ? closestFillable(el) : null;
  }

  /**
   * Walk the event's composed path to find a fillable field. This covers
   * events that started inside an open shadow root. It is a fallback for
   * drag events when elementFromPoint is not accurate.
   */
  function findFillableFromEvent(event) {
    let path = [];
    try {
      path = typeof event.composedPath === 'function' ? event.composedPath() : [];
    } catch (error) {
      path = [];
    }

    for (const node of path) {
      if (node === window || node === document) break;
      if (!isElementNode(node)) continue;
      if (isFillable(node)) return node;

      try {
        const candidate = node.closest ? node.closest(FILLABLE_SELECTOR) : null;
        if (candidate && isFillable(candidate)) return candidate;
      } catch (error) {
        // Ignore and check the next node in the path.
      }
    }
    return null;
  }

  /** Follow open shadow roots from document.activeElement. */
  function readDeepActiveElement() {
    let active = document.activeElement;
    let guard = 0;
    while (isElementNode(active) && active.shadowRoot && guard < 10) {
      guard += 1;
      const inner = active.shadowRoot.activeElement;
      if (!inner) break;
      active = inner;
    }
    return active;
  }

  /** Resolve the field that click-to-insert should fill right now. */
  function resolveTarget() {
    if (lastFocusedField) {
      if (lastFocusedField.isConnected && isFillable(lastFocusedField)) {
        return lastFocusedField;
      }
      lastFocusedField = null; // The page removed or disabled the field.
    }
    const active = readDeepActiveElement();
    return active && active !== document.body ? closestFillable(active) : null;
  }

  /* -----------------------------------------------------------------------
   * Field descriptions and labels
   * --------------------------------------------------------------------- */

  /** Collapse whitespace and trim. */
  function cleanText(value) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  }

  /** Cut a hint to a safe size so huge labels are not passed around. */
  function limitHint(value) {
    return cleanText(value).slice(0, MAX_HINT_LENGTH);
  }

  /** Find text from <label>, aria-label, or aria-labelledby. */
  function getAccessibleLabel(el) {
    const parts = [];

    // Native labels (for= or wrapping label).
    try {
      if (el.labels && el.labels.length) {
        Array.from(el.labels).forEach((label) => {
          const text = typeof label.innerText === 'string' ? label.innerText : label.textContent;
          parts.push(cleanText(text));
        });
      }
    } catch (error) {
      // Some custom elements have a throwing labels getter.
    }

    // aria-label is a direct fallback.
    try {
      const ariaLabel = el.getAttribute('aria-label');
      if (ariaLabel) parts.push(cleanText(ariaLabel));
    } catch (error) {
      // Ignore.
    }

    // aria-labelledby can point to elements inside the same shadow root.
    try {
      const labelledBy = el.getAttribute('aria-labelledby');
      if (labelledBy) {
        let root = el.getRootNode ? el.getRootNode() : document;
        if (!root || typeof root.querySelector !== 'function') root = document;
        labelledBy.split(/\s+/).filter(Boolean).forEach((id) => {
          let ref = null;
          if (typeof root.getElementById === 'function') {
            ref = root.getElementById(id);
          } else if (globalThis.CSS && typeof globalThis.CSS.escape === 'function') {
            ref = root.querySelector(`#${globalThis.CSS.escape(id)}`);
          }
          if (ref) parts.push(cleanText(ref.textContent));
        });
      }
    } catch (error) {
      // Ignore bad ID references.
    }

    // Last resort: a wrapping label element.
    if (parts.length === 0) {
      try {
        const wrapping = el.closest ? el.closest('label') : null;
        if (wrapping) {
          const text = typeof wrapping.innerText === 'string' ? wrapping.innerText : wrapping.textContent;
          parts.push(cleanText(text));
        }
      } catch (error) {
        // Ignore.
      }
    }

    const unique = [];
    parts.forEach((part) => {
      if (part && !unique.includes(part)) unique.push(part);
    });
    return unique.join(' ').slice(0, MAX_HINT_LENGTH);
  }

  /** Read the most useful autocomplete token: "shipping email" -> "email". */
  function getAutocompleteToken(el) {
    try {
      const raw = cleanText(el.getAttribute('autocomplete')).toLowerCase();
      if (!raw || raw === 'on' || raw === 'off') return '';
      const tokens = raw.split(/\s+/).filter(Boolean);
      const last = tokens[tokens.length - 1] || '';
      return last === 'on' || last === 'off' ? '' : last;
    } catch (error) {
      return '';
    }
  }

  /** Turn "user_email" or "workEmail" into "User email". */
  function humanizeIdentifier(value) {
    const text = String(value == null ? '' : value)
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/[_\-.]+/g, ' ');
    const cleaned = cleanText(text);
    if (!cleaned) return '';
    return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  }

  /** Friendly label shown in the popup target bar and in toasts. */
  function getDisplayLabel(el) {
    if (!isElementNode(el)) return 'this field';
    const label = getAccessibleLabel(el);
    if (label) return C.truncateText(label, 48);

    let placeholder = '';
    try {
      placeholder = cleanText(el.getAttribute('placeholder'));
    } catch (error) {
      placeholder = '';
    }
    if (placeholder) return C.truncateText(placeholder, 48);

    let name = '';
    let id = '';
    try {
      name = el.getAttribute('name') || '';
      id = el.getAttribute('id') || '';
    } catch (error) {
      name = '';
      id = '';
    }
    const humanized = humanizeIdentifier(name) || humanizeIdentifier(id);
    if (humanized) return C.truncateText(humanized, 48);

    return C.truncateText(getFieldType(el), 48) || 'this field';
  }

  /** A short type name for display and for the suggestion request. */
  function getFieldType(el) {
    const tag = el.tagName.toLowerCase();
    if (tag === 'input') return getInputType(el) || 'text';
    if (tag === 'textarea') return 'textarea';
    if (tag === 'select') return 'select';
    if (el.isContentEditable) return 'contenteditable';
    return 'field';
  }

  /**
   * Build the small, local-only description sent to the service worker for
   * label matching. No values, page text, or URLs are included.
   */
  function describeField(el) {
    let name = '';
    let id = '';
    let placeholder = '';
    try {
      name = (el.getAttribute('name') || '').slice(0, 80);
      id = (el.getAttribute('id') || '').slice(0, 80);
      placeholder = limitHint(el.getAttribute('placeholder'));
    } catch (error) {
      // Leave the hints empty if attributes cannot be read.
    }
    return {
      label: limitHint(getAccessibleLabel(el)),
      placeholder,
      autocomplete: getAutocompleteToken(el),
      name,
      id,
      type: getFieldType(el),
      tag: el.tagName.toLowerCase()
    };
  }

  /** True when the field already contains something the user typed. */
  function hasExistingValue(el) {
    const tag = el.tagName;
    if (tag === 'INPUT') {
      const type = getInputType(el);
      if (type === 'checkbox' || type === 'radio') return el.checked;
      return String(el.value || '').length > 0;
    }
    if (tag === 'TEXTAREA' || tag === 'SELECT') return String(el.value || '').length > 0;
    if (el.isContentEditable) return cleanText(el.textContent).length > 0;
    return false;
  }

  /* -----------------------------------------------------------------------
   * Value conversion and filling
   * --------------------------------------------------------------------- */

  /** Format a failure so every caller returns the same shape. */
  function fillFailure(error, message) {
    return {
      ok: false,
      error,
      message: message || 'SnapField could not fill that field.'
    };
  }

  /** Move focus without scrolling the page under the user's cursor. */
  function focusField(el) {
    try {
      el.focus({ preventScroll: true });
    } catch (error) {
      try {
        el.focus();
      } catch (ignored) {
        // A focus failure should not stop the value from being set.
      }
    }
  }

  /**
   * Set an input or textarea value through the prototype setter. This is the
   * standard way to update React-controlled inputs: calling el.value = x
   * directly can be ignored because React tracks the last known value.
   */
  function setNativeValue(el, value) {
    const prototype = el.tagName === 'TEXTAREA'
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(prototype, 'value');
    if (descriptor && typeof descriptor.set === 'function') {
      descriptor.set.call(el, value);
    } else {
      el.value = value;
    }
  }

  /** Tell the page that a value changed so frameworks and validators react. */
  function dispatchValueChange(el, data) {
    try {
      let inputEvent;
      try {
        inputEvent = new InputEvent('input', {
          bubbles: true,
          cancelable: false,
          composed: true,
          inputType: 'insertText',
          data: data == null ? null : String(data)
        });
      } catch (error) {
        inputEvent = new Event('input', { bubbles: true, composed: true });
      }
      el.dispatchEvent(inputEvent);
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } catch (error) {
      // A page listener threw. The value is already set; do not fail the fill.
    }
  }

  /** Pad a number to two digits. */
  function pad2(number) {
    return String(number).padStart(2, '0');
  }

  /** Parse ISO dates and common date phrases into a local Date. */
  function parseLooseDate(value) {
    const text = cleanText(value);
    if (!text) return null;

    const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (iso) {
      const year = Number(iso[1]);
      const month = Number(iso[2]);
      const day = Number(iso[3]);
      const date = new Date(year, month - 1, day);
      if (
        date.getFullYear() === year &&
        date.getMonth() === month - 1 &&
        date.getDate() === day
      ) {
        return date;
      }
      return null;
    }

    const parsed = new Date(text);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  /** Convert a saved value into the format an HTML date/number field needs. */
  function formatForInputType(el, value) {
    const type = getInputType(el);

    if (type === 'date') {
      const date = parseLooseDate(value);
      if (!date) return null;
      return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
    }

    if (type === 'datetime-local') {
      const alreadyFormatted = value.trim().match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})/);
      if (alreadyFormatted) {
        return `${alreadyFormatted[1]}T${alreadyFormatted[2]}:${alreadyFormatted[3]}`;
      }
      const date = parseLooseDate(value);
      if (!date) return null;
      return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
    }

    if (type === 'month') {
      const match = value.trim().match(/^(\d{4})-(\d{2})/);
      if (match) return `${match[1]}-${match[2]}`;
      const date = parseLooseDate(value);
      if (!date) return null;
      return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}`;
    }

    if (type === 'time') {
      const match = value.trim().match(/^(\d{1,2}):(\d{2})/);
      if (match) {
        const hours = Number(match[1]);
        const minutes = Number(match[2]);
        if (hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59) {
          return `${pad2(hours)}:${pad2(minutes)}`;
        }
      }
      const date = parseLooseDate(value);
      if (!date) return null;
      return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
    }

    if (type === 'number') {
      const cleaned = value.trim().replace(/[\s,$\u20AC\u00A3\u00A5]/g, '');
      if (cleaned === '' || !/^[-+]?(\d+\.?\d*|\.\d+)$/.test(cleaned)) return null;
      return cleaned;
    }

    return value;
  }

  /** Human-readable reason a value does not fit a typed input. */
  function formatErrorMessage(type) {
    switch (type) {
      case 'date':
        return 'This field needs a date, for example 1990-04-12.';
      case 'datetime-local':
        return 'This field needs a date and time, for example 1990-04-12 14:30.';
      case 'month':
        return 'This field needs a month, for example 1990-04.';
      case 'time':
        return 'This field needs a time, for example 14:30.';
      case 'number':
        return 'This field needs a number.';
      default:
        return 'This value does not fit that field.';
    }
  }

  /** True for input types that reject unparseable values by becoming empty. */
  function isTypedValueInput(type) {
    return type === 'date' || type === 'datetime-local' || type === 'month' || type === 'time' || type === 'number';
  }

  /** Fill a checkbox from words such as yes/no, true/false, or any text. */
  function fillCheckbox(el, value) {
    const normalized = value.trim().toLowerCase();
    const falseWords = new Set(['false', 'no', '0', 'off', 'unchecked', 'none', 'never']);
    const trueWords = new Set(['true', 'yes', '1', 'on', 'checked', 'agree', 'y', 'subscribe']);
    let desired;
    if (falseWords.has(normalized)) desired = false;
    else if (trueWords.has(normalized)) desired = true;
    else desired = value.trim().length > 0;

    if (el.checked !== desired) {
      // A real click fires the events React and other frameworks listen for.
      el.click();
    }
    if (el.checked !== desired) {
      // The page may have cancelled the click; set the state directly.
      try {
        const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'checked');
        if (descriptor && typeof descriptor.set === 'function') descriptor.set.call(el, desired);
        else el.checked = desired;
      } catch (error) {
        el.checked = desired;
      }
      dispatchValueChange(el, null);
    }
    return { ok: true, fieldLabel: getDisplayLabel(el) };
  }

  /** Fill a radio group by matching its option value or visible label. */
  function fillRadio(el, value) {
    const desired = cleanText(value).toLowerCase();
    let group = [el];

    if (el.name) {
      try {
        const root = el.getRootNode ? el.getRootNode() : document;
        if (root && typeof root.querySelectorAll === 'function') {
          const found = Array.from(root.querySelectorAll('input[type="radio"]'))
            .filter((radio) => radio.name === el.name && !radio.disabled);
          if (found.length > 0) group = found;
        }
      } catch (error) {
        group = [el];
      }
    }

    const byValue = group.find((radio) => cleanText(radio.value).toLowerCase() === desired);
    const byLabel = group.find((radio) => cleanText(getAccessibleLabel(radio)).toLowerCase() === desired);
    const match = byValue || byLabel;

    if (!match) {
      return fillFailure('NO_MATCHING_OPTION', 'None of the choices match that saved value.');
    }

    if (!match.checked) match.click();
    if (!match.checked) {
      try {
        const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'checked');
        if (descriptor && typeof descriptor.set === 'function') descriptor.set.call(match, true);
        else match.checked = true;
      } catch (error) {
        match.checked = true;
      }
      dispatchValueChange(match, null);
    }
    return { ok: true, fieldLabel: getDisplayLabel(match) };
  }

  /** Fill a single-select or multi-select by value or visible option text. */
  function fillSelect(el, value) {
    const normalize = (text) => cleanText(text).toLowerCase();
    const options = Array.from(el.options || []);
    if (options.length === 0) {
      return fillFailure('NO_MATCHING_OPTION', 'That dropdown has no options to choose.');
    }

    // Prefer a whole-value match, then a whole-label match, then a partial
    // label match. Partial matching is skipped for very short values.
    const findOption = (target) => {
      const wanted = normalize(target);
      if (!wanted) return null;
      return (
        options.find((option) => normalize(option.value) === wanted) ||
        options.find((option) => normalize(option.textContent) === wanted) ||
        options.find((option) => wanted.length >= 3 && normalize(option.textContent).includes(wanted)) ||
        null
      );
    };

    if (el.multiple) {
      const wantedList = value.split(',').map((part) => cleanText(part)).filter(Boolean);
      const matches = new Set();
      wantedList.forEach((part) => {
        const option = findOption(part);
        if (option) matches.add(option);
      });
      if (matches.size === 0) {
        return fillFailure('NO_MATCHING_OPTION', 'None of the dropdown choices match that saved value.');
      }
      options.forEach((option) => {
        option.selected = matches.has(option);
      });
      try {
        el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      } catch (error) {
        // Ignore page listener errors after the value is set.
      }
      return { ok: true, fieldLabel: getDisplayLabel(el) };
    }

    const option = findOption(value);
    if (!option) {
      return fillFailure('NO_MATCHING_OPTION', 'None of the dropdown choices match that saved value.');
    }

    try {
      const descriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
      if (descriptor && typeof descriptor.set === 'function') descriptor.set.call(el, option.value);
      else el.value = option.value;
    } catch (error) {
      el.value = option.value;
    }
    if (el.selectedIndex !== option.index) el.selectedIndex = option.index;

    try {
      el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } catch (error) {
      // Ignore page listener errors after the value is set.
    }
    return { ok: true, fieldLabel: getDisplayLabel(el) };
  }

  /** Fill an input of any supported type. */
  function fillInput(el, value) {
    const type = getInputType(el);

    if (type === 'checkbox') return fillCheckbox(el, value);
    if (type === 'radio') return fillRadio(el, value);

    if (type === 'file') {
      return fillFailure('UNSUPPORTED', 'File fields cannot be filled automatically.');
    }
    if (type === 'password') {
      return fillFailure('UNSUPPORTED', 'SnapField does not fill password fields.');
    }

    const formatted = formatForInputType(el, value);
    if (formatted === null) {
      return fillFailure('FORMAT', formatErrorMessage(type));
    }

    // maxLength is -1 when the attribute is absent. Only text-like inputs
    // use it; date and number inputs ignore it.
    if (el.maxLength > 0 && !isTypedValueInput(type) && formatted.length > el.maxLength) {
      return fillFailure('TOO_LONG', `This field accepts at most ${el.maxLength} characters.`);
    }

    focusField(el);
    setNativeValue(el, formatted);

    if (isTypedValueInput(type) && formatted !== '' && el.value === '') {
      return fillFailure('FORMAT', formatErrorMessage(type));
    }

    dispatchValueChange(el, formatted);
    return { ok: true, fieldLabel: getDisplayLabel(el) };
  }

  /** Fill a textarea. */
  function fillTextarea(el, value) {
    if (el.maxLength > 0 && value.length > el.maxLength) {
      return fillFailure('TOO_LONG', `This field accepts at most ${el.maxLength} characters.`);
    }
    focusField(el);
    setNativeValue(el, value);
    dispatchValueChange(el, value);
    return { ok: true, fieldLabel: getDisplayLabel(el) };
  }

  /**
   * Fill a contenteditable element as plain text. document.execCommand is
   * tried first because it plays well with rich editors; textContent is the
   * fallback when the command is unavailable or blocked.
   */
  function fillContentEditable(el, value) {
    focusField(el);
    let inserted = false;

    try {
      const selection = window.getSelection();
      if (selection) {
        const range = document.createRange();
        range.selectNodeContents(el);
        selection.removeAllRanges();
        selection.addRange(range);
        inserted = document.execCommand('insertText', false, value) === true;
      }
    } catch (error) {
      inserted = false;
    }

    if (!inserted) {
      // textContent, not innerHTML: saved values must never become markup.
      el.textContent = value;
    }

    dispatchValueChange(el, value);
    return { ok: true, fieldLabel: getDisplayLabel(el) };
  }

  /**
   * Fill one field safely. All failures are returned, never thrown, so the
   * caller can always show a useful toast.
   */
  function fillField(el, value) {
    try {
      if (!isElementNode(el) || !el.isConnected) {
        return fillFailure('NO_TARGET', 'That field is no longer on the page. Click it and try again.');
      }

      if (!isFillable(el)) {
        const type = getInputType(el);
        if (type === 'password') return fillFailure('UNSUPPORTED', 'SnapField does not fill password fields.');
        if (type === 'file') return fillFailure('UNSUPPORTED', 'File fields cannot be filled automatically.');
        return fillFailure('UNSUPPORTED', 'That element is not a form field SnapField can fill.');
      }

      const text = String(value == null ? '' : value);
      if (text.trim().length === 0) {
        return fillFailure('EMPTY', 'That saved value is empty.');
      }

      let result;
      if (el.tagName === 'INPUT') result = fillInput(el, text);
      else if (el.tagName === 'TEXTAREA') result = fillTextarea(el, text);
      else if (el.tagName === 'SELECT') result = fillSelect(el, text);
      else if (el.isContentEditable) result = fillContentEditable(el, text);
      else result = fillFailure('UNSUPPORTED', 'That element is not a form field SnapField can fill.');

      if (result.ok) {
        lastFocusedField = el;
        hideChip();
      }
      return result;
    } catch (error) {
      // Do not log the saved value. DOM exceptions contain no user data.
      console.warn('[SnapField] Fill failed:', error && error.name ? error.name : 'unknown error');
      return fillFailure('FAILED', 'SnapField could not fill that field. The page may block changes.');
    }
  }

  /* -----------------------------------------------------------------------
   * In-page overlay (closed shadow root)
   * --------------------------------------------------------------------- */

  /** Create an element with an optional class and text. */
  function makeNode(tagName, className, text) {
    const node = document.createElement(tagName);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  /**
   * Build the overlay lazily. All styles are inside the closed shadow root.
   * If a page wipes the overlay host, it is rebuilt the next time it is needed.
   */
  function ensureOverlay() {
    if (overlay && overlay.host && overlay.host.isConnected) return overlay;

    try {
      const host = document.createElement('div');
      host.setAttribute('data-snapfield-overlay', '');
      // Inline !important rules beat any page stylesheet aimed at the host.
      host.style.cssText = [
        'all: initial !important',
        'position: fixed !important',
        'inset: 0 !important',
        'width: 100vw !important',
        'height: 100vh !important',
        'display: block !important',
        'pointer-events: none !important',
        'z-index: 2147483647 !important'
      ].join('; ');

      const shadow = host.attachShadow({ mode: 'closed' });
      const style = document.createElement('style');
      style.textContent = `
        *, *::before, *::after { box-sizing: border-box; }
        .sf-highlight {
          position: fixed;
          display: none;
          pointer-events: none;
          border: 2px solid #6366F1;
          border-radius: 10px;
          background: rgba(99, 102, 241, 0.14);
          box-shadow: 0 0 0 4px rgba(99, 102, 241, 0.22), 0 10px 28px rgba(30, 27, 75, 0.22);
          transition: left 0.06s linear, top 0.06s linear, width 0.06s linear, height 0.06s linear;
        }
        .sf-highlight.is-visible { display: block; }
        .sf-banner {
          position: fixed;
          top: 16px;
          left: 50%;
          display: flex;
          align-items: center;
          gap: 9px;
          max-width: calc(100vw - 32px);
          padding: 10px 16px 10px 13px;
          border: 1px solid rgba(255, 255, 255, 0.14);
          border-radius: 999px;
          background: #0F172A;
          color: #F8FAFC;
          box-shadow: 0 12px 32px rgba(15, 23, 42, 0.3);
          font: 600 13px/1.3 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
          letter-spacing: 0;
          white-space: nowrap;
          pointer-events: none;
          opacity: 0;
          transform: translate(-50%, -10px);
          transition: opacity 0.16s ease, transform 0.16s ease;
        }
        .sf-banner.is-visible { opacity: 1; transform: translate(-50%, 0); }
        .sf-banner-dot {
          flex: 0 0 auto;
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: #34D399;
          box-shadow: 0 0 0 4px rgba(52, 211, 153, 0.2);
        }
        .sf-banner-text { overflow: hidden; text-overflow: ellipsis; }
        .sf-toast {
          position: fixed;
          left: 50%;
          bottom: 24px;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 9px;
          max-width: calc(100vw - 32px);
          padding: 11px 16px;
          border: 1px solid rgba(255, 255, 255, 0.12);
          border-radius: 12px;
          background: #0F172A;
          color: #F8FAFC;
          box-shadow: 0 14px 36px rgba(15, 23, 42, 0.32);
          font: 600 13px/1.35 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
          letter-spacing: 0;
          text-align: left;
          pointer-events: none;
          opacity: 0;
          transform: translate(-50%, 12px);
          transition: opacity 0.18s ease, transform 0.18s ease;
        }
        .sf-toast::before {
          content: "";
          flex: 0 0 auto;
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: #34D399;
        }
        .sf-toast.is-error::before { background: #F87171; }
        .sf-toast.is-info::before { background: #93C5FD; }
        .sf-toast.is-visible { opacity: 1; transform: translate(-50%, 0); }
        .sf-chip {
          position: fixed;
          left: 0;
          top: 0;
          display: none;
          align-items: center;
          gap: 10px;
          max-width: min(390px, calc(100vw - 16px));
          padding: 9px 10px 9px 10px;
          border: 1px solid rgba(255, 255, 255, 0.12);
          border-radius: 14px;
          background: #111827;
          color: #F8FAFC;
          box-shadow: 0 14px 36px rgba(15, 23, 42, 0.3), 0 2px 6px rgba(15, 23, 42, 0.14);
          font: 500 13px/1.3 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
          letter-spacing: 0;
          pointer-events: auto;
        }
        .sf-chip.is-visible { display: flex; }
        .sf-chip-icon {
          flex: 0 0 auto;
          display: flex;
          align-items: center;
          justify-content: center;
          width: 28px;
          height: 28px;
          border-radius: 9px;
          background: linear-gradient(135deg, #6366F1, #8B5CF6);
          color: #FFFFFF;
        }
        .sf-chip-body { flex: 1 1 auto; min-width: 0; }
        .sf-chip-title {
          overflow: hidden;
          color: #F8FAFC;
          font-size: 12.5px;
          font-weight: 600;
          line-height: 1.35;
          white-space: nowrap;
          text-overflow: ellipsis;
        }
        .sf-chip-sub {
          overflow: hidden;
          margin-top: 1px;
          color: #94A3B8;
          font-size: 11px;
          font-weight: 500;
          line-height: 1.35;
          white-space: nowrap;
          text-overflow: ellipsis;
        }
        .sf-chip-insert {
          flex: 0 0 auto;
          margin: 0;
          padding: 6px 11px;
          border: 0;
          border-radius: 8px;
          background: #6366F1;
          color: #FFFFFF;
          font: 600 12px/1.3 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
          cursor: pointer;
        }
        .sf-chip-insert:hover { background: #818CF8; }
        .sf-chip-close {
          flex: 0 0 auto;
          display: flex;
          align-items: center;
          justify-content: center;
          width: 24px;
          height: 24px;
          margin: 0;
          padding: 0;
          border: 0;
          border-radius: 7px;
          background: transparent;
          color: #94A3B8;
          font: 400 18px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
          cursor: pointer;
        }
        .sf-chip-close:hover { background: rgba(255, 255, 255, 0.08); color: #F8FAFC; }
        .sf-chip-insert:focus-visible, .sf-chip-close:focus-visible {
          outline: 2px solid #A5B4FC;
          outline-offset: 2px;
        }
        @media (prefers-reduced-motion: reduce) {
          .sf-highlight, .sf-banner, .sf-toast { transition: none; }
        }
      `;

      const highlight = makeNode('div', 'sf-highlight');
      highlight.setAttribute('aria-hidden', 'true');

      const banner = makeNode('div', 'sf-banner');
      banner.setAttribute('role', 'status');
      banner.setAttribute('aria-live', 'polite');
      const bannerDot = makeNode('span', 'sf-banner-dot');
      bannerDot.setAttribute('aria-hidden', 'true');
      const bannerText = makeNode('span', 'sf-banner-text');
      banner.append(bannerDot, bannerText);

      const toast = makeNode('div', 'sf-toast');
      toast.setAttribute('role', 'status');
      toast.setAttribute('aria-live', 'polite');

      const chip = makeNode('div', 'sf-chip');
      chip.setAttribute('role', 'dialog');
      chip.setAttribute('aria-label', 'SnapField suggestion');
      const chipIcon = makeNode('div', 'sf-chip-icon');
      chipIcon.setAttribute('aria-hidden', 'true');
      // Static, trusted SVG. No user data goes through innerHTML.
      chipIcon.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M13.2 2 4.6 13.4h6.3L9.4 22l9.8-12.2h-6.6L13.2 2Z"/></svg>';
      const chipBody = makeNode('div', 'sf-chip-body');
      const chipTitle = makeNode('div', 'sf-chip-title');
      const chipSub = makeNode('div', 'sf-chip-sub');
      chipBody.append(chipTitle, chipSub);
      const chipInsert = makeNode('button', 'sf-chip-insert', 'Insert');
      chipInsert.type = 'button';
      const chipClose = makeNode('button', 'sf-chip-close', '\u00d7');
      chipClose.type = 'button';
      chipClose.setAttribute('aria-label', 'Dismiss suggestion');
      chip.append(chipIcon, chipBody, chipInsert, chipClose);

      // Keep focus in the page field while a chip button is pressed, so the
      // page does not blur and close the chip before the click is delivered.
      [chipInsert, chipClose].forEach((button) => {
        button.addEventListener('pointerdown', (event) => event.preventDefault());
        button.addEventListener('mousedown', (event) => event.preventDefault());
      });
      chipInsert.addEventListener('click', insertCurrentSuggestion);
      chipClose.addEventListener('click', hideChip);

      shadow.append(style, highlight, banner, toast, chip);
      (document.documentElement || document.body).appendChild(host);

      overlay = {
        host,
        shadow,
        highlight,
        banner,
        bannerText,
        toast,
        chip,
        chipTitle,
        chipSub,
        chipInsert,
        chipClose
      };
      return overlay;
    } catch (error) {
      console.warn('[SnapField] Could not create the in-page overlay.');
      return null;
    }
  }

  /** Position the highlight box around one field. */
  function showHighlight(el) {
    const ui = ensureOverlay();
    if (!ui) return;

    let rect;
    try {
      rect = el.getBoundingClientRect();
    } catch (error) {
      hideHighlight();
      return;
    }
    if (rect.width === 0 && rect.height === 0) {
      hideHighlight();
      return;
    }

    ui.highlight.style.left = `${rect.left - 4}px`;
    ui.highlight.style.top = `${rect.top - 4}px`;
    ui.highlight.style.width = `${Math.max(8, rect.width + 8)}px`;
    ui.highlight.style.height = `${Math.max(8, rect.height + 8)}px`;
    ui.highlight.classList.add('is-visible');
  }

  /** Hide the drop target highlight. */
  function hideHighlight() {
    if (overlay) overlay.highlight.classList.remove('is-visible');
  }

  /** Show the top banner while a drag is in progress. */
  function showBanner(label) {
    const ui = ensureOverlay();
    if (!ui) return;
    ui.bannerText.textContent = `Drop on a form field to fill \u201C${C.truncateText(label, 34)}\u201D`;
    ui.banner.classList.add('is-visible');
  }

  /** Hide the drag banner. */
  function hideBanner() {
    if (overlay) overlay.banner.classList.remove('is-visible');
  }

  /** Show a short success, error, or info toast at the bottom of the view. */
  function showToast(message, variant) {
    const ui = ensureOverlay();
    if (!ui) return;
    if (toastTimer !== null) clearTimeout(toastTimer);

    ui.toast.textContent = String(message == null ? '' : message);
    ui.toast.classList.remove('is-error', 'is-info', 'is-success');
    ui.toast.classList.add(variant === 'error' ? 'is-error' : variant === 'info' ? 'is-info' : 'is-success');
    ui.toast.classList.add('is-visible');

    toastTimer = setTimeout(() => {
      toastTimer = null;
      if (overlay) overlay.toast.classList.remove('is-visible');
    }, TOAST_DURATION_MS);
  }

  /* -----------------------------------------------------------------------
   * Smart suggestion chip
   * --------------------------------------------------------------------- */

  /** Place the chip below the field, or above it when space is tight. */
  function positionChip() {
    if (!suggestion || !overlay) return;
    const field = suggestion.field;
    if (!field.isConnected) {
      hideChip();
      return;
    }

    let rect;
    try {
      rect = field.getBoundingClientRect();
    } catch (error) {
      hideChip();
      return;
    }
    if (rect.width === 0 && rect.height === 0) {
      hideChip();
      return;
    }

    const chipRect = overlay.chip.getBoundingClientRect();
    const chipWidth = chipRect.width || 320;
    const chipHeight = chipRect.height || 52;
    const gap = 8;
    const margin = 8;

    let left = rect.left;
    let top = rect.bottom + gap;
    if (top + chipHeight > window.innerHeight - margin) top = rect.top - chipHeight - gap;
    if (top < margin) top = Math.min(window.innerHeight - chipHeight - margin, rect.bottom + gap);

    left = Math.max(margin, Math.min(left, window.innerWidth - chipWidth - margin));
    top = Math.max(margin, top);

    overlay.chip.style.left = `${Math.round(left)}px`;
    overlay.chip.style.top = `${Math.round(top)}px`;
  }

  /** Show the suggestion chip for one field. */
  function showChip(field, data) {
    if (!isSuggestible(field) || hasExistingValue(field) || !field.isConnected) return;
    const ui = ensureOverlay();
    if (!ui) return;

    if (chipHideTimer !== null) {
      clearTimeout(chipHideTimer);
      chipHideTimer = null;
    }

    suggestion = { field, data };
    ui.chipTitle.textContent = `Use \u201C${C.truncateText(data.label || 'this value', 28)}\u201D?`;
    ui.chipSub.textContent = `from ${C.truncateText(data.profileName || 'your profile', 32)}`;
    ui.chip.classList.add('is-visible');
    positionChip();
  }

  /** Remove the suggestion chip and clear the pending suggestion. */
  function hideChip() {
    if (chipHideTimer !== null) {
      clearTimeout(chipHideTimer);
      chipHideTimer = null;
    }
    suggestion = null;
    if (overlay) overlay.chip.classList.remove('is-visible');
  }

  /** Insert the currently suggested value into its field. */
  function insertCurrentSuggestion() {
    if (!suggestion) return;
    const { field, data } = suggestion;
    const result = fillField(field, data.value);
    hideChip();

    if (result.ok) {
      showToast(`Filled \u201C${C.truncateText(data.label || result.fieldLabel || 'field', 42)}\u201D`, 'success');
    } else {
      showToast(result.message || 'SnapField could not fill that field.', 'error');
    }
  }

  /** Ask the service worker for a suggestion after focus settles. */
  function queueSuggestion(field) {
    suggestionSequence += 1;
    const sequence = suggestionSequence;

    if (suggestionTimer !== null) {
      clearTimeout(suggestionTimer);
      suggestionTimer = null;
    }
    if (suggestion && suggestion.field !== field) hideChip();

    if (!isSuggestible(field) || hasExistingValue(field)) {
      if (suggestion && suggestion.field === field) hideChip();
      return;
    }

    suggestionTimer = setTimeout(() => {
      suggestionTimer = null;
      requestSuggestion(field, sequence);
    }, SUGGEST_DELAY_MS);
  }

  /** Send only field hints to the background matcher and show a match. */
  function requestSuggestion(field, sequence) {
    if (sequence !== suggestionSequence || focusedField !== field || !field.isConnected) return;

    try {
      chrome.runtime.sendMessage(
        { type: 'SNAPFIELD_REQUEST_SUGGESTION', field: describeField(field) },
        (response) => {
          // Reading lastError stops Chrome from logging a warning when the
          // extension was reloaded and this content script is now an orphan.
          const error = chrome.runtime.lastError;
          if (error) return;
          if (sequence !== suggestionSequence || focusedField !== field || !field.isConnected) return;
          if (!response || !response.ok || !response.suggestion) {
            if (suggestion && suggestion.field === field) hideChip();
            return;
          }
          if (hasExistingValue(field)) return;
          showChip(field, response.suggestion);
        }
      );
    } catch (error) {
      // The extension context was invalidated (for example, after a reload).
    }
  }

  /* -----------------------------------------------------------------------
   * Focus tracking
   * --------------------------------------------------------------------- */

  /**
   * Tell the background worker about the newly focused field. The worker
   * broadcasts a message that makes other frames clear their old target,
   * so only one frame can answer a click-to-insert.
   */
  function claimFocus() {
    const nonce = C.createId('focus');
    focusNonce = nonce;
    try {
      chrome.runtime.sendMessage(
        { type: 'SNAPFIELD_FOCUS_CLAIM', nonce },
        () => {
          // Read lastError to avoid an unchecked runtime error in the console.
          void chrome.runtime.lastError;
        }
      );
    } catch (error) {
      // Extension context invalidated; nothing to claim.
    }
  }

  /** Remember a newly focused field and start the suggestion timer. */
  function handleFocusIn(event) {
    const field = findFillableFromEvent(event);
    if (!field) return;

    focusedField = field;
    lastFocusedField = field;
    claimFocus();

    if (chipHideTimer !== null) {
      clearTimeout(chipHideTimer);
      chipHideTimer = null;
    }
    queueSuggestion(field);
  }

  /** Hide a suggestion shortly after focus leaves. */
  function handleFocusOut() {
    focusedField = null;
    suggestionSequence += 1;
    if (suggestionTimer !== null) {
      clearTimeout(suggestionTimer);
      suggestionTimer = null;
    }
    if (suggestion) {
      if (chipHideTimer !== null) clearTimeout(chipHideTimer);
      chipHideTimer = setTimeout(() => {
        chipHideTimer = null;
        if (!focusedField) hideChip();
      }, CHIP_HIDE_DELAY_MS);
    }
  }

  /* -----------------------------------------------------------------------
   * Drag and drop from the popup
   * --------------------------------------------------------------------- */

  /** Reset the idle timer so a slow but active drag stays alive. */
  function armDragTimeout() {
    if (!dragSession) return;
    if (dragSession.timer !== null) clearTimeout(dragSession.timer);
    dragSession.timer = setTimeout(() => {
      // If the user released the mouse outside a fillable page area, no
      // event may arrive to end the session. Clean up quietly.
      endDragSession();
    }, DRAG_IDLE_MS);
  }

  /** Begin a drag session. The value is kept in memory, not in dataTransfer. */
  function startDragSession(message) {
    const value = typeof message.value === 'string' ? message.value : '';
    if (value.trim().length === 0) return { ok: false, error: 'EMPTY_VALUE' };

    endDragSession();
    hideChip();

    dragSession = {
      value,
      label: C.truncateText(message.label || 'value', 48) || 'value',
      nativeActive: false,
      target: null,
      pointerTarget: null,
      lastDragEventAt: 0,
      timer: null
    };
    showBanner(dragSession.label);
    armDragTimeout();
    return { ok: true };
  }

  /** Finish a drag session and remove its highlight and banner. */
  function endDragSession() {
    if (dragSession && dragSession.timer !== null) clearTimeout(dragSession.timer);
    dragSession = null;
    hideHighlight();
    hideBanner();
  }

  /** Fill the target at the end of a drag, with consistent toast messages. */
  function finishDragFill(target, session) {
    const result = fillField(target, session.value);
    if (result.ok) {
      showToast(`Filled \u201C${C.truncateText(session.label, 42)}\u201D`, 'success');
    } else {
      showToast(result.message || 'SnapField could not fill that field.', 'error');
    }
  }

  /**
   * Native dragover/dragenter from the popup window. The value in
   * dataTransfer is only a marker; the real value is in dragSession.
   * All page drag handlers are bypassed while a SnapField drag is active.
   */
  function handleDragOver(event) {
    if (!dragSession) return;

    dragSession.nativeActive = true;
    dragSession.lastDragEventAt = Date.now();
    armDragTimeout();

    event.preventDefault();
    event.stopPropagation();
    try {
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    } catch (error) {
      // Some synthetic events have a read-only dataTransfer.
    }

    const target = findFillableAt(event.clientX, event.clientY) || findFillableFromEvent(event);
    dragSession.target = target;
    if (target) showHighlight(target);
    else hideHighlight();
  }

  /** Native drop from the popup window. */
  function handleDrop(event) {
    if (!dragSession) return;

    event.preventDefault();
    event.stopPropagation();

    const session = dragSession;
    const target = findFillableAt(event.clientX, event.clientY) ||
      findFillableFromEvent(event) ||
      session.target;

    endDragSession();

    if (!target) {
      showToast('Drop on a form field to fill it.', 'info');
      return;
    }
    finishDragFill(target, session);
  }

  /**
   * Pointer fallback for the toolbar popup: Chrome closes an action popup
   * as soon as the pointer leaves it, which can cancel the native drag.
   * If drag events do not arrive, plain pointer movement drives the same
   * highlight and the pointer-up fills the field under the cursor.
   */
  function handlePointerMove(event) {
    if (!dragSession || dragSession.nativeActive) return;

    armDragTimeout();
    const target = findFillableAt(event.clientX, event.clientY);
    dragSession.pointerTarget = target;
    if (target) showHighlight(target);
    else hideHighlight();
  }

  /** Complete or cancel the pointer fallback drag. */
  function handlePointerUp(event) {
    if (!dragSession || dragSession.nativeActive) return;

    // If a native drop event is arriving at the same moment, let it win.
    if (Date.now() - dragSession.lastDragEventAt < 300) return;

    const session = dragSession;
    const target = findFillableAt(event.clientX, event.clientY) || session.pointerTarget;
    endDragSession();

    if (!target) return; // Released over something else: quietly cancel.
    finishDragFill(target, session);
  }

  /**
   * A new press on the page means an old fallback drag was abandoned.
   * During a real drag no new pointerdown event is delivered.
   */
  function handlePointerDown() {
    if (dragSession && !dragSession.nativeActive) endDragSession();
  }

  /** Escape cancels a drag session. */
  function handleKeyDown(event) {
    if (event.key === 'Escape' && dragSession) endDragSession();
  }

  /** Keep overlays attached to their fields when the viewport changes. */
  function handleViewportChange() {
    if (suggestion) positionChip();
    if (dragSession && dragSession.target) {
      if (dragSession.target.isConnected) showHighlight(dragSession.target);
      else {
        dragSession.target = null;
        hideHighlight();
      }
    }
  }

  /* -----------------------------------------------------------------------
   * Runtime message handler
   * --------------------------------------------------------------------- */

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || typeof message !== 'object') return undefined;

    switch (message.type) {
      case 'SNAPFIELD_PING': {
        sendResponse({ ok: true, version: C.DATA_VERSION });
        return undefined;
      }

      case 'SNAPFIELD_GET_CONTEXT': {
        const target = resolveTarget();
        // Frames without a target stay silent so the frame that owns the
        // focused field provides the one and only answer.
        if (!target) return undefined;
        sendResponse({
          ok: true,
          field: {
            label: getDisplayLabel(target),
            type: getFieldType(target),
            tag: target.tagName.toLowerCase()
          }
        });
        return undefined;
      }

      case 'SNAPFIELD_FILL_ACTIVE': {
        const target = resolveTarget();
        if (!target) return undefined;

        const result = fillField(target, message.value);
        if (result.ok) {
          showToast(`Filled \u201C${C.truncateText(message.label || result.fieldLabel || 'field', 42)}\u201D`, 'success');
        } else {
          showToast(result.message || 'SnapField could not fill that field.', 'error');
        }
        sendResponse(result);
        return undefined;
      }

      case 'SNAPFIELD_DRAG_START': {
        sendResponse(startDragSession(message));
        return undefined;
      }

      case 'SNAPFIELD_DRAG_CANCEL': {
        endDragSession();
        sendResponse({ ok: true });
        return undefined;
      }

      case 'SNAPFIELD_FOCUS_CLEAR': {
        // Another frame now owns the focused field. Forget this frame's old
        // target, unless this message is the echo of our own focus claim.
        if (message.exceptNonce !== focusNonce) {
          lastFocusedField = null;
          focusedField = null;
          hideChip();
        }
        sendResponse({ ok: true });
        return undefined;
      }

      case 'SNAPFIELD_HIDE_SUGGESTION': {
        hideChip();
        sendResponse({ ok: true });
        return undefined;
      }

      case 'SNAPFIELD_TOAST': {
        const variant = message.variant === 'error'
          ? 'error'
          : message.variant === 'info' ? 'info' : 'success';
        showToast(typeof message.message === 'string' ? message.message : '', variant);
        sendResponse({ ok: true });
        return undefined;
      }

      default:
        return undefined;
    }
  });

  /* -----------------------------------------------------------------------
   * Startup
   * --------------------------------------------------------------------- */

  // A field focused just before the popup opened stays in document.activeElement
  // in most pages. Capture it when this script is injected for the first time.
  try {
    lastFocusedField = readDeepActiveElement() === document.body
      ? null
      : closestFillable(readDeepActiveElement());
    focusedField = null;
  } catch (error) {
    lastFocusedField = null;
    focusedField = null;
  }

  // Window capture listeners see events before page handlers and also see
  // events that started inside open shadow roots.
  window.addEventListener('focusin', handleFocusIn, true);
  window.addEventListener('focusout', handleFocusOut, true);
  window.addEventListener('dragenter', handleDragOver, true);
  window.addEventListener('dragover', handleDragOver, true);
  window.addEventListener('drop', handleDrop, true);
  window.addEventListener('pointermove', handlePointerMove, true);
  window.addEventListener('pointerup', handlePointerUp, true);
  window.addEventListener('pointerdown', handlePointerDown, true);
  window.addEventListener('keydown', handleKeyDown, true);
  window.addEventListener('scroll', handleViewportChange, true);
  window.addEventListener('resize', handleViewportChange, false);

  // If the tab is hidden while a suggestion or drag is active, clean up.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    hideChip();
    if (dragSession) endDragSession();
  });
})();
