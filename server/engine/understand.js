// Understanding every turn of a hiring-line call ("LLM converses, engine decides").
//
// Before a job is picked (and whenever the call is paused after answering a question), one Sarvam
// chat call reads what the caller said, with the question Riya just asked and the facts of every
// open job of the agency (or the picked job). It returns one label (an answer, a question about the
// jobs, something Riya cannot do, "yes, continue", "no", ...) and, for a job question, an answer
// taken from those facts. This file is the pure half: the context, the schema, and the checks.
// Every check here is deterministic; the engine (interview.js) then decides what happens.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AREAS, areaName } from './areas.js';
import { normalize } from './extract.js';
import { PERKS, ROLES, jobVars, offDaysText, roleName, shiftText } from './i18n.js';

const here = dirname(fileURLToPath(import.meta.url));
const SYSTEM_TEMPLATE = readFileSync(join(here, '..', 'prompts', 'understand_system.md'), 'utf8');

export const KINDS = ['ANSWER', 'JOB_QUESTION', 'LANGUAGE', 'CANNOT', 'CONTINUE_YES', 'CONTINUE_NO', 'REPEAT', 'HUMAN', 'UNCLEAR'];
const LANG_NAME = { hi: 'Hindi', mr: 'Marathi', en: 'English' };

export const UNDERSTAND_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['kind', 'value', 'language', 'reply', 'reply_english'],
  properties: {
    kind: { type: 'string', enum: KINDS },
    value: { type: ['string', 'null'] },
    language: { type: ['string', 'null'] },
    reply: { type: ['string', 'null'] },
    reply_english: { type: ['string', 'null'] },
  },
};

/** One job's facts in one English line (from the job record only). */
export function jobLine(job, agency, lang = 'en') {
  const v = jobVars(job, 'en', agency);
  // The names as the call says them in its language, so the model uses the same words.
  const said = lang !== 'en' ? ` (say: ${roleName(job.role_key, lang)}, ${areaName(job.area_key, lang)})` : '';
  const parts = [
    `${roleName(job.role_key, 'en')} in ${areaName(job.area_key, 'en')}${said}`,
    v.payText,
    shiftText(job, 'en'),
    `${v.workCount} days a week${offDaysText(job, 'en') ? `, ${offDaysText(job, 'en')} off` : ''}`,
  ];
  if (v.dates) parts.push(`dates: ${v.dates}`);
  if (job.openings) parts.push(`${job.openings} people needed`);
  if (job.pf === true) parts.push('PF given');
  if (job.pf === false) parts.push('no PF');
  if (job.food === true) parts.push('food given');
  if (job.food === false) parts.push('no food');
  if (job.room === true) parts.push('room to stay given');
  if (job.room === false) parts.push('no room to stay');
  const perks = (job.perks || []).filter((k) => PERKS[k]).map((k) => PERKS[k].en);
  if (perks.length) parts.push(perks.join(', '));
  const duties = ROLES[job.role_key]?.description?.en;
  if (duties) parts.push(`work: ${duties}`);
  return parts.filter(Boolean).join('; ');
}

/**
 * Everything the model gets for one turn.
 * @param question the line Riya said last (what the caller is answering)
 */
export function buildUnderstandContext(state, ctx, { question = '', jobs = [] } = {}) {
  const agency = ctx.agency?.name || 'QuickStaff';
  const list = jobs.length ? jobs.map((j, i) => `\n  ${i + 1}. ${jobLine(j, ctx.agency, state.lang)}`).join('') : ' none open right now';
  const facts = jobs.map((j) => jobLine(j, ctx.agency, state.lang)).join(' ');
  return {
    agency,
    lang: state.lang,
    question: String(question || '').slice(0, 400),
    paused: !!state.paused,
    jobsText: list,
    facts: `${facts} ${agency} Kaamyab Pune Hindi Marathi English`,
  };
}

