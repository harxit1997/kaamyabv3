// Optional LLM adapter. When LLM_PROVIDER=anthropic and ANTHROPIC_API_KEY are set, Claude writes
// the one-line scorecard summary for the recruiter. Any error, refusal or missing key returns
// null and the caller keeps the rule-based summary. The LLM never decides fit / not fit:
// outcomes come only from the engine's must-have rules.

import Anthropic from '@anthropic-ai/sdk';

const MODEL = 'claude-opus-5-5';
let client = null;

export function provider() {
  const p = (process.env.LLM_PROVIDER || '').trim().toLowerCase();
  const k = (process.env.ANTHROPIC_API_KEY || '').trim();
  if (p === 'anthropic' && k && !/your-anthropic-api-key/.test(k)) return 'anthropic';
  return null; // "openai" is reserved in .env.example but not implemented in this prototype.
}

function getClient() {
  if (!client) client = new Anthropic({ timeout: 20000, maxRetries: 1 });
  return client;
}

const SYSTEM = `You write one-line candidate summaries for a recruiter's dashboard at a blue-collar staffing agency in India.
Write at most 18 words of plain English, no names, no emoji, no quotation marks.
Lead with the facts that matter for the job: distance, shift, relevant experience, joining date, or why the candidate needs review.
Never judge accent, grammar, fluency, religion, caste or gender. Do not state a hiring decision; the outcome is given to you.`;

/**
 * @param scorecard the engine's scorecard (English)
 * @param job a short job description
 * @returns {Promise<string|null>}
 */
export async function writeSummary(scorecard, job) {
  if (!provider()) return null;
  try {
    const facts = {
      job,
      outcome: scorecard.outcome,
      mustHaves: scorecard.must.map((m) => ({ item: m.label, value: m.value, detail: m.detail, met: m.pass })),
      answers: scorecard.answers.map((a) => ({ question: a.label, answer: a.text_en || a.text, unclear: a.unclear })),
      expectedPay: scorecard.pay,
      canJoin: scorecard.join,
      askedAbout: scorecard.asked,
      reviewReasons: scorecard.review,
      rematchedTo: scorecard.rematch?.label || null,
    };
    const response = await getClient().beta.messages.create({
      model: MODEL,
      max_tokens: 2000,
      output_config: { effort: 'low' },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SYSTEM,
      messages: [{ role: 'user', content: `Summarise this screening call:\n${JSON.stringify(facts)}` }],
    });
    if (response.stop_reason === 'refusal') return null;
    const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join(' ').trim();
    return text ? text.replace(/^["']|["']$/g, '').slice(0, 200) : null;
  } catch (e) {
    if (e instanceof Anthropic.APIError) console.warn(`LLM summary skipped (API ${e.status ?? 'error'})`);
    else console.warn('LLM summary skipped');
    return null;
  }
}
