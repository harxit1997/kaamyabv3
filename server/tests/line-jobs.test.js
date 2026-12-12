// The hiring line offers every open job of the agency, read live from the portal: a job posted a moment
// ago, every role (including one the agency typed in), in Hindi, Marathi and English, by the work's
// name or by its job number. Closed jobs, other agencies' jobs and shops' private jobs never come up.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as store from '../db.js';
import { seedIfEmpty } from '../seed.js';
import { allJobs, answerCall, createJob, sessionView, startLineCall, submitTurn } from '../service.js';
import { ROLES, roleName } from '../engine/i18n.js';
import { AREAS, areaName } from '../engine/areas.js';
import { extractRoles } from '../engine/extract.js';
import { addCustomRole } from '../custom-roles.js';

await seedIfEmpty({ quiet: true });

const LANG_WORD = { hi: 'हिंदी', mr: 'मराठी', en: 'English' };

/** A hiring-line call: language, name, then the given answers. Returns the engine state. */
async function lineCall(lang, answers, agencyId = 'quickstaff') {
  const id = startLineCall({ agencyId, phone: '' });
  answerCall(id);
  for (const text of [LANG_WORD[lang], lang === 'en' ? 'Rahul' : 'राहुल', ...answers]) {
    if (sessionView(id).done) break;
    await submitTurn(id, { text, confidence: 0.95 });
  }
  return store.getCandidate(id).state;
}
const offered = (st, job) => (st.picks || []).includes(job.id) || st.jobId === job.id;

test('a job posted just now, for every role, is offered by its work and picked by its number, in all three languages', async () => {
  const areas = AREAS.map((a) => a.key);
  const custom = addCustomRole('quickstaff', { en: 'Tailor', hi: 'दर्ज़ी', mr: 'शिंपी' }).key;
  const roles = [...Object.keys(ROLES).filter((k) => !k.startsWith('_')), custom];
  let i = 0;
  for (const role of [...new Set(roles)]) {
    const job = createJob({ agency_id: 'quickstaff', role_key: role, area_key: areas[(i++ * 7) % areas.length], slots: ['mon 10:00'], languages: ['hi', 'mr', 'en'] });
    for (const lang of ['hi', 'mr', 'en']) {
      const byWork = await lineCall(lang, [areaName(job.area_key, lang), roleName(job.role_key, lang)]);
      assert.ok(offered(byWork, job), `${role} [${lang}] offered by name`);
      const byNumber = await lineCall(lang, [areaName(job.area_key, lang), String(job.number)]);
      assert.equal(byNumber.jobId, job.id, `${role} [${lang}] picked by job number ${job.number}`);
    }
  }
});

test('closed jobs, other agencies\' jobs and shops\' private jobs are never offered', async () => {
  const never = allJobs().filter((j) => j.status !== 'open' || j.private || (j.agency_id || 'quickstaff') !== 'quickstaff');
  assert.ok(never.length >= 3);
  for (const j of never) {
    const st = await lineCall('hi', [areaName(j.area_key, 'hi'), roleName(j.role_key, 'hi')]);
    assert.ok(!offered(st, j), `${j.id} (${j.status}, ${j.agency_id}${j.private ? ', private' : ''}) must not be offered`);
  }
});

test('more than 3 jobs of one kind: "any other?" reads the next ones, so every job can be reached', async () => {
  for (const a of ['fursungi', 'manjri', 'wagholi', 'dhayari']) createJob({ agency_id: 'quickstaff', role_key: 'gardener', area_key: a, slots: ['mon 10:00'], languages: ['hi'] });
  const gardens = allJobs().filter((j) => j.status === 'open' && j.role_key === 'gardener' && j.agency_id === 'quickstaff');
  assert.ok(gardens.length > 3);
  const first = await lineCall('hi', ['हडपसर', 'माली']);
  assert.equal(first.picks.length, 3);
  const more = await lineCall('hi', ['हडपसर', 'माली', 'इनमें से कोई नहीं, दूसरी कोई माली की नौकरी है?']);
  assert.equal(more.step, 'pick');
  assert.ok(more.picks.length >= 1);
  assert.ok(more.picks.every((id) => !first.picks.includes(id)), 'the jobs already read out are not read again');
});

test('everyday words for the work are understood before any job is picked', () => {
  const cases = {
    security_guard: ['गार्ड', 'चौकीदार', 'वॉचमन', 'सुरक्षा रक्षक', 'watchman'],
    housekeeping: ['सफाई का काम', 'झाड़ू पोछा', 'साफसफाई', 'cleaning job'],
    warehouse: ['पैकिंग', 'गोदाम का काम', 'गोडाऊन', 'warehouse helper'],
    delivery_rider: ['डिलीवरी', 'डिलिव्हरी बॉय', 'delivery boy'],
    cook: ['खाना बनाने का काम', 'स्वयंपाक', 'cook'],
    waiter: ['वेटर', 'होटल में काम'],
  };
  for (const [role, words] of Object.entries(cases)) for (const w of words) assert.ok(extractRoles(w).includes(role), `${w} -> ${role}`);
  assert.deepEqual(extractRoles('खाना मिलता है?'), [], 'a question about meals is not the cook job');
});
