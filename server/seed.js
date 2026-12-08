// Seeds the database on first start: the agency's open jobs, and 16 registered workers whose
// screening calls are played through the real interview engine (6 Hindi, 6 Marathi, 4 English).

import * as store from './db.js';
import { JOBS, CANDIDATES } from './seed-data.js';
import { answerCall, applyToJob, submitTurn } from './service.js';

const YES = { hi: ['हाँ जी।', 'Yes.'], mr: ['हो.', 'Yes.'], en: ['Yes.', 'Yes.'] };
const KM = { hi: ['दस किलोमीटर तक।', 'Up to ten kilometres.'], mr: ['दहा किलोमीटरपर्यंत.', 'Up to ten kilometres.'], en: ['About ten kilometres.', 'About ten kilometres.'] };
const V3_STEPS = new Set(['other_roles', 'travel', 'terms', 'pool']);
/** The answer a seeded candidate gives to a v3 step (c.v3 overrides the default yes). */
export function autoAnswer(step, c) {
  if (!V3_STEPS.has(step)) return null;
  if (c.v3?.[step]) return c.v3[step];
  return step === 'travel' ? KM[c.lang] : YES[c.lang];
}

export async function seedIfEmpty({ quiet = false } = {}) {
  if (store.jobCount() > 0) return false;
  const now = Date.now();
  JOBS.forEach((job, i) => store.insertJob(job, now - (JOBS.length - i) * 86400000));

  for (const [i, c] of CANDIDATES.entries()) {
    const appliedAt = now - c.appliedMinsAgo * 60000;
    // Each seeded candidate is a registered worker who can log in with their phone number.
    const user = { id: `seed-${i + 1}`, name: c.name, phone: c.phone, lang: c.lang, created_at: appliedAt - 86400000 };
    store.insertUser(user);
    const id = applyToJob({ jobId: c.job, user, lang: c.lang }, appliedAt);
    const calledAt = appliedAt + c.wait * 60000;

    if (c.noAnswer) {
      store.updateCandidate(id, {
        status: 'callback', note: c.noAnswer.note, retry_at: c.noAnswer.retry, called_at: calledAt, ended_at: calledAt,
        summary: 'Kaamyab will call again after her shift.',
      });
      continue;
    }

    answerCall(id, calledAt);
    let t = calledAt + 14000; // the greeting takes ~14 s
    const script = [...c.script];
    for (let guard = 0; guard < 60; guard++) {
      // Scripts were written before the v3 steps (other roles, travel, terms read-back, pool
      // consent): those get the candidate's v3 answers (or a plain yes) when the engine asks them.
      const step = store.getCandidate(id).state?.step;
      const auto = autoAnswer(step, c);
      const line = auto || script.shift();
      if (!line) break;
      const input = Array.isArray(line) ? { text: line[0], text_en: line[1] ?? (c.lang === 'en' ? line[0] : undefined), confidence: 0.9 } : line;
      t += input.silence ? 6500 : 3000 + Math.min(9000, (input.text?.length || 10) * 90);
      const view = await submitTurn(id, input, { now: t });
      // Time for Kaamyab to speak the next prompt.
      const spoken = (view.newMessages || []).reduce((n, m) => n + m.text.length, 0);
      t += 1500 + spoken * 70;
      if (view.done) break;
    }
    if (c.retry) store.updateCandidate(id, { retry_at: c.retry });
  }
  if (!quiet) console.log(`Seeded ${JOBS.length} jobs and ${CANDIDATES.length} workers with calls.`);
  return true;
}
