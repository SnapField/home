#!/usr/bin/env node
/**
 * Static checks for SnapField.
 *
 * Run with: npm run check
 *
 * The script checks the manifest, local file references, JavaScript syntax,
 * network API usage, and the store image dimensions. It uses only Node's
 * standard library so it works on Windows, macOS, and Linux.
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RUNTIME_JS = ['background.js', 'content.js', 'popup.js', 'options.js', 'lib/common.js'];
const RUNTIME_TEXT = ['manifest.json', 'background.js', 'content.js', 'popup.html', 'popup.css', 'popup.js', 'options.html', 'options.css', 'options.js', 'lib/common.js'];

let failures = 0;
function ok(message) {
  console.log(`  ok   ${message}`);
}
function fail(message) {
  failures += 1;
  console.error(`  FAIL ${message}`);
}
function expect(condition, message) {
  if (condition) ok(message);
  else fail(message);
}
function full(relativePath) {
  return path.join(ROOT, relativePath);
}
function exists(relativePath) {
  return fs.existsSync(full(relativePath));
}
function readText(relativePath) {
  return fs.readFileSync(full(relativePath), 'utf8');
}
function readPng(relativePath) {
  const buffer = fs.readFileSync(full(relativePath));
  const signature = buffer.subarray(0, 8).toString('hex');
  if (signature !== '89504e470d0a1a0a') return null;
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
    bitDepth: buffer[24],
    colorType: buffer[25] // 2 = RGB, 6 = RGBA
  };
}

console.log('\nManifest');

let manifest = null;
try {
  manifest = JSON.parse(readText('manifest.json'));
  ok('manifest.json is valid JSON');
} catch (error) {
  fail(`manifest.json is not valid JSON: ${error.message}`);
}

if (manifest) {
  expect(manifest.manifest_version === 3, 'manifest_version is 3');
  expect(typeof manifest.name === 'string' && manifest.name.length > 0, 'name is set');
  expect(/^\d+(\.\d+){0,3}$/.test(String(manifest.version)), 'version uses the Chrome version format');
  expect(typeof manifest.description === 'string' && manifest.description.length > 0 && manifest.description.length <= 132, 'description is present and within 132 characters');
  expect(typeof manifest.short_name === 'string' && manifest.short_name.length <= 12, 'short_name is within 12 characters');

  const permissions = Array.isArray(manifest.permissions) ? [...manifest.permissions].sort() : [];
  expect(JSON.stringify(permissions) === JSON.stringify(['activeTab', 'contextMenus', 'scripting', 'storage']), 'permissions are exactly activeTab, contextMenus, scripting, storage');

  const forbiddenKeys = [
    'host_permissions', 'optional_permissions', 'optional_host_permissions', 'content_scripts',
    'web_accessible_resources', 'externally_connectable', 'update_url', 'key', 'chrome_url_overrides',
    'sandbox', 'declarative_net_request', 'oauth2', 'nativeMessaging'
  ];
  for (const key of forbiddenKeys) expect(!(key in manifest), `manifest does not use "${key}"`);
  expect(manifest.background && manifest.background.service_worker === 'background.js', 'service worker is background.js');
  expect(manifest.background && manifest.background.type !== 'module', 'service worker is a classic script (uses importScripts)');
  expect(manifest.action && manifest.action.default_popup === 'popup.html', 'action opens popup.html');
  expect(manifest.options_ui && manifest.options_ui.page === 'options.html', 'options page is options.html');
  expect(manifest.options_ui && manifest.options_ui.open_in_tab === true, 'options open in a full tab');
  expect(manifest.minimum_chrome_version && Number(manifest.minimum_chrome_version) >= 116, 'minimum Chrome version is 116 or newer');

  const csp = manifest.content_security_policy && manifest.content_security_policy.extension_pages;
  expect(Boolean(csp), 'extension_pages CSP is declared');
  if (csp) {
    expect(csp.includes("script-src 'self'"), "CSP allows scripts only from 'self'");
    expect(!/unsafe-eval|unsafe-inline|https?:/.test(csp), 'CSP has no unsafe sources or remote origins');
  }

  const command = manifest.commands && manifest.commands._execute_action;
  expect(Boolean(command), '_execute_action command is declared');
  if (command) {
    expect(command.suggested_key && command.suggested_key.default === 'Ctrl+Shift+Y', 'default shortcut is Ctrl+Shift+Y');
    expect(command.suggested_key && command.suggested_key.mac === 'Command+Shift+Y', 'Mac shortcut is Command+Shift+Y');
    expect(typeof command.description === 'string' && command.description.length > 0, 'command has a description');
  }

  const referenced = [];
  if (manifest.background && manifest.background.service_worker) referenced.push(manifest.background.service_worker);
  if (manifest.action && manifest.action.default_popup) referenced.push(manifest.action.default_popup);
  if (manifest.options_ui && manifest.options_ui.page) referenced.push(manifest.options_ui.page);
  for (const size of ['16', '32', '48', '128']) {
    if (manifest.icons && manifest.icons[size]) referenced.push(manifest.icons[size]);
    if (manifest.action && manifest.action.default_icon && manifest.action.default_icon[size]) referenced.push(manifest.action.default_icon[size]);
  }
  for (const file of referenced) {
    expect(exists(file), `referenced file exists: ${file}`);
  }

  const iconSizes = { 16: 16, 32: 32, 48: 48, 128: 128 };
  for (const [size, expected] of Object.entries(iconSizes)) {
    const rel = manifest.icons && manifest.icons[size];
    const png = rel ? readPng(rel) : null;
    expect(Boolean(png) && png.width === expected && png.height === expected, `icon${size}.png is ${expected}x${expected}`);
  }
}

console.log('\nJavaScript syntax and safety');

for (const file of RUNTIME_JS) {
  const result = spawnSync(process.execPath, ['--check', full(file)], { encoding: 'utf8' });
  expect(result.status === 0, `${file} parses with node --check${result.status !== 0 ? `: ${(result.stderr || '').split('\n')[0]}` : ''}`);
}

const allowedRemoteUrls = [
  'src="https://app.pocketsflow.com/embed.js"',
  'href="https://snapfield.pocketsflow.com/checkout?subscriptionId=6b3371b9e6fd155dae501390"',
  'https://app.pocketsflow.com/embed.js',
  'https://snapfield.pocketsflow.com/checkout?subscriptionId=6b3371b9e6fd155dae501390'
];

const forbiddenApis = [
  { pattern: /\bfetch\s*\(/, label: 'fetch()' },
  { pattern: /XMLHttpRequest/, label: 'XMLHttpRequest' },
  { pattern: /\bWebSocket\b/, label: 'WebSocket' },
  { pattern: /sendBeacon/, label: 'sendBeacon' },
  { pattern: /\beval\s*\(/, label: 'eval()' },
  { pattern: /new\s+Function\b/, label: 'new Function' }
];
for (const file of RUNTIME_JS) {
  const source = readText(file);
  for (const { pattern, label } of forbiddenApis) {
    expect(!pattern.test(source), `${file} does not use ${label}`);
  }
}

const allowedUrlPrefixes = [
  'http://www.w3.org/2000/svg',
  'https://app.pocketsflow.com/embed.js',
  'https://snapfield.pocketsflow.com/checkout?subscriptionId=6b3371b9e6fd155dae501390'
];
for (const file of RUNTIME_TEXT) {
  const source = readText(file);
  const urls = source.match(/https?:\/\/[^\s"'`)]+/g) || [];
  const remote = urls.filter((url) => !allowedUrlPrefixes.some((prefix) => url.startsWith(prefix)));
  expect(remote.length === 0, `${file} has no remote URLs${remote.length ? `: ${remote.join(', ')}` : ''}`);
}

expect(/importScripts\('lib\/common\.js'\)/.test(readText('background.js')), 'background.js imports lib/common.js locally');
expect(exists('lib/common.js'), 'shared library lib/common.js exists');

console.log('\nHTML references and inline code');

for (const htmlFile of ['popup.html', 'options.html']) {
  const html = readText(htmlFile);
  const inlineScripts = html.match(/<script(?![^>]*\bsrc=)[^>]*>/gi) || [];
  expect(inlineScripts.length === 0, `${htmlFile} has no inline <script> blocks`);
  const inlineHandlers = html.match(/\son[a-z]+\s*=\s*["']/gi) || [];
  expect(inlineHandlers.length === 0, `${htmlFile} has no inline event handler attributes`);
  const remoteTags = html.match(/\b(?:src|href)\s*=\s*["']https?:\/\//gi) || [];
  const hasRemote = remoteTags.some((tag) => !allowedRemoteUrls.includes(tag));
  if (htmlFile === 'popup.html') {
    ok(`${htmlFile} allows remote PocketsFlow scripts/styles`);
  } else {
    expect(!hasRemote, `${htmlFile} does not load remote scripts or styles (allowed: ${allowedRemoteUrls.join(', ')})`);
  }

  const refs = [];
  for (const match of html.matchAll(/<script[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)) refs.push(match[1]);
  for (const match of html.matchAll(/<link[^>]*\bhref=["']([^"']+)["'][^>]*>/gi)) refs.push(match[1]);
  for (const ref of refs) {
    if (allowedRemoteUrls.includes(ref)) continue;
    expect(!/^https?:|^\/\//i.test(ref), `${htmlFile} references only local assets: ${ref}`);
    expect(exists(ref), `${htmlFile} asset exists: ${ref}`);
  }
  expect(refs.some((ref) => ref === 'lib/common.js'), `${htmlFile} loads lib/common.js`);
}

console.log('\nStore assets');

const storeScreens = ['store-assets/screenshot-1.png', 'store-assets/screenshot-2.png', 'store-assets/screenshot-3.png', 'store-assets/screenshot-4.png'];
for (const file of storeScreens) {
  const png = exists(file) ? readPng(file) : null;
  expect(Boolean(png) && png.width === 1280 && png.height === 800 && png.bitDepth === 8 && png.colorType === 2, `${file} is 1280x800, 8-bit RGB (no alpha)`);
}
for (const [file, w, h] of [['store-assets/promo-small-440x280.png', 440, 280], ['store-assets/promo-marquee-1400x560.png', 1400, 560]]) {
  const png = exists(file) ? readPng(file) : null;
  expect(Boolean(png) && png.width === w && png.height === h && png.bitDepth === 8 && png.colorType === 2, `${file} is ${w}x${h}, 8-bit RGB (no alpha)`);
}
const storeIcon = exists('store-assets/icon-128.png') ? readPng('store-assets/icon-128.png') : null;
expect(Boolean(storeIcon) && storeIcon.width === 128 && storeIcon.height === 128, 'store-assets/icon-128.png is 128x128');
expect(exists('store-assets/icon-128.png') && exists('icons/icon128.png') && Buffer.compare(fs.readFileSync(full('store-assets/icon-128.png')), fs.readFileSync(full('icons/icon128.png'))) === 0, 'store icon matches the extension icon');

console.log('\nDocumentation');

for (const file of ['README.md', 'PRIVACY.md', 'docs/store-listing.md', 'docs/reviewer-notes.md']) {
  expect(exists(file), `${file} exists`);
}
if (exists('README.md')) {
  const readme = readText('README.md');
  expect(/Load unpacked/i.test(readme), 'README explains Load unpacked');
  expect(/chrome:\/\/extensions/i.test(readme), 'README links to chrome://extensions');
  expect(/store-assets\/screenshot-1\.png/.test(readme), 'README includes the screenshot section');
}

console.log('\n========================================');
if (failures === 0) {
  console.log('All static checks passed.');
  process.exit(0);
} else {
  console.error(`${failures} static check${failures === 1 ? '' : 's'} failed.`);
  process.exit(1);
}
