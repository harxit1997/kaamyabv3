// Sarvam chat (https://docs.sarvam.ai/api-reference-docs/chat/completions), used only when
// SARVAM_API_KEY is set and SARVAM_CHAT=on. It reads one spoken answer and suggests what the
// worker meant plus a short acknowledgement; server/engine/assist.js checks every field, and the
// interview engine decides. Any error, slow reply (over SARVAM_CHAT_TIMEOUT_MS) or exhausted credit
// returns null, and the call carries on with the rules alone.

import { configured as sarvamConfigured } from './sarvam.js';
import { RESPONSE_SCHEMA, parseJson, sanitize, systemPrompt, userPrompt } from '../engine/assist.js';

const URL = 'https://api.sarvam.ai/v1/chat/completions';

export function configured() {
  const on = (process.env.SARVAM_CHAT || '').trim().toLowerCase();
  return sarvamConfigured() && ['on', 'true', '1', 'yes'].includes(on);
}

const model = () => process.env.SARVAM_CHAT_MODEL?.trim() || 'sarvam-105b-conversations';
const timeoutMs = () => Math.min(15000, Math.max(1000, Number(process.env.SARVAM_CHAT_TIMEOUT_MS) || 4000));

let warnedAt = 0;
function warn(msg) {
  // One line per minute at most; never log the key or the worker's words.
  if (Date.now() - warnedAt > 60000) {
    warnedAt = Date.now();
    console.warn(`Conversational assist skipped: ${msg}`);
  }
}

/**
 * @param {{ lang: 'hi'|'mr'|'en', step: string, botLine: string, answer: string }} turn
 * @returns {Promise<{ ai: object, reply: string|null, reply_en: string|null } | null>}
 */
export async function interpret(turn) {
  if (!configured() || !turn.answer?.trim()) return null;
  const key = process.env.SARVAM_API_KEY.trim();
  try {
    const res = await fetch(URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}`, 'api-subscription-key': key },
      body: JSON.stringify({
        model: model(),
        temperature: 0.2,
        max_tokens: 400,
        messages: [
          { role: 'system', content: systemPrompt(turn.lang) },
          { role: 'user', content: userPrompt(turn) },
        ],
        response_format: { type: 'json_schema', json_schema: { name: 'worker_answer', strict: true, schema: RESPONSE_SCHEMA } },
      }),
      signal: AbortSignal.timeout(timeoutMs()),
    });
    if (!res.ok) {
      warn(res.status === 402 ? 'Sarvam credit used up (402)' : `Sarvam chat returned ${res.status}`);
      return null;
    }
    const json = await res.json();
    return sanitize(parseJson(json?.choices?.[0]?.message?.content), turn.lang);
  } catch (e) {
    warn(e?.name === 'TimeoutError' ? `no reply within ${timeoutMs()} ms` : 'network error');
    return null;
  }
}
