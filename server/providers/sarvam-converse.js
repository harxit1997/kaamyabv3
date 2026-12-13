// One Sarvam chat call per candidate turn (CONVERSATION_MODE=llm): POST /v1/chat/completions with
// sarvam-105b-conversations, non-thinking (no reasoning_effort sent), temperature 0.3, max_tokens
// 400, a 3.5 second timeout (SARVAM_CONVERSE_TIMEOUT_MS) and a strict json_schema TurnResult (see engine/conversation.js).
// Any error, timeout, invalid JSON or HTTP 402 (credits used up) returns { ok: false, reason } and the
// turn runs on the rule-based classifier and templates instead, silently for the worker.

import { configured as sarvamConfigured } from './sarvam.js';
import { SPEAK_SCHEMA, TURN_SCHEMA, speakSystemPrompt, speakUserMessage, systemPrompt, userMessage } from '../engine/conversation.js';
import { UNDERSTAND_SCHEMA, understandSystemPrompt, understandUserMessage } from '../engine/understand.js';
import { creditsAvailable, markCreditsExhausted } from '../limits.js';

const URL = 'https://api.sarvam.ai/v1/chat/completions';
export const MODEL = 'sarvam-105b-conversations';
const TIMEOUT_MS = Number(process.env.SARVAM_CONVERSE_TIMEOUT_MS) || 3500;

/** "llm" or "rules". Default: llm when a Sarvam key is set. */
export function mode() {
  const m = (process.env.CONVERSATION_MODE || '').trim().toLowerCase();
  if (m === 'rules') return 'rules';
  return sarvamConfigured() && creditsAvailable() ? 'llm' : 'rules';
}

let lastWarn = 0;
function warn(reason) {
  // At most one line a minute; never the key or the worker's words.
  if (Date.now() - lastWarn > 60000) {
    lastWarn = Date.now();
    console.warn(`LLM turn fell back to rules: ${reason}`);
  }
}

/**
 * @param context from buildTurnContext()
 * @param transcript what the candidate just said
 * @returns {Promise<{ ok: true, data: object, ms: number } | { ok: false, reason: string, ms: number }>}
 */
export async function converse(context, transcript) {
  const t0 = Date.now();
  const fail = (reason) => { warn(reason); return { ok: false, reason, ms: Date.now() - t0 }; };
  if (!sarvamConfigured()) return fail('no key');
  const key = process.env.SARVAM_API_KEY.trim();
  let res;
  try {
    res = await fetch(URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}`, 'api-subscription-key': key },
      body: JSON.stringify({
        model: MODEL,
        temperature: 0.3,
        max_tokens: 400,
        messages: [
          { role: 'system', content: systemPrompt(context) },
          { role: 'user', content: userMessage(context, transcript) },
        ],
        response_format: { type: 'json_schema', json_schema: { name: 'turn_result', strict: true, schema: TURN_SCHEMA } },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    return fail(e?.name === 'TimeoutError' ? 'timeout' : 'network error');
  }
  if (res.status === 402) {
    markCreditsExhausted();
    return fail('credits used up (402)');
  }
  if (!res.ok) return fail(`HTTP ${res.status}`);
  let content;
  try {
    content = (await res.json())?.choices?.[0]?.message?.content;
  } catch {
    return fail('invalid response');
  }
  // Raw line breaks or tabs inside a string make JSON invalid; outside strings they are only
  // whitespace. So turning every control character into a space is always safe.
  const data = parseTurnJson(content);
  if (data) return { ok: true, data, ms: Date.now() - t0 };
  return { ...fail('invalid JSON'), sample: String(content || '').slice(0, 300) };
}

/**
 * Parses the model's JSON. Raw line breaks or tabs inside a string make JSON invalid; outside
 * strings they are only whitespace, so turning control characters into spaces is always safe.
 * One narrow repair: the model sometimes stops after a complete value and pads with whitespace
 * (about 1 turn in 10 with strict json_schema). If closing the object then gives a TurnResult with
 * an intent and a reply_text, that is used; it still goes through every check in conversation.js.
 */
export function parseTurnJson(content) {
  if (typeof content !== 'string') return null;
  const text = content.replace(/[\u0000-\u001F]+/g, ' ').trim();
  const start = text.indexOf('{');
  if (start < 0) return null;
  const whole = text.slice(start, text.lastIndexOf('}') + 1);
  try {
    if (whole) return JSON.parse(whole);
  } catch { /* try the repair below */ }
  const body = text.slice(start).replace(/[\s,]+$/, '');
  if (!body.endsWith('"') && !body.endsWith(']')) return null;
  try {
    const data = JSON.parse(`${body}}`);
    return typeof data.intent === 'string' && typeof data.reply_text === 'string' ? data : null;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ the speaking call
// After the engine decides a turn, a second Sarvam call words its line as a person would
// (engine/conversation.js: buildSpeakContext, checkSpoken). SPEAK=off turns it off; any failure
// speaks the engine's own line.

export const SPEAK_MODEL = () => (process.env.SARVAM_SPEAK_MODEL || '').trim() || 'sarvam-105b-conversations';
const SPEAK_TIMEOUT_MS = () => Number(process.env.SARVAM_SPEAK_TIMEOUT_MS) || 2500;

/** On by default whenever the LLM conversation mode is on. */
export function speakOn() {
  return (process.env.SPEAK || '').trim().toLowerCase() !== 'off' && mode() === 'llm';
}

/**
 * @param sc from buildSpeakContext()
 * @param opts { model, reasoning } to compare models (the eval script)
 * @returns {Promise<{ ok: true, reply: string, reply_en: string, ms: number } | { ok: false, reason: string, ms: number }>}
 */
export async function speak(sc, opts = {}) {
  const t0 = Date.now();
  const fail = (reason) => { warn(`speak: ${reason}`); return { ok: false, reason, ms: Date.now() - t0 }; };
  if (!sarvamConfigured()) return fail('no key');
  const key = process.env.SARVAM_API_KEY.trim();
  const model = opts.model || SPEAK_MODEL();
  let res;
  try {
    res = await fetch(URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}`, 'api-subscription-key': key },
      body: JSON.stringify({
        model,
        temperature: 0.5,
        max_tokens: opts.reasoning ? 1500 : 350,
        ...(opts.reasoning ? { reasoning_effort: opts.reasoning } : {}),
        messages: [
          { role: 'system', content: speakSystemPrompt(sc) },
          { role: 'user', content: speakUserMessage(sc) },
        ],
        response_format: { type: 'json_schema', json_schema: { name: 'spoken_line', strict: true, schema: SPEAK_SCHEMA } },
      }),
      signal: AbortSignal.timeout(opts.timeoutMs || SPEAK_TIMEOUT_MS()),
    });
  } catch (e) {
    return fail(e?.name === 'TimeoutError' ? 'timeout' : 'network error');
  }
  if (res.status === 402) {
    markCreditsExhausted();
    return fail('credits used up (402)');
  }
  if (!res.ok) return fail(`HTTP ${res.status}`);
  let content;
  try {
    content = (await res.json())?.choices?.[0]?.message?.content;
  } catch {
    return fail('invalid response');
  }
  const text = typeof content === 'string' ? content.replace(/[\u0000-\u001F]+/g, ' ').trim() : '';
  let data = null;
  try { data = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); } catch { /* below */ }
  if (!data || typeof data.reply_text !== 'string') return fail('invalid JSON');
  return { ok: true, reply: data.reply_text, reply_en: typeof data.reply_english === 'string' ? data.reply_english : '', ms: Date.now() - t0 };
}

