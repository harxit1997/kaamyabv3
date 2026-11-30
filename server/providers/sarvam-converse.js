// One Sarvam chat call per candidate turn (CONVERSATION_MODE=llm): POST /v1/chat/completions with
// sarvam-105b-conversations, non-thinking (no reasoning_effort sent), temperature 0.3, max_tokens
// 400, a 5 second timeout and a strict json_schema TurnResult (see engine/conversation.js).
// Any error, timeout, invalid JSON or HTTP 402 (credits used up) returns { ok: false, reason } and the
// turn runs on the rule-based classifier and templates instead, silently for the worker.

import { configured as sarvamConfigured } from './sarvam.js';
import { TURN_SCHEMA, systemPrompt, userMessage } from '../engine/conversation.js';
import { creditsAvailable, markCreditsExhausted } from '../limits.js';

const URL = 'https://api.sarvam.ai/v1/chat/completions';
export const MODEL = 'sarvam-105b-conversations';
const TIMEOUT_MS = 5000;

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
