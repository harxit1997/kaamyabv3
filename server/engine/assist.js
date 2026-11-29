// Conversational assist: the pure half (no network). The chat model only *suggests*:
//  - what the worker meant, when the rule-based extractors could not tell, and
//  - one short, neutral acknowledgement to say before the next scripted question.
// Everything it returns is checked here. The interview engine stays in charge of the
// questions, the must-haves and the outcome, and "no" can never become "yes" (see interview.js).

import { AREAS } from './areas.js';

export const INTENTS = ['answer', 'question', 'human', 'repeat', 'offtopic', 'unclear'];
export const TOPIC_KEYS = ['pay', 'timing', 'weekly_off', 'pf', 'transport', 'food', 'uniform', 'overtime', 'other'];
export const JOIN_KEYS = ['today', 'tomorrow', 'dayafter', 'immediately', 'nextweek', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const AREA_KEYS = new Set(AREAS.map((a) => a.key));
const LANG_NAME = { hi: 'Hindi', mr: 'Marathi', en: 'English' };

/** What the step is asking for, in words the model can use. */
const STEP_HINT = {
  consent: 'Whether the worker agrees to start the call now (yes/no).',
  area: 'Which Pune area the worker lives in.',
  shift: 'Whether the worker is OK with the shift timing (yes/no).',
  aadhaar: 'Whether the worker has an Aadhaar card (yes/no).',
  age: "The worker's age in years.",
  readback: 'Whether the details read back to the worker are correct (yes/no).',
  correct: 'Which detail the worker wants to correct.',
  q1: 'A free answer about their work experience or how they would handle a situation.',
  q2: 'A free answer about their work experience or how they would handle a situation.',
  pay: 'The monthly pay the worker expects, in rupees.',
  join: 'When the worker can start the job.',
  questions: 'Whether the worker has any questions about the job, and what they ask.',
  offer: 'Whether the worker wants the other job being offered (yes/no).',
  slot: 'Which interview time suits the worker, or yes/no to the time offered.',
};

/** JSON schema the model must follow (Sarvam chat `response_format: json_schema`). */
export const RESPONSE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['intent', 'yes_no', 'area', 'number', 'join', 'topics', 'reply', 'reply_en'],
  properties: {
    intent: { type: 'string', enum: INTENTS },
    yes_no: { type: 'string', enum: ['yes', 'no', 'unclear'] },
    area: { type: ['string', 'null'] },
    number: { type: ['integer', 'null'] },
    join: { type: ['string', 'null'] },
    topics: { type: 'array', items: { type: 'string', enum: TOPIC_KEYS } },
    reply: { type: 'string' },
    reply_en: { type: 'string' },
  },
};

export function systemPrompt(lang) {
  const L = LANG_NAME[lang] || 'Hindi';
  const script = lang === 'en' ? 'Latin' : 'Devanagari';
  return `You help a polite phone-screening assistant for blue-collar jobs in Pune, India, understand what a worker said.
The worker's words come from speech-to-text, so they may be messy or mix Hindi, Marathi and English.
You never decide whether the worker is suitable for the job. Reply with JSON only, following the schema.

Fields:
- intent: "answer" if they answered the question; "question" if they asked something about the job instead; "human" if they want to talk to a real person; "repeat" if they want the question repeated; "offtopic" if they talked about something unrelated; "unclear" otherwise.
- yes_no: "yes" only when they clearly agree. Use "no" when they refuse or say it will not work for them. When in any doubt use "unclear". Never turn a refusal or a hesitant answer into "yes".
- area: the key of the Pune area they live in, chosen ONLY from the given list, when they name that place or a well-known landmark in it. Otherwise null. Do not guess.
- number: the number they said, as an integer (age in years, or monthly pay in rupees, e.g. "solah hazaar" = 16000). Otherwise null.
- join: when they can start, one of ${JOIN_KEYS.join(', ')}, or null.
- topics: if they asked about the job, which topics; otherwise an empty list.
- reply: one short, warm, neutral acknowledgement of what they just said, in ${L} only, in ${script} script, at most 12 words. The assistant is a woman: in Hindi use feminine first-person forms ("समझ गई", "नोट कर लिया", never "समझ गया"); in Marathi use "समजलं" style. Speak like a respectful local caller ("जी", "अच्छा", "ठीक है" style for Hindi; "बरं", "ठीक आहे" style for Marathi). Write numbers as words, never digits. No question, no promises, no opinion on whether they will get the job, and no praise or criticism of the answer. Use an empty string if unsure.
- reply_en: the same acknowledgement in English.`;
}

export function userPrompt({ lang, step, botLine, answer }) {
  return JSON.stringify({
    call_language: LANG_NAME[lang] || 'Hindi',
    what_the_question_asks: STEP_HINT[step] || '',
    assistant_said: String(botLine || '').slice(0, 600),
    worker_said: String(answer || '').slice(0, 500),
    pune_areas: AREAS.map((a) => ({ key: a.key, name: a.en, local: a.hi })),
  });
}

// ------------------------------------------------------------------ checking the model's output

