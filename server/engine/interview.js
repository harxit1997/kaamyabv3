// The Kaamyab interview engine: a server-side state machine.
//
//   job call:   consent -> area -> shift -> aadhaar -> age -> READ-BACK -> q1 -> q2 -> q3 -> pay -> join
//   hiring line: language -> area -> work -> pick (up to 3 jobs read out) -> shift -> aadhaar -> age -> READ-BACK -> ...
//   then (both): other_roles -> travel -> questions -> TERMS (pay, shift, days, no fee) -> pool consent -> slot -> end
//   a must-have fails -> offer other jobs -> pay -> join -> ... ; no other job -> pool consent -> end (not fit)
//
// The engine is pure: it takes a state object plus the candidate's input and returns the new
// state and the bot's next messages. The server stores state and turns in SQLite.
//
// Rules from the product brief, enforced here:
//  - One short question per turn, in the call's fixed language (hi / mr / en).
//  - Low confidence -> ask again in simpler words -> then fall back to a yes/no question.
//  - Every must-have is read back and confirmed before any decision.
//  - Only must-haves can make someone "not fit". Unclear role answers go to a person ("review").
//  - "Talk to a person" works at any moment. Silence twice ends the call as "call back".
//  - Accent, grammar and fluency are never scored.
//
// LLM conversation mode (input.turn, already validated by conversation.js): the model's reading of
// the answer is used only where the rules could not tell and never overrides a "no" the rules
// heard. Details given ahead of time ("Hadapsar, and night shift is fine") are kept in
// state.pending and filled in when the interview reaches them; every must-have is still read back.
// A worker's question in the middle of a step gets an answer, then the same question again.

import { AREA_BY_KEY, areaName, distanceKm } from './areas.js';
import { latinName, romanizeName } from './romanize.js';
import {
  extractAge, extractArea, extractChoice, extractCorrectionTarget, extractJoinDate, extractPay,
  extractTopics, extractYesNo, wantsHuman, wantsLater, wantsRepeat, wrongNumber, outsidePune, normalize, DAY_WORDS,
  extractLanguage, extractRoles, extractJobNumber, extractPick, extractKm, extractName, wantsOptOut, WAREHOUSE_ROLES,
  extractJobChange, changedName, changedArea, changedAge, asksAbout,
  aboutQuestions,
  extractHeard, languageRequest, generalQuestions, soundsLikeQuestion, extractNumbers,
} from './extract.js';
import { ROLES, jobVars, joinText, roleName, shiftText, slotText, t, workDaysOf } from './i18n.js';

