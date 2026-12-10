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

          <div className="grid-2e">
            <section className="card card-pad">
              <h2 style={{ fontSize: 18 }}>{t('How it is counted')}</h2>
              <ul style={{ paddingLeft: 18, lineHeight: 1.8, fontSize: 15, margin: '12px 0 0' }}>
                <li>{t('A candidate counts when Kaamyab shortlists them: every must-have met and an interview slot picked.')}</li>
                <li>{t('Callers who are not a fit, or who hang up, are free.')}</li>
                <li>{t('A candidate from the Kaamyab network (someone who first called another agency) counts as {n}.', { n: d.rules.networkWeight })}</li>
                <li>{t('Each pack includes {n} calls per candidate. Past the pack: {cand} per extra candidate, {call} per extra call.', { n: d.rules.callsPerCandidate, cand: inr(d.rules.extraCandidate), call: inr(d.rules.extraCall) })}</li>
                <li>{t('Kaamyab never asks a worker for money.')}</li>
              </ul>
            </section>
            <section className="card card-pad">
              <h2 style={{ fontSize: 18 }}>{t('Compared with a recruiter')}</h2>
              <p className="card-sub" style={{ lineHeight: 1.6 }}>{t('One recruiter costs about {amount} a month, works office hours and screens about 30 callers a day. Kaamyab answers every call, day and night, and you pay only for the candidates you can interview. Your recruiter keeps the interviews and your clients.', { amount: inr(d.rules.recruiterMonth) })}</p>
              <p className="card-sub">{t('No payment is taken in the app yet. Choosing a pack records it; we will send the invoice.')}</p>
            </section>
          </div>
        </>
      )}
    </>
  );
}
