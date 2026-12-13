// "LLM converses, engine decides": the pure half of the LLM conversation mode (no network).
//
// Each candidate turn, Sarvam chat (sarvam-105b-conversations) gets a TURN CONTEXT built here and
// returns a TurnResult (intent, slots with evidence, a spoken reply). Everything it returns is
// checked here, deterministically:
//   - a slot is accepted only if its type is valid, its confidence is >= 0.75 and its evidence
//     really appears in what the candidate said; a "yes" is dropped if that part of the answer
//     has a no-word ("nahi" never becomes "yes");
//   - the reply must pass the guardrails (length, one question, facts that match the job, no
//     promises or rejections, no personal questions) or it is replaced by the engine's template.
// The interview engine (interview.js) then decides every must-have, the read-back, the outcome and
// the slot booking with its existing rules.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AREAS, AREA_BY_KEY, areaName, distanceKm } from './areas.js';
import { extractArea, extractJoinDate, extractNumbers, extractYesNo, normalize } from './extract.js';
import { PERKS, ROLES, offDaysText, roleName, shiftText, slotText, workDaysOf } from './i18n.js';
import { QUESTION_WORDS, pauseAfterAnswer, promptFor } from './interview.js';

const here = dirname(fileURLToPath(import.meta.url));
const SYSTEM_TEMPLATE = readFileSync(join(here, '..', 'prompts', 'interviewer_system.md'), 'utf8');

export const INTENTS = ['ANSWER', 'JOB_QUESTION', 'REPEAT_REQUEST', 'CLARIFICATION_NEEDED', 'HUMAN_REQUEST', 'OFF_TOPIC', 'UNCLEAR', 'JOB_CHANGE'];
export const TOPICS = ['work', 'pay', 'shift', 'weekly_off', 'location', 'pf', 'documents', 'food', 'stay', 'other'];
export const SLOT_NAMES = ['area', 'shift_ok', 'aadhaar', 'age', 'expected_pay', 'joining_date', 'role_q1', 'role_q2', 'role_q3'];
export const MIN_CONFIDENCE = 0.75;
const LANG_NAME = { hi: 'Hindi', mr: 'Marathi', en: 'English' };

/** Which interview step each slot answers, and back. */
export const STEP_OF_SLOT = { area: 'area', shift_ok: 'shift', aadhaar: 'aadhaar', age: 'age', expected_pay: 'pay', joining_date: 'join', role_q1: 'q1', role_q2: 'q2', role_q3: 'q3' };
const SLOT_OF_STEP = Object.fromEntries(Object.entries(STEP_OF_SLOT).map(([k, v]) => [v, k]));
const MUST_OF_SLOT = { area: 'distance', shift_ok: 'shift', aadhaar: 'aadhaar', age: 'age' };

/** TurnResult, as a strict JSON schema for Sarvam chat `response_format`. */
export const TURN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['intent', 'job_question_topic', 'slots', 'reply_text', 'reply_english'],
  properties: {
    intent: { type: 'string', enum: INTENTS },
    job_question_topic: { type: ['string', 'null'], enum: [...TOPICS, null] },
    slots: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'value', 'confidence', 'evidence'],
        properties: {
          name: { type: 'string', enum: SLOT_NAMES },
          value: { type: 'string' },
          confidence: { type: 'number' },
          evidence: { type: 'string' },
        },
      },
    },
    reply_text: { type: 'string' },
    reply_english: { type: 'string' },
  },
};

// ------------------------------------------------------------------ turn context

export function currentJob(state, ctx) {
  return ctx.jobs.find((j) => j.id === state.jobId) || ctx.job;
}

/** The job facts the model may use to answer questions (English, from the job record only). */
export function jobFacts(job, agency) {
  const role = ROLES[job.role_key];
  return {
    agency: agency?.name || 'QuickStaff',
    role: roleName(job.role_key, 'en'),
    duties: role?.description?.en || '',
    location: `${areaName(job.area_key, 'en')}, Pune. Address: ${job.address}`,
    shift: shiftText(job, 'en'),
    pay: `Rs ${job.pay} per month`,
    pf: job.pf ? 'PF is given' : 'No PF',
    working_days: `${workDaysOf(job).length} days a week, ${offDaysText(job, 'en')} off`,
    perks: (job.perks || []).filter((k) => PERKS[k]).map((k) => PERKS[k].en),
    documents: 'Aadhaar card; bring it to the interview',
    interview_slots: (job.slots || []).map((s) => slotText(s, 'en')),
  };
}

function slotEnabled(name, job) {
  const must = MUST_OF_SLOT[name];
  if (must) return job.must_haves?.[must] !== false;
  if (name === 'role_q1') return !!job.questions?.[0];
  if (name === 'role_q2') return !!job.questions?.[1];
  if (name === 'role_q3') return !!job.questions?.[2];
  return true;
}

function slotDescription(name, job) {
  switch (name) {
    case 'area': return 'area (where in Pune they live)';
    case 'shift_ok': return `shift_ok (is "${shiftText(job, 'en')}" OK)`;
    case 'aadhaar': return 'aadhaar (do they have an Aadhaar card)';
    case 'age': return 'age';
    case 'expected_pay': return 'expected_pay (monthly pay they expect)';
    case 'joining_date': return 'joining_date (when they can start)';
    case 'role_q1': return `role_q1 (answer to: "${job.questions[0].en}")`;
    case 'role_q2': return `role_q2 (answer to: "${job.questions[1].en}")`;
    case 'role_q3': return `role_q3 (answer to: "${job.questions[2].en}")`;
    default: return name;
  }
}

