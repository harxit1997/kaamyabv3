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
import { promptFor } from './interview.js';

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
function checkSlot(slot, transcript, lang) {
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
  for (const n of extractNumbers(transcript, lang)) allow.add(n);
  const a = state.answers || {};
  for (const n of [a.age?.value, a.pay?.value, a.area?.km]) if (n != null) allow.add(Number(n));
  const home = a.area?.key || state.pending?.area?.key;
  if (home) allow.add(distanceKm(AREA_BY_KEY[home], AREA_BY_KEY[job.area_key]));
  return allow;
}

/**
 * Guardrails for the model's spoken reply. Returns the list of problems (empty = OK).
 */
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
  const prompt = promptFor(result.state, ctx);
  return withPrefix({ ...m, text: prompt.text, text_en: prompt.text_en });
}