const JOIN_KEYS = ['today', 'tomorrow', 'dayafter', 'immediately', 'nextweek', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

// Words that make a sentence a question, in Hindi, Marathi, English and Hinglish.
export const QUESTION_WORDS = /\?|कितन|क्या|कब|कहाँ|कहां|कौन|कैसे|किती|काय|कधी|कुठे|कोणत|kitn|\bkya\b|\bkab\b|kahan|kaun|kaise|\bhow\b|\bwhat\b|\bwhen\b|\bwhere\b|\bwhich\b/i;

export const MUST_HAVES = ['distance', 'dates', 'shift', 'aadhaar', 'age', 'read', 'police'];
const STEP_FOR_MUST = { distance: 'area', dates: 'dates', shift: 'shift', aadhaar: 'aadhaar', age: 'age', read: 'read', police: 'police' };
const MUST_FOR_STEP = Object.fromEntries(Object.entries(STEP_FOR_MUST).map(([k, v]) => [v, k]));
// The order the call asks them in. Area comes first (before the job is picked on the hiring line).
const MUST_STEPS = ['area', 'dates', 'shift', 'aadhaar', 'age', 'read', 'police'];
// Yes/no requirements that need no special extraction: the answer is stored as { ok, text }.
const YESNO_MUSTS = new Set(['dates', 'read', 'police']);
// Requirements a job only has when the agency turns them on (the first four are on unless turned off).
const OPT_IN_MUSTS = new Set(['read', 'police']);

const MAX_KM = 10;
const LOW_CONFIDENCE = 0.55;
const AI_CONFIDENCE = 0.7; // a model's reading counts as "fairly sure", never as certain
const MAX_QUESTION_ROUNDS = 1; // answer the worker's question, then go on (no "any other question?" loop)
const MAX_ASIDES = 15; // worker questions / off-topic turns answered mid-step, per call (a safety stop, not a rule)
const ASIDE_STEPS = new Set(['area', 'dates', 'shift', 'aadhaar', 'age', 'read', 'police', 'q1', 'q2', 'q3', 'pay', 'join', 'other_roles', 'travel', 'terms', 'pool', 'offer', 'slot']);
const SCRIPTED_TOPICS = new Set(['pay', 'timing', 'weekly_off', 'pf', 'work', 'location', 'documents', 'food', 'stay']); // answered from the job by prompts.json
// LLM TurnResult names -> the engine's own names.
const INTENT_OF = { ANSWER: 'answer', JOB_QUESTION: 'question', REPEAT_REQUEST: 'repeat', CLARIFICATION_NEEDED: 'unclear', HUMAN_REQUEST: 'human', OFF_TOPIC: 'offtopic', UNCLEAR: 'unclear', JOB_CHANGE: 'change' };
const TOPIC_OF = { work: 'work', pay: 'pay', shift: 'timing', weekly_off: 'weekly_off', location: 'location', pf: 'pf', documents: 'documents', food: 'food', stay: 'stay', other: 'other' };
const STEP_OF_SLOT = { area: 'area', shift_ok: 'shift', aadhaar: 'aadhaar', age: 'age', expected_pay: 'pay', joining_date: 'join', role_q1: 'q1', role_q2: 'q2', role_q3: 'q3' };
const STEP_ORDER = ['language', 'name', 'consent', 'area', 'work', 'pick', 'prefer', 'dates', 'shift', 'aadhaar', 'age', 'read', 'police', 'readback', 'q1', 'q2', 'q3', 'pay', 'join', 'other_roles', 'travel', 'questions', 'terms', 'pool', 'heard', 'slot'];
const COLLECT_STEPS = new Set(['consent', 'area', 'dates', 'shift', 'aadhaar', 'age', 'read', 'police', 'q1', 'q2', 'q3', 'pay', 'join']);

// Progress bar on the call screen has 9 segments.
const PROGRESS = { language: 0, name: 0, consent: 0, area: 1, work: 1, pick: 1, prefer: 1, dates: 2, shift: 2, aadhaar: 2, age: 3, read: 3, police: 3, readback: 3, correct: 3, q1: 4, q2: 4, q3: 4, pay: 5, join: 5, other_roles: 6, travel: 6, questions: 7, terms: 7, terms_which: 7, terms_item: 7, pool: 8, heard: 8, offer: 8, slot: 8, end: 9, g_work: 2, g_exp: 3, g_aadhaar: 4, g_age: 5, g_pay: 6, g_join: 7 };
export const PROGRESS_STEPS = 9;

// Which steps expect a yes/no answer (the UI shows quick-reply buttons for these).
const YESNO_STEPS = new Set(['consent', 'dates', 'shift', 'aadhaar', 'read', 'police', 'readback', 'offer', 'slot', 'other_roles', 'terms', 'terms_item', 'pool', 'g_aadhaar']);

// Kinds of work ("families"): a caller asks for security, not for "security supervisor".
const FAMILY_OF = { security_guard: 'security', security_supervisor: 'security', housekeeping: 'housekeeping', picker: 'warehouse', packer: 'warehouse', loader: 'warehouse', warehouse: 'warehouse', delivery_rider: 'delivery' };
const FAMILIES = ['security', 'housekeeping', 'warehouse', 'delivery'];
// Hiring-line steps where "I want a different job" takes the caller back to the job list. Not the
// steps that ask about other work on purpose (other_roles, pool) or come before a job is chosen.
// Role questions: up to three per job (q1, q2, q3), asked in order after the read-back.
const qIndex = (step) => Number(step.slice(1)) - 1;
const afterQ = (step, job) => (job.questions.length > qIndex(step) + 1 ? `q${qIndex(step) + 2}` : 'pay');
const CHANGE_STEPS = new Set(['pick', 'dates', 'shift', 'aadhaar', 'age', 'read', 'police', 'readback', 'correct', 'q1', 'q2', 'q3', 'pay', 'join', 'travel', 'questions', 'terms', 'offer', 'slot']);

const YES_WORD = { hi: 'हाँ', mr: 'हो', en: 'Yes' };
const NO_WORD = { hi: 'नहीं', mr: 'नाही', en: 'No' };

// ------------------------------------------------------------------ state

/**
 * flow: 'job' (an application or outbound call about one job), 'line' (a caller on the agency's
 * hiring line: no job yet, the call picks one) or 'invite' (a pool worker called about a new job).
 */
export function createState({ job, lang, name, flow = 'job', presetJobId = null, askHeard = false }) {
  const line = flow === 'line' || !job;
  return {
    askHeard, // a direct call to the hiring line: ask once where they heard about the number (analytics)
    lang: lang || 'hi', // every call starts in Hindi; the caller can switch at any time
    flow: line ? 'line' : flow,
    name: (name || '').trim().split(/\s+/)[0] || '',
    jobId: line ? null : job.id,
    originalJobId: line ? null : job.id,
    step: line ? 'language' : 'consent',
    presetJobId: line ? presetJobId : null, // came from a job's link: skip "what work" and the list
    picks: [],
    mode: 'ask', // ask | simpler | yesno
    tries: 0,
    silences: 0,
    returnToReadback: false,
    corrections: 0,
    answers: { topics: [], otherQuestions: [] },
    failed: [],
    review: [],
    human: false,
    offers: [],
    offerIdx: 0,
    rematchJobId: null,
    slot: null,
    slotTry: 0,
    questionRounds: 0,
    endReason: null,
    outcome: null,
    done: false,
  };
}

function currentJob(state, ctx) {
  if (!state.jobId) return null;
  return ctx.jobs.find((j) => j.id === state.jobId) || ctx.job;
}

/** The requirements this job asks about: "must" ones fail the caller, "preferred" ones only lower the rank. */
function enabledMust(job) {
  return MUST_HAVES.filter((m) => {
    if (m === 'dates') return isShortTerm(job);
    const v = job.must_haves?.[m];
    return OPT_IN_MUSTS.has(m) ? !!v : v !== false;
  });
}

export function isShortTerm(job) {
  return !!job && (job.duration === 'temporary' || job.duration === 'event') && !!job.start_date;
}

/** A requirement the agency marked "preferred": a no lowers the rank, it does not fail the caller. */
export function isPreferred(job, must) {
  return job?.must_haves?.[must] === 'preferred';
}

// ------------------------------------------------------------------ messages

function bot(state, key, vars, extra = {}) {
  return {
    speaker: 'bot',
    key,
    step: state.step,
    text: t(key, state.lang, vars),
    text_en: t(key, 'en', vars.__en || vars),
    kind: extra.kind || 'normal',
    expect: extra.expect,
  };
}

/** Builds a bot message from raw strings (used for role questions and the read-back). */
function botRaw(state, key, text, text_en, extra = {}) {
  return { speaker: 'bot', key, step: state.step, text, text_en, kind: extra.kind || 'normal', expect: extra.expect };
}

/** Joins two bot messages into one turn (e.g. "Sorry, I didn't catch that." + the question). */
function combine(a, b) {
  return { ...b, text: `${a.text} ${b.text}`, text_en: `${a.text_en} ${b.text_en}` };
}

function vars(state, ctx, lang) {
  const job = currentJob(state, ctx);
  if (!job) return { company: ctx.agency?.name || 'QuickStaff', name: state.name };
  return { ...jobVars(job, lang, ctx.agency), name: state.name };
}

/** Prompt for the current step and mode. */
export function promptFor(state, ctx) {
  // After answering the caller's question: "shall we continue, or do you have another question?"
  if (state.paused && !NO_PAUSE.has(state.step)) return bot(state, 'continue_ask', {}, { expect: 'free' });
  const msg = promptCore(state, ctx);
  // Hiring line: the greeting is kept short (name, agency, language) so the caller can cut in. The
  // trust line (recorded, never asks for money) comes with the first question after the language.
  if (state.flow === 'line' && !state.trustSaid && state.step !== 'language' && state.step !== 'end') {
    return combine(bot(state, 'trust_line', {}), msg);
  }
  return msg;
}

function promptCore(state, ctx) {
  const job = currentJob(state, ctx);
  const v = vars(state, ctx, state.lang);
  const vEn = vars(state, ctx, 'en');
  const both = { ...v, __en: vEn };
  const expect = YESNO_STEPS.has(state.step) || state.mode === 'yesno' ? 'yesno' : 'free';
  const m = state.mode;
  switch (state.step) {
    case 'language':
      return bot(state, m === 'ask' ? 'line_greet' : 'language_simpler', both, { expect: 'free' });
    case 'name':
      return bot(state, 'name_ask', both, { expect: 'free' });
    case 'work': {
      // Name only the kinds of work this agency has open jobs for right now.
      const fams = familiesOf(openJobs(state, ctx));
      const fv = { ...both, families: familyText(fams, state.lang, 'and'), __en: { ...vEn, families: familyText(fams, 'en', 'and') } };
      return bot(state, !fams.length ? 'work_ask_none' : m === 'ask' ? 'work_ask' : 'work_simpler', fv, { expect: 'free' });
    }
    case 'prefer':
      return preferMessage(state, ctx);
    // General profile (no job wanted from the list): what work, past work, Aadhaar, age, pay, start.
    case 'g_work':
      return bot(state, m === 'ask' ? 'gen_work_ask' : 'gen_work_simpler', both, { expect: 'free' });
    case 'g_exp':
      return bot(state, m === 'ask' ? 'gen_exp_ask' : 'gen_exp_simpler', both, { expect: 'free' });
    case 'g_aadhaar':
      return bot(state, m === 'ask' ? 'aadhaar_ask' : 'aadhaar_simpler', both, { expect: 'yesno' });
    case 'g_age':
      return bot(state, m === 'ask' ? 'age_ask' : 'age_simpler', both, { expect: 'free' });
    case 'g_pay': {
      const day = generalPayUnit(state) === 'day';
      return bot(state, m === 'ask' ? (day ? 'pay_ask_day' : 'pay_ask') : (day ? 'pay_simpler_day' : 'pay_simpler'), both, { expect: 'free' });
    }
    case 'g_join':
      return bot(state, m === 'ask' ? 'join_ask' : 'join_simpler', both, { expect: 'free' });
    case 'pick':
      return pickMessage(state, ctx);
    case 'other_roles': {
      // Name the other kinds of work this agency has open, not a fixed list.
      const fams = familiesOf(openJobs(state, ctx)).filter((f) => f !== familyOf(job?.role_key)).slice(0, 3);
      if (!fams.length) return bot(state, 'other_roles_ask', both, { expect });
      const fv = { ...both, families: familyText(fams, state.lang, 'or'), __en: { ...vEn, families: familyText(fams, 'en', 'or') } };
      return bot(state, 'other_roles_ask_list', fv, { expect });
    }
    case 'travel':
      return bot(state, m === 'yesno' ? 'travel_yesno' : 'travel_ask', both, { expect });
    case 'terms':
      return bot(state, m === 'ask' ? 'terms_ask' : 'terms_simpler', both, { expect, kind: 'terms' });
    case 'terms_which':
      return bot(state, 'terms_which', both, { expect: 'free' });
    case 'terms_item':
      return bot(state, `terms_line_${state.termsItem || 'pay'}`, both, { expect, kind: 'terms' });
    case 'pool':
      return bot(state, 'pool_ask', both, { expect });
    case 'heard':
      return bot(state, 'heard_ask', both, { expect: 'free' });
    case 'consent':
      if (state.flow === 'invite' && m === 'ask') return bot(state, 'invite_greet', both, { expect });
      return bot(state, m === 'ask' ? 'greet' : 'greet_simpler', both, { expect });
    case 'area':
      return bot(state, m === 'ask' ? 'area_ask' : m === 'simpler' ? 'area_simpler' : 'area_yesno', both, { expect });
    case 'shift':
      return bot(state, m === 'ask' ? 'shift_ask' : 'shift_simpler', both, { expect });
    case 'aadhaar':
      return bot(state, m === 'ask' ? 'aadhaar_ask' : 'aadhaar_simpler', both, { expect });
    case 'dates':
    case 'read':
    case 'police':
      return bot(state, `${state.step}_${m === 'ask' ? 'ask' : 'simpler'}`, both, { expect });
    case 'age':
      return bot(state, m === 'ask' ? 'age_ask' : m === 'simpler' ? 'age_simpler' : job.age_max ? 'age_yesno_range' : 'age_yesno', both, { expect });
    case 'readback':
      return m === 'ask' ? readbackMessage(state, ctx) : bot(state, 'readback_simpler', both, { expect, kind: 'readback' });
    case 'correct':
      return bot(state, 'correct_which', both, { expect: 'free' });
    case 'q1':
    case 'q2':
    case 'q3': {
      const q = job.questions[qIndex(state.step)];
      if (m !== 'ask') return bot(state, 'q_simpler', both, { expect });
      return botRaw(state, state.step, q[state.lang] || q.en, q.en, { expect });
    }
    case 'pay': {
      // A job paid by the day asks the daily amount (a one-night event is not paid by the month).
      const day = job?.pay_unit === 'day';
      return bot(state, m === 'ask' ? (day ? 'pay_ask_day' : 'pay_ask') : (day ? 'pay_simpler_day' : 'pay_simpler'), both, { expect });
    }
    case 'join':
      return bot(state, m === 'ask' ? 'join_ask' : m === 'simpler' ? 'join_simpler' : 'join_yesno', both, { expect });
    case 'questions':
      return bot(state, state.questionRounds === 0 ? 'questions_ask' : 'questions_more', both, { expect: 'free' });
    case 'offer':
      return offerMessage(state, ctx, state.offerIdx === 0 ? 'offer' : 'offer_another');
    case 'slot': {
      // First turn names the first one or two slots; after a "no", offer the next slot in turn.
      const slots = job.slots || [];
      if (state.slotTry === 0) return bot(state, slots.length > 1 ? 'slot_offer' : 'slot_offer_one', both, { expect });
      const next = slots[state.slotTry];
      const vNext = { ...v, slot2: slotText(next, state.lang), __en: { ...vEn, slot2: slotText(next, 'en') } };
      return bot(state, 'slot_second', vNext, { expect });
    }
    default:
      return null;
  }
}

function readbackMessage(state, ctx) {
  const job = currentJob(state, ctx);
  const build = (lang) => {
    const v = vars(state, ctx, lang);
    const a = state.answers;
    const parts = [];
    const only = state.readbackOnly;
    for (const must of enabledMust(job)) {
      if (only && must !== only) continue;
      if (YESNO_MUSTS.has(must) && a[must] && a[must].ok !== null && a[must].ok !== undefined) parts.push(t(`rb_${must}_${a[must].ok ? 'yes' : 'no'}`, lang, v));
      if (must === 'distance' && a.area) {
        if (a.area.key) parts.push(t('rb_area', lang, { candArea: areaName(a.area.key, lang) }));
        else if (a.area.near !== null && a.area.near !== undefined) parts.push(t(a.area.near ? 'rb_area_near' : 'rb_area_far', lang));
      }
      if (must === 'shift' && a.shift && a.shift.ok !== null) parts.push(t(a.shift.ok ? 'rb_shift_yes' : 'rb_shift_no', lang, v));
      if (must === 'aadhaar' && a.aadhaar && a.aadhaar.has !== null) parts.push(t(a.aadhaar.has ? 'rb_aadhaar_yes' : 'rb_aadhaar_no', lang));
      if (must === 'age' && a.age) {
        if (a.age.value) parts.push(t('rb_age', lang, { age: a.age.value }));
        else if (a.age.adult !== null && a.age.adult !== undefined) parts.push(t(a.age.adult ? 'rb_age_adult' : 'rb_age_minor', lang, v));
      }
    }
    const and = t('rb_and', lang);
    const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} ${and} ${parts[parts.length - 1]}` : parts[0] || '';
    const stop = lang === 'hi' ? '।' : '.';
    return `${t('rb_prefix', lang)} ${list}${stop} ${t('rb_suffix', lang)}`;
  };
  return botRaw(state, 'readback', build(state.lang), build('en'), { kind: 'readback', expect: 'yesno' });
}

/** Open jobs a hiring-line caller can be offered (this agency's, in the call's language). */
function openJobs(state, ctx) {
  return ctx.jobs.filter((j) => j.status === 'open' && (!j.languages || j.languages.includes(state.lang)));
}

/** Kind of work of a role key ("security_supervisor" -> "security"). */
export function familyOf(roleKey) {
  return FAMILY_OF[roleKey] || roleKey;
}

function familiesOf(jobs) {
  const set = new Set(jobs.map((j) => familyOf(j.role_key)));
  return [...FAMILIES.filter((f) => set.has(f)), ...[...set].filter((f) => !FAMILIES.includes(f))];
}

/** "security, housekeeping and warehouse" in the call's language. */
function familyText(fams, lang, joiner) {
  const names = fams.map((f) => (FAMILIES.includes(f) ? t(`family_${f}`, lang) : (lang === 'en' ? roleName(f, lang).toLowerCase() : roleName(f, lang))));
  if (names.length < 2) return names[0] || '';
  const word = joiner === 'or' ? t('family_or', lang) : t('rb_and', lang);
  return `${names.slice(0, -1).join(', ')} ${word} ${names[names.length - 1]}`;
}

/** Nearest first, at most 3. */
function rankJobs(state, jobs) {
  const home = AREA_BY_KEY[state.answers.area?.key];
  return jobs
    .map((j) => ({ j, km: home ? distanceKm(home, AREA_BY_KEY[j.area_key]) ?? 99 : 99 }))
    // Nearest first; at the same distance the newest job (highest number) first, so a job just posted is read out first.
    .sort((a, b) => a.km - b.km || String(b.j.number || '').localeCompare(String(a.j.number || '')))
    .slice(0, 3)
    .map(({ j }) => j.id);
}

/** Open jobs for a hiring-line caller: the work they named (or any), nearest first, at most 3. */
export function matchJobs(state, ctx, roles = []) {
  const want = new Set(roles.filter((r) => r !== 'any').map(familyOf));
  const open = openJobs(state, ctx);
  const named = want.size ? open.filter((j) => want.has(familyOf(j.role_key))) : [];
  return named.length ? rankJobs(state, named) : rankJobs(state, open);
}

/**
 * The jobs read out that these words name, best match first: work and area both named beats work
 * alone, which beats area alone ("वाकड वाली सिक्योरिटी" is the Wakad security job, not another Wakad job).
 */
function namedJobs(jobs, text) {
  const roles = extractRoles(text).filter((r) => r !== 'any');
  const area = extractArea(text).value;
  const roleHit = (j) => roles.length > 0 && (roles.includes(j.role_key) || roles.map(familyOf).includes(familyOf(j.role_key))
    || (roles.includes('warehouse') && WAREHOUSE_ROLES.includes(j.role_key)) || (roles.includes('security_guard') && j.role_key === 'security_supervisor'));
  const areaHit = (j) => !!area && j.area_key === area;
  return jobs
    .map((j, i) => ({ j, i, score: (roleHit(j) ? 2 : 0) + (areaHit(j) ? 1 : 0) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i);
}

/** The one job the words name best, or null when none (or two equally) fit. */
function bestNamed(jobs, text) {
  const hits = namedJobs(jobs, text);
  return hits.length && (hits.length === 1 || hits[0].score > hits[1].score) ? hits[0].j : null;
}

/** "We have no X jobs, only Y. Want one of those, or tell me the work you want." */
function preferMessage(state, ctx) {
  const p = state.prefer || {};
  const fams = p.families || familiesOf((p.picks || []).map((id) => ctx.jobs.find((j) => j.id === id)).filter(Boolean));
  const mk = (lang) => ({ families: familyText(fams, lang, 'and'), wanted: familyText(p.want || [], lang, 'or') });
  if (state.mode !== 'ask') {
    const simple = (lang) => ({ families: familyText(fams, lang, 'or') });
    return bot(state, 'prefer_simpler', { ...simple(state.lang), __en: simple('en') }, { expect: 'free' });
  }
  return bot(state, p.want?.length ? 'nomatch_named' : 'nomatch_other', { ...mk(state.lang), __en: mk('en') }, { expect: 'free' });
}

function pickMessage(state, ctx) {
  const jobs = state.picks.map((id) => ctx.jobs.find((j) => j.id === id)).filter(Boolean);
  const item = (j, lang) => t('pick_item', lang, jobVars(j, lang, ctx.agency));
  // Jobs are read and picked by their work (and area when two are the same work), never by number.
  const twice = (j) => jobs.filter((o) => o.role_key === j.role_key).length > 1;
  const nameOf = (j, lang) => (twice(j) ? `${roleName(j.role_key, lang)} ${t('pick_name_area', lang, { area: areaName(j.area_key, lang) })}` : roleName(j.role_key, lang));
  const mk = (lang) => ({ ...jobVars(jobs[0], lang, ctx.agency), count: jobs.length, list: jobs.map((j) => item(j, lang)).join(' '), names: jobs.map((j) => nameOf(j, lang)).join(`, `) });
  if (jobs.length === 1) return bot(state, 'pick_one', { ...mk(state.lang), __en: mk('en') }, { expect: 'yesno', kind: 'jobs' });
  const key = state.mode === 'ask' ? 'pick_list' : 'pick_simpler';
  const msg = bot(state, key, { ...mk(state.lang), __en: mk('en') }, { expect: 'free', kind: 'jobs' });
  return { ...msg, jobs: jobs.map((j) => j.id) };
}

/** Next step once a hiring-line caller has a job: the remaining must-haves (area is already known). */
function stepAfterPick(job) {
  const rest = MUST_STEPS.slice(1).filter((st) => enabledMust(job).includes(MUST_FOR_STEP[st]));
  if (rest.length) return rest[0];
  if (enabledMust(job).includes('distance')) return 'readback';
  return job.questions?.length ? 'q1' : 'pay';
}

function offerMessage(state, ctx, key) {
  const alt = ctx.jobs.find((j) => j.id === state.offers[state.offerIdx]);
  const mk = (lang) => ({
    altRole: roleName(alt.role_key, lang),
    altArea: areaName(alt.area_key, lang),
    altKm: distanceKm(AREA_BY_KEY[state.answers.area?.key], AREA_BY_KEY[alt.area_key]) ?? '',
    altShift: shiftText(alt, lang),
  });
  return bot(state, key, { ...mk(state.lang), __en: mk('en') }, { expect: 'yesno' });
}

// ------------------------------------------------------------------ flow helpers

function goTo(state, step) {
  state.step = step;
  state.paused = false;
  state.mode = 'ask';
  state.tries = 0;
}

/** Next step after a must-have step (or straight back to the read-back after a correction). */
function nextAfterMust(state, ctx) {
  if (state.flow === 'line' && !state.jobId && state.step === 'area') {
    const preset = state.presetJobId && ctx.jobs.find((j) => j.id === state.presetJobId && j.status === 'open');
    if (!preset) return goTo(state, 'work');
    state.jobId = preset.id;
    state.originalJobId = preset.id;
    if (state.answers.area?.key) state.answers.area.km = distanceKm(AREA_BY_KEY[state.answers.area.key], AREA_BY_KEY[preset.area_key]);
    return goTo(state, stepAfterPick(preset));
  }
  if (state.returnToReadback) {
    // After a correction, read back only the answer that changed.
    state.returnToReadback = false;
    state.readbackOnly = MUST_FOR_STEP[state.step] || null;
    return goTo(state, 'readback');
  }
  const job = currentJob(state, ctx);
  const order = MUST_STEPS.filter((s) => enabledMust(job).includes(MUST_FOR_STEP[s]));
  const idx = order.indexOf(state.step);
  goTo(state, idx >= 0 && idx < order.length - 1 ? order[idx + 1] : 'readback');
}

function firstMustStep(job) {
  const order = MUST_STEPS.filter((s) => enabledMust(job).includes(MUST_FOR_STEP[s]));
  return order[0] || (job.questions?.length ? 'q1' : 'pay');
}

/** Escalates the retry ladder. Returns false when we should give up on this step. */
function escalate(state, hasYesNoFallback) {
  state.tries += 1;
  if (state.tries === 1) state.mode = 'simpler';
  else if (state.tries === 2 && hasYesNoFallback) state.mode = 'yesno';
  else return false; // asked twice (or the yes/no fallback was tried): move on, never a loop
  return true;
}

// Which line of the job read-back the worker says is not okay.
const TERMS_ITEMS = [
  ['pay', /pay|salary|money|rupee|पगार|तनख्वाह|तनखा|पैसे|सैलरी|वेतन|रुपय/i],
  ['shift', /shift|time|timing|night|hour|शिफ्ट|समय|टाइम|वेळ|रात|दिवसपाळी|रात्रपाळी|घंटे|तास/i],
  ['days', /day|week|off|leave|holiday|दिन|दिवस|छुट्टी|सुट्टी|हफ्त|हफ़्त|आठवड|तारीख/i],
];
export function termsItem(text) {
  const hit = TERMS_ITEMS.find(([, re]) => re.test(String(text || '')));
  return hit ? hit[0] : null;
}
const TERMS_REVIEW = { pay: 'Did not accept the pay', shift: 'Did not accept the shift', days: 'Did not accept the work days' };
function termsRefused(s, messages, item, at, text) {
  s.answers.terms = { ok: false, at, text, item };
  addReview(s, TERMS_REVIEW[item] || 'Did not accept the pay, shift or days');
  messages.push(bot(s, 'terms_no', {}));
  goTo(s, 'pool');
}

// Steps whose answer decides something (a must-have, the read-back, consent, a booked slot).
const DECIDING = new Set(['language', 'work', 'pick', 'area', 'dates', 'shift', 'aadhaar', 'age', 'read', 'police', 'readback', 'terms', 'consent', 'slot']);
/**
 * The input for a step the phone agent did not capture, when its answers are replayed. A deciding step
 * gets silence (never a "no" that fails a must-have, never an invented "yes"); anything else is "not given",
 * which a yes-or-no step hears as no (no consent for other jobs, no other job offered).
 */
export function missingAnswer(step, confidence = 0.9) {
  return DECIDING.has(step) ? { silence: true } : { text: 'not given', confidence };
}

function addReview(state, reason) {
  if (!state.review.includes(reason)) state.review.push(reason);
}

/** After the read-back: decide must-haves, then go on to the role questions or to other jobs. */
function finishReadback(s, ctx, messages, job, lang, { confirmed = true } = {}) {
  if (confirmed) s.answers.readbackConfirmed = true;
  s.readbackOnly = null;
  const { failed } = evaluateMustHaves(s, job);
  s.failed = failed;
  if (!failed.length) return goTo(s, job.questions?.length ? 'q1' : 'pay');
  const reasonVars = (l) => ({ reason: t(`reason_${failed[0]}`, l, vars(s, ctx, l)) });
  const sorry = bot(s, 'notfit', { ...reasonVars(lang), __en: reasonVars('en') });
  s.offers = findOffers(s, ctx);
  goTo(s, s.offers.length ? 'offer' : 'pool');
  messages.push(combine(sorry, promptFor(s, ctx)));
}

/** "How far can you travel?" is only asked when the caller's area is not known. */
function travelOrQuestions(s) {
  return s.answers.area?.key ? 'questions' : 'travel';
}

/** Decides which must-haves failed, based on the confirmed answers. */
export function evaluateMustHaves(state, job) {
  const a = state.answers;
  const failed = [];
  const missedPreferred = [];
  const evidence = {};
  for (const must of enabledMust(job)) {
    if (YESNO_MUSTS.has(must)) {
      const pass = a[must]?.ok ?? null;
      evidence[must] = { pass };
      if (pass === false) failed.push(must);
      if (pass === null) addReview(state, `${MUST_LABEL[must]} answer unclear`);
    }
    if (must === 'distance') {
      const km = a.area?.key ? distanceKm(AREA_BY_KEY[a.area.key], AREA_BY_KEY[job.area_key]) : null;
      const pass = km !== null ? km <= (job.max_km || MAX_KM) : a.area?.near ?? null;
      evidence.distance = { pass, km, area: a.area?.key || null };
      if (pass === false) failed.push('distance');
      if (pass === null) addReview(state, 'Area unclear');
    }
    if (must === 'shift') {
      const pass = a.shift?.ok ?? null;
      evidence.shift = { pass };
      if (pass === false) failed.push('shift');
      if (pass === null) addReview(state, 'Shift answer unclear');
    }
    if (must === 'aadhaar') {
      const pass = a.aadhaar?.has ?? null;
      evidence.aadhaar = { pass };
      if (pass === false) failed.push('aadhaar');
      if (pass === null) addReview(state, 'Aadhaar answer unclear');
    }
    if (must === 'age') {
      const min = job.age_min || 18;
      const pass = a.age?.value ? a.age.value >= min && (!job.age_max || a.age.value <= job.age_max) : a.age?.adult ?? null;
      evidence.age = { pass, value: a.age?.value ?? null };
      if (pass === false) failed.push('age');
      if (pass === null) addReview(state, 'Age unclear');
    }
  }
  // Preferred requirements are asked and shown, but a "no" does not make the caller not fit.
  for (const must of [...failed]) {
    if (!isPreferred(job, must)) continue;
    failed.splice(failed.indexOf(must), 1);
    missedPreferred.push(must);
  }
  for (const must of Object.keys(evidence)) if (isPreferred(job, must)) evidence[must].preferred = true;
  return { failed, evidence, missedPreferred };
}

const MUST_LABEL = { dates: 'Dates', read: 'Reading', police: 'Police verification' };

/** Up to two other open jobs this candidate already qualifies for, nearest first. */
export function findOffers(state, ctx) {
  const a = state.answers;
  const home = AREA_BY_KEY[a.area?.key];
  if (!home) return [];
  const origin = ctx.jobs.find((j) => j.id === state.originalJobId);
  return ctx.jobs
    .filter((j) => j.id !== state.originalJobId && j.status === 'open' && (j.languages || []).includes(state.lang))
    .map((j) => ({ j, km: distanceKm(home, AREA_BY_KEY[j.area_key]) }))
    .filter(({ j, km }) => {
      const m = j.must_haves || {};
      if (m.distance !== false && km > (j.max_km || MAX_KM)) return false;
      if (m.aadhaar !== false && a.aadhaar?.has === false) return false;
      if (m.age !== false && (a.age?.value ? a.age.value < (j.age_min || 18) || (j.age_max && a.age.value > j.age_max) : a.age?.adult === false)) return false;
      if (a.shift?.ok === false && j.shift_type === origin?.shift_type) return false;
      return true;
    })
    .sort((x, y) => x.km - y.km)
    .slice(0, 2)
    .map(({ j }) => j.id);
}

/** "Shall we continue?" -> "no": they can call this number any time for jobs. The call ends. */
function stopHere(s, ctx, candidate, messages) {
  candidate.text_en = candidate.text_en || 'Does not want to continue.';
  messages.push({ ...bot(s, 'call_back_anytime', vars(s, ctx, s.lang)), kind: 'end', fixed: true });
  finish(s, 'stopped');
  return { state: s, candidate, messages, done: true };
}

function finish(state, endReason) {
  state.endReason = endReason;
  state.done = true;
  state.step = 'end';
  state.outcome = computeOutcome(state);
}

export function computeOutcome(state) {
  if (state.human) return 'review';
  if (state.endReason === 'opt_out' || state.endReason === 'no_jobs' || state.endReason === 'wrong_number') return 'not_fit';
  if (state.endReason === 'declined' && state.flow === 'invite') return 'not_fit'; // not interested in this job
  if (state.endReason === 'silence' || state.endReason === 'declined' || state.endReason === 'later' || state.endReason === 'stopped') return 'callback';
  if (state.rematchJobId) return 'rematched';
  if (state.failed.length) return 'not_fit';
  if (state.review.length) return 'review';
  return 'fit';
}

/** Pre-written answers to the worker's questions (pay, timing, weekly off, PF; the rest are noted). */
function topicReply(s, ctx, topics, text = '', forJob = null) {
  const job = forJob || currentJob(s, ctx);
  const keys = [];
  for (const topic of topics) {
    if (topic !== 'other' && !s.answers.topics.includes(topic)) s.answers.topics.push(topic);
    const allWeek = job.weekly_off === false || workDaysOf(job).length >= 7;
    const weeklyOff = allWeek ? 'topic_weekly_off_none' : job.weekly_off === true ? 'topic_weekly_off_yes' : job.days_month ? 'topic_weekly_off_month' : 'topic_weekly_off';
    const key = topic === 'pf' ? (job.pf ? (job.esic ? 'topic_pf_esic' : 'topic_pf_yes') : 'topic_pf_no')
      : topic === 'weekly_off' ? weeklyOff
        : topic === 'food' && typeof job.food === 'boolean' ? (job.food ? 'topic_food_yes' : 'topic_food_no')
          : topic === 'stay' && typeof job.room === 'boolean' ? (job.room ? 'topic_stay_yes' : 'topic_stay_no')
            : ['pay', 'timing', 'work', 'location', 'documents'].includes(topic) ? `topic_${topic}` : 'topic_other';
    if (!keys.includes(key)) keys.push(key);
  }
  // Not in the job record ("I will ask the agency"): the question goes to the agency.
  if (keys.includes('topic_other') && text && !s.answers.otherQuestions.includes(text)) s.answers.otherQuestions.push(text);
  const duties = (l) => ROLES[job.role_key]?.description?.[l] || ROLES[job.role_key]?.description?.en || '';
  const jv = (l) => (forJob ? { ...jobVars(job, l, ctx.agency), name: s.name } : vars(s, ctx, l));
  const v = { ...jv(s.lang), duties: duties(s.lang), __en: { ...jv('en'), duties: duties('en') } };
  let msg = bot(s, keys[0] || 'topic_other', v);
  for (const k of keys.slice(1)) msg = combine(msg, bot(s, k, v));
  return msg;
}

/** Re-checks the model's reading (defence in depth: the server already sanitised it). */
function cleanAi(ai) {
  if (!ai || typeof ai !== 'object') return null;
  return {
    intent: ai.intent || 'unclear',
    yes_no: ai.yes_no === 'yes' || ai.yes_no === 'no' ? ai.yes_no : 'unclear',
    area: AREA_BY_KEY[ai.area] ? ai.area : null,
    number: Number.isInteger(ai.number) ? ai.number : null,
    join: JOIN_KEYS.includes(ai.join) ? ai.join : null,
    topics: Array.isArray(ai.topics) ? ai.topics.filter((t) => typeof t === 'string') : [],
  };
}

/** The LLM TurnResult's reading of the *current* step, in the same shape as input.ai. */
function aiFromTurn(turn, step) {
  const sl = turn.slots || {};
  const ai = {
    intent: INTENT_OF[turn.intent] || 'unclear',
    yes_no: 'unclear', area: null, number: null, join: null,
    topics: turn.intent === 'JOB_QUESTION' ? [TOPIC_OF[turn.topic] || 'other'] : [],
  };
  if (step === 'shift' && sl.shift_ok) ai.yes_no = sl.shift_ok.ok ? 'yes' : 'no';
  if (step === 'aadhaar' && sl.aadhaar) ai.yes_no = sl.aadhaar.has ? 'yes' : 'no';
  if (step === 'area' && AREA_BY_KEY[sl.area?.key]) ai.area = sl.area.key;
  if (step === 'age' && Number.isInteger(sl.age?.value)) ai.number = sl.age.value;
  if (step === 'pay' && Number.isInteger(sl.expected_pay?.value)) ai.number = sl.expected_pay.value;
  if (step === 'join' && JOIN_KEYS.includes(sl.joining_date?.key)) ai.join = sl.joining_date.key;
  return ai;
}

/** Keeps details the worker gave ahead of time, for steps the interview has not reached yet. */
function rememberAhead(s, turn, job) {
  if (!COLLECT_STEPS.has(s.step)) return;
  const here = STEP_ORDER.indexOf(s.step);
  for (const [name, value] of Object.entries(turn.slots || {})) {
    const step = STEP_OF_SLOT[name];
    if (!step || STEP_ORDER.indexOf(step) <= here || s.answers[step]) continue;
    if (MUST_FOR_STEP[step] && !enabledMust(job).includes(MUST_FOR_STEP[step])) continue;
    s.pending = { ...(s.pending || {}), [step]: value };
  }
}

/** Fills in steps the worker already answered ahead of time, without asking again. */
function applyPending(s, ctx) {
  const job = currentJob(s, ctx);
  if (!job) return;
  for (let guard = 0; guard < 8 && !s.done && s.mode === 'ask'; guard++) {
    const p = s.pending?.[s.step];
    if (!p) return;
    delete s.pending[s.step];
    switch (s.step) {
      case 'area':
        s.answers.area = { key: p.key, near: null, text: p.text, km: distanceKm(AREA_BY_KEY[p.key], AREA_BY_KEY[job.area_key]) };
        nextAfterMust(s, ctx);
        break;
      case 'shift': s.answers.shift = { ok: p.ok, text: p.text }; nextAfterMust(s, ctx); break;
      case 'aadhaar': s.answers.aadhaar = { has: p.has, text: p.text }; nextAfterMust(s, ctx); break;
      case 'dates': case 'read': case 'police': s.answers[s.step] = { ok: p.ok, text: p.text }; nextAfterMust(s, ctx); break;
      case 'age': s.answers.age = { value: p.value, adult: p.value >= 18, text: p.text }; nextAfterMust(s, ctx); break;
      case 'q1':
      case 'q2':
      case 'q3': {
        const q = job.questions[qIndex(s.step)];
        s.answers[s.step] = { text: p.text, text_en: p.text_en, unclear: false, label: q.label };
        goTo(s, afterQ(s.step, job));
        break;
      }
      case 'pay': s.answers.pay = { value: p.value, text: p.text }; goTo(s, 'join'); break;
      case 'join': s.answers.join = { key: p.key, text: p.text }; goTo(s, 'other_roles'); break;
      case 'other_roles': s.answers.otherRoles = p; goTo(s, travelOrQuestions(s)); break;
      case 'travel': s.answers.travel = p; goTo(s, 'questions'); break;
      default: return;
    }
  }
}

/** Did the rules already find something usable for this step? (Then the answer is not an aside.) */
function rulesHeardAnswer(s, text, lang, unit = 'month') {
  const yn = extractYesNo(text);
  const ynHit = yn.value !== null || yn.confidence > 0;
  if (s.mode === 'yesno') return ynHit;
  switch (s.step) {
    case 'area': return !!extractArea(text).value;
    case 'age': return !!extractAge(text, lang).value;
    case 'pay': return !!extractPay(text, lang, unit).value;
    case 'join': return !!extractJoinDate(text).value;
    case 'slot': return ynHit || extractChoice(text, [[], []]) !== null || !!extractJoinDate(text).value;
    case 'q1': case 'q2': case 'q3': return false; // free answers: only the model can tell an answer from a question
    default: return ynHit;
  }
}

/** English gloss for a candidate answer when no translation service is available. */
function gloss(step, extracted, text, lang) {
  if (lang === 'en') return text;
  if (!extracted) return null;
  if (typeof extracted.value === 'boolean') return extracted.value ? 'Yes.' : 'No.';
  if (step === 'area' && extracted.value) return `${areaName(extracted.value, 'en')}.`;
  if (step === 'age' && extracted.value) return `${extracted.value} years old.`;
  if (step === 'pay' && extracted.value) return `₹${Number(extracted.value).toLocaleString('en-IN')} a month.`;
  if (step === 'join' && extracted.value) return `${joinText(extracted.value)}.`;
  return null;
}

/**
 * A hiring-line caller has named the work they want (or not wanted): read out up to 3 matching
 * jobs. When none match, say which kinds of work are open and let them pick one of those or tell
 * us what they want (step "prefer"). With no open job at all, go to pool consent.
 */
function startPick(s, ctx, roles, messages, { exclude = [], skip = [] } = {}) {
  const want = [...new Set(roles.filter((r) => r !== 'any').map(familyOf))];
  const out = new Set(exclude.map(familyOf));
  const open = openJobs(s, ctx).filter((j) => !skip.includes(j.id));
  const allowed = open.filter((j) => !out.has(familyOf(j.role_key)));
  const matching = want.length ? allowed.filter((j) => want.includes(familyOf(j.role_key))) : allowed;
  s.answers.work = { ...(s.answers.work || {}), roles: want.length ? want : s.answers.work?.roles || roles, excluded: [...out] };
  if (matching.length) {
    s.prefer = null;
    s.picks = rankJobs(s, matching);
    goTo(s, 'pick');
    return;
  }
  // Nothing they asked for. Offer what is open (even the kind they turned down: they may still want it).
  const offer = open.length ? open : openJobs(s, ctx);
  if (!offer.length) {
    messages.push(bot(s, 'no_jobs', {}));
    startGeneral(s, messages);
    return;
  }
  s.prefer = { want, picks: rankJobs(s, offer), families: familiesOf(offer) };
  goTo(s, 'prefer');
}

/**
 * The caller wants none of the jobs read out (or there are none): the general profile. A few short
 * questions about the worker, saved to the Kaamyab network, then consent to be called. Questions
 * already answered earlier in the call are skipped.
 */
function startGeneral(s, messages) {
  s.noJob = true;
  s.general = true;
  s.jobId = null;
  s.prefer = null;
  messages.push(bot(s, 'gen_intro', {}));
  goTo(s, nextGeneral(s));
}

/** Day-paid work (banquet, events) is asked per day in the general profile too. */
function generalPayUnit(s) {
  // The role words they said ("बैंक्वेट सर्वर"), before they are grouped into families.
  const said = extractRoles(s.answers.wantedWork?.text || '').filter((r) => r !== 'any');
  const roles = said.length ? said : s.answers.wantedWork?.roles?.length ? s.answers.wantedWork.roles : (s.answers.work?.roles || []).filter((r) => r !== 'any');
  return roles.length && roles.every((r) => ROLES[r]?.defaults?.pay_unit === 'day') ? 'day' : 'month';
}

const GENERAL_STEPS = ['g_work', 'g_exp', 'g_aadhaar', 'g_age', 'g_pay', 'g_join'];
/** The next general-profile question not answered yet (pool consent when all are done). */
function nextGeneral(s) {
  const a = s.answers;
  const known = {
    g_work: !!(a.wantedWork || (a.work?.roles || []).some((r) => r !== 'any')),
    g_exp: !!a.experience,
    g_aadhaar: a.aadhaar?.has === true || a.aadhaar?.has === false || !!a.aadhaar?.skipped,
    g_age: !!(a.age?.value || a.age?.skipped),
    g_pay: !!(a.pay?.value || a.pay?.skipped),
    g_join: !!(a.join?.key || a.join?.skipped),
  };
  const after = GENERAL_STEPS.indexOf(s.step);
  return GENERAL_STEPS.find((st, i) => i > after && !known[st]) || 'pool';
}

// "Any other jobs?" at the job list: the open jobs not read out yet, never "none of these".
const OTHER_JOBS = /(^| )(other|another|more|aur|और|दूसरी|दूसरा|दूसरे|dusri|dusra|doosri|अन्य|बाकी|baaki|baki|दुसरी|दुसरं|दुसरे|आणखी|anakhi|aankhi|इतर|itar)( (koi|कोई|kuch|कुछ|काही|kahi|any))? (job|jobs|naukri|naukriyan|kaam|work|नौकरी|नौकरियाँ|नौकरियां|जॉब|जॉब्स|काम|नोकरी|नोकऱ्या|options?)( |$)|(^| )any ?other( |$)/;

/** "Any other jobs?" at the list: the open jobs not read out yet, or "no others right now" and the list again. */
function otherJobs(s, ctx) {
  const rest = openJobs(s, ctx).filter((j) => !j.private && !s.picks.includes(j.id) && !(s.seenPicks || []).includes(j.id));
  s.seenPicks = [...new Set([...(s.seenPicks || []), ...(s.picks || [])])];
  s.aboutJob = null;
  if (!rest.length) return combine(bot(s, 'pick_no_more', {}), pickMessage(s, ctx));
  s.picks = rankJobs(s, rest);
  return pickMessage(s, ctx);
}

// "None of these" at the job list (Hindi, Marathi, English, and romanised).
const NONE_OF_THESE = /(^| )(कोई नहीं|कोई भी नहीं|इनमें से कोई नहीं|इनमे से कोई नहीं|नहीं चाहिए|कोणतीच नाही|कोणतीही नाही|यापैकी नाही|यापैकी कोणतीच नाही|नको|none|none of these|none of them|koi nahi|koi bhi nahi|koi nahin|nahi chahiye|kontich nahi|nako)( |$)/;

/**
 * The caller wants a different job (or kind of work) than the one being discussed or the ones just
 * read out. Forget everything that belonged to that job, keep what is about the worker (Aadhaar,
 * age, pay, join date...) to be filled in again without asking, and read out other jobs.
 */
function switchJob(s, ctx, change, text, messages) {
  const leaving = s.jobId;
  if (leaving) s.declinedJobs = [...new Set([...(s.declinedJobs || []), leaving])];
  s.switches = [...(s.switches || []), { from: leaving || null, step: s.step, text }];
  const keep = {};
  const a = s.answers;
  if (a.aadhaar && a.aadhaar.has !== null && a.aadhaar.has !== undefined) keep.aadhaar = { has: a.aadhaar.has, text: a.aadhaar.text };
  if (a.age?.value) keep.age = { value: a.age.value, text: a.age.text };
  if (a.pay?.value) keep.pay = { value: a.pay.value, text: a.pay.text };
  if (a.join?.key) keep.join = { key: a.join.key, text: a.join.text };
  if (a.otherRoles && a.otherRoles.ok !== null && a.otherRoles.ok !== undefined) keep.other_roles = a.otherRoles;
  if (a.travel) keep.travel = a.travel;
  const pending = { ...(s.pending || {}) };
  for (const k of ['shift', 'q1', 'q2', 'q3']) delete pending[k];
  s.pending = { ...pending, ...keep };
  for (const k of ['shift', 'aadhaar', 'age', 'readbackConfirmed', 'q1', 'q2', 'q3', 'pay', 'join', 'otherRoles', 'travel', 'terms']) delete a[k];
  Object.assign(s, { jobId: null, originalJobId: null, failed: [], review: [], offers: [], offerIdx: 0, rematchJobId: null, slot: null, slotTry: 0, returnToReadback: false, corrections: 0, noJob: false, questionRounds: 0 });
  // Asked for others while the list was being read: the jobs already read out are skipped, so the
  // next nearest ones come up (with more than 3 open jobs of a kind, all of them can be reached).
  if (s.step === 'pick') s.seenPicks = [...new Set([...(s.seenPicks || []), ...(s.picks || [])])];
  messages.push(bot(s, 'switch_ack', {}));
  startPick(s, ctx, change.want, messages, { exclude: change.exclude, skip: [...(s.declinedJobs || []), ...(s.seenPicks || [])] });
}

/**
 * Engine decision: do these words ask for a different job? Uses the rules' reading; the model's
 * JOB_CHANGE intent counts too, but only to leave the current job (it never names the new one).
 */
function jobChangeOf(s, ctx, text, ai) {
  if (s.flow !== 'line' || !CHANGE_STEPS.has(s.step)) return null;
  const x = extractJobChange(text);
  const job = currentJob(s, ctx);
  const current = s.step === 'pick'
    ? [...new Set(s.picks.map((id) => ctx.jobs.find((j) => j.id === id)).filter(Boolean).map((j) => familyOf(j.role_key)))]
    : job ? [familyOf(job.role_key)] : [];
  if (!current.length) return null;
  const exclude = (x?.exclude || []).map(familyOf);
  const want = (x?.want || []).map(familyOf);
  // At the list, a plain "दूसरी नौकरी" is "the second one", and naming a listed kind is a pick.
  const strongOther = x?.other === 'strong' || (x?.other === 'weak' && s.step !== 'pick');
  let change = strongOther || exclude.some((f) => current.includes(f));
  if (!change && x?.wants && want.length && !want.some((f) => current.includes(f))) change = true;
  // The model's reading alone never leaves a job over words about questions ("और कोई सवाल नहीं").
  if (!change && ai?.intent === 'change' && !aboutQuestions(text)) change = true;
  if (!change) return null;
  const leave = exclude.length ? exclude : want.length ? [] : current;
  // plain: "something else / none" with no kind of work named either way.
  return { exclude: leave, want: want.filter((f) => !leave.includes(f)), plain: !exclude.length && !want.length };
}

/** The hiring-line caller picked a job: the rest of the interview is about it. */
/**
 * The caller changes an earlier answer. Returns { ack, en } after changing it, or null. Only a clear
 * statement counts, and never at the step that asks it (there it is the answer). A must-have changed
 * after the read-back is checked again; a new fail goes to review, since the caller already said yes.
 */
function applyChange(s, ctx, text, lang, input) {
  const job = currentJob(s, ctx);
  const ackVars = (key, v) => bot(s, key, { ...v, __en: v });
  const name = s.step !== 'name' ? changedName(text) : null;
  if (name && name !== s.name) {
    s.name = name;
    s.answers.name = { ...(s.answers.name || {}), value: romanizeName(name) || name, local: name, text, changed: true };
    return { ack: bot(s, 'change_name', { name, __en: { name } }), en: `My name is ${name}.` };
  }
  const area = !['area', 'g_area'].includes(s.step) ? changedArea(text) : null;
  if (area && area !== s.answers.area?.key) {
    s.answers.area = { key: area, near: null, text, km: job ? distanceKm(AREA_BY_KEY[area], AREA_BY_KEY[job.area_key]) : null, changed: true };
    // Still choosing a job: read the jobs again, nearest to the new area first.
    if (['pick', 'prefer', 'work'].includes(s.step) && !s.general) startPick(s, ctx, s.answers.work?.roles || ['any'], [], {});
    recheck(s, ctx, 'area');
    const v = (l) => ({ area: areaName(area, l) });
    return { ack: bot(s, 'change_area', { ...v(lang), __en: v('en') }), en: `I live in ${areaName(area, 'en')}.` };
  }
  const age = !['age', 'g_age'].includes(s.step) ? changedAge(text, lang) : null;
  if (age && age !== s.answers.age?.value) {
    s.answers.age = { value: age, adult: age >= 18, text, changed: true };
    recheck(s, ctx, 'age');
    return { ack: ackVars('change_age', { age }), en: `My age is ${age}.` };
  }
  return null;
}

/** After a must-have changed past the read-back: a new fail sends the call to review. */
function recheck(s, ctx, what) {
  const job = currentJob(s, ctx);
  if (!job || !s.answers.readbackConfirmed) return;
  const { failed } = evaluateMustHaves(s, job);
  if (failed.some((f) => !s.failed.includes(f))) addReview(s, `Changed the ${what} after the read-back`);
}

/** "Tell me about the banquet one": reads that job from the record and asks if they want it. */
function aboutJob(s, ctx, job, messages) {
  s.aboutJob = job.id;
  const duties = (l) => ROLES[job.role_key]?.description?.[l] || ROLES[job.role_key]?.description?.en || '';
  const when = (l) => (job.start_date ? t('pick_about_dates', l, jobVars(job, l, ctx.agency)) : '');
  const v = (l) => ({ ...jobVars(job, l, ctx.agency), duties: duties(l), when: when(l) });
  messages.push(bot(s, 'pick_about', { ...v(s.lang), __en: v('en') }, { expect: 'yesno' }));
}

function chooseJob(s, ctx, jobId, messages) {
  const job = ctx.jobs.find((j) => j.id === jobId);
  s.jobId = jobId;
  s.originalJobId = jobId;
  s.prefer = null;
  if (s.answers.area?.key) s.answers.area.km = distanceKm(AREA_BY_KEY[s.answers.area.key], AREA_BY_KEY[job.area_key]);
  const v = (l) => jobVars(job, l, ctx.agency);
  messages.push(bot(s, 'pick_done', { ...v(s.lang), __en: v('en') }));
  goTo(s, stepAfterPick(job));
}

/** After pool consent: book a slot (fit, review, rematched) or end the call (not fit / no job). */
function toOutcome(s, ctx, messages) {
  if (s.general) {
    messages.push({ ...bot(s, s.answers.pool?.consent === false ? 'gen_end_no' : 'gen_end_yes', {}), kind: 'end' });
    finish(s, 'no_jobs');
    return;
  }
  if (s.noJob) {
    messages.push({ ...bot(s, 'notfit_end', {}), kind: 'end' });
    finish(s, 'no_jobs');
    return;
  }
  if (s.failed.length && !s.rematchJobId) {
    messages.push({ ...bot(s, 'notfit_end', {}), kind: 'end' });
    finish(s, 'not_fit');
    return;
  }
  goTo(s, 'slot');
  const intro = s.rematchJobId ? null : s.review.length === 0 ? bot(s, 'fit_intro', {}) : null;
  messages.push(intro ? combine(intro, promptFor(s, ctx)) : promptFor(s, ctx));
}

// ------------------------------------------------------------------ interruptions

const LANG_LABEL = { hi: 'Hindi', mr: 'Marathi', en: 'English' };
const MAX_GENERAL = 15; // questions answered before a job is picked, per call (a safety stop, not a rule)
// Steps where the caller may break off to ask something. Not the read-back or terms (they have
// their own "fix one item" flow) and not the end.
const NO_GENERAL = new Set(['end', 'readback', 'correct', 'terms', 'terms_which', 'terms_item']);
const FREE_ANSWER = new Set(['q1', 'q2', 'q3', 'g_exp', 'g_work']);
// Steps that never pause for "shall we continue?": the language is just asked again, the read-back
// and terms have their own "fix one item" flow, and "any questions?" is already question time.
const UNCLEAR_CONF = 0.6; // speech-to-text confidence below this: "could you ask that once more?"
const NO_PAUSE = new Set(['language', 'end', 'readback', 'correct', 'terms', 'terms_which', 'terms_item', 'questions']);
// "Shall we continue?" -> "yes", "go ahead", "no more questions".
const GO_ON = /(^| )(continue|go ahead|carry on|proceed|next|chalo|chaliye|aage|आगे|चलो|चलिए|चला|पुढे|बढ़ाइए|बढ़ाओ|बढ़ाएँ|ठीक|ok|okay|ओके|theek|thik)( |$)/;
const NO_MORE = /(no (more )?questions?|nothing else|koi sawal nahi|koi sawaal nahi|कोई सवाल नहीं|सवाल नहीं|बस इतना|बस|काही प्रश्न नाही|प्रश्न नाही|that'?s all)/;
const HAS_QUESTION = /(^| )(question|questions|sawal|sawaal|savaal|puchna|poochna|सवाल|प्रश्न|पूछना|पूछना है|विचारायचं|विचारायचे|doubt)( |$)/;
const PRE_JOB = new Set(['language', 'name', 'area', 'work', 'pick', 'prefer', 'heard', 'g_work', 'g_exp', 'g_aadhaar', 'g_age', 'g_pay', 'g_join', 'pool']);

/** No open job is within reach of the area the caller named (engine decision, same rule as the must-have). */
function noJobsNear(s, ctx, areaKey) {
  const home = AREA_BY_KEY[areaKey];
  const open = openJobs(s, ctx);
  if (!home || !open.length) return false;
  return !open.some((j) => {
    if (!enabledMust(j).includes('distance') || isPreferred(j, 'distance')) return true;
    const km = distanceKm(home, AREA_BY_KEY[j.area_key]);
    return km === null || km === undefined || km <= (j.max_km || MAX_KM);
  });
}

// Words that make a sentence about jobs ("security job hai?", "कितनी नौकरियाँ हैं?").
const JOB_NOUN = /(^| )(job|jobs|naukri|naukriyan|kaam|vacancy|vacancies|opening|openings|नौकरी|नौकरियाँ|नौकरियां|नोकरी|नोकऱ्या|जॉब|जॉब्स|जॉब्ज|काम|वेकेंसी|व्हॅकन्सी|जगह|जागा)( |$)/;
const HOW_MANY = /(^| )(kitni|kitne|how many|total|टोटल|कितनी|कितने|किती|सब|सारी|सगळ्या|all)( |$)/;

// "How much will it pay?", "kitna paisa doge?", "any job that pays 50000?"
const PAY_ASK = /(^| )(pay|pays|paying|salary|wage|wages|price|tankha|tankhwah|pagar|paisa|paise|पगार|तनख्वाह|तनख़्वाह|सैलरी|वेतन|पैसा|पैसे|मजदूरी)( |$)/;

/** Kinds of work the caller told us about (the work they want, or did before) that have open jobs. */
function theirWork(s, open) {
  const a = s.answers;
  const roles = [...(a.work?.roles || []), ...(a.wantedWork?.roles || []), ...extractRoles(a.experience?.text || ''), ...extractRoles(a.wantedWork?.text || '')]
    .filter((r) => r && r !== 'any');
  const openFams = familiesOf(open);
  return [...new Set(roles.map(familyOf))].filter((f) => openFams.includes(f));
}

/** A day-paid job's pay over a month, to compare with a monthly amount. */
const monthlyPay = (j) => (j.pay_unit === 'day' ? (j.pay || 0) * 26 : j.pay || 0);

/**
 * "Are there security jobs?", "any other jobs?", "what is in Wakad?", "how many jobs in total?",
 * "how much will it pay?", "any job that pays 50000?" before a job is picked: answered from the
 * agency's open jobs (work, area, pay, shift), never made up. When the caller is being noted for
 * later (or was told we have no such work) and asks about work we do have, the call goes back to
 * that job list. Returns { reply, moved } or null when it is not such a question.
 */
function jobsAnswer(s, ctx, text, lang, force = false) {
  if (currentJob(s, ctx)) return null; // a picked job: its own questions are answered from its record
  const norm = normalize(text);
  const named = [...new Set(extractRoles(text).filter((r) => r !== 'any').map(familyOf))];
  const area = extractArea(text).value;
  const asked = force || soundsLikeQuestion(text);
  const aboutJobs = JOB_NOUN.test(norm);
  const count = aboutJobs && HOW_MANY.test(norm);
  const payAsk = asked && (PAY_ASK.test(norm) || extractTopics(text).includes('pay'));
  const amount = payAsk ? Math.max(0, ...extractNumbers(text, lang).filter((n) => n >= 1000)) : 0;
  // Naming work or an area is the answer at the steps that ask for it.
  if (named.length && ['work', 'pick', 'prefer', 'g_work'].includes(s.step) && !payAsk) return null;
  if (!named.length && area && ['area', 'pick'].includes(s.step) && !(asked && aboutJobs)) return null;
  if (s.step === 'pick' && !count && !named.length && !amount) return null; // the list just read says it
  const isQuestion = count || payAsk || (asked && (named.length || aboutJobs)) || (aboutJobs && named.length && s.step !== 'work');
  if (!isQuestion) return null;
  const open = openJobs(s, ctx).filter((j) => !j.private);
  const v = (extra) => ({ ...extra(lang), __en: extra('en') });
  if (!open.length) return { reply: bot(s, 'no_jobs', {}) };
  // Still choosing work, and "what jobs do you have?": read out the jobs nearest to them.
  if (!named.length && !area && !count && ['work', 'prefer'].includes(s.step)) {
    const fams = s.step === 'prefer' ? [] : theirWork(s, open);
    s.prefer = null;
    s.picks = rankJobs(s, fams.length ? open.filter((j) => fams.includes(familyOf(j.role_key))) : open);
    goTo(s, 'pick');
    return { reply: null, moved: true };
  }
  if (count && !named.length && !area) {
    return { reply: bot(s, 'gq_jobs_count', v((l) => ({ count: open.length, families: familyText(familiesOf(open), l, 'and') }))) };
  }
  // The work they asked about; for "how much does it pay?" or "any jobs?", the work they told us.
  const fams = named.length ? named : theirWork(s, open);
  // "How much is the pay?" with no work known yet: it depends on the job (answered below).
  // "Which jobs?" with no work or area: the kinds of work open (answered below).
  if (!fams.length && !amount && !area) {
    // "Any other jobs?", "do you have any jobs?" with no work named: the jobs themselves. Being
    // noted for later (and not far from every job): back to the list, nearest first. Otherwise the
    // kinds of work open.
    if (!(asked && aboutJobs) || payAsk) return null;
    const far = s.noJobsNear || s.answers.area?.outside || s.answers.area?.unknown;
    if ((s.general || s.step === 'prefer') && !far) {
      Object.assign(s, { general: false, noJob: false, prefer: null, picks: rankJobs(s, open) });
      goTo(s, 'pick');
      return { reply: null, moved: true };
    }
    return { reply: bot(s, 'gq_jobs', v((l) => ({ families: familyText(familiesOf(open), l, 'and') }))) };
  }
  const kind = (l) => familyText(fams, l, 'or');
  const ofWork = fams.length ? open.filter((j) => fams.includes(familyOf(j.role_key))) : open;
  if (!ofWork.length) {
    return { reply: bot(s, 'gq_jobs_none', v((l) => ({ wanted: kind(l), families: familyText(familiesOf(open), l, 'and') }))) };
  }
  const home = area ? AREA_BY_KEY[area] : AREA_BY_KEY[s.answers.area?.key];
  const near = (list) => [...list].sort((a, b) => (home ? (distanceKm(home, AREA_BY_KEY[a.area_key]) ?? 99) - (distanceKm(home, AREA_BY_KEY[b.area_key]) ?? 99) : 0));
  const topics = extractTopics(text).filter((tp) => tp !== 'other');
  const items = (jobs) => (l) => jobs.slice(0, 3).map((j) => t('pick_item', l, jobVars(j, l, ctx.agency))).join(' ');
  const listVars = (jobs) => (l) => ({ wanted: kind(l), area: area ? areaName(area, l) : '', count: jobs.length, list: items(jobs)(l), more: jobs.length > 3 ? t('gq_jobs_more', l, { n: jobs.length - 3 }) : '' });

  // "Any job that pays 50,000?": only jobs that pay that much (a day rate counted over 26 days).
  if (amount) {
    const enough = near(ofWork.filter((j) => monthlyPay(j) >= amount));
    if (!enough.length) {
      const top = [...ofWork].sort((a, b) => monthlyPay(b) - monthlyPay(a))[0];
      return { reply: bot(s, 'gq_jobs_pay_none', v((l) => ({ amount: amount.toLocaleString('en-IN'), top: items([top])(l) }))) };
    }
    return { reply: bot(s, 'gq_jobs_pay_list', v((l) => ({ ...listVars(enough)(l), amount: amount.toLocaleString('en-IN') }))) };
  }

  let lead = null;
  let shown = area ? ofWork.filter((j) => j.area_key === area) : ofWork;
  const inArea = !!area && shown.length > 0;
  if (area && !shown.length) {
    lead = bot(s, 'gq_jobs_not_there', v((l) => ({ wanted: kind(l), area: areaName(area, l) })));
    shown = ofWork;
  }
  shown = near(shown);

  // Being noted for later (or told we have no such work), and asking about work we do have: back
  // to the job list, unless they live far from every job.
  const farAway = s.noJobsNear || s.answers.area?.outside || s.answers.area?.unknown;
  if ((s.general || s.step === 'prefer') && fams.length && !farAway) {
    Object.assign(s, { general: false, noJob: false, prefer: null, picks: rankJobs(s, shown) });
    goTo(s, 'pick');
    return { reply: lead, moved: true };
  }

  // One job and a question about it ("tankhwah kitni?"): that job's answer from its record.
  if (shown.length === 1 && topics.length) {
    const j = shown[0];
    const head = bot(s, 'gq_job_named', v((l) => ({ role: roleName(j.role_key, l), area: areaName(j.area_key, l) })));
    const ans = combine(head, topicReply(s, ctx, topics, text, j));
    return { reply: lead ? combine(lead, ans) : ans };
  }
  const key = !fams.length && inArea ? 'gq_jobs_in_area' : !fams.length ? 'gq_jobs_near' : shown.length === 1 ? 'gq_jobs_one' : 'gq_jobs_list';
  const body = bot(s, key, v(listVars(shown)));
  return { reply: lead ? combine(lead, body) : body };
}

/** After the caller's question is answered: pause with "shall we continue?" (used by the LLM path too). */
export function pauseAfterAnswer(state) {
  if (!NO_PAUSE.has(state.step) && !state.done) state.paused = true;
}

/** Did these words answer the question the caller was on (so they are not an interruption)? */
function answeredHere(s, ctx, text, lang, payUnit) {
  const yn = extractYesNo(text);
  switch (s.step) {
    case 'language': return !!extractLanguage(text).value;
    case 'name': return false;
    case 'area': return !!extractArea(text, { soundAlike: true }).value || outsidePune(text);
    case 'work': case 'g_work': return extractRoles(text).length > 0 || !!extractJobNumber(text);
    case 'pick': {
      const jobs = s.picks.map((id) => ctx.jobs.find((j) => j.id === id)).filter(Boolean);
      return extractPick(text, jobs.length) !== null || !!extractJobNumber(text) || extractRoles(text).length > 0
        || !!extractArea(text).value || NONE_OF_THESE.test(normalize(text)) || ((jobs.length === 1 || !!s.aboutJob) && yn.value !== null);
    }
    case 'prefer': return extractRoles(text).length > 0 || yn.value !== null;
    case 'heard': return !soundsLikeQuestion(text);
    case 'g_exp': return /\d/.test(normalize(text)) || yn.value !== null;
    case 'g_aadhaar': return yn.value !== null;
    case 'g_age': return !!extractAge(text, lang).value;
    case 'g_pay': return !!extractPay(text, lang, payUnit).value;
    case 'g_join': return !!extractJoinDate(text).value;
    default: return rulesHeardAnswer(s, text, lang, payUnit);
  }
}

/**
 * The caller broke off to ask something instead of answering. Fixed facts are answered (who we are,
 * the call is automated, no fee, the kinds of work open, the city); before a job is picked, a
 * question about pay or timing is "it depends on the job, I will tell you when we pick one", and
 * anything else is "I don't have that, I will ask the agency and call you back" (noted for the
 * agency). Never a made-up answer. Returns the reply (before the question they were on) or null.
 * Questions about the picked job go to the job-question path instead (answered from the job record).
 */
function generalAside(s, ctx, text, lang, payUnit, sttConf = 1, { force = false } = {}) {
  // force: the model already said this is a question; the rules only find the answer.
  if (!force && (NO_GENERAL.has(s.step) || (s.generalAsks || 0) >= MAX_GENERAL || wantsRepeat(text))) return null;
  if (!force && s.step === 'pick' && OTHER_JOBS.test(normalize(text))) return null; // the job list reads the rest
  const kinds = generalQuestions(text);
  // A question about the open jobs: answered from the job records ("paise dene padenge?" is about a
  // fee, answered below).
  const fixed = kinds.some((k) => ['fee', 'bot', 'who'].includes(k));
  const before = { step: s.step, yn: extractYesNo(text) };
  const answered = !fixed && answeredHere(s, ctx, text, lang, payUnit);
  // "Yes I have, but first tell me..." takes the answer only where the answer is a yes, a number or a
  // date; at the area or work question, a place or work named in a question is what they asked about.
  const keepAnswer = answered && !['language', 'name', 'area', 'work', 'g_work', 'pick'].includes(s.step);
  const jobs = fixed ? null : jobsAnswer(s, ctx, text, lang, force);
  if (jobs) {
    s.generalAsks = (s.generalAsks || 0) + 1;
    if (s.step === 'language') s.mode = 'simpler';
    if (jobs.moved) {
      // Back to the job list. An Aadhaar answer given on the way is kept for the job's question.
      if (before.step === 'g_aadhaar' && keepAnswer && before.yn.value !== null) s.pending = { ...(s.pending || {}), aadhaar: { has: before.yn.value, text } };
      return Object.assign(jobs.reply ? [jobs.reply] : [], { moved: true });
    }
    // "Yes I have, but first tell me...": the answer counts, and the question is answered first.
    if (keepAnswer) return Object.assign([jobs.reply], { prefixOnly: true });
    return [jobs.reply];
  }
  // Free answers (a role question, their past work) often hold question words ("क्या करूँगा...");
  // there only a clear question with a fixed answer breaks in.
  if (!force && FREE_ANSWER.has(s.step) && !(kinds.length && soundsLikeQuestion(text))) return null;
  if (!force && !kinds.length && !soundsLikeQuestion(text)) return null;
  if (!force && answered) return null;
  const job = currentJob(s, ctx);
  const replies = [];
  const company = vars(s, ctx, lang).company;
  const v = (l) => ({ company: l === lang ? company : vars(s, ctx, l).company });
  const say = (key, extra = (l) => ({})) => replies.push(bot(s, key, { ...v(lang), ...extra(lang), __en: { ...v('en'), ...extra('en') } }));
  for (const k of kinds) {
    if (k === 'jobs') {
      if (job) continue; // "what is the work?" about this job: answered from the job record
      const fams = familiesOf(openJobs(s, ctx));
      if (s.step === 'work') continue; // the work question already names them
      if (fams.length) say('gq_jobs', (l) => ({ families: familyText(fams, l, 'and') }));
      else say('no_jobs');
    } else if (k === 'city') {
      if (!job) say('gq_city');
    } else say(`gq_${k}`);
  }
  if (!replies.length && !(kinds.includes('jobs') && s.step === 'work')) {
    if (!PRE_JOB.has(s.step) || job) return null; // a job question: answered from the job record
    const topics = extractTopics(text).filter((tp) => tp !== 'other');
    // At the job list, a question about the jobs read out: that job's answer, or the list again.
    const about = s.step === 'pick' ? (s.aboutJob || (s.picks.length === 1 ? s.picks[0] : null)) : null;
    if (about && topics.length) replies.push(topicReply(s, ctx, topics, text, ctx.jobs.find((j) => j.id === about)));
    else if (s.step === 'pick' && topics.length && s.picks.length) {
      // At the job list, "is there food?": each listed job's answer from its own record.
      const listed = s.picks.slice(0, 3).map((id) => ctx.jobs.find((x) => x.id === id)).filter(Boolean);
      const answers = listed.map((j) => topicReply(s, ctx, topics, text, j));
      if (answers.length > 1 && answers.every((a) => a.text === answers[0].text)) replies.push(answers[0]); // the same for every job
      else listed.forEach((j, i) => {
        const head = bot(s, 'gq_job_named', { role: roleName(j.role_key, lang), area: areaName(j.area_key, lang), __en: { role: roleName(j.role_key, 'en'), area: areaName(j.area_key, 'en') } });
        replies.push(combine(head, answers[i]));
      });
    }
    else if (topics.length) say('gq_job_later');
    else if (!s.unclearAsked && (sttConf < UNCLEAR_CONF || normalize(text).split(' ').length <= 2)) {
      // A question we could not hear clearly: ask them to say it again (never guess what they meant).
      s.unclearAsked = true;
      s.generalAsks = (s.generalAsks || 0) + 1;
      say('gq_unclear');
      return Object.assign(replies, { ownQuestion: true });
    } else {
      // Asked again and still nothing in the records: noted for the agency.
      s.unclearAsked = false;
      if (!s.answers.otherQuestions.includes(text)) s.answers.otherQuestions.push(text);
      say('gq_unknown');
    }
  }
  s.generalAsks = (s.generalAsks || 0) + 1;
  // The language question is asked again in its short form, not the whole greeting.
  if (s.step === 'language') s.mode = 'simpler';
  return replies;
}

// ------------------------------------------------------------------ public API

/** Opens the call: returns the greeting. */
export function start(state, ctx) {
  return { state, messages: [promptFor(state, ctx)] };
}

/**
 * Handles one candidate turn.
 * @param input { text?: string, confidence?: number, silence?: boolean, action?: 'yes'|'no'|'human', text_en?: string }
 * @returns {{ state, candidate: object|null, messages: object[], done: boolean }}
 */
export function respond(state, input, ctx) {
  if (state.done) return { state, candidate: null, messages: [], done: true };
  const s = structuredClone(state);
  // The trust line went out with the last question if the call was already past the language.
  if (s.flow === 'line' && s.step !== 'language') s.trustSaid = true;
  const lang = s.lang;
  const messages = [];
  let text = (input.text || '').trim();
  let sttConf = typeof input.confidence === 'number' && input.confidence > 0 ? input.confidence : 1;

  if (input.action === 'yes') { text = YES_WORD[lang]; sttConf = 1; }
  if (input.action === 'no') { text = NO_WORD[lang]; sttConf = 1; }

  // ---- silence
  if (input.silence || (!text && input.action !== 'human')) {
    s.silences += 1;
    if (s.silences >= 2) {
      messages.push({ ...bot(s, 'silence_end', vars(s, ctx, lang)), kind: 'end' });
      finish(s, 'silence');
      return { state: s, candidate: null, messages, done: true };
    }
    messages.push(combine(bot(s, 'silence_repeat', {}), promptFor(s, ctx)));
    return { state: s, candidate: null, messages, done: false };
  }
  s.silences = 0;

  const candidate = { speaker: 'candidate', step: s.step, text: text || '(button) talk to a person', text_en: input.text_en ?? null, confidence: +sttConf.toFixed(2) };
  // The model's reading applies to spoken or typed words only, never to button presses.
  const turn = text && !input.action && input.turn ? input.turn : null;
  const ai = turn ? aiFromTurn(turn, s.step) : text && !input.action ? cleanAi(input.ai) : null;
  if (turn && currentJob(s, ctx)) rememberAhead(s, turn, currentJob(s, ctx));

  // ---- "stop calling me", any time: never called again, out of every soft-lead list
  if (text && !input.action && wantsOptOut(text)) {
    candidate.text_en = candidate.text_en || 'Please stop calling me.';
    s.optOut = true;
    s.answers.pool = { consent: false, at: input.at ?? Date.now(), text };
    messages.push({ ...bot(s, 'optout_end', {}), kind: 'end' });
    finish(s, 'opt_out');
    return { state: s, candidate, messages, done: true };
  }

  // ---- "busy, call me later" / "wrong number", any time: end politely
  if (text && !input.action && (wantsLater(text) || wrongNumber(text))) {
    const later = wantsLater(text);
    candidate.text_en = candidate.text_en || (later ? 'I am busy, call me later.' : 'Wrong number.');
    messages.push({ ...bot(s, later ? 'later_end' : 'wrong_number_end', {}), kind: 'end' });
    finish(s, later ? 'later' : 'wrong_number');
    return { state: s, candidate, messages, done: true };
  }

  // ---- the language, at any step: "Hindi mein baat karo" switches the call; a language it does not
  // speak ("Punjabi aati hai?") gets one line of sorry. Then the question they were on, again.
  // Just asked "Hindi, Marathi or English?" mid-call (after a language we do not speak, or "Hindi
  // nahi aati"): the language they name is taken; anything else keeps the language of the call.
  // Either way the question they were on is asked again.
  if (s.langChoice && text && !input.action) {
    s.langChoice = false;
    const named = extractLanguage(text).value || languageRequest(text)?.want || null;
    const want = named || s.lang;
    if (want !== s.lang) s.langSwitches = [...(s.langSwitches || []), { from: s.lang, to: want, step: s.step }];
    s.lang = want;
    candidate.text_en = candidate.text_en || `Asked to talk in ${LANG_LABEL[want]}.`;
    candidate.extracted = { value: LANG_LABEL[want], confidence: named ? 0.95 : 0.6 };
    messages.push({ ...combine(bot(s, 'language_set', { language: LANG_LABEL[want] }), promptFor(s, ctx)), fixed: true, progress: PROGRESS[s.step] });
    return { state: s, candidate, messages, done: false };
  }
  const um = text && !input.action ? input.understood : null;
  // With the model, its label decides: a language named in passing ("हिंदी नहीं समझ रही वो, मराठी
  // हटाई") is not a request to switch. The keyword rule decides only without a model.
  const langAsk = !text || input.action || s.step === 'end' ? null
    : um ? (um.kind === 'LANGUAGE' ? { want: um.language } : um.kind === 'CANNOT' && um.language && !['hi', 'mr', 'en'].includes(um.language) ? { other: um.language } : null)
      : languageRequest(text);
  if (langAsk) {
    const from = s.lang;
    let want = langAsk.want || (langAsk.not && langAsk.not === s.lang && s.lang !== 'hi' ? 'hi' : null);
    if (!want && langAsk.not && langAsk.not !== s.lang) want = s.lang; // "English nahi aati" while in Hindi: stay
    let lead;
    if (want) {
      s.lang = want;
      if (want !== from) s.langSwitches = [...(s.langSwitches || []), { from, to: want, step: s.step }];
      lead = bot(s, 'language_set', { language: LANG_LABEL[want] });
      if (s.step === 'language') goTo(s, s.name ? 'area' : 'name');
      candidate.text_en = candidate.text_en || `Asked to talk in ${LANG_LABEL[want]}.`;
      candidate.extracted = { value: LANG_LABEL[want], confidence: 0.95 };
    } else if (langAsk.not) {
      // Turned down the language of the call and named no other: ask which one.
      candidate.text_en = candidate.text_en || `Does not speak ${LANG_LABEL[langAsk.not]}.`;
      if (s.step !== 'language') s.langChoice = true;
      messages.push({ ...bot(s, 'lang_which', {}), expect: 'free', fixed: true, progress: PROGRESS[s.step] });
      return { state: s, candidate, messages, done: false };
    } else {
      s.answers.otherLanguages = [...new Set([...(s.answers.otherLanguages || []), langAsk.other])];
      if (!NO_PAUSE.has(s.step)) s.paused = true; // "sorry, I can't. Shall we continue?" 
      candidate.text_en = candidate.text_en || `Asked to talk in ${langAsk.other}.`;
      // Mid-call: say which three it speaks and ask which one; the call stays in its language until
      // they name one. (At the language question, that question itself follows.)
      if (s.step !== 'language') {
        s.langChoice = true;
        messages.push({ ...combine(bot(s, 'lang_unsupported', {}), bot(s, 'lang_choose', {})), expect: 'free', fixed: true, progress: PROGRESS[s.step] });
        return { state: s, candidate, messages, done: false };
      }
      lead = bot(s, 'lang_unsupported', {});
    }
    if (s.step === 'language') s.mode = 'simpler';
    messages.push({ ...combine(lead, promptFor(s, ctx)), fixed: true, progress: PROGRESS[s.step] });
    return { state: s, candidate, messages, done: false };
  }

  // ---- a place outside Pune, when asked where they live: say once that the jobs are in Pune
  if (s.step === 'area' && text && !input.action && !s.outsideTold && outsidePune(text) && !extractArea(text).value) {
    s.outsideTold = true;
    candidate.text_en = candidate.text_en || 'Lives outside Pune.';
    messages.push({ ...bot(s, 'area_outside', {}), expect: 'free', progress: PROGRESS[s.step] });
    return { state: s, candidate, messages, done: false };
  }

  // ---- talk to a person, any time
  // The model's "wants a person" ends the call only if the words are about a person ("aap robot
  // ho kya?" is a question about Kaamyab, not a request to hand over).
  const personWords = /insaa?n|इंसान|इन्सान|aadmi|आदमी|vyakti|व्यक्ति|माणूस|manus|person|human|manager|मैनेजर|recruiter|रिक्रूटर|किसी से बात|kisi se baat|कोणाशी/i;
  const u = text && !input.action && input.understood ? input.understood : null; // the model's label (understand.js)
  if (input.action === 'human' || wantsHuman(text) || (ai?.intent === 'human' && personWords.test(text)) || u?.kind === 'HUMAN') {
    if (input.action === 'human' && !text) { candidate.text = lang === 'hi' ? 'इंसान से बात' : lang === 'mr' ? 'माणसाशी बोलायचं' : 'Talk to a person'; }
    candidate.text_en = candidate.text_en || 'I want to talk to a person.';
    s.human = true;
    addReview(s, 'Asked for a person');
    messages.push({ ...bot(s, 'human', vars(s, ctx, lang)), kind: 'end' });
    finish(s, 'human');
    return { state: s, candidate, messages, done: true };
  }

  // ---- going back: the caller changes an earlier answer ("मेरा नाम हर्षित है", "मैं हडपसर में रहता
  // हूँ", "उम्र अट्ठाईस है") at a later step. The answer is changed, said back in one line, and the
  // question they were on is asked again. Never taken as the answer to the current question.
  // The read-back and terms have their own "fix one item" flow.
  if (text && !input.action && !['language', 'end', 'readback', 'correct', 'terms', 'terms_which', 'terms_item'].includes(s.step)) {
    const changed = applyChange(s, ctx, text, lang, input);
    if (changed) {
      candidate.text_en = candidate.text_en || changed.en;
      messages.push(combine(changed.ack, promptFor(s, ctx)));
      return { state: s, candidate, messages, done: false };
    }
  }

  const payUnit = (currentJob(s, ctx)?.pay_unit || (s.general ? generalPayUnit(s) : 'month')) === 'day' ? 'day' : 'month';

  // ---- the caller breaks off to ask something ("aap robot ho?", "fees lagegi?", "naukri kahan
  // hai?"): a fixed answer, or "I don't have that, I will ask and call you back". Never made up.
  // Then the question they were on, again. Questions about the picked job are answered further
  // down, from the job record.
  // ---- the model's label for this turn (with a key): the engine acts on it, the rules find answers
  if (u) {
    const out = (msg) => {
      messages.push({ ...msg, progress: PROGRESS[s.step] });
      return { state: s, candidate, messages, done: s.done, ...(s.done ? {} : {}) };
    };
    if (s.paused && u.kind === 'CONTINUE_YES') {
      s.paused = false;
      s.unclearAsked = false;
      candidate.text_en = candidate.text_en || 'Wants to continue.';
      return out({ ...combine(bot(s, 'continue_ok', {}), promptFor(s, ctx)), fixed: true });
    }
    if (s.paused && u.kind === 'CONTINUE_NO') return stopHere(s, ctx, candidate, messages);
    if (u.kind === 'JOB_QUESTION' || u.kind === 'CANNOT') {
      s.generalAsks = (s.generalAsks || 0) + 1;
      let reply = null;
      if (u.kind === 'CANNOT') reply = bot(s, 'cannot_do', {});
      else if (u.reply) reply = botRaw(s, 'ai_answer', u.reply, u.reply_en || u.reply);
      else {
        // The model's answer was missing or failed a check: the rules answer from the records.
        const r = generalAside(s, ctx, text, lang, payUnit, sttConf, { force: true });
        if (r?.moved) {
          candidate.text_en = candidate.text_en || 'Asked about the jobs.';
          let msg = promptFor(s, ctx);
          for (const x of [...r].reverse()) msg = combine(x, msg);
          return out({ ...msg, fixed: true });
        }
        if (r?.length) reply = r.reduce((a, b) => combine(a, b));
        else {
          const tps = extractTopics(text).filter((tp) => tp !== 'other');
          if (currentJob(s, ctx)) reply = topicReply(s, ctx, tps.length ? tps : ['other'], text);
          else {
            if (!s.answers.otherQuestions.includes(text)) s.answers.otherQuestions.push(text);
            reply = bot(s, 'gq_unknown', vars(s, ctx, lang));
          }
        }
      }
      candidate.text_en = candidate.text_en || (u.kind === 'CANNOT' ? 'Asked for something Riya cannot do.' : 'Asked about the jobs.');
      if (!NO_PAUSE.has(s.step)) s.paused = true;
      if (s.step === 'language') s.mode = 'simpler';
      return out({ ...combine(reply, promptFor(s, ctx)), fixed: true, ...(u.reply ? { agent: { type: 'answer' } } : {}) });
    }
    if (u.kind === 'UNCLEAR' && s.paused) {
      return out({ ...combine(bot(s, 'not_understood', {}), promptFor(s, ctx)), fixed: true });
    }
    if (u.kind === 'ANSWER' && s.paused) s.paused = false; // they answered the question they were on
  }

  let asideReplies = text && !input.action && !u ? generalAside(s, ctx, text, lang, payUnit, sttConf) : null;
  // They answered and asked: the answer is taken below, the question is answered first.
  const answerFirst = asideReplies?.prefixOnly ? asideReplies : null;
  if (answerFirst) asideReplies = null;
  if (asideReplies) {
    candidate.text_en = candidate.text_en || 'Asked a question.';
    // Like a recruiter: answer, then "shall we continue, or do you have another question?" (the
    // language question is simply asked again; a list read out asks which job).
    if (!asideReplies.moved && !NO_PAUSE.has(s.step)) s.paused = true;
    if (asideReplies.ownQuestion) {
      messages.push({ ...asideReplies[0], fixed: true, progress: PROGRESS[s.step] });
      return { state: s, candidate, messages, done: false };
    }
    let msg = promptFor(s, ctx);
    for (const r of [...asideReplies].reverse()) msg = combine(r, msg);
    messages.push({ ...msg, fixed: true, progress: PROGRESS[s.step] });
    return { state: s, candidate, messages, done: false };
  }

  // ---- "Yes, I have a question" / "ek sawal hai": never a yes to the question asked; let them ask.
  if (!u && text && !input.action && s.step !== 'language' && s.step !== 'end' && HAS_QUESTION.test(normalize(text)) && !NO_MORE.test(normalize(text))
    && !soundsLikeQuestion(text.replace(/\?/g, '')) && normalize(text).split(' ').length <= 8) {
    candidate.text_en = candidate.text_en || 'Has a question.';
    if (!NO_PAUSE.has(s.step)) s.paused = true;
    messages.push({ ...bot(s, 'ask_what', {}, { expect: 'free' }), progress: PROGRESS[s.step] });
    return { state: s, candidate, messages, done: false };
  }

  // ---- paused after answering their question ("shall we continue, or another question?")
  // Another question while paused goes on to be answered (the job-question path below).
  const anotherQuestion = s.paused && !!text && (soundsLikeQuestion(text) || ai?.intent === 'question' || ai?.intent === 'offtopic')
    && !GO_ON.test(normalize(text)) && !wantsRepeat(text);
  if (!u && s.paused && text && !input.action && !NO_PAUSE.has(s.step) && !anotherQuestion) {
    const norm = normalize(text);
    const yn = extractYesNo(text).value;
    const noMore = NO_MORE.test(norm);
    if (wantsRepeat(text)) {
      messages.push({ ...promptFor(s, ctx), progress: PROGRESS[s.step] });
      return { state: s, candidate, messages, done: false };
    }
    const go = noMore || GO_ON.test(norm) || (yn !== null && String(text).trim().split(/\s+/).length <= 4);
    if (HAS_QUESTION.test(norm) && !noMore) {
      // "Yes, I have a question": let them ask.
      candidate.text_en = candidate.text_en || 'Has another question.';
      messages.push({ ...bot(s, 'ask_what', {}, { expect: 'free' }), progress: PROGRESS[s.step] });
      return { state: s, candidate, messages, done: false };
    }
    // "No" (not "no more questions", not "no, go on"): they do not want to go on.
    if (yn === false && !noMore && !GO_ON.test(norm)) return stopHere(s, ctx, candidate, messages);
    if (go) {
      s.paused = false;
      s.unclearAsked = false;
      candidate.text_en = candidate.text_en || 'Wants to continue.';
      messages.push({ ...combine(bot(s, 'continue_ok', {}), promptFor(s, ctx)), progress: PROGRESS[s.step] });
      return { state: s, candidate, messages, done: false };
    }
    if (answeredHere(s, ctx, text, lang, payUnit)) s.paused = false; // they just answered: carry on
    else {
      candidate.text_en = candidate.text_en || 'Not understood.';
      messages.push({ ...combine(bot(s, 'not_understood', {}), promptFor(s, ctx)), progress: PROGRESS[s.step] });
      // missed: the AI helper (when there is one) may still make it out.
      return { state: s, candidate, messages, done: false, missed: true };
    }
  }

  // ---- "repeat that, please"
  const aiRepeat = ai?.intent === 'repeat' && !rulesHeardAnswer(s, text, lang, payUnit);
  // At most 2 repeats per step; a third "what?" counts as an unclear answer, so the step moves on.
  const repeatAsk = (wantsRepeat(text) || aiRepeat || u?.kind === 'REPEAT') && !(s.step === 'questions' && extractTopics(text).length);
  if (repeatAsk) { s.repeatCount = s.repeatStep === s.step ? (s.repeatCount || 0) + 1 : 1; s.repeatStep = s.step; }
  if (repeatAsk && s.repeatCount <= 2) {
    candidate.text_en = candidate.text_en || 'Could you repeat that?';
    if (s.mode === 'ask') s.mode = 'simpler';
    messages.push(promptFor(s, ctx));
    return { state: s, candidate, messages, done: false };
  }

  // ---- "I want a different job" (hiring line), at any step after the job list: back to the list
  // with other jobs, or "we have no such job, tell us what you want".
  const change = text && !input.action ? jobChangeOf(s, ctx, text, ai) : null;
  // "Any other jobs?" asked at the list (a question, no work named): the open jobs not read out yet,
  // or "no others right now" and the same list. Not "none of these" (that is a statement).
  if (change && s.step === 'pick' && change.plain && soundsLikeQuestion(text) && OTHER_JOBS.test(normalize(text))) {
    candidate.text_en = candidate.text_en || 'Asked for other jobs.';
    candidate.extracted = { value: 'other jobs', confidence: 0.9 };
    messages.push({ ...otherJobs(s, ctx), progress: PROGRESS[s.step] });
    return { state: s, candidate, messages, done: false };
  }
  if (change && s.step === 'pick' && change.plain) {
    candidate.text_en = candidate.text_en || 'None of these jobs.';
    startGeneral(s, messages);
    if (!messages.some((m) => m.step === s.step && m.expect)) messages.push(combine(messages.pop(), promptFor(s, ctx)));
    for (const m of messages) m.progress = PROGRESS[s.step];
    return { state: s, candidate, messages, done: false };
  }
  if (change) {
    candidate.text_en = candidate.text_en || 'Asked for a different job.';
    switchJob(s, ctx, change, text, messages);
    if (!s.done && !messages.some((m) => m.step === s.step && m.expect)) {
      const next = promptFor(s, ctx);
      const last = messages.pop();
      messages.push(last ? combine(last, next) : next);
    }
    for (const m of messages) m.progress = PROGRESS[s.step];
    return { state: s, candidate, messages, done: s.done };
  }

  // ---- the worker asked about the job (or drifted off topic) instead of answering:
  // answer from the pre-written lines, then ask the same question again. Not counted as a miss.
  // Questions without a pre-written answer (food, transport...) go to the AI agent instead when it
  // is available: it answers from the job's facts after the rules mark this turn as missed.
  const scripted = ai?.topics.filter((tp) => SCRIPTED_TOPICS.has(tp)) || [];
  // "kaam kya hai?" / "kahan hai?" / "kaunse documents?" are questions even if the model called
  // the turn an answer (LLM mode only; these phrases are always questions).
  const phraseQuestion = !!turn && extractTopics(text).some((tp) => ['work', 'location', 'documents'].includes(tp));
  // Without any model (no key), a clear question about a known topic ("tankhwah kitni milegi?") is
  // still answered from the job record instead of "sorry, I didn't catch that".
  // (With the AI helper too: a known topic is answered from the record, never by a model.)
  const ruleQuestion = !ai && (QUESTION_WORDS.test(text) || soundsLikeQuestion(text)) && extractTopics(text).some((tp) => tp !== 'other');
  const asideOk = ai?.intent === 'offtopic' || phraseQuestion || ruleQuestion || (ai?.intent === 'question' && (scripted.length || !input.agentAvailable));
  if ((ai || ruleQuestion) && asideOk && ASIDE_STEPS.has(s.step) && currentJob(s, ctx)
    && (s.asides || 0) < MAX_ASIDES && !rulesHeardAnswer(s, text, lang, payUnit)) {
    s.asides = (s.asides || 0) + 1;
    let reply;
    if (ai?.intent === 'question' || phraseQuestion || ruleQuestion) {
      // The rules' reading of the topic wins over the model's ("kaam kya hai?" is about the work).
      const ruleTopics = extractTopics(text);
      const topics = (ruleTopics.length ? ruleTopics : ai?.topics || []).filter((tp) => tp !== 'other');
      if (!topics.length) s.answers.otherQuestions.push(text);
      reply = topicReply(s, ctx, topics.length ? topics : ['other'], text);
      candidate.text_en = candidate.text_en || 'Asked a question about the job.';
    } else {
      reply = bot(s, 'back_on_track', {});
    }
    // Like a recruiter: answer, then "shall we continue, or do you have another question?"
    if (!NO_PAUSE.has(s.step)) s.paused = true;
    // Rules only: said as written (in LLM mode the model's own answer is kept, then the pause).
    messages.push({ ...combine(reply, promptFor(s, ctx)), fixed: !ai });
    for (const m of messages) m.progress = PROGRESS[s.step];
    return { state: s, candidate, messages, done: false };
  }

  const conf = (x) => x.confidence * (0.6 + 0.4 * sttConf);
  // Rule-based extractors first; the model's reading only fills a gap the rules left.
  const yesNo = () => {
    const r = extractYesNo(text);
    // The LLM says this turn was not an answer (a question, "repeat", off-topic, unclear): a weak
    // rule "yes" (a soft word like "theek") is not taken as consent. A clear "haan" still is.
    if (turn && r.value === true && r.confidence < 0.9 && turn.intent !== 'ANSWER') return { value: null, confidence: 0 };
    // Any yes/no word the rules heard (including a "yes... no" mix) decides. A "no" stays a "no".
    if (r.value !== null || r.confidence > 0 || !ai || ai.yes_no === 'unclear') return r;
    return { value: ai.yes_no === 'yes', confidence: AI_CONFIDENCE, via: 'ai' };
  };
  const fromAi = (r, value) => (r.value && conf(r) >= LOW_CONFIDENCE) || value === null ? r : { value, confidence: AI_CONFIDENCE, via: 'ai' };
  const areaOf = () => fromAi(extractArea(text, { soundAlike: s.step === 'area' }), ai?.area ?? null);
  const ageOf = () => fromAi(extractAge(text, lang), ai?.number >= 14 && ai?.number <= 80 ? ai.number : null);
  const payOf = () => (payUnit === 'day'
    ? fromAi(extractPay(text, lang, 'day'), ai?.number >= 200 && ai?.number <= 5000 ? ai.number : null)
    : fromAi(extractPay(text, lang), ai?.number >= 1000 && ai?.number <= 200000 ? ai.number : null));
  const joinOf = () => fromAi(extractJoinDate(text), ai?.join ?? null);
  const job = currentJob(s, ctx);
  let missed = false; // true when the rules could not understand this answer (the AI agent may help)
  const retryOr = (fallback, giveUp) => {
    // Ask again (simpler, then yes/no) or give up on this step.
    missed = true;
    if (escalate(s, fallback)) {
      messages.push(combine(bot(s, 'not_understood', {}), promptFor(s, ctx)));
      return true;
    }
    giveUp();
    return false;
  };
  let extracted = null;

  switch (s.step) {
    case 'consent': {
      extracted = yesNo();
      if (extracted.value === true && conf(extracted) >= LOW_CONFIDENCE) {
        goTo(s, firstMustStep(job));
      } else if (extracted.value === false && conf(extracted) >= LOW_CONFIDENCE) {
        messages.push({ ...bot(s, 'consent_no', vars(s, ctx, lang)), kind: 'end' });
        finish(s, 'declined');
      } else if (!retryOr(false, () => {})) {
        messages.push({ ...bot(s, 'consent_no', vars(s, ctx, lang)), kind: 'end' });
        finish(s, 'declined');
      }
      break;
    }

    case 'area': {
      if (s.mode === 'yesno') {
        extracted = yesNo();
        if (extracted.value !== null && conf(extracted) >= LOW_CONFIDENCE) {
          s.answers.area = { key: null, near: extracted.value, text };
          nextAfterMust(s, ctx);
          break;
        }
      } else {
        // "Did you say Kharadi?" after a guess from a sound-alike ("Karate"): yes takes it, no asks again.
        if (s.areaGuess) {
          const guess = s.areaGuess;
          s.areaGuess = null;
          const said = extractArea(text);
          const yn = extractYesNo(text).value;
          if (!said.value && yn === true) extracted = { value: guess, confidence: 0.95 };
          else if (!said.value && yn === false) {
            s.mode = 'simpler';
            messages.push(bot(s, 'area_again', {}, { expect: 'free' }));
            break;
          }
        }
        extracted = extracted?.value ? extracted : areaOf();
        if (extracted.guess) {
          s.areaGuess = extracted.value;
          const av = (l) => ({ area: areaName(extracted.value, l) });
          messages.push(bot(s, 'area_confirm', { ...av(lang), __en: av('en') }, { expect: 'yesno' }));
          break;
        }
        if (extracted.value && conf(extracted) >= LOW_CONFIDENCE) {
          s.answers.area = { key: extracted.value, near: null, text, km: job ? distanceKm(AREA_BY_KEY[extracted.value], AREA_BY_KEY[job.area_key]) : null };
          // Hiring line: no open job is within reach of their area. Say so, promise a call when one
          // comes up, and note their details (the general profile, then consent to be called).
          if (s.flow === 'line' && !s.jobId && !s.presetJobId && !s.general && noJobsNear(s, ctx, extracted.value)) {
            const av = (l) => ({ area: areaName(extracted.value, l) });
            messages.push(bot(s, 'no_jobs_area', { ...av(lang), __en: av('en') }));
            Object.assign(s, { noJob: true, general: true, jobId: null, prefer: null, noJobsNear: extracted.value });
            goTo(s, nextGeneral(s));
            break;
          }
          nextAfterMust(s, ctx);
          break;
        }
      }
      // Told that the jobs are in Pune, they still name a place outside it, or say no: no job for
      // them there. Say so, promise a call when one comes up, and note their details.
      if (s.outsideTold && s.flow === 'line' && !s.jobId && !s.general && (outsidePune(text) || extractYesNo(text).value === false)) {
        s.answers.area = { key: null, near: false, text, outside: true };
        messages.push(bot(s, 'no_jobs_far', {}));
        Object.assign(s, { noJob: true, general: true, jobId: null, prefer: null });
        goTo(s, nextGeneral(s));
        break;
      }
      retryOr(!!currentJob(s, ctx), () => {
        s.answers.area = { key: null, near: null, text };
        // A "yes" or their name again is no place at all (speech cut them off, or they misheard):
        // go on to the work without an area, as at any other step, never "no job in that area".
        const notAPlace = extractYesNo(text).value !== null || !!changedName(text);
        // Hiring line: a place we still cannot find in Pune has no job near it. Say so, promise a
        // call when one comes up, and note their details (never read out jobs far from them).
        if (s.flow === 'line' && !s.jobId && !s.presetJobId && !s.general && !notAPlace) {
          s.answers.area.unknown = true;
          messages.push(bot(s, 'no_jobs_unknown_area', {}));
          Object.assign(s, { noJob: true, general: true, jobId: null, prefer: null });
          goTo(s, nextGeneral(s));
          return;
        }
        messages.push(bot(s, 'move_on', {}));
        nextAfterMust(s, ctx);
      });
      break;
    }

    case 'shift':
    case 'aadhaar':
    case 'dates':
    case 'read':
    case 'police': {
      extracted = yesNo();
      const field = s.step === 'aadhaar' ? 'has' : 'ok';
      if (extracted.value !== null && conf(extracted) >= LOW_CONFIDENCE) {
        s.answers[s.step] = { [field]: extracted.value, text };
        nextAfterMust(s, ctx);
        break;
      }
      retryOr(false, () => {
        s.answers[s.step] = { [field]: null, text };
        messages.push(bot(s, 'move_on', {}));
        nextAfterMust(s, ctx);
      });
      break;
    }

    case 'age': {
      if (s.mode === 'yesno') {
        extracted = yesNo();
        if (extracted.value !== null && conf(extracted) >= LOW_CONFIDENCE) {
          s.answers.age = { value: null, adult: extracted.value, text };
          nextAfterMust(s, ctx);
          break;
        }
      } else {
        extracted = ageOf();
        if (extracted.value && conf(extracted) >= LOW_CONFIDENCE) {
          s.answers.age = { value: extracted.value, adult: extracted.value >= 18, text };
          nextAfterMust(s, ctx);
          break;
        }
      }
      retryOr(true, () => {
        s.answers.age = { value: null, adult: null, text };
        messages.push(bot(s, 'move_on', {}));
        nextAfterMust(s, ctx);
      });
      break;
    }

    case 'readback': {
      extracted = yesNo();
      // "No, I live in Hinjewadi": the corrected area is in the same answer, so take it and go on.
      const said = extractArea(text);
      if (extracted.value !== true && said.value && said.confidence >= 0.8 && enabledMust(job).includes('distance')) {
        s.corrections += 1;
        s.answers.area = { key: said.value, near: null, text, km: distanceKm(AREA_BY_KEY[said.value], AREA_BY_KEY[job.area_key]) };
        messages.push(bot(s, 'correct_noted', { item: t('rb_area', lang, { candArea: areaName(said.value, lang) }), __en: { item: t('rb_area', 'en', { candArea: areaName(said.value, 'en') }) } }));
        finishReadback(s, ctx, messages, job, lang);
        break;
      }
      if (extracted.value === true && conf(extracted) >= LOW_CONFIDENCE) {
        finishReadback(s, ctx, messages, job, lang);
        break;
      }
      if (extracted.value === false && conf(extracted) >= LOW_CONFIDENCE) {
        s.corrections += 1;
        // One correction round per call. A second "no" goes to the agency to check, not round again.
        if (s.corrections > 1) {
          addReview(s, 'Read-back not confirmed');
          messages.push(bot(s, 'move_on', {}));
          finishReadback(s, ctx, messages, job, lang, { confirmed: false });
          break;
        }
        const target = extractCorrectionTarget(text);
        if (target) {
          s.returnToReadback = true;
          messages.push(bot(s, 'correct_ok', {}));
          goTo(s, STEP_FOR_MUST[target === 'area' ? 'distance' : target]);
        } else {
          goTo(s, 'correct');
        }
        break;
      }
      retryOr(false, () => {
        addReview(s, 'Read-back not confirmed');
        messages.push(bot(s, 'move_on', {}));
        finishReadback(s, ctx, messages, job, lang, { confirmed: false });
      });
      break;
    }

    case 'correct': {
      const target = extractCorrectionTarget(text);
      const area = extractArea(text);
      if (area.value && area.confidence >= 0.8 && enabledMust(job).includes('distance')) {
        s.answers.area = { key: area.value, near: null, text, km: distanceKm(AREA_BY_KEY[area.value], AREA_BY_KEY[job.area_key]) };
        messages.push(bot(s, 'correct_noted', { item: t('rb_area', lang, { candArea: areaName(area.value, lang) }), __en: { item: t('rb_area', 'en', { candArea: areaName(area.value, 'en') }) } }));
        finishReadback(s, ctx, messages, job, lang);
      } else if (target && enabledMust(job).includes(target === 'area' ? 'distance' : target)) {
        // Ask that one thing again, then read back only that answer.
        s.returnToReadback = true;
        messages.push(bot(s, 'correct_ok', {}));
        goTo(s, STEP_FOR_MUST[target === 'area' ? 'distance' : target]);
      } else {
        // Still not clear what is wrong: never walk the whole list again. The agency checks it.
        addReview(s, 'Caller said the read-back was wrong');
        messages.push(bot(s, 'move_on', {}));
        finishReadback(s, ctx, messages, job, lang, { confirmed: false });
      }
      break;
    }

    case 'q1':
    case 'q2':
    case 'q3': {
      const words = normalize(text).split(' ').filter(Boolean).length;
      const label = job.questions[qIndex(s.step)].label;
      if (words >= 2 && sttConf >= 0.4) {
        s.answers[s.step] = { text, text_en: candidate.text_en, unclear: false, label };
      } else if (s.tries === 0) {
        s.tries = 1;
        s.mode = 'simpler';
        // Keep the short first answer; the candidate may add to it.
        s.answers[s.step] = { text, text_en: candidate.text_en, unclear: true, label };
        messages.push(promptFor(s, ctx));
        break;
      } else {
        const prev = s.answers[s.step]?.text;
        const combined = prev ? `${prev} ${text}` : text;
        // Still a one-word (or empty) answer after asking again: a person should look at it.
        const unclear = normalize(text).split(' ').filter(Boolean).length < 2;
        s.answers[s.step] = { text: combined, text_en: candidate.text_en, unclear, label };
        if (unclear) addReview(s, `"${label}" answer unclear`);
      }
      goTo(s, afterQ(s.step, job));
      break;
    }

    case 'pay': {
      extracted = payOf();
      if (extracted.value && conf(extracted) >= LOW_CONFIDENCE) {
        s.answers.pay = { value: extracted.value, text };
        goTo(s, 'join');
        break;
      }
      retryOr(false, () => {
        s.answers.pay = { value: null, text };
        addReview(s, 'Pay answer unclear');
        goTo(s, 'join');
      });
      if (s.step === 'join') messages.push(bot(s, 'move_on', {}));
      break;
    }

    case 'join': {
      if (s.mode === 'yesno') {
        extracted = yesNo();
        if (extracted.value !== null && conf(extracted) >= LOW_CONFIDENCE) {
          s.answers.join = { key: extracted.value ? 'thisweek' : 'notthisweek', text };
          extracted = { value: s.answers.join.key, confidence: extracted.confidence };
          goTo(s, 'other_roles');
          break;
        }
      } else {
        extracted = joinOf();
        if (extracted.value && conf(extracted) >= LOW_CONFIDENCE) {
          s.answers.join = { key: extracted.value, text };
          goTo(s, 'other_roles');
          break;
        }
      }
      retryOr(true, () => {
        s.answers.join = { key: null, text };
        goTo(s, 'other_roles');
      });
      break;
    }

    case 'questions': {
      let topics = extractTopics(text);
      if (!topics.length && ai?.intent === 'question') topics = ai.topics.filter((tp) => tp !== 'other');
      const yn = yesNo();
      const words = normalize(text).split(' ').filter(Boolean).length;
      // "That's all I wanted to ask": the model says it is not a question.
      const aiNoQuestions = ai && ai.intent === 'answer' && !extractTopics(text).length;
      if (topics.length) {
        s.questionRounds += 1;
        const msg = topicReply(s, ctx, topics, text);
        if (s.questionRounds < MAX_QUESTION_ROUNDS) {
          messages.push(combine(msg, promptFor(s, ctx)));
          break;
        }
        messages.push(msg);
      } else if (yn.value === false || (yn.value === true && words <= 2) || words === 0 || aiNoQuestions) {
        // "No questions" (or a bare "ok"): move to the outcome.
      } else {
        s.answers.otherQuestions.push(text);
        s.questionRounds += 1;
        const v = { ...vars(s, ctx, lang), __en: vars(s, ctx, 'en') };
        // The AI agent may have answered the question from the job's facts; otherwise a recruiter will.
        const reply = input.agentReply?.text
          ? botRaw(s, 'agent_answer', input.agentReply.text, input.agentReply.text_en || input.agentReply.text)
          : bot(s, 'topic_other', v);
        if (input.agentReply?.text) s.answers.agentAnswers = [...(s.answers.agentAnswers || []), { q: text, a: input.agentReply.text_en || input.agentReply.text }];
        else missed = true;
        if (s.questionRounds < MAX_QUESTION_ROUNDS) {
          messages.push(combine(reply, promptFor(s, ctx)));
          break;
        }
        messages.push(reply);
      }
      goTo(s, 'terms');
      break;
    }

    case 'offer': {
      extracted = yesNo();
      if (extracted.value === true && conf(extracted) >= LOW_CONFIDENCE) {
        const altId = s.offers[s.offerIdx];
        const accepted = offerMessage(s, ctx, 'offer_accepted');
        s.rematchJobId = altId;
        s.jobId = altId;
        goTo(s, 'pay');
        messages.push(combine({ ...accepted, kind: 'normal' }, promptFor(s, ctx)));
        break;
      }
      if (extracted.value === false && conf(extracted) >= LOW_CONFIDENCE) {
        s.offerIdx += 1;
        if (s.offerIdx < s.offers.length) {
          s.mode = 'ask';
          messages.push(promptFor(s, ctx));
        } else {
          goTo(s, 'pool');
        }
        break;
      }
      retryOr(false, () => goTo(s, 'pool'));
      break;
    }

    // ---------------------------------------------------------------- v3 steps

    case 'language': {
      extracted = extractLanguage(text);
      if (extracted.value && extracted.confidence >= LOW_CONFIDENCE) {
        s.lang = extracted.value;
        messages.push(bot(s, 'language_set', { language: { hi: 'Hindi', mr: 'Marathi', en: 'English' }[s.lang] }));
        goTo(s, s.name ? 'area' : 'name');
        break;
      }
      retryOr(false, () => goTo(s, s.name ? 'area' : 'name'));
      break;
    }

    case 'name': {
      const name = extractName(text);
      if (name) {
        s.name = name.split(' ')[0];
        // In Latin letters for the agency, letter by letter: never the translation ("ऋषि" is
        // Rishi, not "Sage").
        const english = input.text_en ? extractName(input.text_en) : null;
        s.answers.name = { value: latinName(name, english), local: name, text };
        extracted = { value: name, confidence: 0.9 };
        goTo(s, 'area');
        break;
      }
      retryOr(false, () => goTo(s, 'area'));
      break;
    }

    case 'work': {
      const num = extractJobNumber(text);
      const byNumber = num ? ctx.jobs.find((j) => String(j.number) === num && j.status === 'open') : null;
      if (byNumber) {
        chooseJob(s, ctx, byNumber.id, messages);
        extracted = { value: `job ${num}`, confidence: 0.95 };
        break;
      }
      // "Anything but security": the kinds of work they turned down are left out of the list.
      const x = extractJobChange(text);
      if (x?.exclude.length) {
        s.answers.work = { roles: x.want.length ? x.want : ['any'], text };
        extracted = { value: `not ${x.exclude.join(', ')}`, confidence: 0.9 };
        startPick(s, ctx, x.want, messages, { exclude: x.exclude });
        break;
      }
      const roles = extractRoles(text);
      // Work we have no name for ("driver", "cook"): note their words, never ask the same again.
      // ("मैं सॉफ्टवेयर इंजीनियर हूँ" is work they name, not a yes: only a clear yes word counts here.)
      const clearYes = extractYesNo(text);
      if (!roles.length && !(clearYes.value !== null && clearYes.confidence >= 0.88) && normalize(text).replace(/ /g, '').length >= 3 && sttConf >= 0.5) {
        s.answers.wantedWork = { roles: [], text, at: input.at ?? Date.now() };
        extracted = { value: text, confidence: 0.7 };
        const open = openJobs(s, ctx);
        if (!open.length) {
          messages.push(bot(s, 'no_jobs', {}));
          startGeneral(s, messages);
          break;
        }
        s.prefer = { want: [], picks: rankJobs(s, open), families: familiesOf(open) };
        goTo(s, 'prefer');
        break;
      }
      if (!roles.length && !retryOr(false, () => {})) {
        startPick(s, ctx, ['any'], messages);
        break;
      }
      if (!roles.length) break;
      s.answers.work = { roles, text };
      extracted = { value: roles.join(', '), confidence: 0.9 };
      startPick(s, ctx, roles, messages);
      break;
    }

    case 'pick': {
      const jobs = s.picks.map((id) => ctx.jobs.find((j) => j.id === id)).filter(Boolean);
      // A question about one of the jobs read out ("बैंक्वेट वाले का बताइए"): read that job, then ask.
      const named = (() => {
        const idx = extractPick(text, jobs.length);
        if (idx !== null) return jobs[idx];
        return bestNamed(jobs, text);
      })();
      // "Any other jobs?": the open jobs not read out yet; if there are none, say so and ask again.
      if (!named && OTHER_JOBS.test(normalize(text)) && extractPick(text, jobs.length) === null) {
        extracted = { value: 'other jobs', confidence: 0.9 };
        messages.push(otherJobs(s, ctx));
        break;
      }
      if (asksAbout(text) && (named || s.aboutJob)) {
        aboutJob(s, ctx, named || ctx.jobs.find((j) => j.id === s.aboutJob), messages);
        extracted = { value: `asked about job ${(named || {}).number || ''}`.trim(), confidence: 0.9 };
        break;
      }
      // The answer to "do you want this job?" after hearing it.
      if (s.aboutJob && !named && extractJobNumber(text) === null) {
        const yn = yesNo();
        if (yn.value === true && conf(yn) >= LOW_CONFIDENCE) {
          const id = s.aboutJob; s.aboutJob = null;
          chooseJob(s, ctx, id, messages);
          extracted = { value: `job ${ctx.jobs.find((j) => j.id === id)?.number}`, confidence: 0.9 };
          break;
        }
        if (yn.value === false && conf(yn) >= LOW_CONFIDENCE) {
          // Not that one: the list again (other jobs are still open to them).
          s.aboutJob = null;
          messages.push(pickMessage(s, ctx));
          extracted = { value: 'not that job', confidence: 0.9 };
          break;
        }
      }
      const num = extractJobNumber(text);
      const byNumber = num ? ctx.jobs.find((j) => String(j.number) === num && j.status === 'open') : null;
      let picked = byNumber?.id || null;
      if (!picked && jobs.length === 1 && /(^| )(पहला|पहली|पहिला|पहिली|पहिल्या|first|pehla|pehli|pahla|pahila|1)( |$)/.test(normalize(text))) picked = jobs[0].id; // "the first one"
      if (!picked && jobs.length === 1) {
        extracted = yesNo();
        if (extracted.value === true && conf(extracted) >= LOW_CONFIDENCE) picked = jobs[0].id;
        else if (extracted.value === false && conf(extracted) >= LOW_CONFIDENCE) {
          startGeneral(s, messages);
          break;
        }
      }
      if (!picked && jobs.length > 1 && extractPick(text, jobs.length) === null) {
        const yn = yesNo();
        if (NONE_OF_THESE.test(normalize(text)) || (yn.value === false && conf(yn) >= LOW_CONFIDENCE)) {
          extracted = { value: 'none of these', confidence: 0.9 };
          startGeneral(s, messages);
          break;
        }
      }
      if (!picked && jobs.length > 1) {
        const idx = extractPick(text, jobs.length);
        if (idx !== null) picked = jobs[idx].id;
        else {
          // The job read out that their words name best: work and area together, then work, then
          // area (on a tie, the one read out first). "Any of them" takes the first.
          const hits = namedJobs(jobs, text);
          if (hits.length) picked = hits[0].j.id;
          else if (extractRoles(text).includes('any')) picked = jobs[0].id;
        }
      }
      // A job not in the list read out but named exactly, by its work and its area ("Security guard
      // in Wakad", heard in an answer to a question): that job.
      if (!picked) {
        const all = namedJobs(openJobs(s, ctx).filter((j) => !j.private), text).filter((h) => h.score >= 3);
        if (all.length === 1) picked = all[0].j.id;
      }
      // A kind of work that is open but was not in the list read out ("housekeeping?"): read those.
      if (!picked) {
        const asked = extractRoles(text).filter((r) => r !== 'any').map(familyOf);
        const listed = jobs.map((j) => familyOf(j.role_key));
        const open = familiesOf(openJobs(s, ctx));
        if (asked.length && !asked.some((f) => listed.includes(f)) && asked.some((f) => open.includes(f))) {
          extracted = { value: asked.join(', '), confidence: 0.9 };
          startPick(s, ctx, asked, messages);
          break;
        }
      }
      if (picked) {
        chooseJob(s, ctx, picked, messages);
        extracted = { value: `job ${ctx.jobs.find((j) => j.id === picked)?.number || picked}`, confidence: 0.9 };
        break;
      }
      // Not understood twice: never push a job on them; note their details instead.
      retryOr(false, () => startGeneral(s, messages));
      break;
    }

    case 'prefer': {
      // After "we have no such job": a kind of work that is open goes back to the list; "yes" takes
      // the jobs we have; anything else is noted as the work they want, then pool consent.
      const named = extractRoles(text);
      const roles = named.filter((r) => r !== 'any').map(familyOf);
      const openFams = familiesOf(openJobs(s, ctx));
      const yn = yesNo();
      const at = input.at ?? Date.now();
      const note = (named) => {
        // "No, only electrician work": the work they named on the last turn, when this turn names none.
        const before = (s.answers.work?.roles || []).filter((r) => r !== 'any' && !openFams.includes(r));
        const fams = named.length ? named : yn.value === false ? before : named;
        // A plain "no" keeps the work they named before ("driver"); new words replace it.
        // A role they named before ("electrician") is kept when they only repeat their wish.
        const keep = !fams.length && s.answers.wantedWork?.text && (s.answers.wantedWork.roles?.length || yn.value === false || normalize(text).split(' ').length < 2);
        s.answers.wantedWork = keep ? s.answers.wantedWork : { roles: fams, text, at };
        if (fams.length) s.answers.work = { ...(s.answers.work || {}), roles: fams, text };
        const mk = (l) => ({ wanted: familyText(fams, l, 'or') });
        messages.push(bot(s, fams.length ? 'prefer_noted' : 'prefer_noted_any', { ...mk(lang), __en: mk('en') }));
        startGeneral(s, messages);
      };
      if (roles.some((f) => openFams.includes(f))) {
        extracted = { value: roles.join(', '), confidence: 0.9 };
        startPick(s, ctx, roles.filter((f) => openFams.includes(f)), messages);
        break;
      }
      if (roles.length) {
        extracted = { value: roles.join(', '), confidence: 0.9 };
        note(roles);
        break;
      }
      if ((yn.value === true && conf(yn) >= LOW_CONFIDENCE) || named.includes('any')) {
        extracted = yn;
        s.picks = s.prefer?.picks?.length ? s.prefer.picks : rankJobs(s, openJobs(s, ctx));
        s.prefer = null;
        goTo(s, 'pick');
        break;
      }
      if (yn.value === false && conf(yn) >= LOW_CONFIDENCE) {
        extracted = yn;
        note([]);
        break;
      }
      // Work we do not know by name ("driver", "cook"): note their words.
      if (normalize(text).split(' ').filter(Boolean).length >= 2 && sttConf >= 0.5) {
        note([]);
        break;
      }
      retryOr(false, () => note([]));
      break;
    }

    case 'other_roles': {
      extracted = yesNo();
      if (extracted.value !== null && conf(extracted) >= LOW_CONFIDENCE) {
        const roles = extractRoles(text).filter((r) => r !== 'any');
        s.answers.otherRoles = { ok: extracted.value, roles, text };
        goTo(s, travelOrQuestions(s));
        break;
      }
      retryOr(false, () => {
        s.answers.otherRoles = { ok: null, roles: [], text };
        goTo(s, travelOrQuestions(s));
      });
      break;
    }

    case 'travel': {
      if (s.mode === 'yesno') {
        extracted = yesNo();
        if (extracted.value !== null && conf(extracted) >= LOW_CONFIDENCE) {
          s.answers.travel = { km: extracted.value ? 10 : null, within10: extracted.value, text };
          goTo(s, 'questions');
          break;
        }
      } else {
        extracted = extractKm(text, lang);
        if (extracted.value && extracted.confidence >= LOW_CONFIDENCE) {
          s.answers.travel = { km: extracted.value, text };
          goTo(s, 'questions');
          break;
        }
      }
      retryOr(true, () => {
        s.answers.travel = { km: null, text };
        goTo(s, 'questions');
      });
      break;
    }

    case 'terms': {
      extracted = yesNo();
      const at = input.at ?? Date.now();
      if (extracted.value === true && conf(extracted) >= LOW_CONFIDENCE) {
        s.answers.terms = { ok: true, at, text };
        goTo(s, 'pool');
        break;
      }
      if (extracted.value === false && conf(extracted) >= LOW_CONFIDENCE) {
        // First "no": ask which line is not okay, then repeat only that line.
        s.answers.terms = { ok: false, at, text };
        goTo(s, 'terms_which');
        break;
      }
      retryOr(false, () => {
        s.answers.terms = { ok: null, at, text };
        addReview(s, 'Terms read-back not confirmed');
        goTo(s, 'pool');
      });
      break;
    }
    case 'terms_which': {
      const item = termsItem(text);
      if (item) {
        s.termsItem = item;
        goTo(s, 'terms_item');
        break;
      }
      retryOr(false, () => termsRefused(s, messages, null, input.at ?? Date.now(), text));
      break;
    }
    case 'terms_item': {
      extracted = yesNo();
      const at = input.at ?? Date.now();
      if (extracted.value === true && conf(extracted) >= LOW_CONFIDENCE) {
        s.answers.terms = { ok: true, at, text, rechecked: s.termsItem };
        goTo(s, 'pool');
        break;
      }
      if (extracted.value === false && conf(extracted) >= LOW_CONFIDENCE) {
        // A second "no" goes to review; the other lines are not read again.
        termsRefused(s, messages, s.termsItem, at, text);
        break;
      }
      retryOr(false, () => {
        s.answers.terms = { ok: null, at, text };
        addReview(s, 'Terms read-back not confirmed');
        goTo(s, 'pool');
      });
      break;
    }

    // ---------------------------------------------------------------- general profile
    // One answer each. Not understood: one simpler try, then move on (never a third ask).
    case 'g_work': case 'g_exp': case 'g_aadhaar': case 'g_age': case 'g_pay': case 'g_join': {
      const at = input.at ?? Date.now();
      const next = () => goTo(s, nextGeneral(s));
      const onceMore = (skip) => {
        missed = true;
        if (s.tries === 0) {
          s.tries = 1;
          s.mode = 'simpler';
          messages.push(combine(bot(s, 'not_understood', {}), promptFor(s, ctx)));
          return;
        }
        skip();
        next();
      };
      const words = normalize(text).split(' ').filter(Boolean).length;
      if (s.step === 'g_work') {
        const roles = extractRoles(text).filter((r) => r !== 'any');
        if (roles.length || (words >= 1 && sttConf >= 0.5)) {
          const fams = [...new Set(roles.map(familyOf))];
          s.answers.wantedWork = { roles: fams, text, at };
          if (fams.length) s.answers.work = { ...(s.answers.work || {}), roles: fams, text };
          extracted = { value: fams.length ? fams.join(', ') : text, confidence: 0.9 };
          next();
        } else onceMore(() => { s.answers.wantedWork = { roles: [], text, at }; });
      } else if (s.step === 'g_exp') {
        const yn = extractYesNo(text);
        if (words >= 1 && sttConf >= 0.5) {
          s.answers.experience = { none: yn.value === false && words <= 3, text, at };
          extracted = { value: text, confidence: 0.9 };
          next();
        } else onceMore(() => { s.answers.experience = { text: '', skipped: true }; });
      } else if (s.step === 'g_aadhaar') {
        extracted = yesNo();
        if (extracted.value !== null && conf(extracted) >= LOW_CONFIDENCE) {
          s.answers.aadhaar = { has: extracted.value, text };
          next();
        } else onceMore(() => { s.answers.aadhaar = { has: null, skipped: true, text }; });
      } else if (s.step === 'g_age') {
        extracted = ageOf();
        if (extracted.value && conf(extracted) >= LOW_CONFIDENCE) {
          s.answers.age = { value: extracted.value, adult: extracted.value >= 18, text };
          next();
        } else onceMore(() => { s.answers.age = { value: null, skipped: true, text }; });
      } else if (s.step === 'g_pay') {
        extracted = payOf();
        if (extracted.value && conf(extracted) >= LOW_CONFIDENCE) {
          s.answers.pay = { value: extracted.value, text };
          next();
        } else onceMore(() => { s.answers.pay = { value: null, skipped: true, text }; });
      } else {
        extracted = joinOf();
        if (extracted.value && conf(extracted) >= LOW_CONFIDENCE) {
          s.answers.join = { key: extracted.value, text };
          next();
        } else onceMore(() => { s.answers.join = { key: null, skipped: true, text }; });
      }
      break;
    }

    case 'pool': {
      extracted = yesNo();
      const at = input.at ?? Date.now();
      const decided = extracted.value !== null && conf(extracted) >= LOW_CONFIDENCE;
      if (!decided && retryOr(false, () => {})) break;
      s.answers.pool = { consent: decided ? extracted.value : null, at, text };
      if (s.askHeard && !s.answers.heard) {
        goTo(s, 'heard');
        messages.push(promptFor(s, ctx));
        break;
      }
      toOutcome(s, ctx, messages);
      break;
    }

    case 'heard': {
      // Analytics only: asked once, any answer accepted, never re-asked.
      s.answers.heard = { key: text ? extractHeard(text) : null, text };
      toOutcome(s, ctx, messages);
      break;
    }

    case 'slot': {
      const slots = currentJob(s, ctx).slots;
      const dayWords = slots.map((sl) => {
        const d = sl.split(' ')[0];
        return DAY_WORDS[{ mon: 'monday', tue: 'tuesday', wed: 'wednesday', thu: 'thursday', fri: 'friday', sat: 'saturday', sun: 'sunday' }[d]] || [];
      });
      // A day named in the answer ("Thursday") picks that slot, if exactly one slot is on that day.
      const norm = normalize(text);
      const dayHits = dayWords.map((words, i) => (words.some((w) => ` ${norm} `.includes(` ${w} `)) ? i : -1)).filter((i) => i >= 0);
      const byDay = dayHits.length === 1 ? dayHits[0] : null;
      const byOrder = extractChoice(text, [[], []]); // "first" / "second"
      extracted = yesNo();
      let picked = null;
      if (byDay !== null) picked = byDay;
      else if (byOrder !== null && byOrder < slots.length) picked = byOrder;
      else if (extracted.value === true) picked = s.slotTry;
      else if (extracted.value === false) {
        const next = s.slotTry === 0 && slots.length > 1 ? 1 : s.slotTry + 1;
        if (next < slots.length) {
          s.slotTry = next;
          messages.push(promptFor(s, ctx));
          break;
        }
        addReview(s, 'Needs a different interview time');
        messages.push({ ...bot(s, 'slot_none', vars(s, ctx, lang)), kind: 'end' });
        finish(s, 'no_slot');
        break;
      }
      if (picked === null) {
        if (!retryOr(false, () => {})) {
          addReview(s, 'Interview time not confirmed');
          messages.push({ ...bot(s, 'slot_none', vars(s, ctx, lang)), kind: 'end' });
          finish(s, 'no_slot');
        }
        break;
      }
      s.slot = slots[picked];
      const mk = (l) => ({ ...vars(s, ctx, l), slot: slotText(s.slot, l) });
      messages.push({ ...bot(s, 'booked', { ...mk(lang), __en: mk('en') }), kind: 'end' });
      extracted = { value: `slot ${picked + 1}` };
      candidate.text_en = candidate.text_en || (lang === 'en' ? text : `${slotText(s.slot, 'en')} works.`);
      finish(s, 'booked');
      break;
    }

    default:
      break;
  }

  // Steps the worker already answered ahead of time are filled in now, unless this turn already
  // asked the new step's question.
  if (!s.done && !messages.some((m) => m.step === s.step && m.expect)) applyPending(s, ctx);
  if (!candidate.text_en) candidate.text_en = gloss(candidate.step, extracted, text, lang);
  candidate.extracted = extracted && extracted.value !== undefined ? { value: extracted.value, confidence: extracted.confidence ?? null } : null;

  // Ask the next question if the handler moved to a new step without speaking yet.
  if (!s.done && !messages.some((m) => m.step === s.step && m.expect)) {
    const next = promptFor(s, ctx);
    if (messages.length && !messages[messages.length - 1].expect) {
      const last = messages.pop();
      messages.push(combine(last, next));
    } else messages.push(next);
  }
  if (answerFirst && messages.length) {
    // The answer was taken; their question is answered and, when the call simply moved to its next
    // question, it pauses there ("shall we continue?") instead of asking it straight away.
    if (messages.length === 1 && !s.done && !NO_PAUSE.has(s.step) && messages[0].text === promptFor(s, ctx).text) {
      s.paused = true;
      messages[0] = promptFor(s, ctx);
    }
    let first = messages[0];
    for (const r of [...answerFirst].reverse()) first = combine(r, first);
    messages[0] = { ...first, fixed: true };
  }
  // Tag messages with the step they belong to, for progress and quick replies.
  for (const m of messages) m.progress = PROGRESS[s.step];
  return { state: s, candidate, messages, done: s.done, missed };
}

export function progressOf(state) {
  return PROGRESS[state.step] ?? 0;
}