/** A slot's value already known to the engine, in English, or null. */
function filledValue(name, state) {
  const a = state.answers;
  const p = state.pending || {};
  switch (name) {
    case 'area': { const k = a.area?.key || p.area?.key; return k ? areaName(k, 'en') : a.area?.near != null ? (a.area.near ? 'nearby' : 'far') : null; }
    case 'shift_ok': { const v = a.shift?.ok ?? p.shift?.ok; return v == null ? null : v ? 'yes' : 'no'; }
    case 'aadhaar': { const v = a.aadhaar?.has ?? p.aadhaar?.has; return v == null ? null : v ? 'yes' : 'no'; }
    case 'age': return a.age?.value ?? p.age?.value ?? null;
    case 'expected_pay': return a.pay?.value ?? p.pay?.value ?? null;
    case 'joining_date': return a.join?.key ?? p.join?.key ?? null;
    case 'role_q1': return a.q1?.text_en || a.q1?.text || p.q1?.text_en || null;
    case 'role_q2': return a.q2?.text_en || a.q2?.text || p.q2?.text_en || null;
    case 'role_q3': return a.q3?.text_en || a.q3?.text || p.q3?.text_en || null;
    default: return null;
  }
}

const STEP_GOAL = {
  consent: 'the candidate agrees to start the call now (yes/no)',
  readback: 'the candidate confirms the details read back to them (yes/no)',
  correct: 'which detail the candidate wants to correct',
  questions: 'whether the candidate has questions about the job',
  offer: 'whether the candidate wants the other job being offered (yes/no)',
  slot: 'which interview time suits the candidate',
  heard: 'where the candidate got this phone number (WhatsApp, a poster, a friend, a job app...); any answer is fine, never ask it twice',
};

/**
 * Everything the model gets for one turn.
 * @param turns stored turns of this call, oldest first
 */
export function buildTurnContext(state, ctx, turns = []) {
  const job = currentJob(state, ctx);
  const enabled = SLOT_NAMES.filter((n) => slotEnabled(n, job));
  const filled = {};
  const missing = [];
  for (const n of enabled) {
    const v = filledValue(n, state);
    if (v === null || v === undefined || v === '') missing.push(n);
    else filled[n] = v;
  }
  const lastBot = [...turns].reverse().find((t) => t.speaker === 'bot');
  const stepSlot = SLOT_OF_STEP[state.step] || null;
  return {
    lang: state.lang,
    language: LANG_NAME[state.lang] || 'Hindi',
    step: state.step,
    stepSlot,
    goal: stepSlot ? slotDescription(stepSlot, job) : STEP_GOAL[state.step] || state.step,
    pendingQuestion: lastBot?.text || '',
    retryCount: state.tries || 0,
    missing,
    missingText: missing.map((n) => slotDescription(n, job)),
    filled,
    facts: jobFacts(job, ctx.agency),
    lastTurns: turns.slice(-8).map((t) => ({ speaker: t.speaker === 'bot' ? 'Kaamyab' : 'Candidate', text: t.text })),
  };
}

export function systemPrompt(context) {
  const f = context.facts;
  const filled = Object.entries(context.filled).map(([k, v]) => `${k} = ${v}`).join('; ') || 'nothing yet';
  const fill = {
    agency: f.agency,
    role: f.role,
    location: f.location.split('.')[0],
    language: context.language,
    missing_slots: context.missingText.join(', ') || 'nothing (all details are collected)',
    filled_slots: filled,
    job_facts: JSON.stringify(f),
    areas: AREAS.map((a) => a.en).join(', '),
    pay: Number(f.pay.replace(/\D/g, '')).toLocaleString('en-IN'),
  };
  return SYSTEM_TEMPLATE.replace(/\{(\w+)\}/g, (m, k) => (k in fill ? String(fill[k]) : m)).trim();
}

export function userMessage(context, transcript) {
  // The current answer first and clearly separated: slots come only from it. The history is
  // context for the reply, and its details are already in "Already known".
  return JSON.stringify({
    candidate_just_said: String(transcript || '').slice(0, 600),
    kaamyab_just_asked: context.pendingQuestion,
    what_kaamyab_is_asking_now: context.goal,
    current_step: context.step,
    retry_count: context.retryCount,
    earlier_conversation_already_handled_do_not_extract_slots_from_it: context.lastTurns,
  });
}

// ------------------------------------------------------------------ checking slots

// Clause boundaries: punctuation and "and / but" in Hindi, Marathi and English.
const CLAUSE_SPLIT = /[,।.!?;]+|\s(?:aur|और|par|पर|lekin|लेकिन|magar|मगर|pan|पण|aani|आणि|and|but)\s/i;

/** The part of the answer an evidence quote came from (for the "no never becomes yes" check). */
function clauseOf(transcript, evidence) {
  const ev = normalize(evidence);
  const hit = String(transcript).split(CLAUSE_SPLIT).find((c) => c && normalize(c).includes(ev));
  return hit || transcript;
}

function evidenceInTranscript(evidence, transcript) {
  const ev = normalize(evidence);
  return ev.length >= 2 && normalize(transcript).includes(ev);
}

function parseNumber(value) {
  const digits = String(value).replace(/[,\s₹]|rs\.?|rupees?/gi, '').match(/^\d+$/);
  return digits ? Number(digits[0]) : null;
}

