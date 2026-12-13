// The Sarvam AI agent brain (sarvam-105b-conversations, Sarvam's model for real-time voice agents).
//
// The interview engine stays in charge of the conversation and of every decision: it asks the
// questions, reads every must-have back and decides fit / not fit by rules. The agent is called
// only when those rules could not understand a reply, and does two things:
//   1. Interprets free speech ("haan, raat ko chalega par pehle pagaar batao") into the short
//      canonical answer the rules understand ("yes"), so the call doesn't stall on a retry.
//   2. Answers the candidate's own questions about the job, from the job's facts only.
// Any error, timeout or doubtful output returns null and the engine's normal retry ladder runs.

import { SarvamAIClient } from 'sarvamai';
import { AREAS } from '../engine/areas.js';

export const MODEL = process.env.SARVAM_AGENT_MODEL?.trim() || 'sarvam-105b-conversations';
const LANG_NAME = { hi: 'Hindi', mr: 'Marathi', en: 'English' };
const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const DAY_OF = { mon: 'monday', tue: 'tuesday', wed: 'wednesday', thu: 'thursday', fri: 'friday', sat: 'saturday', sun: 'sunday' };

const key = () => process.env.SARVAM_API_KEY?.trim() || '';
export const configured = () => key().length > 0 && !/your-sarvam-api-key/.test(key()) && process.env.SARVAM_AGENT !== 'off';

let client = null;
let clientKey = '';
function getClient() {
  if (!client || clientKey !== key()) {
    client = new SarvamAIClient({ apiSubscriptionKey: key(), timeoutInSeconds: 6, maxRetries: 0 });
    clientKey = key();
  }
  return client;
}

