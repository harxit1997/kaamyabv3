// Pre-generates Kaamyab's voice for fixed lines (data/tts-cache), so they play instantly and cost no
// credit during calls. At start-up only the short "one second" filler is warmed; `npm run tts:warm`
// warms every template line that has no {placeholder}, in Hindi, Marathi and English.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const PROMPTS = JSON.parse(readFileSync(join(here, 'prompts.json'), 'utf8'));
const LANGS = ['hi', 'mr', 'en'];

/** Template lines with no placeholders: [{ key, lang, text }]. */
export function staticLines(keys = null) {
  const out = [];
  for (const [key, val] of Object.entries(PROMPTS)) {
    if (key.startsWith('_') || (keys && !keys.includes(key)) || typeof val !== 'object') continue;
    for (const lang of LANGS) {
      const text = val[lang];
      if (typeof text === 'string' && text && !text.includes('{')) out.push({ key, lang, text });
    }
  }
  return out;
}

/**
 * @param providers server/providers/index.js
 * @param {{ all?: boolean, onLine?: (line, ok) => void }} opts
 */
export async function warmTts(providers, { all = false, onLine = null } = {}) {
  if (!providers.sarvamConfigured()) return 0;
  const realtime = process.env.SARVAM_REALTIME !== 'off';
  let n = 0;
  for (const line of staticLines(all ? null : ['filler'])) {
    try {
      // The realtime call plays streamed MP3; record mode plays WAV. Both are cached on disk.
      if (realtime) await providers.streamSpeech(line.text, line.lang, () => {});
      else await providers.textToSpeech(line.text, line.lang);
      n++;
      onLine?.(line, true);
    } catch {
      onLine?.(line, false);
    }
  }
  return n;
}
