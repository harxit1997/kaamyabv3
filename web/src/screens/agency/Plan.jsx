import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import Shell, { ErrorBox, Loading, inr } from './Shell.jsx';
import { adminLocale, useT } from './lang.jsx';

const dateText = (ms) => new Date(ms).toLocaleDateString(adminLocale(), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });

/** Plan and balance: the packs, what this period used, and how the bill works. */
export default function Plan() {
  return <Shell><PlanInner /></Shell>;
}

function PlanInner() {
  const t = useT();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  useEffect(() => { api.get('/admin/plan').then(setD).catch((e) => setError(e.message)); }, []);
  // Opened from "Buy contacts": go straight to the contact plans.
  useEffect(() => { if (d && window.location.hash === '#contacts') document.getElementById('contacts')?.scrollIntoView({ block: 'start' }); }, [!!d]);
  const buy = async (key) => {
    setBusy(key); setError('');
    try { await api.post('/admin/contacts', { plan: key }); setD(await api.get('/admin/plan')); } catch (e) { setError(e.message); } finally { setBusy(''); }
  };
  const choose = async (key) => {
    setBusy(key); setError('');
    try { setD(await api.post('/admin/plan', { pack: key })); } catch (e) { setError(e.message); } finally { setBusy(''); }
  };

  return (
    <>
      <div className="ag-head">
        <div>
          <h1>{t('Plan')}</h1>
          <p>{t('You pay only for shortlisted candidates: callers who pass every must-have of your job. Calls from people who are not a fit cost you nothing.')}</p>
        </div>
      </div>
      <ErrorBox error={error} />
      {!d && !error && <Loading />}
      {d && (
        <>
          <div className="kpis">
            <div className="kpi kpi-navy"><div className="k">{t('Your pack')}</div><div className="v" style={{ fontSize: 28 }}>{d.pack.name}</div><div className="s">{d.pack.key === 'trial' ? t('Free, to try Kaamyab') : t('{price} for {n} days', { price: inr(d.pack.price), n: d.rules.periodDays })}</div></div>
            <div className="kpi"><div className="k">{t('Candidates left')}</div><div className={`v ${d.bill.left === 0 ? 'v-warn' : ''}`}>{d.bill.left}</div><div className="s">{d.bill.carried ? t('of {n}, including {c} carried over', { n: d.bill.allowance, c: d.bill.carried }) : t('of {n}', { n: d.bill.allowance })}</div></div>
            <div className="kpi"><div className="k">{t('Calls left')}</div><div className={`v ${d.bill.callsLeft === 0 ? 'v-warn' : ''}`}>{d.bill.callsLeft}</div><div className="s">{t('of {n} answered calls', { n: d.bill.callsAllowed })}</div></div>
            <div className="kpi"><div className="k">{d.pack.key === 'trial' ? t('Trial started') : t('Renews on')}</div><div className="v" style={{ fontSize: 26 }}>{dateText(d.pack.key === 'trial' ? d.since : d.period.renewsOn)}</div><div className="s">{d.used.network ? t('{n} from the Kaamyab network', { n: d.used.network }) : t('All from your own hiring line')}</div></div>
          </div>
          {d.bill.over && d.pack.key === 'trial' && (
            <div className="banner" role="status" style={{ marginBottom: 20 }}>
              <div><b>{t('Your free trial is used up.')}</b> {t('Pick a pack below to keep getting candidates. Calls are still answered.')}</div>
            </div>
          )}
          {d.bill.over && d.pack.key !== 'trial' && (
            <div className="banner" role="status" style={{ marginBottom: 20 }}>
              <div><b>{t('Past your pack this period:')}</b> {t('{c} extra candidates and {k} extra calls, {amount} on top of the pack. A bigger pack costs less per candidate.', { c: d.bill.extraCandidates, k: d.bill.extraCalls, amount: inr(d.bill.extra) })}</div>
            </div>
          )}

          <h2 style={{ fontSize: 20, margin: '8px 0 14px' }}>{t('Packs')}</h2>
          <div className="grid-4" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', marginBottom: 20 }}>
            {d.packs.map((p) => (
              <section key={p.key} className={`card card-pad pack-card${p.key === 'growth' ? ' pack-rec' : ''}`} style={{ display: 'flex', flexDirection: 'column' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <h3 style={{ margin: 0, fontSize: 18 }}>{p.name}</h3>
                  {p.key === 'growth' && <span className="rec-tag">{t('Recommended')}</span>}
                </div>
                <div className="pack-price">{inr(p.price)}</div>
                <div className="card-sub" style={{ margin: 0 }}>{t('for {n} days', { n: d.rules.periodDays })}</div>
                <ul style={{ listStyle: 'none', padding: 0, margin: '16px 0', fontSize: 15, lineHeight: 1.9 }}>
                  <li>{t('{n} shortlisted candidates', { n: p.candidates })}</li>
                  <li>{t('{price} per candidate', { price: inr(p.perCandidate) })}</li>
                  <li>{t('Up to {n} calls answered, 24×7', { n: p.calls })}</li>
                  <li>{t('Unused candidates carry over a month')}</li>
                </ul>
                <button className={`btn ${p.current ? 'btn-white' : p.key === 'growth' ? 'btn-accent' : 'btn-black'} btn-block`} style={{ marginTop: 'auto' }} disabled={p.current || !!busy} onClick={() => choose(p.key)}>
                  {p.current ? t('Your pack') : busy === p.key ? t('Saving') : t('Choose {name}', { name: p.name })}
                </button>
              </section>
            ))}
          </div>

          <section id="contacts" style={{ scrollMarginTop: 24 }}>
            <h2 style={{ fontSize: 20, margin: '8px 0 6px' }}>{t('Contacts for the Kaamyab network')}</h2>
            <p className="card-sub" style={{ marginTop: 0 }}>{t('Anyone can see Kaamyab leads. To have Kaamyab call a worker who first called another agency, you need a contact: each worker Kaamyab calls uses 1, whatever they answer. If they say yes, it is {fee} and you get their number and the full call. Your own past callers are free to call.', { fee: inr(d.contacts.yesFee) })}</p>
            <div className="contacts-bar">
              <span><b className="mono">{d.contacts.left}</b> {t(d.contacts.left === 1 ? 'contact left' : 'contacts left')}{d.contacts.expiresOn ? ` · ${t('the oldest run out on {date}', { date: dateText(d.contacts.expiresOn) })}` : ''}</span>
              <span className="card-sub" style={{ margin: 0 }}>{t('Every agency gets {n} free contacts to try the network.', { n: d.contacts.free })}</span>
              {d.bill.yesLeads > 0 && <span className="card-sub" style={{ margin: 0 }}>{t('This period: {n} said yes from the network, {amount}.', { n: d.bill.yesLeads, amount: inr(d.bill.yesFees) })}</span>}
            </div>
            <div className="grid-4" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', marginBottom: 20 }}>
              {d.contacts.plans.map((p) => (
                <section key={p.key} className="card card-pad pack-card" style={{ display: 'flex', flexDirection: 'column' }}>
                  <h3 style={{ margin: 0, fontSize: 18 }}>{t('{n} contacts', { n: p.contacts })}</h3>
                  <div className="pack-price">{inr(p.price)}</div>
                  <div className="card-sub" style={{ margin: 0 }}>{t('for {n} days', { n: d.contacts.days })}</div>
                  <ul style={{ listStyle: 'none', padding: 0, margin: '16px 0', fontSize: 15, lineHeight: 1.9 }}>
                    <li>{t('{price} per contact', { price: inr(p.perContact) })}</li>
                    <li>{t('{fee} for each worker who says yes', { fee: inr(d.contacts.yesFee) })}</li>
                  </ul>
                  <button className="btn btn-black btn-block" style={{ marginTop: 'auto' }} disabled={!!busy} onClick={() => buy(p.key)}>
                    {busy === p.key ? t('Saving') : t('Buy {n} contacts', { n: p.contacts })}
                  </button>
                </section>
              ))}
            </div>
          </section>

          <div className="grid-2e">
            <section className="card card-pad">
              <h2 style={{ fontSize: 18 }}>{t('How it is counted')}</h2>
              <ul style={{ paddingLeft: 18, lineHeight: 1.8, fontSize: 15, margin: '12px 0 0' }}>
                <li>{t('A candidate counts when Kaamyab shortlists them: every must-have met and an interview slot picked.')}</li>
                <li>{t('Callers who are not a fit, or who hang up, are free.')}</li>
                <li>{t('A worker from the Kaamyab network (someone who first called another agency) uses 1 contact when Kaamyab calls them, and costs {fee} if they say yes. They do not use your pack.', { fee: inr(d.rules.yesFee) })}</li>
                <li>{t('Each pack includes {n} calls per candidate. Past the pack: {cand} per extra candidate, {call} per extra call.', { n: d.rules.callsPerCandidate, cand: inr(d.rules.extraCandidate), call: inr(d.rules.extraCall) })}</li>
                <li>{t('Kaamyab never asks a worker for money.')}</li>
              </ul>
            </section>
            <section className="card card-pad">
              <h2 style={{ fontSize: 18 }}>{t('Compared with a recruiter')}</h2>
              <p className="card-sub" style={{ lineHeight: 1.6 }}>{t('One recruiter costs about {amount} a month, works office hours and screens about 30 callers a day. Kaamyab answers every call, day and night, and you pay only for the candidates you can interview. Your recruiter keeps the interviews and your clients.', { amount: inr(d.rules.recruiterMonth) })}</p>
              <p className="card-sub">{t('No payment is taken in the app yet. Choosing a pack or buying contacts records it; we will send the invoice.')}</p>
            </section>
          </div>
        </>
      )}
    </>
  );
}

/** Plans for a shop or small business: contacts only (no candidate packs). */
export function ShopPlan() {
  return <Shell shop><ShopPlanInner /></Shell>;
}

function ShopPlanInner() {
  const t = useT();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  useEffect(() => { api.get('/shop/plan').then(setD).catch((e) => setError(e.message)); }, []);
  useEffect(() => { if (d && window.location.hash === '#contacts') document.getElementById('contacts')?.scrollIntoView({ block: 'start' }); }, [!!d]);
  const buy = async (key) => {
    setBusy(key); setError('');
    try { setD(await api.post('/shop/contacts', { plan: key })); } catch (e) { setError(e.message); } finally { setBusy(''); }
  };
  const [resetNote, setResetNote] = useState('');
  const resetDemo = async () => {
    setBusy('demo'); setError(''); setResetNote('');
    try {
      const r = await api.post('/shop/demo-reset', {});
      setD(r);
      setResetNote(t('{name} is back on Kaamyab leads, open to every kind of work. Earlier call results are kept.', { name: r.reset.name }));
    } catch (e) { setError(e.message); } finally { setBusy(''); }
  };
  const c = d?.contacts;
  return (
    <>
      <div className="ag-head">
        <div>
          <h1>{t('Plans')}</h1>
          <p>{t('Buy contacts to have Kaamyab call workers for you. Each worker Kaamyab calls uses 1 contact, whatever they answer. You pay {fee} only when a worker says yes.', { fee: inr(499) })}</p>
        </div>
      </div>
      <ErrorBox error={error} />
      {!d && !error && <Loading />}
      {d && (
        <section id="contacts" style={{ scrollMarginTop: 24 }}>
          <div className="kpis" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
            <div className="kpi kpi-navy"><div className="k">{t('Contacts left')}</div><div className="v">{c.left}</div><div className="s">{c.expiresOn ? t('the oldest run out on {date}', { date: dateText(c.expiresOn) }) : t('Every shop gets {n} free contacts to try.', { n: c.free })}</div></div>
            <div className="kpi"><div className="k">{t('Said yes')}</div><div className="v">{d.yes.count}</div><div className="s">{t('in the last {n} days', { n: d.yes.days })}</div></div>
            <div className="kpi"><div className="k">{t('To pay for yeses')}</div><div className="v">{inr(d.yes.total)}</div><div className="s">{t('{fee} for each worker who says yes', { fee: inr(d.yes.fee) })}</div></div>
          </div>
          <h2 style={{ fontSize: 20, margin: '8px 0 14px' }}>{t('Contacts')}</h2>
          <div className="grid-4" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', marginBottom: 20 }}>
            {c.plans.map((p) => (
              <section key={p.key} className={`card card-pad pack-card${p.key === 'c25' ? ' pack-rec' : ''}`} style={{ display: 'flex', flexDirection: 'column' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <h3 style={{ margin: 0, fontSize: 18 }}>{t('{n} contacts', { n: p.contacts })}</h3>
                  {p.key === 'c25' && <span className="rec-tag">{t('Recommended')}</span>}
                </div>
                <div className="pack-price">{inr(p.price)}</div>
                <div className="card-sub" style={{ margin: 0 }}>{t('for {n} days', { n: c.days })}</div>
                <ul style={{ listStyle: 'none', padding: 0, margin: '16px 0', fontSize: 15, lineHeight: 1.9 }}>
                  <li>{t('{price} per contact', { price: inr(p.perContact) })}</li>
                  <li>{t('{fee} for each worker who says yes', { fee: inr(c.yesFee) })}</li>
                </ul>
                <button className={`btn ${p.key === 'c25' ? 'btn-accent' : 'btn-black'} btn-block`} style={{ marginTop: 'auto' }} disabled={!!busy} onClick={() => buy(p.key)}>
                  {busy === p.key ? t('Saving') : t('Buy {n} contacts', { n: p.contacts })}
                </button>
              </section>
            ))}
          </div>
          <p className="card-sub">{t('No payment is taken in the app yet. Buying contacts records it; we will send the invoice.')}</p>
        </section>
      )}
      {d?.demoWorker && (
        <section className="card card-pad" style={{ marginTop: 24, display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 320px' }}>
            <h2 style={{ fontSize: 18, margin: '0 0 4px' }}>{t('Demo worker')}</h2>
            <p className="card-sub" style={{ margin: 0 }}>{resetNote || t('Put {name} back on Kaamyab leads, open to every kind of work, so Kaamyab can call them again. Earlier call results are kept.', { name: d.demoWorker })}</p>
          </div>
          <button className="btn btn-outline" disabled={!!busy} onClick={resetDemo}>{busy === 'demo' ? t('Saving') : t('Reset demo worker')}</button>
        </section>
      )}
    </>
  );
}
