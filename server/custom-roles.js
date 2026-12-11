// Roles an agency adds on Post a job when the work is not in server/roles.json ("Driver",
// "Receptionist"). A custom role joins the same ROLES table the call uses, so the hiring line says
// its name in the caller's language, recognises it when a caller names it, and asks two general
// questions about it (the built-in roles have questions written for the work).
//
// Stored in `custom_roles` (key, agency_id, name {en, hi, mr}). Keys start with "c-". Roles are
// shared across agencies: a second agency typing "Driver" gets the same role, so workers who
// called about one driver job show up as leads for the next.

import { randomUUID } from 'node:crypto';
import { db } from './db.js';
import { ROLES } from './engine/i18n.js';
import { addRoleWords } from './engine/extract.js';

const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };
const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const title = (s) => clean(s).replace(/^./, (c) => c.toUpperCase());
const same = (a, b) => clean(a).toLowerCase() === clean(b).toLowerCase();

/** The role entry for a custom role: the same shape as one in roles.json (pure; unit-tested). */
export function customRole(key, name) {
  const n = { en: title(name.en), hi: clean(name.hi) || title(name.en), mr: clean(name.mr) || title(name.en) };
  return {
    custom: true,
    name: n,
    description: {
      en: `Work as a ${n.en.toLowerCase()}. The agency explains the details at the interview.`,
      hi: `${n.hi} का काम। बाकी जानकारी एजेंसी इंटरव्यू में देगी।`,
      mr: `${n.mr} म्हणून काम. बाकी माहिती एजन्सी मुलाखतीत देईल.`,
    },
    defaults: { shift_type: 'day', shift_start: '09:00', shift_end: '18:00', pay: 15000, pf: false },
    questions: [
      {
        id: `${key}_experience`, label: 'Past experience',
        en: `Have you worked as a ${n.en.toLowerCase()} before? Where?`,
        hi: `क्या आपने पहले ${n.hi} का काम किया है? कहाँ?`,
        mr: `तुम्ही आधी ${n.mr} म्हणून काम केलं आहे का? कुठे?`,
      },
      {
        id: `${key}_years`, label: 'Years of work',
        en: `How many years have you worked as a ${n.en.toLowerCase()}?`,
        hi: `आपने कितने साल ${n.hi} का काम किया है?`,
        mr: `तुम्ही किती वर्षं ${n.mr} म्हणून काम केलं आहे?`,
      },
    ],
  };
}

function register(key, name) {
  ROLES[key] = customRole(key, name);
  addRoleWords(key, [ROLES[key].name.en, ROLES[key].name.hi, ROLES[key].name.mr]);
  return ROLES[key];
}

/** Loads every saved custom role, then every added question, into ROLES. Call once at start. */
export function loadCustomRoles() {
  for (const r of db.prepare('SELECT * FROM custom_roles ORDER BY created_at').all()) {
    const name = parse(r.name);
    if (name?.en) register(r.key, name);
  }
  for (const r of db.prepare('SELECT * FROM role_questions ORDER BY created_at').all()) {
    const q = parse(r.question);
    if (q?.en && ROLES[r.role_key]) attach(r.role_key, { id: r.id, agency: r.agency_id, ...q, ...(r.deleted_at ? { hidden: true } : {}) });
  }
}

// ------------------------------------------------------------------ added role questions
//
// An agency can add its own question to any role on Post a job. It is saved with the role and
// offered (not ticked) on that agency's next job with the role. Other agencies do not see it.
// Deleting one hides it from new jobs; it stays in ROLES (marked hidden) so jobs already posted
// with it keep asking it.

function attach(roleKey, q) {
  const list = ROLES[roleKey].questions || (ROLES[roleKey].questions = []);
  if (!list.some((x) => x.id === q.id)) list.push({ label: 'Added question', ...q });
}

/** The role's questions this agency may pick: the ready-made ones and the ones it added. */
export function questionsFor(roleKey, agencyId) {
  return (ROLES[roleKey]?.questions || []).filter((q) => !q.hidden && (!q.agency || q.agency === agencyId));
}

/**
 * Saves a question an agency typed for a role. `text` is { en, hi, mr } (any missing language uses
 * the English). Returns the question. The same wording twice returns the first one.
 */
export function addRoleQuestion(agencyId, roleKey, text, now = Date.now()) {
  if (!ROLES[roleKey]) throw Object.assign(new Error('Unknown role'), { status: 400 });
  const en = clean(text?.en);
  if (en.length < 5 || en.length > 200) throw Object.assign(new Error('Type a question of 5 to 200 letters'), { status: 400 });
  const q = { en, hi: clean(text.hi) || en, mr: clean(text.mr) || en };
  const dup = questionsFor(roleKey, agencyId).find((x) => ['en', 'hi', 'mr'].some((l) => x[l] && (same(x[l], q.en) || same(x[l], q[l]))));
  if (dup) return dup;
  const id = `aq-${randomUUID().slice(0, 8)}`;
  db.prepare('INSERT INTO role_questions (id, role_key, agency_id, question, created_at) VALUES (?, ?, ?, ?, ?)').run(id, roleKey, agencyId, JSON.stringify(q), now);
  attach(roleKey, { id, agency: agencyId, ...q });
  return ROLES[roleKey].questions.find((x) => x.id === id);
}

/** Deletes a question this agency added. Built-in questions and other agencies' questions: 404. */
export function deleteRoleQuestion(agencyId, roleKey, id, now = Date.now()) {
  const q = (ROLES[roleKey]?.questions || []).find((x) => x.id === id && x.agency === agencyId && !x.hidden);
  if (!q) throw Object.assign(new Error('Question not found'), { status: 404 });
  db.prepare('UPDATE role_questions SET deleted_at = ? WHERE id = ? AND agency_id = ?').run(now, id, agencyId);
  q.hidden = true;
  return { id, deleted: true };
}

/** An existing role (built-in or custom) with this name in any language, or null. */
export function findRoleByName(name) {
  return Object.entries(ROLES).find(([k, r]) => !k.startsWith('_') && ['en', 'hi', 'mr'].some((l) => r.name?.[l] && same(r.name[l], name)))?.[0] || null;
}

/**
 * Adds a role by its English name (Hindi and Marathi names optional; they fall back to the English).
 * Returns { key, created }. A name that already exists returns that role instead.
 */
export function addCustomRole(agencyId, name, now = Date.now()) {
  const en = title(name?.en);
  if (en.length < 2 || en.length > 40) throw Object.assign(new Error('Type a role name of 2 to 40 letters'), { status: 400 });
  const existing = findRoleByName(en) || (name.hi && findRoleByName(name.hi)) || (name.mr && findRoleByName(name.mr));
  if (existing) return { key: existing, created: false };
  const slug = en.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'role';
  let key = `c-${slug}`;
  for (let i = 2; ROLES[key]; i++) key = `c-${slug}-${i}`;
  const stored = { en, hi: clean(name.hi) || en, mr: clean(name.mr) || en };
  db.prepare('INSERT INTO custom_roles (key, agency_id, name, created_at) VALUES (?, ?, ?, ?)').run(key, agencyId, JSON.stringify(stored), now);
  register(key, stored);
  return { key, created: true };
}
