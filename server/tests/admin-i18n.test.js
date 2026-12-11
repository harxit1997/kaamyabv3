// Agency screens in Hindi and Marathi: every t('...') / tr('...') in the agency screens and the
// admin login must have both translations, with the same {placeholders} as the English.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import DICT, { FILES } from '../../web/src/screens/agency/i18n/index.js';
import { reqLang, withLang } from '../admin-lang.js';

const web = join(dirname(fileURLToPath(import.meta.url)), '../../web/src/screens');
const screens = [
  ...readdirSync(join(web, 'agency')).filter((f) => f.endsWith('.jsx') && f !== 'lang.jsx').map((f) => join(web, 'agency', f)),
  join(web, 'AdminLogin.jsx'),
  join(web, 'ShopLogin.jsx'),
];
const holes = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

// t('text'), t("text"), tr('text', ...): the first argument when it is a plain string literal.
function keysIn(src) {
  const out = [];
  for (const m of src.matchAll(/\b(?:t|tr)\(\s*(['"])((?:\\.|(?!\1).)*)\1/g)) out.push(m[2].replace(/\\(['"\\])/g, '$1'));
  return out;
}

test('every agency-screen text has Hindi and Marathi', () => {
  const missing = [];
  for (const file of screens) {
    for (const k of keysIn(readFileSync(file, 'utf8'))) {
      const e = DICT[k];
      if (!e?.hi || !e?.mr) missing.push(`${file.split(/[\\/]/).pop()}: ${k}`);
    }
  }
  assert.deepEqual([...new Set(missing)], []);
});

test('translations keep the same {placeholders} as the English', () => {
  const bad = [];
  for (const [en, e] of Object.entries(DICT)) {
    for (const l of ['hi', 'mr']) if (e[l] && holes(e[l]) !== holes(en)) bad.push(`${l}: ${en}`);
  }
  assert.deepEqual(bad, []);
});

test('no two translation files disagree on the same English text', () => {
  const seen = {};
  const clash = [];
  for (const [file, dict] of Object.entries(FILES)) {
    for (const [en, e] of Object.entries(dict)) {
      if (seen[en] && (seen[en].e.hi !== e.hi || seen[en].e.mr !== e.mr)) clash.push(`${en} (${seen[en].file} vs ${file})`);
      seen[en] = { file, e };
    }
  }
  assert.deepEqual(clash, []);
});

test('admin language: English outside a request, the header value inside', () => {
  assert.equal(reqLang(), 'en');
  assert.equal(withLang('mr', () => reqLang()), 'mr');
  assert.equal(withLang('xx', () => reqLang()), 'en');
});
