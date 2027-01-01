/*
 * SnapField - shared library
 * ---------------------------------------------------------------------------
 * This file is loaded by the service worker, the content script, the popup,
 * and the options page. It keeps the data format and the label-matching
 * logic in one place so every part of the extension behaves the same way.
 *
 * It has no network code and no third-party dependencies.
 */
(function initSnapFieldCommon(global) {
  'use strict';

  /* -----------------------------------------------------------------------
   * Constants
   * --------------------------------------------------------------------- */

  /** Version of the saved data shape. Increase this only for breaking changes. */
  const DATA_VERSION = 1;

  /** The single key used in chrome.storage.local. */
  const STORAGE_KEY = 'snapfieldData';

  /** Smallest label match score (0..1) that may show a smart suggestion. */
  const MATCH_THRESHOLD = 0.62;

  /** Theme values accepted from settings and imports. */
  const THEMES = ['system', 'light', 'dark'];

  /** Default settings for a fresh install. */
  const DEFAULT_SETTINGS = Object.freeze({
    theme: 'system',
    smartSuggestions: true,
    activeProfileId: '',
    hideSampleBanner: false
  });

  /** Example values created on first install. They use reserved example data. */
  const SAMPLE_FIELDS = Object.freeze([
    { label: 'Full name', value: 'Alex Morgan' },
    { label: 'Work email', value: 'alex.morgan@example.com' },
    { label: 'Phone', value: '+1 555 0100' },
    { label: 'Company', value: 'Northwind Studio' },
    { label: 'Job title', value: 'Product Designer' },
    { label: 'Address', value: '42 Market Street, Springfield' }
  ]);

  /* -----------------------------------------------------------------------
   * Small utilities
   * --------------------------------------------------------------------- */

  /** Return a new opaque ID. crypto.randomUUID is available in Chrome 92+. */
  function createId(prefix) {
    let randomPart;
    try {
      randomPart = global.crypto && typeof global.crypto.randomUUID === 'function'
        ? global.crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    } catch (error) {
      randomPart = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    }
    return `${prefix || 'id'}_${String(randomPart).replace(/[^a-zA-Z0-9-]/g, '').slice(0, 36)}`;
  }

  /** Return a plain deep copy of JSON-safe data. */
  function cloneData(value) {
    return JSON.parse(JSON.stringify(value));
  }

  /** Trim a string and cut it on a word boundary when it is too long. */
  function truncateText(value, maxLength) {
    const text = String(value == null ? '' : value).trim();
    const limit = Number.isFinite(maxLength) && maxLength > 0 ? maxLength : 60;
    if (text.length <= limit) return text;
    return `${text.slice(0, Math.max(1, limit - 1)).trimEnd()}\u2026`;
  }

  /**
   * Coerce text-like values to a string. Primitives such as numbers and
   * booleans become readable text; objects and arrays use the fallback.
   */
  function asString(value, fallback) {
    if (typeof value === 'string') return value;
    if (value == null) return fallback == null ? '' : String(fallback);
    if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
      return String(value);
    }
    return fallback == null ? '' : String(fallback);
  }

  /* -----------------------------------------------------------------------
   * Default data, normalisation, and storage helpers
   * --------------------------------------------------------------------- */

  /** Build the first-run data set: one clearly marked example profile. */
  function createDefaultData() {
    const profileId = createId('p');
    return {
      version: DATA_VERSION,
      settings: {
        theme: 'system',
        smartSuggestions: true,
        activeProfileId: profileId,
        hideSampleBanner: false
      },
      profiles: [
        {
          id: profileId,
          name: 'Example profile',
          isSample: true,
          fields: SAMPLE_FIELDS.map((field) => ({
            id: createId('f'),
            label: field.label,
            value: field.value
          }))
        }
      ]
    };
  }

  /**
   * Convert unknown data (storage or import) into the current data shape.
   * Bad entries are skipped; valid fields are never cut short. If no profile
   * survives, the default example data is returned so the UI is never empty.
   */
  function normalizeData(raw) {
    const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const rawProfiles = Array.isArray(source.profiles) ? source.profiles : [];
    const profiles = [];
    const seenProfileIds = new Set();

    rawProfiles.forEach((rawProfile) => {
      if (!rawProfile || typeof rawProfile !== 'object' || Array.isArray(rawProfile)) return;

      let profileId = typeof rawProfile.id === 'string' ? rawProfile.id.trim() : '';
      if (!profileId || seenProfileIds.has(profileId)) profileId = createId('p');
      seenProfileIds.add(profileId);

      const seenFieldIds = new Set();
      const fields = [];
      const rawFields = Array.isArray(rawProfile.fields) ? rawProfile.fields : [];

      rawFields.forEach((rawField) => {
        if (!rawField || typeof rawField !== 'object' || Array.isArray(rawField)) return;

        let fieldId = typeof rawField.id === 'string' ? rawField.id.trim() : '';
        if (!fieldId || seenFieldIds.has(fieldId)) fieldId = createId('f');
        seenFieldIds.add(fieldId);

        fields.push({
          id: fieldId,
          label: asString(rawField.label).trim(),
          value: asString(rawField.value)
        });
      });

      const name = asString(rawProfile.name).trim() || 'Untitled profile';
      profiles.push({
        id: profileId,
        name,
        isSample: rawProfile.isSample === true,
        fields
      });
    });

    if (profiles.length === 0) return createDefaultData();

    const rawSettings = source.settings && typeof source.settings === 'object' ? source.settings : {};
    const profileIds = new Set(profiles.map((profile) => profile.id));
    let activeProfileId = typeof rawSettings.activeProfileId === 'string'
      ? rawSettings.activeProfileId
      : '';
    if (!profileIds.has(activeProfileId)) activeProfileId = profiles[0].id;

    return {
      version: DATA_VERSION,
      settings: {
        theme: THEMES.includes(rawSettings.theme) ? rawSettings.theme : DEFAULT_SETTINGS.theme,
        smartSuggestions: rawSettings.smartSuggestions !== false,
        activeProfileId,
        hideSampleBanner: rawSettings.hideSampleBanner === true
      },
      profiles
    };
  }

  /** True when the extension storage API is available in this context. */
  function hasStorageApi() {
    return Boolean(
      global.chrome &&
      global.chrome.storage &&
      global.chrome.storage.local &&
      typeof global.chrome.storage.local.get === 'function'
    );
  }

  /** Read data from chrome.storage.local. Returns normalised data only. */
  async function getData() {
    if (!hasStorageApi()) throw new Error('Storage is not available in this context.');
    const stored = await global.chrome.storage.local.get(STORAGE_KEY);
    if (!stored || stored[STORAGE_KEY] == null) return createDefaultData();
    return normalizeData(stored[STORAGE_KEY]);
  }

  /** Read data and write the default set on first use. */
  async function ensureData() {
    if (!hasStorageApi()) throw new Error('Storage is not available in this context.');
    const stored = await global.chrome.storage.local.get(STORAGE_KEY);
    const existing = stored ? stored[STORAGE_KEY] : null;
    if (existing == null) {
      const defaults = createDefaultData();
      await global.chrome.storage.local.set({ [STORAGE_KEY]: defaults });
      return defaults;
    }
    const normalized = normalizeData(existing);
    // Repair data that was changed by hand or written by an older version.
    if (JSON.stringify(normalized) !== JSON.stringify(existing)) {
      await global.chrome.storage.local.set({ [STORAGE_KEY]: normalized });
    }
    return normalized;
  }

  /** Validate, normalise, and save data to chrome.storage.local. */
  async function saveData(data) {
    if (!hasStorageApi()) throw new Error('Storage is not available in this context.');
    const normalized = normalizeData(data);
    await global.chrome.storage.local.set({ [STORAGE_KEY]: normalized });
    return normalized;
  }

  /** Replace all local data with a fresh example data set. */
  async function resetData() {
    const defaults = createDefaultData();
    await global.chrome.storage.local.set({ [STORAGE_KEY]: defaults });
    return defaults;
  }

  /* -----------------------------------------------------------------------
   * Profiles and export / import helpers
   * --------------------------------------------------------------------- */

  /** Return the active profile, or the first profile as a safe fallback. */
  function getActiveProfile(data) {
    const profiles = data && Array.isArray(data.profiles) ? data.profiles : [];
    if (profiles.length === 0) return null;
    const activeId = data.settings ? data.settings.activeProfileId : '';
    return profiles.find((profile) => profile.id === activeId) || profiles[0];
  }

  /** Name shown in menus and lists when a profile or field name is blank. */
  function displayProfileName(profile) {
    return (profile && typeof profile.name === 'string' && profile.name.trim()) || 'Untitled profile';
  }

  function displayFieldLabel(field) {
    return (field && typeof field.label === 'string' && field.label.trim()) || 'Untitled field';
  }

  /** Count profiles, fields, and fields that have a value to insert. */
  function getDataStats(data) {
    const profiles = data && Array.isArray(data.profiles) ? data.profiles : [];
    let fields = 0;
    let filled = 0;
    profiles.forEach((profile) => {
      (profile.fields || []).forEach((field) => {
        fields += 1;
        if (typeof field.value === 'string' && field.value.trim().length > 0) filled += 1;
      });
    });
    return { profiles: profiles.length, fields, filled };
  }

  /** Build the JSON object written by "Export". */
  function buildExportPayload(data) {
    const normalized = normalizeData(data);
    return {
      app: 'SnapField',
      version: DATA_VERSION,
      exportedAt: new Date().toISOString(),
      settings: { ...normalized.settings },
      profiles: normalized.profiles
    };
  }

  /**
   * Check a parsed JSON backup. Returns { ok: true, data } on success or
   * { ok: false, error } with a message that can be shown to the user.
   */
  function validateImportData(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, error: 'This file is not a SnapField backup.' };
    }
    if (raw.app !== undefined && raw.app !== 'SnapField') {
      return { ok: false, error: 'This file was not created by SnapField.' };
    }
    if (raw.version !== undefined) {
      const version = Number(raw.version);
      if (!Number.isFinite(version) || version < 1) {
        return { ok: false, error: 'The backup has an unknown version number.' };
      }
      if (version > DATA_VERSION) {
        return { ok: false, error: 'This backup was made with a newer version of SnapField.' };
      }
    }
    if (!Array.isArray(raw.profiles)) {
      return { ok: false, error: 'The backup is missing its profiles list.' };
    }
    if (raw.profiles.length === 0) {
      return { ok: false, error: 'The backup has no profiles to import.' };
    }

    for (let profileIndex = 0; profileIndex < raw.profiles.length; profileIndex += 1) {
      const profile = raw.profiles[profileIndex];
      if (!profile || typeof profile !== 'object' || Array.isArray(profile)) {
        return { ok: false, error: `Profile ${profileIndex + 1} is not valid.` };
      }
      if (!Array.isArray(profile.fields)) {
        return { ok: false, error: `Profile ${profileIndex + 1} is missing its fields list.` };
      }
      for (let fieldIndex = 0; fieldIndex < profile.fields.length; fieldIndex += 1) {
        const field = profile.fields[fieldIndex];
        if (
          !field ||
          typeof field !== 'object' ||
          Array.isArray(field) ||
          typeof field.label !== 'string' ||
          typeof field.value !== 'string'
        ) {
          return {
            ok: false,
            error: `Profile ${profileIndex + 1}, field ${fieldIndex + 1} needs a text label and a text value.`
          };
        }
      }
    }

    const settings = raw.settings && typeof raw.settings === 'object' && !Array.isArray(raw.settings)
      ? raw.settings
      : {};
    const data = normalizeData({
      version: DATA_VERSION,
      settings: {
        theme: settings.theme,
        smartSuggestions: settings.smartSuggestions,
        activeProfileId: settings.activeProfileId,
        hideSampleBanner: settings.hideSampleBanner
      },
      profiles: raw.profiles
    });
    return { ok: true, data };
  }

  /** Pick "dark" or "light" from a setting value and the OS preference. */
  function resolveTheme(theme) {
    if (theme === 'dark' || theme === 'light') return theme;
    try {
      return global.matchMedia && global.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light';
    } catch (error) {
      return 'light';
    }
  }

  /* -----------------------------------------------------------------------
   * Label similarity for smart field suggestions
   * ---------------------------------------------------------------------------
   * This is deliberately small and explainable. Labels are lowercased,
   * split into words, and mapped to a few synonyms. A match is rejected
   * when two labels clearly ask for different things, for example
   * "First name" vs "Full name" or "Work email" vs "Work phone".
   * --------------------------------------------------------------------- */

  /** Words that do not help tell one form field apart from another. */
  const STOP_WORDS = new Set([
    'a', 'an', 'the', 'your', 'you', 'please', 'enter', 'fill', 'in', 'on', 'of', 'to',
    'for', 'my', 'our', 'its', 'it', 'this', 'that', 'field', 'form', 'input', 'optional',
    'required', 'value', 'here', 'type', 'user', 'users', 'txt', 'fld', 'ctrl', 'control'
  ]);

  /** Common joined words found in "name" and "id" attributes. */
  const COMPACT_EXPANSIONS = Object.freeze({
    fullname: ['full', 'name'],
    firstname: ['first', 'name'],
    lastname: ['last', 'name'],
    givenname: ['first', 'name'],
    familyname: ['last', 'name'],
    middlename: ['middle', 'name'],
    emailaddress: ['email'],
    useremail: ['email'],
    phonenumber: ['phone'],
    mobilenumber: ['phone'],
    companyname: ['company'],
    jobtitle: ['job', 'title'],
    zipcode: ['postal'],
    postalcode: ['postal'],
    birthdate: ['birth', 'date'],
    dob: ['birth', 'date']
  });

  /** Single-word synonyms mapped to one canonical token. */
  const TOKEN_CANON = Object.freeze({
    email: 'email', mail: 'email', gmail: 'email',
    phone: 'phone', telephone: 'phone', tel: 'phone', mobile: 'phone', cell: 'phone', cellphone: 'phone',
    organisation: 'company', organization: 'company', employer: 'company', firm: 'company',
    business: 'company', corp: 'company', corporation: 'company',
    company: 'company',
    title: 'title', position: 'title', occupation: 'title', role: 'title', job: 'title',
    first: 'first', given: 'first', fname: 'first', forename: 'first',
    last: 'last', surname: 'last', family: 'last', lname: 'last',
    middle: 'middle', full: 'full',
    address: 'address', addr: 'address', street: 'address',
    postal: 'postal', zip: 'postal', postcode: 'postal', zipcode: 'postal',
    birth: 'birth', birthday: 'birth'
  });

  /**
   * Multi-word phrases replaced before token splitting. Keeping these
   * together stops phrases like "email address" from looking like a postal
   * address, and lets "phone number" match a field simply called "Phone".
   */
  const PHRASE_RULES = Object.freeze([
    [/\be\s*mail\b/g, ' email '],
    [/\bemail\s+address(?:es)?\b/g, ' email '],
    [/\b(?:phone|telephone|mobile|cell)\s+number\b/g, ' phone '],
    [/\bphone\s+no\b/g, ' phone '],
    [/\b(?:company|organization|organisation)\s+name\b/g, ' company '],
    [/\b(?:zip|postal|post)\s*code\b/g, ' postal '],
    [/\bdate\s+of\s+birth\b|\bbirth\s*date\b|\bdob\b/g, ' birth date '],
    [/\bfirst\s+and\s+last\s+name\b|\bfirst\s+last\s+name\b/g, ' full name '],
    [/\b(?:street|mailing|home|postal)\s+address\b/g, ' address '],
    [/\baddress\s+line\s*\d*\b/g, ' address '],
    [/\bgiven\s+name\b/g, ' first name '],
    [/\bfamily\s+name\b/g, ' last name ']
  ]);

  /** Words that usually name the kind of data a field wants. */
  const HEAD_WORDS = new Set(['email', 'phone', 'name', 'company', 'title', 'address', 'postal', 'date', 'number', 'url', 'website']);

  /** Name parts that must agree before two name labels can match. */
  const NAME_SPECIFICS = ['first', 'last', 'middle', 'full'];

  /** Browser autocomplete tokens mapped to readable labels. */
  const AUTOCOMPLETE_LABELS = Object.freeze({
    email: 'email',
    tel: 'phone',
    'tel-national': 'phone',
    name: 'full name',
    'given-name': 'first name',
    'additional-name': 'middle name',
    'family-name': 'last name',
    organization: 'company',
    'organization-title': 'job title',
    'street-address': 'address',
    'address-line1': 'address',
    'postal-code': 'postal code',
    bday: 'date of birth',
    url: 'website',
    'cc-name': 'name on card',
    'cc-number': 'card number',
    'cc-exp': 'card expiry',
    'cc-csc': 'card security code'
  });

  /**
   * Turn a label, placeholder, name, or id into canonical tokens.
   * The order of tokens is kept because the last "head" word matters.
   */
  function tokenizeLabel(text) {
    let value = String(text == null ? '' : text);
    // Split camelCase before lowercasing: "workEmail" -> "work Email".
    value = value.replace(/([a-z0-9])([A-Z])/g, '$1 $2');
    value = value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    // Punctuation acts as a word break. Hyphens are handled by the e-mail rule.
    value = value.replace(/[_.,;:()[\]{}<>"'!?@#$%^&*+=~`/\\|]+/g, ' ');
    value = value.replace(/-/g, ' ').replace(/\s+/g, ' ').trim();

    PHRASE_RULES.forEach(([pattern, replacement]) => {
      value = value.replace(pattern, replacement);
    });

    const tokens = [];
    value.split(' ').forEach((word) => {
      if (!word || STOP_WORDS.has(word)) return;
      const expansions = COMPACT_EXPANSIONS[word];
      if (expansions) {
        expansions.forEach((token) => tokens.push(token));
        return;
      }
      const canonical = TOKEN_CANON[word];
      if (canonical) {
        tokens.push(canonical);
        return;
      }
      tokens.push(word);
    });

    // Remove duplicates but keep the first position of each token.
    const seen = new Set();
    return tokens.filter((token) => {
      if (!token || STOP_WORDS.has(token) || seen.has(token)) return false;
      seen.add(token);
      return true;
    });
  }

  /** Build the comparison form of one label. */
  function analyzeLabel(text) {
    const tokens = tokenizeLabel(text);
    if (tokens.length === 0) return null;

    // The head is the last word that names a data type. This lets
    // "Work email" and "Email (work)" share the same head ("email").
    let head = '';
    for (let index = tokens.length - 1; index >= 0; index -= 1) {
      if (HEAD_WORDS.has(tokens[index])) {
        head = tokens[index];
        break;
      }
    }
    if (!head) head = tokens[tokens.length - 1];

    const tokenSet = new Set(tokens);
    const specifics = NAME_SPECIFICS.filter((token) => tokenSet.has(token));
    const modifiers = new Set(tokens.filter((token) => token !== head));

    return {
      tokens,
      head,
      specifics,
      modifiers,
      key: tokens.slice().sort().join(' ')
    };
  }

  /** Levenshtein distance between two short strings. */
  function levenshteinDistance(first, second) {
    const a = String(first);
    const b = String(second);
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;

    let previous = new Array(b.length + 1);
    let current = new Array(b.length + 1);
    for (let column = 0; column <= b.length; column += 1) previous[column] = column;

    for (let row = 1; row <= a.length; row += 1) {
      current[0] = row;
      for (let column = 1; column <= b.length; column += 1) {
        const cost = a[row - 1] === b[column - 1] ? 0 : 1;
        current[column] = Math.min(
          previous[column] + 1,       // delete
          current[column - 1] + 1,    // insert
          previous[column - 1] + cost // replace
        );
      }
      [previous, current] = [current, previous];
    }
    return previous[b.length];
  }

  /** Similarity between two canonical labels, from 0 (no match) to 1. */
  function labelSimilarity(analysisA, analysisB) {
    if (!analysisA || !analysisB) return 0;

    const setA = new Set(analysisA.tokens);
    const setB = new Set(analysisB.tokens);
    let shared = 0;
    setA.forEach((token) => {
      if (setB.has(token)) shared += 1;
    });
    if (shared === 0) return 0;

    // Exact canonical labels are always a perfect match.
    if (analysisA.key === analysisB.key) return 1;

    let conflict = false;

    // "Work email" and "Work phone" both share "work", but they are not
    // the same field because their heads differ.
    if (analysisA.head !== analysisB.head) conflict = true;

    // Name labels: "First name" must never match "Full name" or "Name".
    // The one exception is a page asking for a full name and a saved field
    // simply called "Name", which is a safe and useful match.
    const specificsA = analysisA.specifics;
    const specificsB = analysisB.specifics;
    if (specificsA.length > 0 && specificsB.length > 0) {
      const sameSpecifics = specificsA.length === specificsB.length &&
        specificsA.every((token) => specificsB.includes(token));
      if (!sameSpecifics) conflict = true;
    } else if (specificsA.length > 0 && specificsB.length === 0) {
      const isOnlyFull = specificsA.length === 1 && specificsA[0] === 'full';
      if (!isOnlyFull) conflict = true;
    }

    // If both labels add a qualifier ("work", "personal", "birth", "start"),
    // at least one qualifier must be shared. "Birth date" != "Start date".
    if (analysisA.modifiers.size > 0 && analysisB.modifiers.size > 0) {
      let sharedModifier = false;
      analysisA.modifiers.forEach((token) => {
        if (analysisB.modifiers.has(token)) sharedModifier = true;
      });
      if (!sharedModifier) conflict = true;
    }

    const dice = (2 * shared) / (setA.size + setB.size);
    const overlap = shared / Math.min(setA.size, setB.size);
    const maxKeyLength = Math.max(analysisA.key.length, analysisB.key.length);
    const sequence = maxKeyLength > 0
      ? 1 - (levenshteinDistance(analysisA.key, analysisB.key) / maxKeyLength)
      : 0;

    // Blend token overlap with character similarity. The containment branch
    // lifts "Email" to "Work email" and "Name" to "Full name".
    let score = Math.max(
      (0.62 * dice) + (0.38 * sequence),
      (0.86 * overlap) + 0.04
    );

    // Prefer a saved "Full name" over "First name" when the page says just "Name".
    if (
      analysisA.specifics.length === 0 &&
      analysisB.specifics.length === 1 &&
      analysisB.specifics[0] === 'full'
    ) {
      score = Math.min(1, score + 0.02);
    }

    // Conflicts stay far below the suggestion threshold.
    if (conflict) score = Math.min(0.35, score * 0.35);
    return Math.max(0, Math.min(1, score));
  }

  /** Weighted labels for one page field, strongest clue first. */
  function buildFieldClues(descriptor) {
    const desc = descriptor && typeof descriptor === 'object' ? descriptor : {};
    const clues = [];
    const add = (text, weight) => {
      if (typeof text === 'string' && text.trim()) clues.push({ text, weight });
    };

    const hasLabel = typeof desc.label === 'string' && desc.label.trim().length > 0;
    add(desc.label, 1);

    if (desc.autocomplete) {
      const token = String(desc.autocomplete).toLowerCase().trim();
      const mapped = AUTOCOMPLETE_LABELS[token];
      if (mapped) add(mapped, 0.96);
      else if (token && token !== 'on' && token !== 'off') add(token, 0.6);
    }

    const type = typeof desc.type === 'string' ? desc.type.toLowerCase() : '';
    if (type === 'email') add('email', 0.94);
    else if (type === 'tel') add('phone', 0.94);
    else if (type === 'url') add('website', 0.9);

    add(desc.placeholder, hasLabel ? 0.82 : 0.92);
    add(desc.name, 0.86);
    add(desc.id, 0.8);

    return clues;
  }

  /**
   * Find the best saved field for one page field.
   * Fields without a value or label are skipped. Ties keep the first field,
   * so the order in the profile is the tie-breaker.
   */
  function findBestField(descriptor, fields, threshold) {
    const limit = Number.isFinite(threshold) ? threshold : MATCH_THRESHOLD;
    const clues = buildFieldClues(descriptor)
      .map((clue) => ({ analysis: analyzeLabel(clue.text), weight: clue.weight }))
      .filter((clue) => clue.analysis);

    if (clues.length === 0 || !Array.isArray(fields)) return null;

    let best = null;
    fields.forEach((field, index) => {
      if (!field || typeof field.value !== 'string' || field.value.trim().length === 0) return;
      if (typeof field.label !== 'string' || field.label.trim().length === 0) return;

      const fieldAnalysis = analyzeLabel(field.label);
      if (!fieldAnalysis) return;

      let score = 0;
      clues.forEach((clue) => {
        const candidate = labelSimilarity(clue.analysis, fieldAnalysis) * clue.weight;
        if (candidate > score) score = candidate;
      });

      if (score >= limit && (!best || score > best.score + 1e-9)) {
        best = { field, score, index };
      }
    });

    return best;
  }

  /* -----------------------------------------------------------------------
   * Public API
   * --------------------------------------------------------------------- */

  global.SnapFieldCommon = Object.freeze({
    DATA_VERSION,
    STORAGE_KEY,
    MATCH_THRESHOLD,
    THEMES,
    DEFAULT_SETTINGS,
    createId,
    cloneData,
    truncateText,
    createDefaultData,
    normalizeData,
    getData,
    ensureData,
    saveData,
    resetData,
    getActiveProfile,
    displayProfileName,
    displayFieldLabel,
    getDataStats,
    buildExportPayload,
    validateImportData,
    resolveTheme,
    tokenizeLabel,
    analyzeLabel,
    labelSimilarity,
    buildFieldClues,
    findBestField
  });
})(typeof self !== 'undefined' ? self : globalThis);
