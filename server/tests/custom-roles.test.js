// Roles an agency types on Post a job that are not in roles.json (server/custom-roles.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROLES, roleName } from '../engine/i18n.js';
import { extractRoles } from '../engine/extract.js';
import { addCustomRole, customRole, findRoleByName, loadCustomRoles } from '../custom-roles.js';
import { createJob, findJob } from '../service.js';
import { db } from '../db.js';

test('a custom role has its name and two general questions in all three languages', () => {
  const r = customRole('c-tailor', { en: 'tailor', hi: 'टेलर', mr: 'टेलर' });
  assert.equal(r.name.en, 'Tailor');
  assert.equal(r.questions.length, 2);
  for (const q of r.questions) {
    assert.match(q.en, /tailor/);
    assert.match(q.hi, /टेलर/);
    assert.match(q.mr, /टेलर/);
  }
  assert.ok(r.defaults.shift_start && r.defaults.pay > 0);
  // No Hindi or Marathi given: the English name is used in every language.
  assert.equal(customRole('c-x', { en: 'Valet' }).name.mr, 'Valet');
});

test('adding a role: saved, usable for a job, and recognised when a caller names it', () => {
  const { key, created } = addCustomRole('quickstaff', { en: 'Driver', hi: 'ड्राइवर', mr: 'ड्रायव्हर' });
  assert.equal(created, true);
  assert.match(key, /^c-driver/);
  assert.equal(roleName(key, 'mr'), 'ड्रायव्हर');
  assert.ok(db.prepare('SELECT 1 FROM custom_roles WHERE key = ?').get(key), 'stored');
  assert.deepEqual(extractRoles('mujhe driver ki naukri chahiye'), [key]);
  assert.deepEqual(extractRoles('ड्रायव्हर काम आहे का'), [key]);
  const j = createJob({ role_key: key, area_key: 'wakad', languages: ['hi', 'mr'], slots: ['mon 11:00'], pay: 18000 });
  const job = findJob(j.id);
  assert.equal(job.role_key, key);
  assert.equal(job.questions.length, 1);
  assert.match(job.questions[0].hi, /ड्राइवर/);
});

test('the same name again, in any language or case, gives the existing role', () => {
  const first = addCustomRole('quickstaff', { en: 'Receptionist' });
  assert.equal(addCustomRole('securserve', { en: '  receptionist ' }).key, first.key);
  assert.equal(addCustomRole('securserve', { en: 'receptionist' }).created, false);
  assert.equal(addCustomRole('quickstaff', { en: 'security guard' }).key, 'security_guard', 'a built-in role is never added twice');
  assert.equal(findRoleByName('सिक्युरिटी गार्ड'), 'security_guard');
});

test('a role name must be 2 to 40 letters', () => {
  assert.throws(() => addCustomRole('quickstaff', { en: 'x' }), /2 to 40/);
  assert.throws(() => addCustomRole('quickstaff', { en: 'y'.repeat(41) }), /2 to 40/);
});

test('saved roles load back after a restart', () => {
  const { key } = addCustomRole('quickstaff', { en: 'Painter' });
  delete ROLES[key];
  loadCustomRoles();
  assert.equal(roleName(key, 'en'), 'Painter');
});

// ------------------------------------------------------------------ the agency's own role questions

import { addRoleQuestion, questionsFor } from '../custom-roles.js';
import { createState, respond, start } from '../engine/interview.js';
import { buildScorecard } from '../engine/scorecard.js';
import { hydrateJob } from '../service.js';
import { JOBS, AGENCY } from '../seed-data.js';

test('an added question is saved with the role, for that agency only', () => {
  const q = addRoleQuestion('quickstaff', 'picker', { en: 'Can you lift 20 kg boxes?', hi: 'क्या आप 20 किलो के डिब्बे उठा सकते हैं?', mr: 'तुम्ही 20 किलोचे खोके उचलू शकता का?' });
  assert.match(q.id, /^aq-/);
  assert.ok(questionsFor('picker', 'quickstaff').some((x) => x.id === q.id));
  assert.ok(!questionsFor('picker', 'securserve').some((x) => x.id === q.id), 'another agency never sees it');
  assert.ok(questionsFor('picker', 'securserve').length >= 2, 'the ready-made questions stay for everyone');
  assert.equal(addRoleQuestion('quickstaff', 'picker', { en: 'can you lift 20 kg boxes?' }).id, q.id, 'same wording: no copy');
  assert.throws(() => addRoleQuestion('quickstaff', 'picker', { en: 'Ok?' }), /5 to 200/);
  assert.throws(() => addRoleQuestion('quickstaff', 'no-such-role', { en: 'Can you drive?' }), /Unknown role/);
  // No Hindi or Marathi given: the English is used, so the call never has a blank question.
  const plain = addRoleQuestion('quickstaff', 'packer', { en: 'Have you used a tape gun?' });
  assert.equal(plain.mr, 'Have you used a tape gun?');
});

