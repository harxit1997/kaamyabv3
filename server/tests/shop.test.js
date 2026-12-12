// Shops and small businesses: sign up with a mobile number, see Kaamyab leads, and have Kaamyab call
// workers without posting a job. Each call request becomes a private job workers never see.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seedIfEmpty } from '../seed.js';
import { db } from '../db.js';
import * as net from '../network.js';
import * as shops from '../shop.js';
import { contactsView, buyContacts } from '../billing.js';
import { workerJobs, workerJob } from '../service.js';
import { jobLink } from '../agency.js';

await seedIfEmpty({ quiet: true });

const shop = shops.createShop({ phone: '9811100001', name: 'Chai Point Cafe', areaKey: 'baner', owner: 'Neha' });

test('a shop signs up once per mobile number, with a name and an area', () => {
  assert.equal(shop.kind, 'shop');
  assert.equal(shops.shopByPhone('9811100001').id, shop.id);
  assert.throws(() => shops.createShop({ phone: '9811100001', name: 'Again', areaKey: 'baner' }), (e) => e.status === 409);
  assert.throws(() => shops.createShop({ phone: '9811100002', name: '', areaKey: 'baner' }), /shop_name_required/);
  assert.throws(() => shops.createShop({ phone: '9811100002', name: 'X', areaKey: 'nowhere' }), /area_required/);
  assert.equal(shops.shopByPhone('9811100009'), null);
});

test('shop leads: anyone eligible can be ticked without a posted job; nobody is "own"', () => {
  const { workers, contacts } = shops.shopLeads(shop.id, 'unskilled');
  assert.ok(workers.length > 0);
  assert.ok(workers.every((w) => w.canCall && w.source === 'network' && !w.jobId));
  assert.ok(workers.every((w) => !w.contact), 'no numbers before a yes');
  assert.equal(contacts.left, 3, '3 free contacts');
});

test('a call request: terms are checked, become one private job, and are never shown to workers', () => {
  const [a, b] = shops.shopLeads(shop.id, 'unskilled').workers;
  const g = { role_key: 'housekeeping', pay: 14000, pay_unit: 'month', shift_start: '08:00', shift_end: '17:00', workerIds: [a.id, b.id] };
  assert.throws(() => shops.shopCalls(shop.id, { needed: 'today', groups: [{ ...g, pay: 0 }] }), /Say the pay/);
  assert.throws(() => shops.shopCalls(shop.id, { needed: 'today', groups: [{ ...g, role_key: 'astronaut' }] }), /Unknown role/);
  const r = shops.shopCalls(shop.id, { needed: 'today', groups: [g] });
  assert.equal(r.requested, 2);
  assert.equal(contactsView(shop.id).left, 1);
  const jobs = net.agencyOpenPrivateJobs(shop.id);
  assert.equal(jobs.length, 1);
  const job = jobs[0];
  assert.equal(job.pay, 14000);
  assert.equal(job.area_key, 'baner');
  assert.equal(job.client, 'Chai Point Cafe');
  assert.equal(job.needed, 'today');
  assert.equal(shops.lastTerms(shop.id).housekeeping.pay, 14000, 'filled in next time');
  // Never listed: worker app, job page, job link.
  assert.ok(!workerJobs(null, 'en').some((j) => j.id === job.id));
  assert.throws(() => workerJob(job.id, null, 'en'), /not found/i);
  assert.throws(() => jobLink(shop.slug, job.number), /closed/);
  // Called workers move to the Called tab and cannot be ticked again while the call runs.
  const after = shops.shopLeads(shop.id, 'unskilled').workers.find((w) => w.id === a.id);
  assert.equal(after.call.status, 'calling');
  assert.equal(after.canCall, false);
});

test('a shop with too few contacts: the whole request is refused, nobody is called', () => {
  const free = shops.shopLeads(shop.id, 'unskilled').workers.filter((w) => w.canCall).slice(0, 2);
  assert.equal(free.length, 2);
  const before = db.prepare('SELECT COUNT(*) n FROM lead_requests WHERE agency_id = ?').get(shop.id).n;
  assert.throws(() => shops.shopCalls(shop.id, { needed: 'today', groups: [{ role_key: 'housekeeping', pay: 14000, workerIds: free.map((w) => w.id) }] }), (e) => e.status === 402);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM lead_requests WHERE agency_id = ?').get(shop.id).n, before);
  buyContacts(shop.id, 'c10');
  assert.equal(shops.shopCalls(shop.id, { needed: 'today', groups: [{ role_key: 'housekeeping', pay: 14000, workerIds: free.map((w) => w.id) }] }).requested, 2);
});

