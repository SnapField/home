#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
let failures = 0;

function check(condition, message) {
  if (condition) console.log(`  ok   ${message}`);
  else {
    failures++;
    console.error(`  FAIL ${message}`);
  }
}

check(manifest.version === '1.2.0', 'extension version is 1.2.0');
check(JSON.stringify(manifest.optional_host_permissions) === JSON.stringify([
  'https://fccoquosjbxrripjozql.supabase.co/*'
]), 'only the Supabase billing host is optional');

const files = [
  'manifest.json', 'background.js', 'content.js', 'popup.html', 'popup.css',
  'popup.js', 'options.html', 'options.css', 'options.js', 'lib/common.js',
  'lib/billing.js', 'icons/icon16.png', 'icons/icon32.png',
  'icons/icon48.png', 'icons/icon128.png'
];
for (const file of files) check(fs.existsSync(path.join(ROOT, file)), `package file exists: ${file}`);

for (const file of ['background.js', 'content.js', 'popup.js', 'options.js', 'lib/common.js', 'lib/billing.js']) {
  const result = spawnSync(process.execPath, ['--check', path.join(ROOT, file)], { encoding: 'utf8' });
  check(result.status === 0, `${file} parses`);
}

const zip = path.join(ROOT, 'dist', 'snapfield-1.2.0.zip');
check(fs.existsSync(zip), 'v1.2.0 download exists');
if (fs.existsSync(zip)) check(fs.statSync(zip).size > 80000, 'v1.2.0 download is complete');

const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
check(html.includes('dist/snapfield-1.2.0.zip'), 'page links the v1.2.0 download');
check(!/v1\.0\.0|v1\.1\.0|no servers|no network requests|Four permissions only/i.test(html),
  'page has no stale version or network claims');

if (failures) process.exit(1);
console.log('Pages and packaged extension checks passed.');
