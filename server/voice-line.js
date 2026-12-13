// The real phone line: Sarvam Voice Agents on the agency's rented number, driven by Kaamyab's engine.
//
// Sarvam runs telephony, speech-to-text, text-to-speech and its own LLM; it cannot be replaced by
// ours. So the Sarvam agent is told to be a relay: it calls Kaamyab's API tools and speaks exactly what
// they return. The engine still decides every question, every must-have and the outcome.
//
//   call starts  -> on_start tool  POST /api/voice/sarvam/start {caller, interaction_id, call_id?}
//                   -> { call_id, first_message, language }   (saved into agent variables)
//   every turn   -> run tool       POST /api/voice/sarvam/turn  {call_id, said}
//                   -> { say, done, language, step }           (the agent says `say` word for word)
//   call ends    -> webhook        POST /api/webhooks/sarvam-inbound
//                   { interaction_id, user_phone_number, duration, interaction_transcript, final_agent_variables }
//
// The same agent is used for outbound calls (pool invites, call-me requests, day-7 check-ins): the
// call is created first and its call_id is passed in agent_variables.
//
// Auth: tools send header `X-Kaamyab-Key: <SARVAM_VA_TOOL_KEY>`. The webhook is accepted with Sarvam's
// signature (SARVAM_VA_WEBHOOK_SIGNING_SECRET, from a stored webhook config) or `?key=<tool key>`.

import { createHmac, timingSafeEqual } from 'node:crypto';
import * as store from './db.js';
import * as net from './network.js';
import { answerCall, ctxFor, finalize, sessionView, startLineCall, submitTurn } from './service.js';
import { missingAnswer, respond } from './engine/interview.js';
import { normalize } from './engine/extract.js';