test('a job can ask three role questions; the call asks all three, then pay', () => {
  const extra = addRoleQuestion('quickstaff', 'picker', { en: 'Do you have safety shoes?', hi: 'क्या आपके पास सेफ्टी जूते हैं?', mr: 'तुमच्याकडे सेफ्टी बूट आहेत का?' });
  const made = createJob({ role_key: 'picker', area_key: 'hadapsar', languages: ['hi'], slots: ['mon 11:00'], question_ids: ['picker_missing', 'store_experience', extra.id, 'picker_speed'] });
  assert.deepEqual(made.question_ids, ['picker_missing', 'store_experience', extra.id], 'at most three');

  const seed = JOBS.find((j) => j.id === 'picker-hadapsar');
  const job = hydrateJob({ ...seed, status: 'open', question_ids: ['picker_missing', 'store_experience', extra.id] });
  const jobs = [job];
  const ctx = { job, jobs, agency: AGENCY };
  let state = createState({ job, lang: 'hi', name: 'Test' });
  const said = [...start(state, ctx).messages];
  const answers = ['हाँ जी', 'मुंढवा में', 'हाँ चलेगा', 'हाँ है', 'चौबीस साल', 'हाँ सही है',
    'ग्राहक से माफ़ी माँगूँगा और मैनेजर को बताऊँगा', 'एक साल सुपरमार्केट में काम किया', 'हाँ मेरे पास सेफ्टी जूते हैं'];
  for (const a of answers) {
    const r = respond(state, { text: a, confidence: 0.9 }, ctx);
    state = r.state;
    said.push(...r.messages);
  }
  assert.ok(said.some((m) => m.text === extra.hi), 'the added question is asked in the caller\'s language');
  assert.equal(state.answers.q3?.text, 'हाँ मेरे पास सेफ्टी जूते हैं');
  assert.equal(state.step, 'pay');
  const card = buildScorecard(state, job, jobs);
  assert.equal(card.answers.length, 3);
});

import { deleteRoleQuestion } from '../custom-roles.js';

test('deleting an added question: gone for new jobs, kept for jobs already posted, only by its agency', () => {
  const q = addRoleQuestion('quickstaff', 'packer', { en: 'Have you packed glass items before?' });
  const made = createJob({ role_key: 'packer', area_key: 'hadapsar', languages: ['hi'], slots: ['mon 11:00'], question_ids: [q.id] });
  assert.throws(() => deleteRoleQuestion('other-agency', 'packer', q.id), /not found/, 'another agency cannot delete it');
  assert.throws(() => deleteRoleQuestion('quickstaff', 'packer', 'packer_tape'), /not found/, 'built-in questions cannot be deleted');

  deleteRoleQuestion('quickstaff', 'packer', q.id);
  assert.ok(!questionsFor('packer', 'quickstaff').some((x) => x.id === q.id), 'no longer offered');
  assert.ok(db.prepare('SELECT deleted_at FROM role_questions WHERE id = ?').get(q.id).deleted_at > 0, 'kept in the database, marked deleted');
  assert.ok(findJob(made.id).questions.some((x) => x.id === q.id), 'the posted job still asks it');
  assert.throws(() => deleteRoleQuestion('quickstaff', 'packer', q.id), /not found/, 'twice: not found');

  loadCustomRoles();
  assert.ok(!questionsFor('packer', 'quickstaff').some((x) => x.id === q.id), 'still hidden after a restart');
  assert.notEqual(addRoleQuestion('quickstaff', 'packer', { en: 'Have you packed glass items before?' }).id, q.id, 'the same wording again makes a new question');
});