/** One JSON-mode chat completion. Returns the parsed object or null. */
async function chatJson(system, user, maxTokens = 220) {
  if (!configured()) return null;
  const res = await getClient().chat.completions({
    model: MODEL,
    temperature: 0.1,
    max_tokens: maxTokens,
    response_format: { type: 'json_object' },
    messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
  });
  const text = res?.choices?.[0]?.message?.content || '';
  const json = text.match(/\{[\s\S]*\}/)?.[0];
  if (!json) return null;
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

// Kinds of work the hiring line knows, as the engine's rules read them (English words).
export const WORK_WORDS = ['security', 'housekeeping', 'warehouse', 'delivery', 'waiter', 'banquet', 'bouncer', 'kitchen', 'cook', 'shop', 'any'];

/** What a valid canonical answer looks like for each interview step. */
export function answerSpec(step, mode, job) {
  if (mode === 'yesno' || ['consent', 'shift', 'aadhaar', 'readback', 'offer', 'g_aadhaar', 'pool'].includes(step)) {
    return { kind: 'yesno', hint: '"yes" or "no"', allowed: ['yes', 'no'], valid: (v) => v === 'yes' || v === 'no' };
  }
  switch (step) {
    case 'area': {
      const names = AREAS.map((a) => a.en);
      return { kind: 'area', hint: 'one Pune area name from the allowed list (match landmarks and misspellings to the area)', allowed: names, valid: (v) => names.includes(v) };
    }
    case 'work': case 'g_work': case 'prefer':
      return { kind: 'work', hint: 'the kinds of work they want, comma separated, only from the allowed list ("any" for any work)', allowed: WORK_WORDS, valid: (v) => v.split(',').map((x) => x.trim()).every((x) => WORK_WORDS.includes(x)) };
    case 'pick':
      return { kind: 'pick', hint: 'the number of the job they chose from the list just read ("1", "2" or "3"), "none" if they want none of these jobs, or "other" if they ask for other jobs', valid: (v) => /^[1-9]$/.test(v) || v === 'none' || v === 'other' };
    case 'g_age':
    case 'age':
      return { kind: 'number', hint: 'the age in years as digits, e.g. "24"', valid: (v) => /^\d{1,2}$/.test(v) && +v >= 14 && +v <= 70 };
    case 'g_pay':
      return { kind: 'number', hint: 'expected pay in rupees as digits, per month or per day as they said it (convert "15 hazaar" to 15000, "aath sau" to 800)', valid: (v) => /^[0-9]{3,6}$/.test(v) };
    case 'pay':
      return { kind: 'number', hint: 'expected monthly pay in rupees as digits, e.g. "15000" (convert "15 hazaar" to 15000)', valid: (v) => /^\d{4,6}$/.test(v) };
    case 'g_join':
    case 'join':
      return { kind: 'join', hint: `one of: "today", "tomorrow", "next week", or a weekday name (${DAYS.join(', ')})`, valid: (v) => ['today', 'tomorrow', 'next week', ...DAYS].includes(v) };
    case 'slot': {
      const days = (job?.slots || []).map((s) => DAY_OF[s.split(' ')[0]]).filter(Boolean);
      return { kind: 'slot', hint: `"yes" (the slot just offered works), "no" (it does not), or the weekday of the slot they picked: ${days.join(', ')}`, valid: (v) => v === 'yes' || v === 'no' || days.includes(v) };
    }
    default:
      return null; // role questions, corrections and free questions are not interpreted
  }
}

function factsOf(job) {
  if (!job) return {}; // no job picked yet: nothing to answer from
  return {
    role: job.roleEn || job.role,
    area: job.areaEn || job.area,
    address: job.address,
    pay_per_month_rupees: job.pay,
    pf: !!job.pf,
    shift: job.shiftEn || job.shift,
    working_days: job.workDays,
    days_per_week: job.daysPerWeek,
    perks: job.perksEn || job.perks,
    notes: job.notesAll?.en || '',
    description: job.descriptionEn || job.description,
    interview_slots: job.slotsEn || job.slots,
  };
}

const INTERPRET_SYSTEM = `You are the listening brain of Kaamyab, a phone interviewer for blue-collar jobs in Pune, India.
Candidates speak Hindi, Marathi or English, often mixed and informal. The text comes from speech recognition and can
have small spelling errors (for example "हडसन" or "हडपसन" for Hadapsar).
You get the question that was just asked and the candidate's reply. Return ONLY a JSON object:
{"type": "answer" | "question" | "jobs" | "unclear", "value": string|null, "reply": string|null, "reply_en": string|null, "work": string[]}

type "answer": the reply answers the question. "value" MUST be the short canonical answer in the required format,
  never the candidate's words. Examples:
  - Q "Can you work the night shift?" reply "हाँ जी चल जाएगा, कोई दिक्कत नहीं" -> {"type":"answer","value":"yes"}
  - Q "Can you work the night shift?" reply "रात्री जमणार नाही हो" -> {"type":"answer","value":"no"}
  - Q "Where do you live?" reply "मैं हडसन में रहता हूँ गाडीतळ के पास" -> {"type":"answer","value":"Hadapsar"}
  - Q "Expected pay?" reply "पंधरा हजार तरी पाहिजे" -> {"type":"answer","value":"15000"}
  - Q "When can you join?" reply "परसों सोमवार से" -> {"type":"answer","value":"monday"}
  Never guess. If the reply does not clearly give the answer, use "unclear". Never turn a "no" into a "yes".
type "question": the candidate asks something about the job instead of answering. Put a short spoken answer (ONE simple
  sentence that answers only what was asked; the interviewer repeats its own question right after, so do not repeat it) in the candidate's language in "reply", using ONLY the job facts, and the English version in
  "reply_en". If the facts do not cover it, say you will ask the agency and let them know. Never mention "facts" or
  "data". If the reply both answers and asks, choose "answer".
type "jobs": ONLY when job_facts is empty (no job picked yet). The candidate asks which jobs there are, for
  other jobs, or for jobs of a kind of work, instead of answering ("do you have any other?", "koi security ki naukri
  hai?", "any job related to that?"). Put the kinds of work they asked about in "work" (from allowed_work, [] for any
  job). If the reply both answers and asks about jobs, choose "jobs".
  - Q "Where have you worked before?" reply "Do you have any other jobs available?" -> {"type":"jobs","work":[]}
  - Q "How old are you?" reply "pehle batao security ki naukri hai kya" -> {"type":"jobs","work":["security"]}
type "unclear": anything else; "value" is null.`;

/**
 * Interprets one reply the rules could not understand.
 * @returns {Promise<{type:'answer', value:string} | {type:'question', reply:string, reply_en:string} | null>}
 */
export async function interpret({ step, mode, lang, question, reply, job }) {
  const spec = answerSpec(step, mode, job);
  // Before a job is picked every step is read (a free answer can still be a question about jobs).
  if ((!spec && job) || !reply?.trim()) return null;
  const user = JSON.stringify({
    language: LANG_NAME[lang],
    question_asked: question,
    required_answer_format: spec ? spec.hint : 'none: any answer is fine here; only tell whether they answered or asked about jobs',
    ...(spec?.allowed ? { value_must_be_one_of: spec.allowed } : {}),
    candidate_reply: reply,
    job_facts: factsOf(job),
    ...(job ? {} : { allowed_work: WORK_WORDS.filter((w) => w !== 'any') }),
  });
  const out = await chatJson(INTERPRET_SYSTEM, user).catch(() => null);
  if (!out || typeof out !== 'object') return null;
  if (out.type === 'jobs' && !job) {
    const work = (Array.isArray(out.work) ? out.work : []).map((w) => String(w).trim().toLowerCase()).filter((w) => WORK_WORDS.includes(w) && w !== 'any');
    return { type: 'jobs', work: [...new Set(work)] };
  }
  if (!spec) return null;
  if (out.type === 'answer' && typeof out.value === 'string') {
    const value = out.value.trim().toLowerCase().replace(/\s+/g, ' ');
    let canonical = value;
    if (spec.kind === 'area') canonical = AREAS.find((x) => x.en.toLowerCase() === value)?.en;
    if (spec.kind === 'work') canonical = [...new Set(value.split(',').map((x) => x.trim()).filter(Boolean))].join(', ');
    // "15000-16000" or "15,000 rupees" -> "15000" (a range keeps its first number).
    if (spec.kind === 'number') canonical = value.replace(/,/g, '').match(/\d+/)?.[0];
    return canonical && spec.valid(canonical) ? { type: 'answer', value: canonical } : null;
  }
  if (out.type === 'question' && typeof out.reply === 'string' && out.reply.trim()) {
    return { type: 'question', reply: out.reply.trim().slice(0, 400), reply_en: String(out.reply_en || out.reply).trim().slice(0, 400) };
  }
  return null;
}

const ANSWER_SYSTEM = `You are Kaamyab, a friendly phone interviewer for blue-collar jobs in Pune, India.
At the end of the interview the candidate asked a question. Answer it using ONLY the job facts given.
Return ONLY JSON: {"known": boolean, "reply": string, "reply_en": string}
- "reply": one or two short, simple spoken sentences in the candidate's language. No lists, no symbols.
- "reply_en": the same answer in English.
- If the facts answer only part of the question, answer that part and say you will ask the agency about the rest and let them know.
- If the facts do not answer it at all, set "known" to false. Never mention "facts" or "data".
Never promise anything that is not in the facts (no extra pay, no guaranteed selection).`;

/** Answers a candidate's question from the job facts. Returns { text, text_en } or null. */
export async function answerQuestion({ lang, question, job }) {
  if (!question?.trim()) return null;
  const user = JSON.stringify({ language: LANG_NAME[lang], candidate_question: question, job_facts: factsOf(job) });
  const out = await chatJson(ANSWER_SYSTEM, user).catch(() => null);
  if (!out?.known || typeof out.reply !== 'string' || !out.reply.trim()) return null;
  return { text: out.reply.trim().slice(0, 400), text_en: String(out.reply_en || out.reply).trim().slice(0, 400) };
}