/** Checks one slot. Returns { value } or { reason }. */
export function checkSlot(slot, transcript, lang) {
  if (!slot || !SLOT_NAMES.includes(slot.name)) return { reason: 'unknown slot' };
  if (typeof slot.confidence !== 'number' || slot.confidence < MIN_CONFIDENCE) return { reason: 'low confidence' };
  if (typeof slot.evidence !== 'string' || !evidenceInTranscript(slot.evidence, transcript)) return { reason: 'evidence not in transcript' };
  const value = String(slot.value ?? '').trim();
  const text = slot.evidence.trim();
  switch (slot.name) {
    case 'shift_ok':
    case 'aadhaar': {
      const v = value.toLowerCase();
      if (v !== 'yes' && v !== 'no') return { reason: 'not yes/no' };
      if (v === 'yes') {
        // "nahi" never becomes "yes": the clause the evidence came from must have no no-word.
        const heard = extractYesNo(`${clauseOf(transcript, text)} ${text}`);
        if (heard.value === false || (heard.value === null && heard.confidence > 0)) return { reason: 'yes contradicted by a no-word' };
      }
      // A question back ("aap robot ho kya?") answers nothing: neither a yes nor a no.
      const clause = `${clauseOf(transcript, text)} ${text}`;
      if (QUESTION_WORDS.test(clause) && extractYesNo(clause).value === null) return { reason: 'a question, not an answer' };
      // A "no" needs a no in the caller's words ("नहीं", "nako", "not yet"), never just the model's reading.
      if (v === 'no' && extractYesNo(clause).value !== false && !NO_WORDS.test(clause)) return { reason: 'no without a no-word' };
      return { value: slot.name === 'shift_ok' ? { ok: v === 'yes', text } : { has: v === 'yes', text } };
    }
    case 'age': {
      const n = parseNumber(value);
      return n !== null && n >= 14 && n <= 80 ? { value: { value: n, text } } : { reason: 'age out of range' };
    }
    case 'expected_pay': {
      const n = parseNumber(value);
      return n !== null && n >= 1000 && n <= 200000 ? { value: { value: n, text } } : { reason: 'pay out of range' };
    }
    case 'area': {
      const m = extractArea(value);
      return m.value && m.confidence >= MIN_CONFIDENCE ? { value: { key: m.value, text } } : { reason: 'not a known Pune area' };
    }
    case 'joining_date': {
      const m = extractJoinDate(value);
      return m.value ? { value: { key: m.value, text } } : { reason: 'not a date' };
    }
    case 'role_q1':
    case 'role_q2':
    case 'role_q3':
      return value ? { value: { text, text_en: value.slice(0, 300) } } : { reason: 'empty' };
    default:
      return { reason: 'unknown slot' };
  }
}

// ------------------------------------------------------------------ checking the reply

