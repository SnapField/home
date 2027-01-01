#!/usr/bin/env node
/**
 * Build the Chrome Web Store upload package.
 *
 * Run with: npm run build
 *
 * Steps:
 *   1. Run scripts/check.mjs.
 *   2. Add only the runtime files to dist/snapfield-<version>.zip.
 *
 * The ZIP writer is implemented with Node's zlib and Buffer APIs so the
 * build has no external dependencies and works on Windows, macOS and Linux.
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
const DIST = path.join(ROOT, 'dist');
const ZIP_PATH = path.join(DIST, `snapfield-${manifest.version}.zip`);

// Only these files are shipped. Tests, docs, store images and build scripts
// stay outside the extension package.
const RUNTIME_FILES = [
  'manifest.json',
  'background.js',
  'content.js',
  'popup.html',
  'popup.css',
  'popup.js',
  'options.html',
  'options.css',
  'options.js',
  'lib/common.js',
  'lib/billing.js',
  'icons/icon16.png',
  'icons/icon32.png',
  'icons/icon48.png',
  'icons/icon128.png'
];

/* -------------------------------------------------------------------------
 * Step 1: static checks
 * ---------------------------------------------------------------------- */

console.log('Running static checks before packaging...\n');
const check = spawnSync(process.execPath, [path.join(ROOT, 'scripts/check.mjs')], { stdio: 'inherit' });
if (check.status !== 0) {
  console.error('\nChecks failed. The ZIP was not built.');
  process.exit(check.status || 1);
}

for (const file of RUNTIME_FILES) {
  if (!fs.existsSync(path.join(ROOT, file))) {
    console.error(`Missing runtime file: ${file}`);
    process.exit(1);
  }
}

/* -------------------------------------------------------------------------
 * Step 2: ZIP writer
 * ---------------------------------------------------------------------- */

// Standard CRC-32 lookup table (IEEE 802.3 polynomial, as used by ZIP).
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[n] = c >>> 0;
}
function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

// Fixed timestamp (1 January 2026 00:00) keeps repeated builds byte-identical.
const DOS_TIME = 0;
const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;

const localParts = [];
const centralParts = [];
let offset = 0;

for (const file of RUNTIME_FILES) {
  const data = fs.readFileSync(path.join(ROOT, file));
  const compressed = zlib.deflateRawSync(data, { level: 9 });
  const name = Buffer.from(file, 'utf8');
  const crc = crc32(data);
  const flags = 0x0800; // File names are UTF-8.

  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); // Local file header signature.
  local.writeUInt16LE(20, 4);         // Version needed to extract (2.0).
  local.writeUInt16LE(flags, 6);
  local.writeUInt16LE(8, 8);          // Compression method: deflate.
  local.writeUInt16LE(DOS_TIME, 10);
  local.writeUInt16LE(DOS_DATE, 12);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(compressed.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(name.length, 26);
  local.writeUInt16LE(0, 28);         // Extra field length.
  localParts.push(local, name, compressed);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0); // Central directory signature.
  central.writeUInt16LE(0x031e, 4);     // Version made by: Unix, 3.0.
  central.writeUInt16LE(20, 6);         // Version needed.
  central.writeUInt16LE(flags, 8);
  central.writeUInt16LE(8, 10);
  central.writeUInt16LE(DOS_TIME, 12);
  central.writeUInt16LE(DOS_DATE, 14);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(compressed.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(name.length, 28);
  central.writeUInt16LE(0, 30);         // Extra field length.
  central.writeUInt16LE(0, 32);         // File comment length.
  central.writeUInt16LE(0, 34);         // Disk number start.
  central.writeUInt16LE(0, 36);         // Internal file attributes.
  central.writeUInt32LE((0o100644 << 16) >>> 0, 38); // External attributes: regular file, 0644.
  central.writeUInt32LE(offset, 42);    // Relative offset of the local header.
  centralParts.push(central, name);

  offset += local.length + name.length + compressed.length;
}

const centralDirectory = Buffer.concat(centralParts);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);       // End of central directory signature.
end.writeUInt16LE(0, 4);                // Number of this disk.
end.writeUInt16LE(0, 6);                // Disk where the central directory starts.
end.writeUInt16LE(RUNTIME_FILES.length, 8);
end.writeUInt16LE(RUNTIME_FILES.length, 10);
end.writeUInt32LE(centralDirectory.length, 12);
end.writeUInt32LE(offset, 16);
end.writeUInt16LE(0, 20);               // ZIP comment length.

const zip = Buffer.concat([...localParts, centralDirectory, end]);
fs.mkdirSync(DIST, { recursive: true });
fs.writeFileSync(ZIP_PATH, zip);

const relativeZip = path.relative(ROOT, ZIP_PATH);
console.log(`\nBuilt ${relativeZip} (${(zip.length / 1024).toFixed(1)} KB, ${RUNTIME_FILES.length} files)`);
for (const file of RUNTIME_FILES) console.log(`  + ${file}`);
console.log('\nUpload this ZIP in the Chrome Web Store Developer Dashboard.');
