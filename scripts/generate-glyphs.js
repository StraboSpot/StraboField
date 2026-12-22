#!/usr/bin/env node
// Regenerates src/assets/glyphs/openSansRegularGlyphs.js (issues #919, #1043).
//
//   node scripts/generate-glyphs.js
//
// Downloads the glyph ranges in BUNDLED_RANGES from Mapbox's fonts API (token from env.json's
// mapbox_access_token, or MAPBOX_TOKEN), and writes a header-only PBF for every other range.
// A header-only PBF is what Mapbox itself serves for a range the font has no glyphs in, so
// Mapbox loads it normally and simply draws nothing for those characters. Without a file for a
// range, Mapbox fails the request from file:// and drops whole tiles of Spot labels and symbols.

const {Buffer} = require('buffer');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const FONTSTACK = 'Open Sans Regular';
// 0-255 ASCII + Latin-1, 256-511 Latin Extended, 768-1023 Greek (σ, α, β in Spot names), 8192-8447
// General Punctuation (curly quotes, en/em dashes and the ellipsis that iOS Smart Punctuation
// inserts; also sub/superscripts like the ₁ in σ₁), 8704-8959 Math Operators (≈ ≤ ≥ ∞ −).
const BUNDLED_RANGES = ['0-255', '256-511', '768-1023', '8192-8447', '8704-8959'];
const OUT_FILE = path.join(__dirname, '..', 'src', 'assets', 'glyphs', 'openSansRegularGlyphs.js');

const getToken = () => {
  if (process.env.MAPBOX_TOKEN) return process.env.MAPBOX_TOKEN;
  const env = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'env.json'), 'utf8'));
  if (!env.mapbox_access_token) throw new Error('No mapbox_access_token in env.json');
  return env.mapbox_access_token;
};

const downloadRange = async (range, token) => {
  const url = `https://api.mapbox.com/fonts/v1/mapbox/${encodeURIComponent(FONTSTACK)}/${range}.pbf`
    + `?access_token=${token}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to download ${range}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  return buf[0] === 0x1f && buf[1] === 0x8b ? zlib.gunzipSync(buf) : buf;   // gunzip if gzipped
};

// glyphs { fontstack (1) { name (1), range (2) } }, no glyph entries. Lengths stay < 128 here.
const emptyRange = (range) => {
  const field = (num, bytes) => Buffer.concat([Buffer.from([num * 8 + 2, bytes.length]), bytes]);
  return field(1, Buffer.concat([field(1, Buffer.from(FONTSTACK)), field(2, Buffer.from(range))]));
};

const main = async () => {
  const token = getToken();
  const entries = [];
  for (let start = 0; start < 65536; start += 256) {
    const range = `${start}-${start + 255}`;
    const pbf = BUNDLED_RANGES.includes(range) ? await downloadRange(range, token) : emptyRange(range);
    entries.push(`  '${range}': '${pbf.toString('base64')}',`);
  }
  const header = `// AUTO-GENERATED asset data. Do not hand-edit; run \`node scripts/generate-glyphs.js\`.
// Decompressed Mapbox glyph PBFs for the "Open Sans Regular" fontstack, one per 256-codepoint
// range Mapbox can request. ${BUNDLED_RANGES.join(', ')} hold real glyphs
// (Latin, Latin-1, Latin Extended, Greek, General Punctuation, Math Operators); every other range
// is header-only, so a character from it just isn't drawn instead of the failed request dropping
// map tiles (issues #919, #1043). Written to the filesystem at startup by installGlyphs so map
// text labels render offline.
// Source font: Open Sans (Apache License 2.0).
`;
  fs.writeFileSync(OUT_FILE, `${header}\nexport const OPEN_SANS_REGULAR_GLYPHS = {\n${entries.join('\n')}\n};\n`);
  console.log(`Wrote ${entries.length} ranges to ${path.relative(process.cwd(), OUT_FILE)}`);
};

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
