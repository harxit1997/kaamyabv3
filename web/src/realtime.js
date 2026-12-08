// Realtime voice agent for the in-app call (Live mode with a Sarvam key).
//
//  - Ears: the mic streams continuously (16 kHz PCM, 100 ms frames) over a WebSocket to our server,
//    which relays it to Sarvam Saaras realtime STT. Sarvam's voice activity detection says when the
//    worker started and stopped talking; partial transcripts show live on screen.
//  - Voice: Bulbul streaming TTS. The MP3 starts playing while it is still being generated.
//  - Interruptions: if the worker starts talking while Kaamyab is speaking, Kaamyab stops and listens.
//    The agent's own voice leaking into the mic is ignored (browser echo cancellation, plus a check
//    that the "interruption" is not just the prompt being heard back).
//
// Same interface as createVoice() in voice.js, so the call screen drives both the same way.

import { createVoice } from './voice.js';
import { callQuery } from './callAuth.js';

const SILENCE_MS = 7000; // no speech at all after a question -> report silence
const MAX_ANSWER_MS = 25000;

// Captures the mic, downsamples to 16 kHz and posts 100 ms Int16 frames plus a level meter.
const WORKLET = `
class PcmCapture extends AudioWorkletProcessor {
  constructor() { super(); this.ratio = sampleRate / 16000; this.acc = []; this.pos = 0; this.buf = new Int16Array(1600); this.n = 0; this.sum = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) this.acc.push(ch[i]);
    while (this.pos + this.ratio <= this.acc.length) {
      const a = Math.floor(this.pos), f = this.pos - a;
      const s = (this.acc[a] || 0) * (1 - f) + (this.acc[a + 1] || 0) * f;
      const v = Math.max(-1, Math.min(1, s));
      this.sum += v * v;
      this.buf[this.n++] = v < 0 ? v * 0x8000 : v * 0x7fff;
      this.pos += this.ratio;
      if (this.n === this.buf.length) {
        this.port.postMessage({ pcm: this.buf.buffer, level: Math.sqrt(this.sum / this.n) }, [this.buf.buffer]);
        this.buf = new Int16Array(1600); this.n = 0; this.sum = 0;
      }
    }
    const used = Math.floor(this.pos);
    if (used > 0) { this.acc = this.acc.slice(used); this.pos -= used; }
    return true;
  }
}
registerProcessor('pcm-capture', PcmCapture);
`;

const words = (s) => (s || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);

// Short replies that are always the worker, even if the prompt happens to contain the same word.
const REPLY_WORDS = new Set(['हो', 'हाँ', 'हां', 'हा', 'नाही', 'नहीं', 'नही', 'ना', 'जी', 'ठीक', 'चालेल', 'चलेगा', 'थांबा', 'रुको', 'रुकिए', 'yes', 'no', 'haan', 'ha', 'nahi', 'ok', 'okay', 'stop', 'wait', 'hello', 'हॅलो', 'हेलो']);

/**
 * True when what the mic heard is just the prompt Kaamyab is saying, leaking back (echo).
 * Echo repeats the prompt word for word, so longer phrases count as echo only when their word
 * pairs appear in the prompt in order; a short reply counts as echo only if it has no reply word.
 */
function isEcho(heard, spoken) {
  const h = words(heard);
  if (!h.length) return true;
  const sw = words(spoken);
  if (h.length < 3) return !h.some((w) => REPLY_WORDS.has(w)) && h.every((w) => sw.includes(w));
  const pairs = new Set(sw.slice(1).map((w, i) => `${sw[i]} ${w}`));
  const hp = h.slice(1).map((w, i) => `${h[i]} ${w}`);
  return hp.filter((p) => pairs.has(p)).length / hp.length >= 0.7;
}

/**
 * @param {{ sessionId: string, lang: 'hi'|'mr'|'en', onBargeIn?: () => void, onState?: (s: string) => void }} opts
 */
