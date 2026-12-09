import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import Shell, { ErrorBox, Loading, inr } from './Shell.jsx';

const dateText = (ms) => new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });

/** Plan and balance: the packs, what this period used, and how the bill works. */
export default function Plan() {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  useEffect(() => { api.get('/admin/plan').then(setD).catch((e) => setError(e.message)); }, []);
  const choose = async (key) => {
    setBusy(key); setError('');
    try { setD(await api.post('/admin/plan', { pack: key })); } catch (e) { setError(e.message); } finally { setBusy(''); }
  };

  return (
    <Shell>
      <div className="ag-head">
        <div>
          <h1>Plan</h1>
          <p>You pay only for shortlisted candidates: callers who pass every must-have of your job. Calls from people who are not a fit cost you nothing.</p>
        </div>
      </div>
      <ErrorBox error={error} />
      {!d && !error && <Loading />}
      {d && (
        <>
          <div className="kpis">
            <div className="kpi kpi-navy"><div className="k">Your pack</div><div className="v" style={{ fontSize: 28 }}>{d.pack.name}</div><div className="s">{d.pack.key === 'trial' ? 'Free, to try Kaamyab' : `${inr(d.pack.price)} for ${d.rules.periodDays} days`}</div></div>
            <div className="kpi"><div className="k">Candidates left</div><div className={`v ${d.bill.left === 0 ? 'v-warn' : ''}`}>{d.bill.left}</div><div className="s">of {d.bill.allowance}{d.bill.carried ? `, including ${d.bill.carried} carried over` : ''}</div></div>
            <div className="kpi"><div className="k">Calls left</div><div className={`v ${d.bill.callsLeft === 0 ? 'v-warn' : ''}`}>{d.bill.callsLeft}</div><div className="s">of {d.bill.callsAllowed} answered calls</div></div>
            <div className="kpi"><div className="k">{d.pack.key === 'trial' ? 'Trial started' : 'Renews on'}</div><div className="v" style={{ fontSize: 26 }}>{dateText(d.pack.key === 'trial' ? d.since : d.period.renewsOn)}</div><div className="s">{d.used.network ? `${d.used.network} from the Kaamyab network` : 'All from your own hiring line'}</div></div>
          </div>
          {d.bill.over && d.pack.key === 'trial' && (
            <div className="banner" role="status" style={{ marginBottom: 20 }}>
              <div><b>Your free trial is used up.</b> Pick a pack below to keep getting candidates. Calls are still answered.</div>
            </div>
          )}
          {d.bill.over && d.pack.key !== 'trial' && (
            <div className="banner" role="status" style={{ marginBottom: 20 }}>
              <div><b>Past your pack this period:</b> {d.bill.extraCandidates} extra candidates and {d.bill.extraCalls} extra calls, {inr(d.bill.extra)} on top of the pack. A bigger pack costs less per candidate.</div>
            </div>
          )}

          <h2 style={{ fontSize: 20, margin: '8px 0 14px' }}>Packs</h2>
          <div className="grid-4" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', marginBottom: 20 }}>
            {d.packs.map((p) => (
              <section key={p.key} className={`card card-pad pack-card${p.key === 'growth' ? ' pack-rec' : ''}`} style={{ display: 'flex', flexDirection: 'column' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <h3 style={{ margin: 0, fontSize: 18 }}>{p.name}</h3>
                  {p.key === 'growth' && <span className="rec-tag">Recommended</span>}
                </div>
                <div className="pack-price">{inr(p.price)}</div>
                <div className="card-sub" style={{ margin: 0 }}>for {d.rules.periodDays} days</div>
                <ul style={{ listStyle: 'none', padding: 0, margin: '16px 0', fontSize: 15, lineHeight: 1.9 }}>
                  <li><b>{p.candidates}</b> shortlisted candidates</li>
                  <li><b>{inr(p.perCandidate)}</b> per candidate</li>
                  <li>Up to {p.calls} calls answered, 24×7</li>
                  <li>Unused candidates carry over a month</li>
                </ul>
                <button className={`btn ${p.current ? 'btn-white' : p.key === 'growth' ? 'btn-accent' : 'btn-black'} btn-block`} style={{ marginTop: 'auto' }} disabled={p.current || !!busy} onClick={() => choose(p.key)}>
                  {p.current ? 'Your pack' : busy === p.key ? 'Saving' : `Choose ${p.name}`}
                </button>
              </section>
            ))}
          </div>

          <div className="grid-2e">
            <section className="card card-pad">
              <h2 style={{ fontSize: 18 }}>How it is counted</h2>
              <ul style={{ paddingLeft: 18, lineHeight: 1.8, fontSize: 15, margin: '12px 0 0' }}>
                <li>A candidate counts when Kaamyab shortlists them: every must-have met and an interview slot picked.</li>
                <li>Callers who are not a fit, or who hang up, are free.</li>
                <li>A candidate from the Kaamyab network (someone who first called another agency) counts as {d.rules.networkWeight}.</li>
                <li>Each pack includes {d.rules.callsPerCandidate} calls per candidate. Past the pack: {inr(d.rules.extraCandidate)} per extra candidate, {inr(d.rules.extraCall)} per extra call.</li>
                <li>Kaamyab never asks a worker for money.</li>
              </ul>
            </section>
            <section className="card card-pad">
              <h2 style={{ fontSize: 18 }}>Compared with a recruiter</h2>
              <p className="card-sub" style={{ lineHeight: 1.6 }}>One recruiter costs about {inr(d.rules.recruiterMonth)} a month, works office hours and screens about 30 callers a day. Kaamyab answers every call, day and night, and you pay only for the candidates you can interview. Your recruiter keeps the interviews and your clients.</p>
              <p className="card-sub">No payment is taken in the app yet. Choosing a pack records it; we will send the invoice.</p>
            </section>
          </div>
        </>
      )}
    </Shell>
  );
}
