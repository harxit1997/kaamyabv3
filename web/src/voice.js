// Voice layer for the call screen. Two modes, chosen by the server's /api/status:
//  - Demo mode (no keys): the browser's Web Speech API. SpeechRecognition listens in the call's
//    fixed language (hi-IN / mr-IN / en-IN); speechSynthesis speaks. Marathi voices are often
//    missing in browsers, so Marathi prompts fall back to a Hindi voice (same Devanagari script).
//  - Live voice (SARVAM_API_KEY set on the server): MediaRecorder records each answer and the
//    server sends it to Sarvam speech-to-text; replies are spoken with Sarvam text-to-speech.
// In both modes 6 seconds of silence is reported as { silence: true }.

import { SPEECH_LANG } from './i18n.js';
import { callHeaders } from './callAuth.js';

const SILENCE_MS = 6000;
const Recognition = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;

export const recognitionSupported = !!Recognition;
export const recordingSupported = typeof window !== 'undefined' && !!window.MediaRecorder && !!navigator.mediaDevices?.getUserMedia;

// ------------------------------------------------------------------ speaking

let voicesReady = null;
function loadVoices() {
  if (!('speechSynthesis' in window)) return Promise.resolve([]);
  if (voicesReady) return voicesReady;
  voicesReady = new Promise((resolve) => {
    const have = speechSynthesis.getVoices();
    if (have.length) return resolve(have);
    const done = () => resolve(speechSynthesis.getVoices());
    speechSynthesis.addEventListener('voiceschanged', done, { once: true });
    setTimeout(done, 1500);
  });
  return voicesReady;
}

/** Best browser voice for a language, with the Hindi fallback for Marathi. */
export async function pickVoice(lang) {
  const voices = await loadVoices();
  const want = SPEECH_LANG[lang];
  const byLang = (code) => voices.filter((v) => v.lang?.replace('_', '-').toLowerCase() === code.toLowerCase());
  const prefer = (list) => list.find((v) => /google/i.test(v.name)) || list[0];
  let v = prefer(byLang(want));
  if (!v && lang === 'mr') v = prefer(byLang('hi-IN'));
  if (!v && lang === 'en') v = prefer(voices.filter((x) => /^en[-_]/i.test(x.lang)));
  return v || null;
}

/** Splits long prompts: Chrome stops speaking utterances longer than ~15 seconds. */
function chunks(text) {
  return text.match(/[^।.?!]+[।.?!]?/g)?.map((s) => s.trim()).filter(Boolean) || [text];
}

function speakBrowser(text, lang, signal) {
  return new Promise(async (resolve) => {
    if (!('speechSynthesis' in window)) return resolve({ spoken: false });
    const voice = await pickVoice(lang);
    if (!voice && lang !== 'en') return resolve({ spoken: false });
    speechSynthesis.cancel();
    const parts = chunks(text);
    let i = 0;
    let finished = false;
    const end = (spoken) => {
      if (finished) return;
      finished = true;
      clearTimeout(guard);
      resolve({ spoken });
    };
    // Safety net: some browsers never fire `end`.
    const guard = setTimeout(() => end(true), 2500 + text.length * 95);
    signal?.addEventListener('abort', () => { speechSynthesis.cancel(); end(true); });
    const next = () => {
      if (finished) return;
      if (i >= parts.length) return end(true);
      const u = new SpeechSynthesisUtterance(parts[i++]);
      if (voice) u.voice = voice;
      u.lang = voice?.lang || SPEECH_LANG[lang];
      u.rate = lang === 'en' ? 1 : 0.95;
      u.onend = next;
      u.onerror = next;
      speechSynthesis.speak(u);
    };
    next();
  });
}

async function speakLive(text, lang, signal) {
  const res = await fetch('/api/tts', { method: 'POST', headers: { 'Content-Type': 'application/json', ...callHeaders() }, body: JSON.stringify({ text, lang }), signal });
  if (!res.ok) throw new Error('tts failed');
  const url = URL.createObjectURL(await res.blob());
  const audio = new Audio(url);
  await new Promise((resolve) => {
    audio.onended = resolve;
    audio.onerror = resolve;
    signal?.addEventListener('abort', () => { audio.pause(); resolve(); });
    audio.play().catch(resolve);
  });
  URL.revokeObjectURL(url);
  return { spoken: true };
}

// ------------------------------------------------------------------ listening

