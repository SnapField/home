/*
 * Unit tests for the shared library.
 * Run with: node --test tests/
 * These tests cover the pure data and label-matching functions only.
 * Browser behaviour is tested separately in Chromium.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import '../lib/common.js';

const C = globalThis.SnapFieldCommon;

const SAMPLE = [
  { id: 'f1', label: 'Full name', value: 'Alex Morgan' },
  { id: 'f2', label: 'Work email', value: 'alex.morgan@example.com' },
  { id: 'f3', label: 'Phone', value: '+1 555 0100' },
  { id: 'f4', label: 'Company', value: 'Northwind Studio' },
  { id: 'f5', label: 'Job title', value: 'Product Designer' },
  { id: 'f6', label: 'Address', value: '42 Market Street, Springfield' }
];

test('tokenizeLabel normalises common form labels', () => {
  assert.deepEqual(C.tokenizeLabel('Email address'), ['email']);
  assert.deepEqual(C.tokenizeLabel('Work e-mail'), ['work', 'email']);
  assert.deepEqual(C.tokenizeLabel('Phone number'), ['phone']);
  assert.deepEqual(C.tokenizeLabel('Mobile number'), ['phone']);
  assert.deepEqual(C.tokenizeLabel('Company name'), ['company']);
  assert.deepEqual(C.tokenizeLabel('Job title'), ['title']);
  assert.deepEqual(C.tokenizeLabel('Full name'), ['full', 'name']);
  assert.deepEqual(C.tokenizeLabel('Given name'), ['first', 'name']);
  assert.deepEqual(C.tokenizeLabel('Family name'), ['last', 'name']);
  assert.deepEqual(C.tokenizeLabel('Date of birth'), ['birth', 'date']);
  assert.deepEqual(C.tokenizeLabel('Street address'), ['address']);
  assert.deepEqual(C.tokenizeLabel('user_email'), ['email']);
  assert.deepEqual(C.tokenizeLabel('workEmail'), ['work', 'email']);
  assert.deepEqual(C.tokenizeLabel('Enter your full name'), ['full', 'name']);
  assert.deepEqual(C.tokenizeLabel('Email (work)'), ['email', 'work']);
  assert.deepEqual(C.tokenizeLabel('   '), []);
});

test('sample labels match the expected page fields', () => {
  const cases = [
    [{ label: 'Email', type: 'email', autocomplete: 'email' }, 'Work email'],
    [{ label: 'Email address' }, 'Work email'],
    [{ label: 'Your full name' }, 'Full name'],
    [{ label: 'Name' }, 'Full name'],
    [{ label: 'First name' }, null],
    [{ label: 'Last name' }, null],
    [{ label: 'Phone number', type: 'tel' }, 'Phone'],
    [{ label: 'Organization' }, 'Company'],
    [{ label: 'Employer' }, 'Company'],
    [{ label: 'Job title' }, 'Job title'],
    [{ label: 'Street address' }, 'Address'],
    [{ label: 'Message' }, null],
    [{ label: 'Company website' }, null],
    [{ label: 'Coupon code' }, null],
    [{ label: 'Work phone', type: 'tel' }, 'Phone']
  ];

  for (const [descriptor, expected] of cases) {
    const match = C.findBestField(descriptor, SAMPLE);
    assert.equal(match ? match.field.label : null, expected, `descriptor: ${JSON.stringify(descriptor)}`);
  }
});

test('conflicting labels never produce a suggestion', () => {
  assert.equal(C.findBestField({ label: 'First name' }, SAMPLE), null);
  assert.equal(C.findBestField({ label: 'Date of birth' }, SAMPLE), null);
  assert.equal(C.findBestField({ label: 'Start date' }, SAMPLE), null);

  const fields = [
    { id: 'a', label: 'Work phone', value: '+1 555 0101' },
    { id: 'b', label: 'Work email', value: 'work@example.com' },
    { id: 'c', label: 'Personal email', value: 'me@example.com' }
  ];

  assert.equal(C.findBestField({ label: 'Work email' }, fields).field.id, 'b');
  assert.equal(C.findBestField({ label: 'Personal email' }, fields).field.id, 'c');
  assert.equal(C.findBestField({ label: 'Home phone' }, fields), null);
  assert.equal(C.findBestField({ label: 'Email' }, fields).field.id, 'b');
});

test('generic "Name" prefers Full name over First name', () => {
  const fields = [
    { id: 'first', label: 'First name', value: 'Alex' },
    { id: 'full', label: 'Full name', value: 'Alex Morgan' }
  ];
  const match = C.findBestField({ label: 'Name' }, fields);
  assert.equal(match.field.id, 'full');
});

test('autocomplete and input type can drive a match without a label', () => {
  assert.equal(C.findBestField({ label: '', autocomplete: 'email' }, SAMPLE).field.label, 'Work email');
  assert.equal(C.findBestField({ label: '', type: 'tel' }, SAMPLE).field.label, 'Phone');
  assert.equal(C.findBestField({ label: '', autocomplete: 'given-name' }, SAMPLE), null);
});

test('field order breaks ties and empty fields are skipped', () => {
  const fields = [
    { id: 'empty', label: 'Work email', value: '' },
    { id: 'first', label: 'Work email', value: 'one@example.com' },
    { id: 'second', label: 'Work email', value: 'two@example.com' }
  ];
  const match = C.findBestField({ label: 'Email' }, fields);
  assert.equal(match.field.id, 'first');
  assert.equal(C.findBestField({ label: 'Email' }, [fields[0]]), null);
});

test('a label with an empty value is ignored by the matcher', () => {
  const fields = [{ id: 'x', label: 'Email', value: '   ' }, { id: 'y', label: '', value: 'alex@example.com' }];
  assert.equal(C.findBestField({ label: 'Email' }, fields), null);
});

test('createDefaultData produces a valid, marked example profile', () => {
  const data = C.createDefaultData();
  assert.equal(data.version, C.DATA_VERSION);
  assert.equal(data.profiles.length, 1);
  assert.equal(data.profiles[0].isSample, true);
  assert.equal(data.profiles[0].fields.length, 6);
  assert.equal(data.settings.activeProfileId, data.profiles[0].id);
  assert.equal(data.settings.smartSuggestions, true);
  assert.equal(data.settings.theme, 'system');
  assert.equal(new Set(data.profiles[0].fields.map((field) => field.id)).size, 6);
});

test('normalizeData repairs IDs, settings, and duplicates without cutting values', () => {
  const longValue = 'x'.repeat(25000);
  const data = C.normalizeData({
    version: 1,
    settings: { theme: 'neon', smartSuggestions: false, activeProfileId: 'missing' },
    profiles: [
      {
        id: 'p1',
        name: '  Work  ',
        fields: [
          { id: 'dup', label: ' Email ', value: longValue },
          { id: 'dup', label: 'Phone', value: '+1 555 0100' },
          null,
          { label: 42, value: 100 }
        ]
      },
      { name: '', fields: 'not-an-array' }
    ]
  });

  assert.equal(data.settings.theme, 'system');
  assert.equal(data.settings.smartSuggestions, false);
  assert.equal(data.settings.activeProfileId, 'p1');
  assert.equal(data.profiles.length, 2);
  assert.equal(data.profiles[0].name, 'Work');
  assert.equal(data.profiles[0].fields.length, 3);
  assert.equal(data.profiles[0].fields[0].label, 'Email');
  assert.equal(data.profiles[0].fields[0].value, longValue);
  assert.notEqual(data.profiles[0].fields[0].id, data.profiles[0].fields[1].id);
  assert.equal(data.profiles[0].fields[2].label, '42');
  assert.equal(data.profiles[0].fields[2].value, '100');
  assert.equal(data.profiles[1].name, 'Untitled profile');
  assert.equal(data.profiles[1].fields.length, 0);
  assert.ok(data.profiles[1].id);
});

test('normalizeData falls back to example data when no profile exists', () => {
  const data = C.normalizeData({ profiles: [] });
  assert.equal(data.profiles.length, 1);
  assert.equal(data.profiles[0].isSample, true);
  assert.equal(C.normalizeData(null).profiles.length, 1);
});

test('export payload can be imported again', () => {
  const data = C.normalizeData({
    settings: { theme: 'dark', smartSuggestions: false, activeProfileId: 'p2', hideSampleBanner: true },
    profiles: [
      { id: 'p1', name: 'Personal', fields: [{ id: 'a', label: 'Email', value: 'me@example.com' }] },
      { id: 'p2', name: 'Work', fields: [{ id: 'b', label: 'Email', value: 'work@example.com' }, { id: 'c', label: 'Phone', value: '+1 555 0100' }] }
    ]
  });

  const exported = C.buildExportPayload(data);
  assert.equal(exported.app, 'SnapField');
  assert.equal(exported.version, 1);
  assert.ok(Date.parse(exported.exportedAt) > 0);

  const result = C.validateImportData(JSON.parse(JSON.stringify(exported)));
  assert.equal(result.ok, true);
  assert.equal(result.data.settings.theme, 'dark');
  assert.equal(result.data.settings.smartSuggestions, false);
  assert.equal(result.data.settings.activeProfileId, 'p2');
  assert.equal(result.data.profiles.length, 2);
  assert.equal(result.data.profiles[1].fields[1].value, '+1 555 0100');
});

test('validateImportData rejects malformed backups with clear errors', () => {
  assert.equal(C.validateImportData(null).ok, false);
  assert.equal(C.validateImportData([]).ok, false);
  assert.equal(C.validateImportData({ app: 'OtherApp', profiles: [] }).ok, false);
  assert.match(C.validateImportData({ app: 'OtherApp', profiles: [] }).error, /not created by SnapField/i);

  const newer = C.validateImportData({ app: 'SnapField', version: 99, profiles: [{ name: 'A', fields: [] }] });
  assert.equal(newer.ok, false);
  assert.match(newer.error, /newer version/i);

  assert.match(C.validateImportData({ profiles: [] }).error, /no profiles/i);
  assert.equal(C.validateImportData({ app: 'SnapField', profiles: [{ name: 'A', fields: 'oops' }] }).ok, false);
  assert.equal(C.validateImportData({ profiles: [{ name: 'A', fields: [{ label: 'Email', value: 42 }] }] }).ok, false);
  assert.equal(C.validateImportData({ profiles: [{ name: 'A', fields: [null] }] }).ok, false);
});

test('validateImportData accepts a minimal backup and fills in safe defaults', () => {
  const result = C.validateImportData({
    profiles: [{ name: 'Home', fields: [{ label: 'City', value: 'Springfield' }] }]
  });
  assert.equal(result.ok, true);
  assert.equal(result.data.profiles[0].name, 'Home');
  assert.ok(result.data.profiles[0].id);
  assert.ok(result.data.profiles[0].fields[0].id);
  assert.equal(result.data.settings.theme, 'system');
  assert.equal(result.data.settings.activeProfileId, result.data.profiles[0].id);
});

test('data stats count profiles, fields, and filled values', () => {
  const stats = C.getDataStats({
    profiles: [
      { fields: [{ value: 'a' }, { value: '  ' }] },
      { fields: [{ value: 'b' }, { value: 'c' }] }
    ]
  });
  assert.deepEqual(stats, { profiles: 2, fields: 4, filled: 3 });
  assert.deepEqual(C.getDataStats(null), { profiles: 0, fields: 0, filled: 0 });
});

test('resolveTheme respects explicit values and unknown values use system', () => {
  globalThis.matchMedia = () => ({ matches: true });
  assert.equal(C.resolveTheme('dark'), 'dark');
  assert.equal(C.resolveTheme('light'), 'light');
  assert.equal(C.resolveTheme('system'), 'dark');
  globalThis.matchMedia = () => ({ matches: false });
  assert.equal(C.resolveTheme(undefined), 'light');
});