// ------------------------------------------------------------------ the understanding call
// Every hiring-line turn before a job is picked, and every turn while the call is paused after a
// question: one Sarvam call labels what the caller said (engine/understand.js) and answers a
// question about the jobs from their facts. Any failure: the turn runs on the rules.

const UNDERSTAND_TIMEOUT_MS = () => Number(process.env.SARVAM_UNDERSTAND_TIMEOUT_MS) || 3500;

/**
 * @param uc from buildUnderstandContext()
 * @param transcript what the caller just said
 * @returns {Promise<{ ok: true, data: object, ms: number } | { ok: false, reason: string, ms: number }>}
 */
export async function understand(uc, transcript) {
  const t0 = Date.now();
  const fail = (reason) => { warn(`understand: ${reason}`); return { ok: false, reason, ms: Date.now() - t0 }; };
  if (!sarvamConfigured()) return fail('no key');
  const key = process.env.SARVAM_API_KEY.trim();
  let res;
  try {
    res = await fetch(URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}`, 'api-subscription-key': key },
      body: JSON.stringify({
        model: MODEL,
        temperature: 0.2,
        max_tokens: 300,
        messages: [
          { role: 'system', content: understandSystemPrompt(uc) },
          { role: 'user', content: understandUserMessage(transcript) },
        ],
        response_format: { type: 'json_schema', json_schema: { name: 'understood', strict: true, schema: UNDERSTAND_SCHEMA } },
      }),
      signal: AbortSignal.timeout(UNDERSTAND_TIMEOUT_MS()),
    });
  } catch (e) {
    return fail(e?.name === 'TimeoutError' ? 'timeout' : 'network error');
  }
  if (res.status === 402) {
    markCreditsExhausted();
    return fail('credits used up (402)');
  }
  if (!res.ok) return fail(`HTTP ${res.status}`);
  let content;
  try {
    content = (await res.json())?.choices?.[0]?.message?.content;
  } catch {
    return fail('invalid response');
  }
  const text = typeof content === 'string' ? content.replace(/[\u0000-\u001F]+/g, ' ').trim() : '';
  let data = null;
  try { data = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); } catch { /* below */ }
  if (!data || typeof data.kind !== 'string') return { ...fail('invalid JSON'), sample: text.slice(0, 300) };
  return { ok: true, data, ms: Date.now() - t0 };
}