export function understandSystemPrompt(c) {
  return SYSTEM_TEMPLATE
    .replaceAll('{agency}', c.agency)
    .replace('{question}', c.question.replace(/"/g, "'"))
    .replace('{paused_note}', c.paused ? 'Riya has just asked whether to continue with the interview: answers to that are CONTINUE_YES or CONTINUE_NO.\n' : '')
    .replace('{jobs}', c.jobsText)
    .replace('{language_name}', LANG_NAME[c.lang] || 'Hindi');
}

export function understandUserMessage(text) {
  return `The caller just said: "${String(text || '').replace(/"/g, "'").slice(0, 500)}"`;
}

// Numbers in a line, as plain digits ("16,500" -> 16500, Devanagari digits too).
const DEV_DIGITS = '०१२३४५६७८९';
function numbersIn(s) {
  const t = String(s || '').replace(/[०-९]/g, (d) => String(DEV_DIGITS.indexOf(d))).replace(/(\d),(?=\d)/g, '$1');
  return (t.match(/\d+(\.\d+)?/g) || []).map(Number);
}
const NO_INFO = /(जानकारी नहीं|पता नहीं|मालूम नहीं|माहिती नाही|माहीत नाही|don'?t (have|know)|do not (have|know)|no information|not (mentioned|available|sure))/i;
const PROMISE = /(guarantee|pakka|पक्का|गारंटी|selected|select ho|सिलेक्ट|you will get the job|नौकरी मिल जाएगी|नोकरी मिळेल|confirm(ed)? job)/i;

/**
 * Checks the model's answer to a job question against the facts it was given: every number and
 * every Pune area it says must be in the facts; short; no promise; no question. Returns the list
 * of problems (empty when the answer may be spoken).
 */
export function checkAnswer(reply, c, transcript = '') {
  const issues = [];
  const text = String(reply || '').trim();
  if (!text) return ['empty'];
  if (text.split(/\s+/).length > 45) issues.push('too long');
  if (text.split(/[।.!]+/).filter((x) => x.trim()).length > 2) issues.push('more than 2 sentences');
  if (/[?？]/.test(text)) issues.push('asks a question');
  if (PROMISE.test(text)) issues.push('promises something');
  // "I don't have that information": the engine's own line says it (and notes it for the agency).
  if (NO_INFO.test(text)) issues.push('no answer in the records');
  const known = new Set([...numbersIn(c.facts), ...numbersIn(transcript)]); // the caller's own numbers may be repeated
  for (const n of numbersIn(text)) if (!known.has(n) && !(n >= 1 && n <= 3)) issues.push(`number ${n} not in the job records`);
  const factsNorm = normalize(c.facts);
  for (const a of AREAS) {
    const names = [a.en, a.hi, a.mr].filter(Boolean);
    if (names.some((n) => text.includes(n)) && !factsNorm.includes(normalize(a.en))) issues.push(`place ${a.en} not in the job records`);
  }
  return [...new Set(issues)];
}

/** The model's label, checked. A job answer that fails a check is dropped (the engine answers). */
export function validateUnderstand(raw, c, transcript = '') {
  if (!raw || !KINDS.includes(raw.kind)) return null;
  const out = { kind: raw.kind, value: null, language: null, reply: null, reply_en: null, issues: [] };
  if (typeof raw.value === 'string' && raw.value.trim()) out.value = raw.value.trim().slice(0, 80);
  if (typeof raw.language === 'string' && raw.language.trim()) out.language = raw.language.trim().toLowerCase().slice(0, 30);
  // CONTINUE answers mean something only right after "shall we continue?".
  if ((out.kind === 'CONTINUE_YES' || out.kind === 'CONTINUE_NO') && !c.paused) out.kind = 'ANSWER';
  if (out.kind === 'LANGUAGE' && !['hi', 'mr', 'en'].includes(out.language)) {
    const byName = { hindi: 'hi', marathi: 'mr', english: 'en' }[out.language];
    if (byName) out.language = byName;
    else out.kind = 'CANNOT';
  }
  if (out.kind === 'JOB_QUESTION' && typeof raw.reply === 'string' && raw.reply.trim()) {
    const issues = checkAnswer(raw.reply, c, transcript);
    if (issues.length) out.issues = issues;
    else {
      out.reply = raw.reply.trim();
      out.reply_en = typeof raw.reply_english === 'string' ? raw.reply_english.trim() : null;
    }
  }
  return out;
}