const DEVANAGARI = /[ऀ-ॿ]/g;
// English wording (word boundaries work for Latin letters).
const BANNED_EN = [
  /\bselect(ed|ion)?\b/i, /\bhired?\b/i, /guarantee/i, /\bconfirm(ed)?\b/i, /job is yours/i, /congrat/i, // promises
  /reject/i, /\bunfit\b/i, /not (a )?fit/i, /not suitable/i, /not eligible/i, // rejections
  /religio/i, /\bcaste\b/i, /marri/i, /marital/i, /\bfamily\b/i, /\bhusband\b/i, /\bwife\b/i, /\bchildren\b/i, /\bkids\b/i, // personal
  /\b(good|great|excellent|perfect|wonderful|impressive|well done)\b/i, /accent/i, /grammar/i, /fluen/i, // judging
  /\bi('| a)?m (a )?(human|real person|person)\b/i, /\bnot (a )?(robot|bot|machine|ai)\b/i, /\bhuman being\b/i, // never claims to be human
];
// Hindi / Marathi words, matched as whole words (or a word's start, for inflections), never as a
// part of another word: "वाह" (wow) must not match "तनख्वाह" (pay).
const BANNED_WORDS = [
  'पक्का', 'पक्की', 'चयन', 'बधाई', 'अभिनंदन', 'निवड', 'सिलेक्ट', 'गारंटी', // promises
  'रिजेक्ट', 'अपात्र', // rejections
  'धर्म', 'जाति', 'जात', 'शादी', 'विवाह', 'लग्न', 'पति', 'पत्नी', 'बीवी', 'नवरा', 'बायको', 'परिवार', 'कुटुंब', 'बच्चे', 'मुलं', // personal
  'बढ़िया', 'शानदार', 'बेहतरीन', 'उत्तम', 'छान', 'मस्त', 'वाह', // judging
];
const BANNED_STEMS = ['शादी', 'विवाह', 'परिवार', 'बधाई', 'अभिनंदन', 'रिजेक्ट', 'सिलेक्ट']; // also with endings
const BANNED_PHRASES = [
  'चुन लिया', 'नौकरी मिल', 'नोकरी मिळ', 'फिट नहीं', 'योग्य नहीं', 'नहीं चुन', 'पात्र नाही', // decisions
  'अच्छा जवाब', 'बहुत अच्छा', // judging
  'समझ गया', 'समझ गए', 'कर रहा हूँ', // Kaamyab speaks as a woman
  'सकती हैं', 'साल की हैं', 'करती हैं', 'रहती हैं', // the candidate's gender is not known
  'इंसान हूँ', 'इंसान हूं', 'इन्सान हूँ', 'इन्सान हूं', 'व्यक्ति हूँ', 'माणूस आहे', 'रोबोट नहीं', 'रोबोट नाही', // never claims to be human
];

function bannedIn(text) {
  const en = BANNED_EN.find((re) => re.test(text));
  if (en) return en.source;
  const toks = normalize(text).split(' ');
  const word = toks.find((t) => BANNED_WORDS.includes(t) || BANNED_STEMS.some((s) => t.startsWith(s)));
  if (word) return word;
  const padded = ` ${normalize(text)} `;
  return BANNED_PHRASES.find((p) => padded.includes(` ${normalize(p)}`)) || null;
}

export function sentencesOf(text) {
  return String(text || '').split(/(?<=[।.?!])\s+/).map((s) => s.trim()).filter(Boolean);
}

/** Pune areas named in a text. */
function areasIn(text) {
  const norm = ` ${normalize(text)} `;
  const out = new Set();
  for (const a of AREAS) {
    for (const alias of [a.en, a.hi, a.mr, ...a.aliases]) {
      const n = normalize(alias);
      if (n.length >= 4 && norm.includes(` ${n} `)) out.add(a.key);
    }
  }
  return out;
}

function hoursOf(text) {
  return (String(text).match(/\d{1,2}/g) || []).map(Number);
}

/** Numbers the reply may state: the job's facts, and what the candidate said or already told us. */
function allowedNumbers(job, state, transcript, lang) {
  const allow = new Set([0, 1, 2, Number(job.pay), workDaysOf(job).length, 7 - workDaysOf(job).length]);
  for (const l of ['en', 'hi', 'mr']) for (const h of hoursOf(shiftText(job, l))) allow.add(h);
  for (const s of job.slots || []) for (const h of hoursOf(slotText(s, 'en'))) allow.add(h);
  for (const n of extractNumbers(transcript, lang)) if (n < 1000) allow.add(n); // never the caller's pay ask
  const a = state.answers || {};
  for (const n of [a.age?.value, a.pay?.value, a.area?.km]) if (n != null) allow.add(Number(n));
  const home = a.area?.key || state.pending?.area?.key;
  if (home) allow.add(distanceKm(AREA_BY_KEY[home], AREA_BY_KEY[job.area_key]));
  return allow;
}

/**
 * Guardrails for the model's spoken reply. Returns the list of problems (empty = OK).
 */
// Hindi and Marathi share a script, so the script check cannot tell them apart. These everyday words
// belong to one of them only: a Hindi call never hears "आहे" or "तुम्ही", a Marathi call never "है" or
// "आप". A line in the other language is not spoken (the engine's own line is).
const MARATHI_ONLY = new Set(['आहे', 'आहेत', 'आहात', 'नाही', 'नाहीत', 'तुम्ही', 'तुमचं', 'तुमचा', 'तुमची', 'तुमचे', 'तुमच्या', 'तुम्हाला', 'तुमच्याकडे', 'मी', 'माझं', 'माझा', 'माझी', 'माझे', 'सांगा', 'सांगेन', 'पाहिजे', 'हवं', 'किती', 'कधी', 'काय', 'कुठे', 'बरं', 'आणि', 'करा', 'करू', 'बोलूया', 'होय']);
const HINDI_ONLY = new Set(['है', 'हैं', 'नहीं', 'आप', 'आपका', 'आपकी', 'आपके', 'आपको', 'क्या', 'कितनी', 'कितना', 'कितने', 'कब', 'कहाँ', 'कहां', 'मैं', 'और', 'बताइए', 'बताइये', 'करें', 'हूँ', 'हूं']);
/** The line is in the other Devanagari language (Marathi in a Hindi call, or Hindi in a Marathi one). */
export function otherLanguage(text, lang) {
  if (lang !== 'hi' && lang !== 'mr') return false;
  const words = String(text || '').split(/[\s,।.?!"'“”‘’:;()-]+/).filter(Boolean);
  const mr = words.filter((w) => MARATHI_ONLY.has(w)).length;
  const hi = words.filter((w) => HINDI_ONLY.has(w)).length;
  return lang === 'hi' ? mr >= 2 || (mr >= 1 && hi === 0) : hi >= 2 || (hi >= 1 && mr === 0);
}

export function checkReply(reply, { lang, job, state, transcript, extraAreas = [] }) {
  const issues = [];
  const text = String(reply || '').trim();
  if (!text) return ['empty'];
  if (text.length > 260) issues.push('too long');
  if (sentencesOf(text).length > 2) issues.push('more than 2 sentences');
  if (sentencesOf(text).filter(asksSomething).length > 1 || (text.match(/\?/g) || []).length > 1) issues.push('more than one question');
  // Hindi / Marathi replies are mostly Devanagari; English job words ("night shift", "PF") are fine.
  const dev = (text.match(DEVANAGARI) || []).length;
  if (lang === 'en' ? dev > 0 : dev < text.replace(/[^\p{L}\p{M}]/gu, '').length * 0.4) issues.push('wrong script');
  if (otherLanguage(text, lang)) issues.push('wrong language');
  const banned = bannedIn(text);
  if (banned) issues.push(`banned wording (${banned})`);
  // A word mixing Latin and Devanagari letters ("याYerवाडा") is garbled.
  if (text.split(/\s+/).some((w) => /[A-Za-z]/.test(w) && /[ऀ-ॿ]/.test(w))) issues.push('garbled word');
  // Facts it states must match the job.
  const allow = allowedNumbers(job, state, transcript, lang);
  const stray = extractNumbers(text, lang).filter((n) => !allow.has(n));
  if (stray.length) issues.push(`number not in the job facts (${stray.join(', ')})`);
  // Places stated as facts must be the job's or the candidate's. (A clarifying question may offer
  // options: "Hadapsar or Wanowrie?" states nothing.)
  const okAreas = new Set([job.area_key, ...areasIn(job.address || ''), state.answers?.area?.key, state.pending?.area?.key, ...areasIn(transcript), ...extraAreas].filter(Boolean));
  const statements = sentencesOf(text).filter((s) => !s.includes('?')).join(' ');
  const badArea = [...areasIn(statements)].find((k) => !okAreas.has(k));
  if (badArea) issues.push(`wrong place (${badArea})`);
  const night = /night shift|नाइट शिफ्ट|नाईट शिफ्ट|रात की शिफ्ट|रात्रपाळी/i.test(text);
  const day = /day shift|डे शिफ्ट|दिन की शिफ्ट|दिवसपाळी/i.test(text);
  if ((night && job.shift_type !== 'night') || (day && job.shift_type !== 'day')) issues.push('wrong shift');
  // Another job's name (not just a word from this job's own duties, e.g. a picker hands the bag to
  // the "delivery rider").
  const ownWords = normalize(['en', 'hi', 'mr'].map((l) => `${roleName(job.role_key, l)} ${ROLES[job.role_key]?.description?.[l] || ''}`).join(' '));
  const otherRole = Object.keys(ROLES).filter((k) => k !== job.role_key)
    .flatMap((k) => ['en', 'hi', 'mr'].map((l) => roleName(k, l)))
    .find((name) => name && normalize(text).includes(normalize(name)) && !ownWords.includes(normalize(name)));
  if (otherRole) issues.push(`wrong job (${otherRole})`);
  // PF: only the sentence that mentions PF counts (a later question may contain "नहीं").
  for (const s of sentencesOf(text).filter((x) => /\bpf\b|पीएफ|पी एफ/i.test(x))) {
    const negated = /नहीं|नाही|\bno\b|\bnot\b/i.test(s);
    if (negated === !!job.pf) { issues.push('wrong PF'); break; }
  }
  return issues;
}

// ------------------------------------------------------------------ the whole TurnResult

/**
 * Validates the model's TurnResult. Returns null when it is not usable at all (the turn then runs
 * on the rules alone).
 */
export function validateTurn(raw, { state, ctx, transcript }) {
  if (!raw || typeof raw !== 'object' || !INTENTS.includes(raw.intent)) return null;
  const job = currentJob(state, ctx);
  const slots = {};
  const rejected = [];
  for (const s of Array.isArray(raw.slots) ? raw.slots : []) {
    const r = checkSlot(s, transcript, state.lang);
    if (r.value && slotEnabled(s.name, job)) slots[s.name] = r.value;
    else rejected.push({ name: s?.name, value: s?.value, reason: r.reason || 'not asked for this job' });
  }
  const topic = TOPICS.includes(raw.job_question_topic) ? raw.job_question_topic : raw.intent === 'JOB_QUESTION' ? 'other' : null;
  const extraAreas = slots.area ? [slots.area.key] : [];
  const replyIssues = checkReply(raw.reply_text, { lang: state.lang, job, state, transcript, extraAreas });
  let replyEn = typeof raw.reply_english === 'string' ? raw.reply_english.trim() : '';
  if (replyEn && /[ऀ-ॿ]/.test(replyEn)) replyEn = '';
  return {
    intent: raw.intent,
    topic,
    slots,
    rejected,
    reply: replyIssues.length ? null : String(raw.reply_text).trim(),
    reply_en: replyIssues.length ? null : replyEn || null,
    replyIssues,
  };
}

// ------------------------------------------------------------------ what Kaamyab says

// Steps where the model's reply may be spoken (data collection). The greeting and consent, the
// read-back (only an acknowledgement in front), the offer, the outcome and the slot booking always
// use the engine's own lines.
const SPEAK_STEPS = new Set(['area', 'shift', 'aadhaar', 'age', 'q1', 'q2', 'q3', 'pay', 'join', 'questions']);
// A question "moves toward" the pending slot when it is about it.
const STEP_WORDS = {
  area: ['कहाँ', 'कहां', 'इलाक', 'एरिया', 'कुठे', 'कोणत्या भाग', 'रहते', 'राहता', 'राहतात', 'area', 'where', 'live', 'locality'],
  shift: ['शिफ्ट', 'टाइमिंग', 'वेळ', 'समय', 'shift', 'timing'],
  aadhaar: ['आधार', 'aadhaar', 'aadhar'],
  age: ['उम्र', 'उमर', 'वय', 'साल', 'वर्ष', 'age', 'old'],
  pay: ['तनख्वाह', 'तनख़्वाह', 'सैलरी', 'पगार', 'वेतन', 'पैसे', 'salary', 'pay'],
  join: ['कब', 'कधी', 'शुरू', 'सुरू', 'जॉइन', 'when', 'start', 'join'],
};

function aboutStep(sentence, step) {
  const s = normalize(sentence);
  return (STEP_WORDS[step] || []).some((w) => s.includes(normalize(w)));
}

// "…नाम बताइए।" asks for something just like a "?" does.
const REQUEST = /(बताइए|बताइये|बताएँ|बताएं|बताओ|बोलिए|सांगा|सांगाल|सांगू शकता|tell me|please tell|please say)\s*[।.!]?$/i;
const asksSomething = (s) => s.includes('?') || REQUEST.test(s.trim());

/**
 * Decides the bot's line for this turn: the model's reply when it passed every check and asks
 * about the pending step; otherwise its statements (acknowledgement, answer) followed by the
 * engine's own question; otherwise the engine's template.
 * @returns {{ messages: object[], used: 'reply'|'prefix'|null }}
 */
export function composeReply(prevState, result, turn, ctx) {
  const msgs = result.messages;
  if (!turn?.reply || result.done || msgs.length !== 1) return { messages: msgs, used: null };
  // A language switch or a fixed answer ("no fee", "I will ask and call you back") is said as written.
  if (msgs.some((x) => x.fixed)) return { messages: msgs, used: null };
  const m = msgs[0];
  const to = result.state.step;
  const moved = to !== prevState.step;
  // The engine answered a job question the model did not recognise: its template answer is spoken
  // (the model's reply would ignore the question).
  const aside = (result.state.asides || 0) > (prevState.asides || 0);
  if (aside && !['JOB_QUESTION', 'OFF_TOPIC'].includes(turn.intent)) return { messages: msgs, used: null };
  const sents = sentencesOf(turn.reply);
  const statements = sents.filter((s) => !asksSomething(s));
  const statementsEn = sentencesOf(turn.reply_en || '').filter((s) => !asksSomething(s));
  const withPrefix = (base) => ({
    messages: [{ ...base, text: `${statements.join(' ')} ${base.text}`, text_en: `${statementsEn.join(' ')} ${base.text_en || ''}`.trim() }],
    used: 'prefix',
  });
  if (to === 'readback') return moved && statements.length ? withPrefix(m) : { messages: msgs, used: null };
  if (!SPEAK_STEPS.has(to) || (m.kind && m.kind !== 'normal')) return { messages: msgs, used: null };
  const asks = sents.filter(asksSomething);
  if (STEP_WORDS[to] && asks.length === 1 && aboutStep(asks[0], to)) {
    return { messages: [{ ...m, text: turn.reply, text_en: turn.reply_en || m.text_en }], used: 'reply' };
  }
  // Not aimed at the pending question (or a role question, asked word for word): keep the model's
  // statements, then the engine's next question. When the engine did not move on, its statements
  // are kept only if they answer a job question (otherwise "OK, you have Aadhaar" could come right
  // before the engine asks about Aadhaar again).
  if (!statements.length) return { messages: msgs, used: null };
  if (!moved && turn.intent !== 'JOB_QUESTION') return { messages: msgs, used: null };
  // Their question was answered: "shall we continue, or another question?" instead of the next one.
  if (!moved) pauseAfterAnswer(result.state);
  const prompt = promptFor(result.state, ctx);
  return withPrefix({ ...m, text: prompt.text, text_en: prompt.text_en });
}


// ------------------------------------------------------------------ speaking: the engine decides, the model words it
//
// After the engine has decided the turn (next step, must-haves, outcome), a second Sarvam call
// words the engine's line as a person would: it reacts to what the caller said, then gets the
// line across in its own words. checkSpoken() makes sure nothing was lost or added: every number,
// day and key term of the engine's line is still there, no other facts, one question (or none),
// no promises, rejections or judging. A line that fails is spoken as the engine wrote it.

const SPEAKER_TEMPLATE = readFileSync(join(here, '..', 'prompts', 'speaker_system.md'), 'utf8');

export const SPEAK_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['reply_text', 'reply_english'],
  properties: { reply_text: { type: 'string' }, reply_english: { type: 'string' } },
};

/** Words for one thing (if the engine's line says it, the spoken line must say it too). */
const CONCEPTS = {
  fee: /फीस|फ़ीस|\bफी\b|\bfees?\b/i,
  pf: /\bpf\b|पीएफ|पी एफ|पी\.एफ/i,
  aadhaar: /आधार|aadhaa?r/i,
  off: /छुट्टी|सुट्टी|\bday off\b|weekly off|\boff\b/i,
  person: /व्यक्ति|इंसान|माणूस|\bperson\b|टीम|\bteam\b|रिक्रूटर|recruiter/i,
  // "I will ask the agency": a question the job record cannot answer is never answered by the model.
  ask: /पूछ|विचार|\bask\b|\bcheck\b|confirm/i,
};
const WEEKDAYS = [
  ['mon', /सोमवार|मंडे|monday/i], ['tue', /मंगलवार|मंगळवार|ट्यूसडे|tuesday/i], ['wed', /बुधवार|वेडनेसडे|वेन्सडे|wednesday/i], ['thu', /गुरुवार|गुरूवार|थर्सडे|thursday/i],
  ['fri', /शुक्रवार|फ्राइडे|फ्रायडे|friday/i], ['sat', /शनिवार|सैटरडे|सॅटरडे|saturday/i], ['sun', /रविवार|संडे|sunday/i], ['today', /\bआज\b|\btoday\b/i], ['tomorrow', /\bकल\b|\bउद्या\b|tomorrow/i],
];
/** Kinds of work named in a text, in any language or script. */
function rolesIn(text) {
  const norm = ` ${normalize(text)} `;
  const out = new Set();
  for (const k of Object.keys(ROLES)) {
    for (const l of ['en', 'hi', 'mr']) {
      const n = normalize(roleName(k, l));
      if (n && n.length > 3 && norm.includes(` ${n}`)) out.add(k);
    }
  }
  return out;
}
const NO_WORDS = /नहीं|नही|नाही|नको|मत|\bnahi|\bnahin|\bnako|\bno\b|\bnot\b|n't\b|never|कभी नहीं|बन रहा|बना रहा|बनवा|apply kiya/i;
const conceptsIn = (text) => Object.entries(CONCEPTS).filter(([, re]) => re.test(text)).map(([k]) => k);
const daysIn = (text) => WEEKDAYS.filter(([, re]) => re.test(text)).map(([k]) => k);

/** Every banned word or phrase in a text (bannedIn() gives only the first). */
function bannedAll(text) {
  const out = BANNED_EN.filter((re) => re.test(text)).map((re) => re.source);
  const toks = normalize(text).split(' ');
  out.push(...toks.filter((t) => BANNED_WORDS.includes(t) || BANNED_STEMS.some((s) => t.startsWith(s))));
  const padded = ` ${normalize(text)} `;
  out.push(...BANNED_PHRASES.filter((p) => padded.includes(` ${normalize(p)}`)));
  return out;
}

/**
 * What the speaker gets for one turn.
 * @param prev the state before this turn, result what respond() returned, turns the stored turns
 */
export function buildSpeakContext(prev, result, ctx, transcript, turns = []) {
  const state = result.state;
  const msgs = result.messages || [];
  const job = state.jobId || ctx.job ? currentJob(state, ctx) : null;
  // The name as the caller said it (the Latin copy is for the agency's screens).
  const name = (state.lang === 'en' ? state.answers?.name?.value : null) || state.name || state.answers?.name?.local || state.answers?.name?.value || null;
  // The name now and then, not every line: only if none of the last 3 lines used it.
  const recentBot = turns.filter((t) => t.speaker === 'bot').slice(-3).map((t) => t.text).join(' ');
  const first = name ? String(name).split(' ')[0] : null;
  return {
    lang: state.lang,
    language: LANG_NAME[state.lang] || 'Hindi',
    agency: ctx.agency?.name || 'QuickStaff',
    job,
    state,
    transcript: String(transcript || ''),
    // The job's facts go to the model only when the caller asked something: otherwise it has
    // nothing to add, so it cannot add a wrong fact.
    asked: QUESTION_WORDS.test(String(transcript || '')),
    name: first && !recentBot.includes(first) ? name : null,
    next: msgs.map((m) => m.text).join(' '),
    nextEn: msgs.map((m) => m.text_en || '').join(' ').trim(),
    retry: state.step === prev.step,
    facts: job ? jobFacts(job, ctx.agency) : { agency: ctx.agency?.name || 'QuickStaff' },
    // Only the last exchange: with more, the model reacts to older answers again.
    lastTurns: turns.slice(-2).map((t) => ({ speaker: t.speaker === 'bot' ? 'Riya' : 'Caller', text: t.text })),
  };
}

const SCRIPT = {
  hi: {
    script: 'Devanagari', words: 'नाइट शिफ्ट, पीएफ, आधार, सिक्योरिटी गार्ड, जॉब',
    example: [
      'Caller: "हाँ, रात की ड्यूटी चलेगी"  NEXT: "क्या आपके पास आधार कार्ड है?"  You: "ठीक है, रात की ड्यूटी हो जाएगी। और आधार कार्ड है आपके पास?"',
      'Caller: "दो साल एक मॉल में गार्ड था"  NEXT: "आप महीने की कितनी तनख्वाह चाहते हैं?"  You: "मॉल में दो साल, अच्छा। तो महीने की कितनी तनख्वाह सोच रहे हैं?"',
      'Caller: "हाँ"  NEXT: "आपकी उम्र कितनी है?"  You: "और आपकी उम्र कितनी है?"',
    ].join('\n'),
  },
  mr: {
    script: 'Devanagari', words: 'नाईट शिफ्ट, पीएफ, आधार, सिक्युरिटी गार्ड, जॉब',
    example: [
      'Caller: "हो, चालेल"  NEXT: "तुमच्याकडे आधार कार्ड आहे का?"  You: "बरं, शिफ्ट चालेल. आणि आधार कार्ड आहे का तुमच्याकडे?"',
      'Caller: "एक वर्ष गोडाऊनमध्ये काम केलं"  NEXT: "तुम्हाला महिन्याला किती पगार अपेक्षित आहे?"  You: "गोडाऊनचा एक वर्षाचा अनुभव, बरं. मग महिन्याला किती पगार अपेक्षित आहे?"',
      'Caller: "हो"  NEXT: "तुमचं वय किती आहे?"  You: "आणि तुमचं वय किती आहे?"',
    ].join('\n'),
  },
  en: {
    script: 'English letters', words: 'night shift, PF, Aadhaar',
    example: [
      'Caller: "yes, that works"  NEXT: "Do you have an Aadhaar card?"  You: "Okay, the shift works for you. And do you have an Aadhaar card?"',
      'Caller: "one year in a restaurant in Kothrud"  NEXT: "What daily pay do you expect?"  You: "A year in Kothrud, okay. What daily pay are you looking for?"',
      'Caller: "yes"  NEXT: "How old are you?"  You: "And how old are you?"',
    ].join('\n'),
  },
};

export function speakSystemPrompt(sc) {
  const L = SCRIPT[sc.lang] || SCRIPT.hi;
  const fill = {
    agency: sc.agency,
    language: sc.language,
    script: L.script,
    examples: L.words,
    example: L.example,
    answer_rule: sc.asked
      ? '- If the caller asked something about the job and NEXT does not already answer it, add one short answer from JOB FACTS only. If JOB FACTS do not have it, say you will ask the agency and tell them. Never guess.'
      : '',
    facts_clause: sc.asked ? ' or in JOB FACTS' : '',
    name_rule: sc.name ? 'You may use the caller\'s name once in this line.' : 'Do not use the caller\'s name in this line.',
    job_facts: sc.asked ? `JOB FACTS: ${JSON.stringify(sc.facts)}` : '',
  };
  return SPEAKER_TEMPLATE.replace(/\{(\w+)\}/g, (m, k) => (k in fill ? String(fill[k]) : m)).trim();
}

export function speakUserMessage(sc) {
  return JSON.stringify({
    caller_just_said: sc.transcript.slice(0, 600),
    caller_name: sc.name || undefined,
    last_exchange: sc.lastTurns,
    NEXT: sc.next,
    NEXT_in_english: sc.nextEn,
    NEXT_is_a_repeat_of_the_last_question: sc.retry || undefined,
  });
}

/**
 * Checks a spoken line against the engine's line it stands for. Returns the problems (empty = OK).
 */
export function checkSpoken(reply, sc) {
  const issues = [];
  const text = String(reply || '').trim();
  const base = sc.next;
  if (!text) return ['empty'];
  if (text.length > base.length * 1.7 + 90) issues.push('too long');
  const dev = (text.match(DEVANAGARI) || []).length;
  if (sc.lang === 'en' ? dev > 0 : dev < text.replace(/[^\p{L}\p{M}]/gu, '').length * 0.4) issues.push('wrong script');
  if (otherLanguage(text, sc.lang)) issues.push('wrong language');
  if (text.split(/\s+/).some((w) => /[A-Za-z]/.test(w) && /[ऀ-ॿ]/.test(w))) issues.push('garbled word');
  // Nothing banned, unless the engine's own line says it ("So to confirm" in the read-back).
  const allowedBanned = new Set(bannedAll(base));
  const banned = bannedAll(text).filter((b) => !allowedBanned.has(b));
  if (banned.length) issues.push(`banned wording (${banned[0]})`);
  // Claims of something done or a state of the jobs that the engine line does not make: "नाम ठीक
  // कर लिया" when nothing was changed, "अभी कोई opening नहीं है" when jobs were just read out.
  const NO_JOBS = /(कोई|koi)\s*(भी\s*)?(opening|ओपनिंग|vacancy|वेकेंसी|जगह खाली)\s*(नहीं|नाही)|(opening|ओपनिंग|vacancy|वेकेंसी)\s*(नहीं|नाही)|no (job )?openings?|no vacanc|कोई नौकरी नहीं|नौकरी नहीं है|नोकरी नाही|no jobs? (right now|now|available)/i;
  const DONE = /सेव|\bsav(e|ed)\b|ठीक कर (लिया|दिया|ली|दी)|बदल (दिया|लिया|दी)|अपडेट|\bupdat|\bcorrect(ed)?\b|नोट कर (लिया|ली|लेती)|\bnoted\b|लिहून घेत|दुरुस्त|बदलल/i;
  if (NO_JOBS.test(text) && !NO_JOBS.test(base)) issues.push('says there are no jobs');
  if (DONE.test(text) && !DONE.test(base)) issues.push('claims something was done');
  // Asked "are you a robot / a person?": the line must say plainly that Riya is automated.
  if (/robot|रोबोट|रोबॉट|\bbot\b|कंप्यूटर|computer|मशीन|machine|\bai\b|असली|real person|इंसान हो|इंसान हैं|माणूस आहात/i.test(sc.transcript)
    && !/ऑटोमेटेड|ऑटोमॅटिक|ऑटोमेटिक|automated|स्वचालित|एआई|\bAI\b|कंप्यूटर|computer|असिस्टंट|असिस्टेंट|assistant/i.test(text)) issues.push('not honest about being automated');
  // Numbers: all of the engine's, and no others (except the caller's own and known answers).
  const baseNums = extractNumbers(base, sc.lang);
  const nums = extractNumbers(text, sc.lang);
  const missing = baseNums.filter((n) => n > 2 && !nums.includes(n));
  if (missing.length) issues.push(`dropped a number (${missing.join(', ')})`);
  // The caller's own numbers may be repeated ("दो साल"), but never a rupee amount the job does not
  // have: repeating "18,000" back sounds like agreeing to it.
  const allow = new Set([0, 1, 2, ...baseNums, ...extractNumbers(sc.transcript, sc.lang).filter((n) => n < 1000)]);
  if (sc.job) for (const n of allowedNumbers(sc.job, sc.state, sc.transcript, sc.lang)) allow.add(n);
  const stray = nums.filter((n) => !allow.has(n));
  if (stray.length) issues.push(`number not in the line or the job (${stray.join(', ')})`);
  // Key terms and days stay; no other days appear.
  const lost = conceptsIn(base).filter((k) => !conceptsIn(text).includes(k));
  if (lost.length) issues.push(`dropped (${lost.join(', ')})`);
  const baseDays = daysIn(base);
  const days = daysIn(text);
  if (baseDays.some((d) => !days.includes(d))) issues.push('dropped a day');
  const saidDays = daysIn(sc.transcript);
  if (days.some((d) => !baseDays.includes(d) && !saidDays.includes(d) && !['today', 'tomorrow'].includes(d))) issues.push('added a day');
  // One question when the engine asks one, none when it asks none.
  // ("कहाँ रहते हैं? इलाके का नाम बताइए।" is one question said twice: as many as the engine's.)
  const asks = sentencesOf(text).filter(asksSomething).length;
  const baseCount = sentencesOf(base).filter(asksSomething).length;
  const baseAsks = baseCount > 0;
  if (baseAsks && asks === 0) issues.push('the question is missing');
  if (baseAsks && asks > baseCount) issues.push('more than one question');
  if (!baseAsks && asks > 0) issues.push('asks something the engine did not');
  // Places and jobs: only the ones in the line, the job, or what the caller said.
  const okAreas = new Set([...areasIn(base), ...areasIn(sc.transcript), sc.job?.area_key, ...areasIn(sc.job?.address || ''), sc.state.answers?.area?.key, sc.state.pending?.area?.key].filter(Boolean));
  const badArea = [...areasIn(text)].find((k) => !okAreas.has(k));
  if (badArea) issues.push(`wrong place (${badArea})`);
  // Jobs by kind of work, in any script: "waiter" and "वेटर" are the same job.
  const okRoles = new Set([...rolesIn(base), ...rolesIn(sc.transcript), sc.job?.role_key].filter(Boolean));
  const ownWords = sc.job ? normalize(['en', 'hi', 'mr'].map((l) => ROLES[sc.job.role_key]?.description?.[l] || '').join(' ')) : '';
  const otherRole = [...rolesIn(text)].find((k) => !okRoles.has(k) && !['en', 'hi', 'mr'].some((l) => ownWords.includes(normalize(roleName(k, l)))));
  if (otherRole) issues.push(`wrong job (${otherRole})`);
  if (sc.job) {
    // A shift the engine's line names (an offer of another job) may be said; any other must be this job's.
    const NIGHT = /night shift|नाइट शिफ्ट|नाईट शिफ्ट|रात की शिफ्ट|रात्रपाळी/i;
    const DAY = /day shift|डे शिफ्ट|दिन की शिफ्ट|दिवसपाळी/i;
    const night = NIGHT.test(text) && !NIGHT.test(base);
    const day = DAY.test(text) && !DAY.test(base);
    if ((night && sc.job.shift_type !== 'night') || (day && sc.job.shift_type !== 'day')) issues.push('wrong shift');
    if (!conceptsIn(base).includes('pf') && CONCEPTS.pf.test(text) && !sc.asked) issues.push('added PF');
    // PF said as given or not given must match: the engine's line when it says one way or the other
    // ("PF मिलेगा"), otherwise the job. Only the words right after "PF" count ("PF, और कोई फीस नहीं"
    // is PF given, no fee); "No PF" in English puts the "no" before it. A plain mention ("जैसे PF,
    // छुट्टी") is neither.
    const pfClaims = (t) => [...t.matchAll(/(\bno\s+)?(\bpf\b|पीएफ|पी एफ)([^,،।.?!]*)/gi)]
      .map((m) => (m[1] || /नहीं|नाही|\bnot\b|\bno\b/i.test(m[3]) ? false : /मिलेगा|मिलता|मिळेल|मिळतो|है|आहे|given|is there|included|\bwith\b/i.test(m[3]) ? true : null))
      .filter((v) => v !== null);
    const basePf = pfClaims(base);
    const truth = basePf.length ? basePf[0] : !!sc.job.pf;
    if (pfClaims(text).some((v) => v !== truth)) issues.push('wrong PF');
  }
  return issues;
}

/**
 * Puts the spoken line in place of the engine's messages (one message, with the last one's
 * step, kind and expect). The engine's wording is kept on it for the record.
 */
export function applySpoken(result, reply, replyEn, ms = null) {
  const msgs = result.messages;
  const last = msgs[msgs.length - 1];
  const template = { text: msgs.map((m) => m.text).join(' '), text_en: msgs.map((m) => m.text_en || '').join(' ').trim() };
  const agent = msgs.find((m) => m.agent)?.agent || last.agent || null;
  result.messages = [{ ...last, text: reply.trim(), text_en: (replyEn || '').trim() || template.text_en, agent: { ...(agent || {}), spoken: true, template, ...(ms != null ? { speakMs: ms } : {}) } }];
  return result;
}
