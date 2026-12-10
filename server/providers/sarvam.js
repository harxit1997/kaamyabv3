// Sarvam AI adapter (https://docs.sarvam.ai), used only when SARVAM_API_KEY is set.
//  - Speech-to-text:  POST /speech-to-text  (multipart; model saaras:v4, mode "transcribe")
//  - English gloss:   POST /speech-to-text  with mode "translate" (same audio)
//  - Text-to-speech:  POST /text-to-speech  (JSON; model bulbul:v3) -> base64 WAV in `audios`
//  - Text translate:  POST /translate       (JSON; model mayura:v1) -> `translated_text`
//  - Realtime STT:   wss /speech-to-text-realtime/ws (saaras:v4, VAD end-of-speech, partial transcripts)
//  - Streaming TTS:  wss /text-to-speech/ws (bulbul, MP3 chunks as they are generated)
// The language is fixed per call (hi-IN / mr-IN / en-IN); we never ask the model to guess it.

import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import WebSocket from 'ws';
import { markCreditsExhausted } from '../limits.js';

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
    if (res.status === 402) markCreditsExhausted();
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

// Spoken lines are cached on disk (DATA_DIR/tts-cache), so a line that was already spoken once
// (greetings, questions, job read-outs) costs no credit the next time. Delete the folder to clear it.
const CACHE_DIR = join(resolve(process.env.DATA_DIR || './data'), 'tts-cache');
const CACHE_MAX_FILES = 2000;

function cachePath(body) {
  const id = createHash('sha256').update(JSON.stringify([body.model, body.speaker, body.language_code, body.pace, body.text])).digest('hex').slice(0, 32);
  return join(CACHE_DIR, `${id}.wav`);
}

async function readCache(file) {
  try {
    return await readFile(file);
  } catch {
    return null;
  }
}