function listenBrowser(lang, { onInterim, signal }) {
  return new Promise((resolve) => {
    if (!Recognition) return resolve({ error: 'unsupported' });
    const rec = new Recognition();
    rec.lang = SPEECH_LANG[lang];
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    let finalText = '';
    let confidence = 0;
    let heardSpeech = false;
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(silenceTimer);
      try { rec.abort(); } catch { /* already stopped */ }
      resolve(result);
    };
    const silenceTimer = setTimeout(() => { if (!heardSpeech) finish({ silence: true }); }, SILENCE_MS);
    signal?.addEventListener('abort', () => finish({ cancelled: true }));
    rec.onspeechstart = () => { heardSpeech = true; };
    rec.onresult = (e) => {
      heardSpeech = true;
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) {
          finalText += r[0].transcript;
          confidence = r[0].confidence || 0.8;
        } else interim += r[0].transcript;
      }
      onInterim?.((finalText + ' ' + interim).trim());
    };
    rec.onerror = (e) => {
      if (e.error === 'no-speech') return finish({ silence: true });
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') return finish({ error: 'mic' });
      if (e.error === 'aborted') return;
      finish({ error: e.error || 'network' });
    };
    rec.onend = () => {
      if (finalText.trim()) finish({ text: finalText.trim(), confidence });
      else finish(heardSpeech ? { text: '', confidence: 0 } : { silence: true });
    };
    try {
      rec.start();
    } catch {
      finish({ error: 'busy' });
    }
  });
}

let micStream = null;
async function getMic() {
  if (micStream && micStream.active) return micStream;
  micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  return micStream;
}

/** Records one answer with a simple energy-based voice activity detector, then transcribes it on the server. */
async function listenLive(lang, { onLevel, signal }) {
  let stream;
  try {
    stream = await getMic();
  } catch {
    return { error: 'mic' };
  }
  const ctx = new AudioContext();
  const src = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  src.connect(analyser);
  const data = new Uint8Array(analyser.fftSize);
  const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'].find((m) => MediaRecorder.isTypeSupported(m)) || '';
  const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  const parts = [];
  recorder.ondataavailable = (e) => e.data.size && parts.push(e.data);

  const outcome = await new Promise((resolve) => {
    const started = performance.now();
    let speechAt = null;
    let quietSince = null;
    let raf;
    const stop = (why) => {
      cancelAnimationFrame(raf);
      if (recorder.state !== 'inactive') recorder.stop();
      recorder.onstop = () => resolve(why);
      if (recorder.state === 'inactive') resolve(why);
    };
    signal?.addEventListener('abort', () => stop('cancelled'));
    const tick = () => {
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (const v of data) sum += ((v - 128) / 128) ** 2;
      const rms = Math.sqrt(sum / data.length);
      onLevel?.(Math.min(1, rms * 6));
      const now = performance.now();
      if (rms > 0.035) {
        speechAt = speechAt || now;
        quietSince = null;
      } else if (speechAt) quietSince = quietSince || now;
      if (!speechAt && now - started > SILENCE_MS) return stop('silence');
      if (speechAt && quietSince && now - quietSince > 1300) return stop('done');
      if (now - started > 15000) return stop('done');
      raf = requestAnimationFrame(tick);
    };
    recorder.start();
    tick();
  });
  ctx.close();
  onLevel?.(0);
  if (outcome === 'cancelled') return { cancelled: true };
  if (outcome === 'silence') return { silence: true };
  const blob = new Blob(parts, { type: recorder.mimeType || 'audio/webm' });
  try {
    const res = await fetch(`/api/stt?lang=${lang}`, { method: 'POST', headers: { 'Content-Type': blob.type, ...callHeaders() }, body: blob, signal });
    if (!res.ok) throw new Error('stt failed');
    const json = await res.json();
    return json.text ? json : { text: '', confidence: 0 };
  } catch (e) {
    if (signal?.aborted) return { cancelled: true };
    return { error: 'network' };
  }
}

// ------------------------------------------------------------------ public

/**
 * Creates a voice controller for one call.
 * @param {{ lang: 'hi'|'mr'|'en', live: boolean }} opts
 */
export function createVoice({ lang, live }) {
  let controller = null;
  const fresh = () => {
    controller?.abort();
    controller = new AbortController();
    return controller.signal;
  };
  return {
    live,
    canListen: live ? recordingSupported : recognitionSupported,
    async speak(text) {
      const signal = fresh();
      if (live) {
        try {
          return await speakLive(text, lang, signal);
        } catch {
          if (signal.aborted) return { spoken: true };
          /* fall back to the browser voice */
        }
      }
      return speakBrowser(text, lang, signal);
    },
    listen({ onInterim, onLevel } = {}) {
      const signal = fresh();
      return live ? listenLive(lang, { onLevel, signal }) : listenBrowser(lang, { onInterim, signal });
    },
    cancel() {
      controller?.abort();
      controller = null;
      if ('speechSynthesis' in window) speechSynthesis.cancel();
    },
  };
}
