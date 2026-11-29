// Sarvam AI adapter (https://docs.sarvam.ai), used only when SARVAM_API_KEY is set.
//  - Speech-to-text:  POST /speech-to-text  (multipart; model saaras:v4, mode "transcribe")
//  - English gloss:   POST /speech-to-text  with mode "translate" (same audio)
//  - Text-to-speech:  POST /text-to-speech  (JSON; model bulbul:v3) -> base64 WAV in `audios`
//  - Text translate:  POST /translate       (JSON; model mayura:v1) -> `translated_text`
// The language is fixed per call (hi-IN / mr-IN / en-IN); we never ask the model to guess it.

const BASE = 'https://api.sarvam.ai';
const LANG_CODE = { hi: 'hi-IN', mr: 'mr-IN', en: 'en-IN' };

const key = () => process.env.SARVAM_API_KEY?.trim() || '';
export const configured = () => key().length > 0 && !/your-sarvam-api-key/.test(key());

function err(message, status = 502) {
  return Object.assign(new Error(message), { status });
}

async function call(path, init) {
  if (!configured()) throw err('Sarvam key not set', 503);
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { 'api-subscription-key': key(), ...(init.headers || {}) },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    let detail = '';
    try {
      const body = await res.json();
      detail = body?.error?.message || '';
    } catch { /* ignore */ }
    throw err(`Sarvam ${path} failed (${res.status})${detail ? `: ${detail}` : ''}`);
  }
  return res.json();
}

function sttForm(audio, mimeType, lang, mode) {
  const form = new FormData();
  const ext = mimeType.includes('wav') ? 'wav' : mimeType.includes('ogg') ? 'ogg' : mimeType.includes('mp4') ? 'm4a' : 'webm';
  form.append('file', new Blob([audio], { type: mimeType }), `answer.${ext}`);
  form.append('model', process.env.SARVAM_STT_MODEL || 'saaras:v4');
  form.append('mode', mode);
  if (mode === 'transcribe') form.append('language_code', LANG_CODE[lang] || 'hi-IN');
  return form;
}

/**
 * Transcribes one spoken answer and, for Hindi/Marathi, also returns an English gloss.
 * @returns {{ text: string, text_en: string|null, confidence: number }}
 */
export async function speechToText(audio, mimeType, lang) {
  const transcribe = call('/speech-to-text', { method: 'POST', body: sttForm(audio, mimeType, lang, 'transcribe') });
  const translate = lang === 'en' ? null : call('/speech-to-text', { method: 'POST', body: sttForm(audio, mimeType, lang, 'translate') }).catch(() => null);
  const [t, tr] = await Promise.all([transcribe, translate]);
  const text = (t?.transcript || '').trim();
  return {
    text,
    text_en: lang === 'en' ? text : (tr?.transcript || '').trim() || null,
    // Sarvam does not return a per-utterance confidence; an empty transcript means we heard nothing usable.
    confidence: text ? 0.9 : 0,
  };
}

/** Speaks a prompt. Returns a WAV buffer. */
export async function textToSpeech(text, lang) {
  const body = {
    text: String(text).slice(0, 2400),
    language_code: LANG_CODE[lang] || 'hi-IN',
    model: process.env.SARVAM_TTS_MODEL || 'bulbul:v3',
    speaker: process.env.SARVAM_TTS_SPEAKER || 'priya',
    pace: 0.95,
  };
  const json = await call('/text-to-speech', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const b64 = (json.audios || []).join('');
  if (!b64) throw err('Sarvam returned no audio');
  return Buffer.from(b64, 'base64');
}

/** Translates text between hi / mr / en (mayura:v1). */
export async function translateText(text, from, to) {
  if (!text || from === to) return text;
  const json = await call('/translate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ input: String(text).slice(0, 1000), source_language_code: LANG_CODE[from], target_language_code: LANG_CODE[to], model: 'mayura:v1', mode: 'modern-colloquial' }),
  });
  return json.translated_text || null;
}

/** Translates a typed (or browser-recognised) answer to English for the recruiter's transcript. */
export function translateToEnglish(text, lang) {
  return translateText(text, lang, 'en');
}