async function writeCache(file, buf) {
  try {
    await mkdir(CACHE_DIR, { recursive: true });
    if ((await readdir(CACHE_DIR)).length >= CACHE_MAX_FILES) return;
    await writeFile(file, buf);
  } catch { /* a cache miss next time is fine */ }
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
  const file = cachePath(body);
  const cached = await readCache(file);
  if (cached?.length) return cached;
  const json = await call('/text-to-speech', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const b64 = (json.audios || []).join('');
  if (!b64) throw err('Sarvam returned no audio');
  const buf = Buffer.from(b64, 'base64');
  await writeCache(file, buf);
  return buf;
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

/** Romanised words to Devanagari ("suraksha" -> "सुरक्षा") for typing Hindi or Marathi on an English keyboard. */
export async function transliterate(text, to) {
  if (!text || !['hi', 'mr'].includes(to)) return text;
  const json = await call('/transliterate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ input: String(text).slice(0, 200), source_language_code: 'en-IN', target_language_code: LANG_CODE[to], numerals_format: 'international' }),
  });
  return json.transliterated_text || null;
}

/** Translates a typed (or browser-recognised) answer to English for the recruiter's transcript. */
export function translateToEnglish(text, lang) {
  return translateText(text, lang, 'en');
}

// ------------------------------------------------------------------ streaming (WebSocket) APIs

const WS_BASE = 'wss://api.sarvam.ai';

/**
 * streamSpeech with the same disk cache as textToSpeech: a line already spoken once is sent from
 * data/tts-cache straight away (no credit, no wait). Only complete clips are saved; a clip cut short
 * by an interruption is not.
 */
export async function streamSpeechCached(text, lang, onChunk, signal) {
  const body = {
    text: String(text).slice(0, 2400),
    language_code: LANG_CODE[lang] || 'hi-IN',
    model: process.env.SARVAM_TTS_MODEL || 'bulbul:v3',
    speaker: process.env.SARVAM_TTS_SPEAKER || 'priya',
    pace: 0.95,
  };
  const file = cachePath(body).replace(/\.wav$/, '.mp3');
  const cached = await readCache(file);
  if (cached?.length) {
    onChunk(cached);
    return;
  }
  const parts = [];
  await streamSpeech(text, lang, (chunk) => { parts.push(chunk); onChunk(chunk); }, signal);
  if (!signal?.aborted && parts.length) await writeCache(file, Buffer.concat(parts));
}

/**
 * Streams speech for one prompt (Bulbul over WebSocket). Calls onChunk(Buffer) with MP3 audio as it
 * is generated, so playback can start after ~0.3 s instead of waiting for the whole clip.
 * Resolves when the clip is complete; rejects on error. Abort with `signal` (e.g. the worker interrupts).
 */
export function streamSpeech(text, lang, onChunk, signal) {
  return new Promise((resolve, reject) => {
    if (!configured()) return reject(err('Sarvam key not set', 503));
    const model = process.env.SARVAM_TTS_MODEL || 'bulbul:v3';
    const ws = new WebSocket(`${WS_BASE}/text-to-speech/ws?model=${encodeURIComponent(model)}&send_completion_event=true`, { headers: { 'Api-Subscription-Key': key() } });
    let settled = false;
    const done = (e) => {
      if (settled) return;
      settled = true;
      clearTimeout(guard);
      try { ws.close(); } catch { /* closed */ }
      e ? reject(e) : resolve();
    };
    const guard = setTimeout(() => done(err('Sarvam TTS stream timed out')), 30000);
    signal?.addEventListener('abort', () => done());
    ws.on('open', () => {
      ws.send(JSON.stringify({ type: 'config', data: { language_code: LANG_CODE[lang] || 'hi-IN', speaker: process.env.SARVAM_TTS_SPEAKER || 'priya', output_audio_codec: 'mp3', pace: 0.95 } }));
      ws.send(JSON.stringify({ type: 'text', data: { text: String(text).slice(0, 2400) } }));
      ws.send(JSON.stringify({ type: 'flush' }));
    });
    ws.on('message', (raw) => {
      let m;
      try { m = JSON.parse(raw.toString()); } catch { return; }
      if (m.type === 'audio' && m.data?.audio) onChunk(Buffer.from(m.data.audio, 'base64'));
      else if (m.type === 'event' && m.data?.event_type === 'final') done();
      else if (m.type === 'error') done(err(`Sarvam TTS stream: ${m.data?.message || 'error'}`));
    });
    ws.on('unexpected-response', (_req, res) => {
      if (res.statusCode === 402) markCreditsExhausted();
      done(err(`Sarvam TTS stream refused (${res.statusCode})`));
    });
    ws.on('error', (e) => done(err(`Sarvam TTS stream: ${e.message}`)));
    ws.on('close', () => done());
  });
}

/**
 * Opens a realtime speech-to-text session (Saaras v4 over WebSocket) for one call.
 * Send 16 kHz mono 16-bit PCM with session.send(buffer); events arrive through onEvent:
 *   { type: 'ready' } | { type: 'speech_start' } | { type: 'partial', text } | { type: 'speech_end' }
 *   | { type: 'final', text } | { type: 'error', message, fatal } | { type: 'closed' }
 * Sarvam's voice activity detection decides when the worker has finished speaking.
 */
export function openRealtimeStt(lang, onEvent) {
  const params = new URLSearchParams({
    language_code: LANG_CODE[lang] || 'hi-IN',
    model: process.env.SARVAM_STT_MODEL || 'saaras:v4',
    mode: 'transcribe',
    sample_rate: '16000',
    encoding: 'linear16',
    endpointing: 'vad',
    silence_duration_ms: process.env.SARVAM_VAD_SILENCE_MS || '700',
  });
  const ws = new WebSocket(`${WS_BASE}/speech-to-text-realtime/ws?${params}`, { headers: { 'Api-Subscription-Key': key() } });
  let ready = false;
  const queue = [];
  const sendAudio = (buf) => ws.send(JSON.stringify({ event: 'audio_input', audio: buf.toString('base64') }));
  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw.toString()); } catch { return; }
    switch (m.event) {
      case 'session.begin':
        ready = true;
        for (const b of queue.splice(0)) sendAudio(b);
        onEvent({ type: 'ready' });
        break;
      case 'vad.speech_start': onEvent({ type: 'speech_start' }); break;
      case 'vad.speech_end': onEvent({ type: 'speech_end' }); break;
      case 'transcript.partial': onEvent({ type: 'partial', text: m.text || '' }); break;
      case 'transcript.final': onEvent({ type: 'final', text: (m.text || '').trim() }); break;
      case 'error': onEvent({ type: 'error', message: m.message || m.code || 'error', fatal: !!m.is_fatal }); break;
      default: break;
    }
  });
  ws.on('unexpected-response', (_req, res) => {
    if (res.statusCode === 402) markCreditsExhausted();
    onEvent({ type: 'error', message: `Sarvam STT stream refused (${res.statusCode})`, fatal: true });
  });
  ws.on('error', (e) => onEvent({ type: 'error', message: e.message, fatal: true }));
  ws.on('close', () => onEvent({ type: 'closed' }));
  return {
    send(buf) {
      if (ws.readyState > WebSocket.OPEN) return;
      if (!ready) { if (queue.length < 50) queue.push(buf); return; }
      sendAudio(buf);
    },
    close() {
      try {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ event: 'end' }));
        ws.close();
      } catch { /* closed */ }
    },
  };
}