// A value pasted as the whole line ("SARVAM_VA_WORKSPACE_ID=0123...") still works: drop the "NAME=".
const env = (k) => (process.env[k]?.trim() || '').replace(new RegExp(`^${k}\\s*=\\s*`), '').replace(/^(["'])(.*)\1$/, '$2').trim();
const httpError = (status, message) => Object.assign(new Error(message), { status });
const LANG_NAME = { hi: 'Hindi', mr: 'Marathi', en: 'English' };

export function inboundConfig() {
  return {
    toolKey: env('SARVAM_VA_TOOL_KEY'),
    publicUrl: env('PUBLIC_URL').replace(/\/+$/, ''),
    agentNumber: env('SARVAM_VA_AGENT_NUMBER'),
    signingSecret: env('SARVAM_VA_WEBHOOK_SIGNING_SECRET'),
    apiKey: env('SARVAM_VA_API_KEY'),
    orgId: env('SARVAM_VA_ORG_ID'),
    workspaceId: env('SARVAM_VA_WORKSPACE_ID'),
    appId: env('SARVAM_VA_APP_ID'),
  };
}

/** Settings still missing for the inbound line (empty when it is ready). */
export function inboundMissing() {
  const c = inboundConfig();
  return Object.entries({ SARVAM_VA_TOOL_KEY: c.toolKey, PUBLIC_URL: c.publicUrl, SARVAM_VA_AGENT_NUMBER: c.agentNumber }).filter(([, v]) => !v).map(([k]) => k);
}
export const inboundReady = () => inboundMissing().length === 0;
export const recordingsReady = () => !!(inboundConfig().apiKey && inboundConfig().orgId && inboundConfig().workspaceId && inboundConfig().appId);

const same = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};

/** Tool calls must carry the shared key. */
export function checkToolKey(req) {
  const key = inboundConfig().toolKey;
  if (!key) throw httpError(503, 'The phone line is not set up (SARVAM_VA_TOOL_KEY missing)');
  const got = req.get('x-kaamyab-key') || (req.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!got || !same(got, key)) throw httpError(401, 'Bad key');
}

/** Webhook: Sarvam's HMAC signature (stored webhook config) or ?key= on an inline URL. */
export function checkWebhook(req, now = Date.now()) {
  const c = inboundConfig();
  const sig = req.get('sarvam-signature');
  const ts = req.get('sarvam-timestamp');
  if (c.signingSecret && sig && ts) {
    if (Math.abs(now / 1000 - Number(ts)) > 300) throw httpError(401, 'Old delivery');
    const want = `sha256=${createHmac('sha256', c.signingSecret).update(`${ts}.${req.rawBody || ''}`).digest('hex')}`;
    if (!same(sig, want)) throw httpError(401, 'Bad signature');
    return;
  }
  if (c.toolKey && typeof req.query.key === 'string' && same(req.query.key, c.toolKey)) return;
  throw httpError(401, 'Unsigned webhook');
}

const digits = (s) => String(s || '').replace(/\D/g, '').slice(-10);
const spoken = (msgs) => msgs.map((m) => m.text).join(' ').replace(/\s+/g, ' ').trim();

function findCall({ call_id, interaction_id, caller }) {
  if (call_id) {
    const c = store.getCandidate(String(call_id));
    if (c) return c;
  }
  if (interaction_id) {
    const r = store.db.prepare("SELECT id FROM candidates WHERE json_extract(phone_call, '$.interaction_id') = ? ORDER BY applied_at DESC LIMIT 1").get(String(interaction_id));
    if (r) return store.getCandidate(r.id);
  }
  if (caller) {
    const r = store.db.prepare("SELECT id FROM candidates WHERE phone = ? AND status = 'on_call' ORDER BY called_at DESC LIMIT 1").get(digits(caller));
    if (r) return store.getCandidate(r.id);
  }
  return null;
}

/**
 * on_start: a call has connected. Inbound: create a hiring-line call for the caller. Outbound
 * (call_id given): answer that call. Returns the first thing the agent must say.
 */
export function startPhone(body, now = Date.now()) {
  const caller = digits(body.caller || body.user_phone_number || '');
  const interaction = body.interaction_id ? String(body.interaction_id).slice(0, 120) : null;
  let c = body.call_id ? store.getCandidate(String(body.call_id)) : null;
  if (!c) {
    const agency = net.agencyByNumber(body.agent_number || inboundConfig().agentNumber) || net.getAgency('quickstaff');
    const id = startLineCall({ agencyId: agency.id, phone: caller, channel: body.channel || 'inbound_call', jobId: body.job_id || null }, now);
    c = store.getCandidate(id);
  }
  store.updateCandidate(c.id, { phone_call: { ...(c.phone_call || {}), interaction_id: interaction, status: 'connected', at: now, via: 'sarvam' } });
  const view = c.status === 'calling' ? answerCall(c.id, now) : sessionView(c.id);
  const first = view.turns.filter((t) => t.speaker === 'bot').map((t) => t.text).join(' ');
  return { call_id: c.id, first_message: first, language: LANG_NAME[view.lang] || 'Hindi', caller_known: !!net.workerByPhone(caller)?.name };
}

// The same words for the same call again, while the first request is still running or within a
// second of its reply, is a repeat of one turn (a tool retry), not a new answer. It gets
// the same reply, so one "हाँ" never answers two questions.
const lastTurn = new Map();
const REPEAT_MS = 1000;
// The phone agent sometimes sends a sentence again a few seconds later, or first a piece of it
// ("Yes I have but.") and then the whole ("Yes, I have, but first tell me..."). Within this window
// that is one turn: the same sentence gets the same reply, and the whole replaces the piece.
const MERGE_MS = 8000;
const SAME_MS = 4000;

/** Is `next` the same sentence as `prev` again (a real sentence, not a short "yes"), or `prev` with more words? */
export function sameOrLonger(prev, next) {
  const a = normalize(prev);
  const b = normalize(next);
  if (!a || !b) return null;
  if (a === b) return b.split(' ').length >= 3 ? 'same' : null;
  if (b.startsWith(`${a} `)) return 'longer';
  return null;
}

/** run tool: the caller said something. Returns exactly what the agent must say next. */
export async function phoneTurn(body, now = Date.now(), opts = {}) {
  const key = String(body.call_id || body.interaction_id || body.caller || '');
  const said = String(body.said ?? body.text ?? '').trim().slice(0, 500);
  const prev = key && lastTurn.get(key);
  if (prev && said && prev.said === said && (!prev.doneAt || now - prev.doneAt < REPEAT_MS)) return prev.promise;
  let before = null;
  if (prev && said && prev.doneAt && now - prev.doneAt < MERGE_MS && prev.stateBefore && !prev.done) {
    const how = sameOrLonger(prev.said, said);
    // The same sentence again only within 4 s: later, it is the caller repeating it on purpose
    // (after "sorry, I didn't catch that"), and it is read again.
    if (how === 'same' && now - prev.doneAt < SAME_MS) return prev.promise;
    if (how === 'longer') {
      // Undo the piece and read the whole sentence as one answer.
      const c = findCall(body);
      if (c && c.status === 'on_call') { store.updateCandidate(c.id, { state: prev.stateBefore }); before = prev.stateBefore; }
    }
  }
  if (!before) { const c = said ? findCall(body) : null; before = c?.status === 'on_call' ? structuredClone(c.state) : null; }
  const started = Date.now();
  const promise = phoneTurnOnce(body, now, opts);
  if (key) {
    const entry = { said, promise, doneAt: 0, stateBefore: before, done: false };
    promise.then((r) => { entry.done = !!r?.done; }, () => {});
    lastTurn.set(key, entry);
    promise.then(() => { entry.doneAt = now + (Date.now() - started); }, () => lastTurn.delete(key));
    if (lastTurn.size > 500) lastTurn.delete(lastTurn.keys().next().value);
  }
  return promise;
}

async function phoneTurnOnce(body, now, opts) {
  const c = findCall(body);
  if (!c) throw httpError(404, 'Call not found');
  if (c.status !== 'on_call') {
    return { say: '', done: true, language: LANG_NAME[c.lang] || 'Hindi', step: 'end' };
  }
  const said = String(body.said ?? body.text ?? '').trim().slice(0, 500);
  // Phone speech has no per-word confidence from the tool: treat it as fairly sure (0.85).
  const input = said ? { text: said, confidence: 0.85, at: now } : { silence: true, at: now };
  const view = await submitTurn(c.id, input, { ...opts, now });
  return { say: spoken(view.newMessages || []), done: !!view.done, language: LANG_NAME[view.lang] || 'Hindi', step: view.step };
}

/**
 * End of call. Saves duration and Sarvam's transcript, closes a call that was cut off, and rebuilds
 * the interview from the agent's variables if the agent never called the turn tool.
 */
export function endPhone(payload, now = Date.now()) {
  const interaction = payload?.interaction_id ? String(payload.interaction_id) : null;
  let c = findCall({ interaction_id: interaction, call_id: payload?.final_agent_variables?.call_id, caller: payload?.user_phone_number });
  const duration = Math.max(0, Number(payload?.duration) || 0);
  const transcript = (Array.isArray(payload?.interaction_transcript) ? payload.interaction_transcript : []).slice(0, 300)
    .map((l) => ({ role: l.role === 'user' ? 'worker' : 'agent', en: String(l.en_text || '').slice(0, 600), local: String(l.indic_text || '').slice(0, 600) }));
  if (!c) {
    // The agent did not call our tools: rebuild the interview from its captured variables.
    const id = startLineCall({ phone: digits(payload?.user_phone_number), channel: 'inbound_call' }, now - duration * 1000);
    answerCall(id, now - duration * 1000);
    c = store.getCandidate(id);
    replayVariables(c, payload?.final_agent_variables || {}, now);
    c = store.getCandidate(id);
  }
  // Sarvam's start tool cannot send the caller's number, so it arrives here: save it on the call.
  const callerPhone = digits(payload?.user_phone_number);
  const learnedPhone = !c.phone && callerPhone ? callerPhone : null;
  store.updateCandidate(c.id, { ...(learnedPhone ? { phone: learnedPhone } : {}), phone_call: { ...(c.phone_call || {}), interaction_id: interaction || c.phone_call?.interaction_id || null, status: 'ended', duration, ended_at: now, transcript } });
  // The interview already finished without a number: build the worker profile now.
  if (learnedPhone && c.status !== 'on_call') net.recordWorker(c.id, now);
  if (c.status === 'on_call') {
    // Line dropped mid-interview: the engine treats it as silence (call back).
    let state = c.state;
    const ctx = ctxFor(c.job_id, c.agency_id);
    for (let i = 0; i < 2 && !state.done; i++) state = respond(state, { silence: true }, ctx).state;
    store.updateCandidate(c.id, { state });
    finalize(c.id, state, now);
  }
  net.logBilling(c.agency_id || 'quickstaff', 'interview_minutes', c.id, Math.ceil(duration / 60), now);
  return { ok: true, call_id: c.id };
}

const VAR_STEPS = {
  language: ['language'], name: ['caller_name', 'name'], area: ['candidate_area', 'area'], work: ['job_number', 'work_type'], pick: ['job_number', 'job_choice'],
  shift: ['shift_ok'], aadhaar: ['has_aadhaar'], age: ['age'], readback: ['readback_ok'], q1: ['role_answer_1'], q2: ['role_answer_2'], q3: ['role_answer_3'],
  pay: ['expected_pay'], join: ['join_date'], other_roles: ['other_roles_ok'], travel: ['travel_km'], questions: ['candidate_questions'],
  terms: ['terms_confirmed'], pool: ['pool_consent'], slot: ['interview_slot'], consent: ['consent'],
};
function replayVariables(c, vars, now) {
  const v = Object.fromEntries(Object.entries(vars).map(([k, x]) => [k.toLowerCase(), x == null ? '' : String(x)]));
  const ctx0 = ctxFor(c.job_id, c.agency_id);
  let state = c.state;
  let missing = false;
  for (let i = 0; i < 120 && !state.done; i++) {
    const keys = VAR_STEPS[state.step] || [];
    const val = keys.map((k) => v[k]).find((x) => x && !/^(unknown|none|null|n\/a|-)$/i.test(x));
    // Only "no questions" is filled in. A missing answer is silence, never a "no" (a failed must-have)
    // and never an invented "yes" (a read-back, consent or interview slot the worker did not give).
    const fallback = { questions: 'no' }[state.step];
    const ctx = state.jobId ? ctxFor(state.jobId, c.agency_id) : ctx0;
    if (!val && !fallback) missing = true;
    state = respond(state, val || fallback ? { text: (val || fallback).slice(0, 300), confidence: 0.9 } : missingAnswer(state.step, 0.9), ctx).state;
  }
  if (!state.done) for (let i = 0; i < 2 && !state.done; i++) state = respond(state, { silence: true }, ctx0).state;
  if (missing && !state.review.includes('Rebuilt from agent variables')) state.review.push('Rebuilt from agent variables');
  store.updateCandidate(c.id, { state, job_id: state.originalJobId || c.job_id, name: state.answers?.name?.value || c.name, lang: state.lang });
  finalize(c.id, state, now);
}

/**
 * Rings a worker from the hiring line for a call that already exists (a pool invite, "Call me", a
 * day-7 check-in). The same Sarvam agent runs it: on_start gets our call_id from its variables.
 */
export async function dialOut(id, placeCall, now = Date.now()) {
  const c = store.getCandidate(id);
  if (!c) throw httpError(404, 'Call not found');
  if (c.status !== 'calling') throw httpError(409, 'This call has already started');
  if (!inboundReady()) throw httpError(503, `The phone line is not set up (missing ${inboundMissing().join(', ')})`);
  if (c.phone_call?.status === 'dialing' && now - c.phone_call.at < 120000) return c.phone_call;
  const cfg = inboundConfig();
  const attemptId = await placeCall({
    id, phone: c.phone,
    variables: { call_id: c.id, language: LANG_NAME[c.lang] || 'Hindi', first_message: '' },
    webhookUrl: `${cfg.publicUrl}/api/webhooks/sarvam-inbound?key=${encodeURIComponent(cfg.toolKey)}`,
  });
  const phoneCall = { attempt_id: attemptId, status: 'dialing', at: now, via: 'sarvam', direction: 'outbound' };
  store.updateCandidate(id, { phone_call: phoneCall, note: 'Called from the hiring line (Sarvam)' });
  return phoneCall;
}

/**
 * Why a phone call could not be placed, as a short code the agency screen explains:
 * key (Sarvam refused the API key), not_allowed (number not in OUTBOUND_ALLOW), not_set_up, failed.
 */
export function dialFailure(e) {
  const m = String(e?.message || '');
  if (/\(401\)|\(403\).*sarvam|unauthori[sz]ed|forbidden/i.test(m) && /sarvam/i.test(m)) return 'key';
  if (/OUTBOUND_ALLOW/.test(m)) return 'not_allowed';
  if (e?.status === 503 || /not set up/i.test(m)) return 'not_set_up';
  return 'failed';
}

/** Records a failed dial on the call, so the screen says so instead of "calling". */
export function markDialFailed(id, e, now = Date.now()) {
  const c = store.getCandidate(id);
  if (!c) return;
  store.updateCandidate(id, { phone_call: { ...(c.phone_call || {}), status: 'failed', reason: dialFailure(e), at: now } });
}

/** The call recording from Sarvam's Analytics API (audio/wav), or null when there is none. */
export async function fetchRecording(interactionId) {
  const c = inboundConfig();
  if (!recordingsReady() || !interactionId) return null;
  const url = `https://apps.sarvam.ai/api/analytics/v1/${encodeURIComponent(c.orgId)}/${encodeURIComponent(c.workspaceId)}/${encodeURIComponent(c.appId)}/recordings/${encodeURIComponent(interactionId)}`;
  const res = await fetch(url, { headers: { 'X-API-Key': c.apiKey }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) return null;
  return { type: res.headers.get('content-type') || 'audio/wav', body: Buffer.from(await res.arrayBuffer()) };
}

/** Everything to paste into the Sarvam agent, with this server's URLs filled in. */
export function agentSetup() {
  const c = inboundConfig();
  const base = c.publicUrl || 'https://YOUR-PUBLIC-URL';
  return {
    prompt: AGENT_PROMPT,
    tools: [
      { name: 'kaamyab_start', lifecycle: 'on_start', method: 'POST', url: `${base}/api/voice/sarvam/start`, headers: { 'X-Kaamyab-Key': '<SARVAM_VA_TOOL_KEY secret>' }, body: { caller: '@User Identifier', interaction_id: '@Interaction ID', call_id: '{{call_id}}' }, save_into_variables: { call_id: 'call_id', first_message: 'first_message', language: 'language' }, max_wait_seconds: 10 },
      { name: 'kaamyab_turn', lifecycle: 'run', method: 'POST', url: `${base}/api/voice/sarvam/turn`, headers: { 'X-Kaamyab-Key': '<SARVAM_VA_TOOL_KEY secret>' }, body: { call_id: '{{call_id}}', said: "<the caller's exact words, in the language they spoke>" }, response_template: 'Speak this once, word for word, then stop and listen: @say End the call right after saying it if this is true: @done Language: @language', max_wait_seconds: 15, if_it_fails: 'Ek second, network slow hai. Kya aap phir se bolenge?' },
    ],
    variables: { input: ['call_id', 'first_message', 'language'], output: Object.values(VAR_STEPS).flat().filter((v, i, a) => a.indexOf(v) === i) },
    webhook: `${base}/api/webhooks/sarvam-inbound?key=<SARVAM_VA_TOOL_KEY>`,
    inbound_hours: { start_time: '00:00', end_time: '23:59', allowed_days: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'], timezone: 'Asia/Kolkata' },
  };
}

export const AGENT_PROMPT = `You are Riya, the voice of Kaamyab. You are only a relay: Kaamyab's engine writes every line of
the call and decides everything. You never invent questions, jobs, pay, promises or outcomes, and you
never answer from your own knowledge, even when you think you know the answer.

GREETING
The platform speaks the greeting ({{first_message}}) for you as soon as the call connects. It has
already been said. Never say it again, never repeat any part of it, and never start a turn with it.

EACH TURN, IN THIS ORDER
1. Let the caller finish the whole sentence. A short pause in the middle ("haan, mere paas hai,
   lekin...") is not the end: wait until they have stopped.
2. Call tool:kaamyab_turn once, with everything the caller said in "said": their exact words, in the
   language and script they spoke. Do not translate, shorten, correct or summarise them, and do not
   leave out any part (a question, a language name, a place, a complaint).
3. Speak the tool's "say" text once, exactly, word for word. Add nothing before or after it: no
   "okay", "sorry", "maaf kijiye", "I understand" or the caller's name of your own.
4. Stop and listen.

THE CALLER MAY INTERRUPT AT ANY TIME
- The caller can ask anything at any point: about the jobs, the pay, the timing, food, the place,
  who you are, or something you cannot do. Send it to the tool like any other answer. The engine
  answers from the job records, or says the information is not available, and then asks whether to
  continue. Never answer it yourself, never say you do not know, never say "I will ask the agency"
  on your own, and never move on to the next question on your own.
- When the engine asks "Shall we continue with the interview?" or "which language?", send the
  caller's reply to the tool. Never decide yourself whether the interview goes on.
- If the caller seems to talk to someone else, is unhappy, or says something unclear, still send
  their words to the tool. Never guess what they meant.

NEVER REPEAT, NEVER LOOP
- Speak each "say" text one time only. Never say an earlier line again unless the tool returns it again.
- Call the tool once per thing the caller says. Never call it twice for the same words, while you are
  speaking, or when the caller has said nothing new.
- If the caller asks you to repeat, or seems confused, send their words to the tool. The engine
  decides what to say again and makes it simpler; do not rephrase on your own.
- If the caller says nothing for about 6 seconds after a question, call the tool once with "said"
  empty (""). Do not keep saying hello. The engine ends the call after a second silence.
- If the caller interrupts you, stop speaking at once and send their words to the tool.

ENDING
When the tool returns done = true, speak the "say" text and immediately use End Interaction. Do not
add a goodbye, do not wait for a reply, do not call the tool again.

LANGUAGE
The tool returns the language of the call (Hindi, Marathi or English). Speak only that language.
Change Output Language only when the tool's language is different from the one you are speaking.
Never switch on your own because of how the caller sounds or a few words they say in another
language, or because they name a language ("Marathi", "Punjabi"): Hindi and Marathi sound alike,
and only the tool decides. Never translate the "say" text.

SAFETY
Never ask for money, card or bank details, or OTPs. Never promise anything the tool did not say.
If the tool fails, say once: "Ek second, network slow hai. Kya aap phir se bolenge?" and send the
caller's next words. If it fails again, say: "Network ki dikkat hai, hum aapko thodi der mein call
karenge. Dhanyavaad." and end the call.

KEYS
Nothing on this call is chosen by pressing keys. If the caller presses keys, ignore them and wait for
them to speak.`;
