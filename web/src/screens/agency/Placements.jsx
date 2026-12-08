import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import Shell, { ErrorBox, Loading, dayMonth, inr } from './Shell.jsx';

const SRC = { referral: 'Referral', network: 'Network lead', whatsapp_link: 'WhatsApp', missed_call: 'Missed call', portal: 'Job portal', inbound_call: 'Called the line', app: 'App', call_me: 'Call me', pool_invite: 'Own pool' };

export default function Placements() {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const load = () => api.get('/admin/placements').then(setD).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const checkIn = async (p, stillWorking) => {
    setBusy(p.id);
    try { await api.post(`/admin/placements/${p.id}/check-in`, { stillWorking }); await load(); } catch (e) { setError(e.message); } finally { setBusy(''); }
  };
  const day7 = (p) => {
    if (p.day7 === 'working') return <><span className="dot ok" />Still working</>;
    if (p.day7 === 'left') return <><span className="dot bad" />Left{p.leftAt ? ` on day ${Math.max(1, Math.round((p.leftAt - p.joinedAt) / 86400000))}` : ''}</>;
    const due = p.dueOn <= Date.now();
    return (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span><span className={`dot ${due ? 'warn' : ''}`} />{due ? 'Call due today, 11 am' : `Due ${new Date(p.dueOn).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}`}</span>
        {due && <>
          <button className="btn btn-white btn-sm" disabled={busy === p.id} onClick={() => checkIn(p, true)}>Working</button>
          <button className="btn btn-white btn-sm" disabled={busy === p.id} onClick={() => checkIn(p, false)}>Left</button>
        </>}
      </span>
    );
  };

  return (
    <Shell>
      <div className="ag-head">
        <div><h1>Placements</h1><p>Kaamyab calls every new joiner on day 7. Their answer decides referral bonuses and keeps working people out of every soft-lead list.</p></div>
        <span className="demo-tag">Demo data</span>
      </div>
      <ErrorBox error={error} />
      {!d && !error && <Loading />}
      {d && (
        <>
          <div className="kpis">
            <div className="kpi"><div className="k">Working now</div><div className="v">{d.workingNow}</div><div className="s">Hidden from all soft leads</div></div>
            <div className="kpi"><div className="k">Still working on day 7</div><div className="v">{d.day7Rate === null ? '–' : `${d.day7Rate}%`}</div><div className="s">{d.day7Of[0]} of {d.day7Of[1]} joiners checked in the last 30 days</div></div>
            <div className="kpi"><div className="k">Hired from network leads</div><div className="v">{d.fromNetwork}</div><div className="s">In the last 30 days</div></div>
            <div className="kpi"><div className="k">Referral bonuses due</div><div className="v">{inr(d.bonusesDue)}</div><div className="s">You pay your workers directly</div></div>
          </div>
          <section className="card" style={{ marginBottom: 20 }}>
            <div className="card-head"><h2>Recent joiners</h2><span className="meta">Check-in calls go out at 11 am</span></div>
            <table className="tbl">
              <thead><tr><th>Worker</th><th>Job</th><th>Joined</th><th>Came from</th><th>Day 7</th><th className="r">Lead pack</th><th className="r">Referral</th></tr></thead>
              <tbody>
                {d.list.map((p) => (
                  <tr key={p.id}>
                    <td>{p.worker}</td>
                    <td>{p.job && <><span className="num-tag" style={{ marginRight: 10 }}>{p.job.number}</span>{p.job.label}</>}</td>
                    <td className="mono" style={{ fontSize: 14 }}>{dayMonth(p.joinedAt)}</td>
                    <td>{SRC[p.source] || p.source}{p.referrer ? ` · ${p.referrer}` : ''}</td>
                    <td>{day7(p)}</td>
                    <td className="r">{p.lead ? 'Used 1 lead' : '–'}</td>
                    <td className="r">{p.bonus ? `${inr(p.bonus)} due` : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <div className="grid-2e">
            <section className="card card-pad">
              <h2>Who shows up in soft leads</h2>
              <ul style={{ paddingLeft: 18, lineHeight: 1.7, color: 'var(--muted)' }}>
                <li>Interviewed by Kaamyab and said yes to being called for other jobs</li>
                <li>Not working in a job right now, and said so in the last 30 days</li>
                <li>A worker who joins any job leaves every soft-lead list the same day. They come back only when they call the hiring line and ask for work, or a check-in finds they have left</li>
              </ul>
            </section>
            <section className="card card-pad">
              <h2>What the day-7 call asks</h2>
              <p lang="mr" style={{ fontSize: 18, lineHeight: 1.6 }}>तुम्ही अजून तिथे काम करताय का? पगार किंवा ड्युटीबद्दल काही अडचण आहे का?</p>
              <p className="card-sub">Are you still working there? Any problem with pay or duty?</p>
            </section>
          </div>
        </>
      )}
    </Shell>
  );
}