test('after a yes, the shop sees the number and a summary; and its plan shows the ₹499', () => {
  const lr = db.prepare("SELECT * FROM lead_requests WHERE agency_id = ? AND status = 'calling' LIMIT 1").get(shop.id);
  db.prepare("UPDATE lead_requests SET status = 'accepted' WHERE id = ?").run(lr.id);
  net.logBilling(shop.id, 'lead_unlocked', lr.id, 0, Date.now());
  const w = shops.shopLeads(shop.id, 'unskilled').workers.find((x) => x.id === lr.worker_id);
  assert.match(w.contact.phone, /^\d{10}$/);
  assert.ok(!/\.$/.test(w.name) || w.name.length > 3, 'full name after a yes');
  const p = shops.shopPlan(shop.id);
  assert.equal(p.yes.count, 1);
  assert.equal(p.yes.total, 499);
});

test('an agency never sees a shop\'s private jobs among its own', () => {
  assert.ok(net.tradeLeads('quickstaff').workers.every((w) => !w.jobId || !net.getAgency(w.jobId)));
  assert.equal(net.agencyOpenPrivateJobs('quickstaff').length, 0);
});

test('call results: every worker called for the shop, with the offer; one call in full with the call itself', async () => {
  const confirm = await import('../confirm-calls.js');
  const { calls } = shops.callResults(shop.id);
  assert.ok(calls.length >= 4);
  assert.ok(calls.every((c) => c.offer?.role && c.offer.pay));
  assert.ok(calls.every((c, i) => i === 0 || calls[i - 1].at >= c.at), 'newest first');
  const waiting = calls.find((c) => c.status === 'calling');
  assert.equal(waiting.phone, null, 'no number before a yes');
  // Run the short availability call in the browser, as "Play the call (demo)" does: the worker says yes.
  const cf = confirm.createLeadCall(shop.id, waiting.id);
  confirm.startCall(cf.id);
  for (const said of ['हाँ', 'हाँ', 'आज से', 'हाँ']) if (confirm.getCall(cf.id).status === 'on_call') confirm.turn(cf.id, { text: said });
  const one = shops.callResult(shop.id, waiting.id);
  assert.equal(one.status, 'accepted');
  assert.match(one.phone, /^\d{10}$/);
  assert.equal(one.call.status, 'confirmed');
  assert.ok(one.call.transcript.some((l) => l.who === 'agent') && one.call.transcript.some((l) => l.who === 'worker'));
  assert.ok(one.offer.pay && one.worker.roles.length);
  assert.throws(() => shops.callResult('quickstaff', waiting.id), (e) => e.status === 404);
});

test('demo reset: the presenter worker is back on leads for every role, earlier results stay, and they can be called again', () => {
  const s = shops.createShop({ phone: '9811100077', name: 'Demo Kirana', areaKey: 'kalyaninagar' });
  buyContacts(s.id, 'c10');
  assert.equal(shops.shopPlan(s.id).demoWorker, null, 'no button without DEMO_WORKER_PHONE');
  assert.throws(() => shops.resetDemoWorker(s.id), (e) => e.status === 404);
  process.env.DEMO_WORKER_PHONE = '+91 90000 66666';
  process.env.DEMO_WORKER_NAME = 'Demo Presenter';
  try {
    shops.resetDemoWorker(s.id);
    const w = net.workerByPhone('9000066666');
    const helpers = () => shops.shopLeads(s.id).workers.filter((x) => x.tradeKeys.includes('shop_helper'));
    const row = () => helpers().find((x) => x.id === w.id);
    assert.ok(row() && !row().asked, 'on leads as a shop helper, not called yet');
    assert.ok(helpers().length >= 2, 'at least one other shop helper to call alongside');
    const terms = { role_key: 'shop_helper', pay: 12000, pay_unit: 'month', shift_start: '09:00', shift_end: '18:00' };
    shops.shopCalls(s.id, { needed: 'today', groups: [{ ...terms, workerIds: [w.id] }] });
    assert.ok(row().asked, 'called: off the to-call list');
    const before = shops.callResults(s.id).calls.length;
    // The same terms again would reuse the same request; the reset closes it.
    shops.resetDemoWorker(s.id);
    assert.ok(!row().asked, 'back on the to-call list');
    assert.equal(shops.callResults(s.id).calls.length, before, 'earlier call results are kept');
    const r = shops.shopCalls(s.id, { needed: 'today', groups: [{ ...terms, workerIds: [w.id] }] });
    assert.equal(r.requested, 1, 'called again on a new request');
    assert.equal(shops.callResults(s.id).calls.length, before + 1);
  } finally {
    delete process.env.DEMO_WORKER_PHONE;
    delete process.env.DEMO_WORKER_NAME;
  }
});