const DEVANAGARI = /[ऀ-ॿ]/;
const LATIN = /[A-Za-z]/;
const DIGITS = /[0-9०-९₹]/;
// The acknowledgement must never sound like a hiring decision or a promise.
const BANNED = [
  /select/i, /hired?\b/i, /guarantee/i, /confirm/i, /\bjob is yours/i, /congrat/i, /reject/i, /\bfit\b/i,
  /पक्का/, /पक्की/, /चुन लिया/, /चयन/, /नौकरी मिल/, /बधाई/, /निवड/, /नोकरी मिळ/, /अभिनंदन/, /रिजेक्ट/, /सिलेक्ट/,
  /समझ गया/, /समझ गए/, // the assistant speaks as a woman (see the greeting)
  // No praise or judgement of answers (the recruiter judges, and the bot must sound the same to everyone).
  /\b(good|great|excellent|perfect|wonderful|nice|impressive|well done)\b/i,
  /अच्छा जवाब/, /बहुत अच्छा/, /बढ़िया/, /शानदार/, /बेहतरीन/, /उत्तम/, /छान/, /सुंदर/, /मस्त/, /वाह/,
];

function cleanLine(raw, { lang, max }) {
  if (typeof raw !== 'string') return null;
  const s = raw.replace(/\s+/g, ' ').trim();
  if (!s || s.length > max || s.includes('?') || DIGITS.test(s) || BANNED.some((re) => re.test(s))) return null;
  if (lang === 'en' ? DEVANAGARI.test(s) : LATIN.test(s) || !DEVANAGARI.test(s)) return null;
  return s;
}

/**
 * Validates the model's JSON. Unknown values are dropped, never guessed.
 * @returns {{ ai: object, reply: string|null, reply_en: string|null } | null}
 */
export function sanitize(raw, lang) {
  if (!raw || typeof raw !== 'object') return null;
  const ai = {
    intent: INTENTS.includes(raw.intent) ? raw.intent : 'unclear',
    yes_no: ['yes', 'no'].includes(raw.yes_no) ? raw.yes_no : 'unclear',
    area: typeof raw.area === 'string' && AREA_KEYS.has(raw.area) ? raw.area : null,
    number: Number.isInteger(raw.number) && raw.number > 0 && raw.number <= 500000 ? raw.number : null,
    join: JOIN_KEYS.includes(raw.join) ? raw.join : null,
    topics: Array.isArray(raw.topics) ? [...new Set(raw.topics.filter((t) => TOPIC_KEYS.includes(t)))] : [],
  };
  let reply = cleanLine(raw.reply, { lang, max: 90 });
  let replyEn = cleanLine(raw.reply_en, { lang: 'en', max: 120 });
  if (!reply || (lang !== 'en' && !replyEn)) { reply = null; replyEn = null; }
  if (lang === 'en') replyEn = reply;
  return { ai, reply, reply_en: replyEn };
}

/** Parses the model's text into JSON, tolerating a ```json fence. */
export function parseJson(text) {
  if (typeof text !== 'string') return null;
  const body = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(body.slice(start, end + 1));
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ the acknowledgement

// Steps where a short acknowledgement before the next question reads naturally. The read-back,
// the outcome and the slot booking always use only the scripted lines. Role answers (q1, q2) get
// none either: the recruiter judges them, and any comment from the bot could sound like a grade.
const ACK_FROM = new Set(['consent', 'area', 'shift', 'aadhaar', 'age', 'pay', 'join']);
const ACK_TO = new Set(['area', 'shift', 'aadhaar', 'age', 'readback', 'q1', 'q2', 'pay', 'join', 'questions']);

/** The model's reading of the step's value, in the engine's terms (to check that both agree). */
function aiValueFor(step, ai) {
  if (['consent', 'shift', 'aadhaar'].includes(step)) return ai.yes_no === 'yes' ? true : ai.yes_no === 'no' ? false : undefined;
  if (step === 'area') return ai.area ?? undefined;
  if (step === 'age' || step === 'pay') return ai.number ?? undefined;
  if (step === 'join') return ai.join ?? undefined;
  return undefined;
}

/**
 * Puts the acknowledgement in front of the bot's next line, only when the engine understood the
 * answer, moved on to a normal question, and agrees with the model about what was said.
 * @returns the (possibly) updated messages array
 */
export function withAcknowledgement(prevState, result, out) {
  if (!out?.reply || !result?.candidate || result.done || !result.messages?.length) return result?.messages || [];
  const from = prevState.step;
  const to = result.state.step;
  if (from === to || !ACK_FROM.has(from) || !ACK_TO.has(to)) return result.messages;
  if (result.state.mode !== 'ask' || (result.state.asides || 0) !== (prevState.asides || 0)) return result.messages;
  const got = result.candidate.extracted?.value;
  if (got === null || got === undefined) return result.messages; // the engine gave up on this step
  if (result.candidate.agent) return result.messages; // the AI agent resolved this turn, not the assist
  // The assist must itself have heard the same answer; "unclear" never gets an acknowledgement.
  const said = aiValueFor(from, out.ai);
  if (said === undefined || said !== got) return result.messages;
  const [first, ...rest] = result.messages;
  if (first.kind === 'end') return result.messages;
  return [{ ...first, text: `${out.reply} ${first.text}`, text_en: `${out.reply_en || ''} ${first.text_en || ''}`.trim() }, ...rest];
}