export function createRealtimeVoice({ sessionId, lang, onBargeIn, onState }) {
  const fallback = createVoice({ lang, live: true }); // record + REST, used if the socket fails
  let ws = null;
  let ctx = null;
  let stream = null;
  let node = null;
  let connecting = null;
  let disposed = false;
  let failed = false;

  let audio = null; // the <audio> element currently speaking
  let speaking = null; // { text, resolve }
  let listening = null; // { resolve, onInterim, onLevel, timer, maxTimer }
  let userSpeaking = false;
  let captureNext = false; // the worker interrupted; their utterance is the next answer
  let pendingFinal = null; // a final transcript that arrived between an interruption and listen()
  let levelCb = null;

  const setState = (s) => onState?.(s);

  function finishListen(result) {
    if (!listening) return;
    const l = listening;
    listening = null;
    clearTimeout(l.timer);
    clearTimeout(l.maxTimer);
    l.onLevel?.(0);
    l.resolve(result);
  }

  function stopAudio() {
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      audio = null;
    }
  }

  function finishSpeak(result) {
    stopAudio();
    if (!speaking) return;
    const s = speaking;
    speaking = null;
    s.resolve(result);
  }

  function onMessage(ev) {
    let m;
    try { m = JSON.parse(ev.data); } catch { return; }
    switch (m.type) {
      case 'speech_start':
        userSpeaking = true;
        if (listening) clearTimeout(listening.timer);
        break;
      case 'speech_end':
        userSpeaking = false;
        break;
      case 'partial': {
        if (speaking && !captureNext) {
          // Worker talks over Kaamyab: stop speaking and listen, unless it's our own voice echoing back.
          if (m.text.trim().length >= 2 && !isEcho(m.text, speaking.text)) {
            captureNext = true;
            onBargeIn?.();
            finishSpeak({ spoken: true, bargedIn: true });
          }
          return;
        }
        if (listening || captureNext) listening?.onInterim?.(m.text);
        break;
      }
      case 'final': {
        userSpeaking = false;
        if (speaking && !captureNext) return; // echo or noise while speaking
        if (!listening && !captureNext) return; // e.g. while the server is thinking
        const result = m.text ? { text: m.text, confidence: 0.9 } : { text: '', confidence: 0 };
        if (speaking && captureNext) finishSpeak({ spoken: true, bargedIn: true });
        captureNext = false;
        if (listening) finishListen(result);
        else pendingFinal = result;
        break;
      }
      case 'error':
        if (m.fatal) failed = true;
        break;
      default:
        break;
    }
  }

  async function connect() {
    if (disposed) throw new Error('disposed');
    if (ws && ws.readyState === WebSocket.OPEN) return;
    if (connecting) return connecting;
    connecting = (async () => {
      if (!stream) stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
      if (!ctx) {
        ctx = new AudioContext();
        const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
        await ctx.audioWorklet.addModule(url);
        URL.revokeObjectURL(url);
        node = new AudioWorkletNode(ctx, 'pcm-capture');
        ctx.createMediaStreamSource(stream).connect(node);
        node.port.onmessage = (e) => {
          levelCb?.(Math.min(1, e.data.level * 6));
          if (ws && ws.readyState === WebSocket.OPEN) ws.send(e.data.pcm);
        };
      }
      if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
      await new Promise((resolve, reject) => {
        const proto = location.protocol === 'https:' ? 'wss' : 'ws';
        const sock = new WebSocket(`${proto}://${location.host}/api/sessions/${encodeURIComponent(sessionId)}/live${callQuery() ? `?${callQuery()}` : ''}`);
        const t = setTimeout(() => { sock.close(); reject(new Error('timeout')); }, 8000);
        sock.onmessage = (ev) => {
          let m;
          try { m = JSON.parse(ev.data); } catch { return; }
          if (m.type === 'ready') { clearTimeout(t); ws = sock; resolve(); }
          if (m.type === 'error' && m.fatal) { clearTimeout(t); reject(new Error(m.message)); }
          onMessage(ev);
        };
        sock.onclose = () => {
          clearTimeout(t);
          reject(new Error('closed'));
          if (ws === sock) {
            ws = null;
            // Sarvam ended the stream (idle limit etc.): reconnect quietly for the next answer.
            if (!disposed) setTimeout(() => connect().catch(() => { failed = true; }), 300);
          }
        };
      });
      setState('connected');
    })();
    try {
      await connecting;
    } finally {
      connecting = null;
    }
  }

  return {
    live: true,
    realtime: true,
    canListen: !!navigator.mediaDevices?.getUserMedia && typeof AudioWorkletNode !== 'undefined',
    /** Opens the mic and the socket early, so the worker can interrupt the very first prompt. */
    async start() {
      try {
        await connect();
        return true;
      } catch {
        failed = true;
        return false;
      }
    },
    speak(text) {
      if (failed || !ws) return fallback.speak(text);
      finishSpeak({ spoken: true });
      captureNext = false;
      pendingFinal = null;
      setState('speaking');
      return new Promise((resolve) => {
        speaking = { text, resolve };
        const a = new Audio(`/api/tts/stream?lang=${lang}&text=${encodeURIComponent(text)}${callQuery() ? `&${callQuery()}` : ''}`);
        audio = a;
        a.onended = () => { if (audio === a) finishSpeak({ spoken: true }); };
        a.onerror = async () => {
          if (audio !== a) return;
          audio = null;
          // Streaming voice failed: say it with the non-streaming voice instead.
          const r = await fallback.speak(text);
          if (speaking?.resolve === resolve) finishSpeak(r);
        };
        a.play().catch(() => a.onerror?.());
      });
    },
    listen({ onInterim, onLevel } = {}) {
      if (failed || !ws) return fallback.listen({ onInterim, onLevel });
      setState('listening');
      levelCb = onLevel || null;
      return new Promise((resolve) => {
        if (pendingFinal) {
          const r = pendingFinal;
          pendingFinal = null;
          return resolve(r);
        }
        listening = { resolve, onInterim, onLevel };
        listening.timer = setTimeout(() => {
          if (!userSpeaking && !captureNext) finishListen({ silence: true });
        }, SILENCE_MS);
        listening.maxTimer = setTimeout(() => finishListen({ text: '', confidence: 0 }), MAX_ANSWER_MS);
      });
    },
    /** Stops speaking/listening for this turn. The socket and mic stay open for the next turn. */
    cancel() {
      finishSpeak({ spoken: true });
      finishListen({ cancelled: true });
      captureNext = false;
      pendingFinal = null;
      levelCb = null;
      fallback.cancel();
    },
    /** Ends the call: closes the socket and releases the mic. */
    dispose() {
      disposed = true;
      this.cancel();
      try { ws?.close(); } catch { /* closed */ }
      ws = null;
      node?.disconnect();
      stream?.getTracks().forEach((t) => t.stop());
      ctx?.close().catch(() => {});
    },
  };
}
