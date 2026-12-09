import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus, X } from 'lucide-react';
import { api } from '../../api.js';
import Shell, { ErrorBox, Loading, ago } from './Shell.jsx';

const when = (ms) => {
  const d = new Date(ms);
  const day = d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
  const time = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }).toLowerCase();
  return { day, time };
};
const dateText = (ms) => new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });

/** "up from 12 last week" / "down from 30 last week" / "same as last week". */
function trend(now, prev) {
  if (!prev) return 'this week';
  if (now === prev) return 'same as last week';
  return `${now > prev ? 'up' : 'down'} from ${prev} last week`;
}

/** First-run guide: the four steps of using Kaamyab, each a link. Closed for good once dismissed. */
function HowItWorks() {
  const [open, setOpen] = useState(() => localStorage.getItem('kaamyab.guide') !== 'closed');
  if (!open) return null;
  const close = () => { localStorage.setItem('kaamyab.guide', 'closed'); setOpen(false); };
  const steps = [
    ['Add a job', 'What work, where, the pay, and who can do it.', '/admin/jobs/new', 'New job'],
    ['Share your hiring number', 'Send it on WhatsApp or put it on a poster. Workers just call it.', '/admin/jobs', 'Jobs'],
    ['Kaamyab interviews every caller', 'Day or night, in Marathi, Hindi or English. Each call takes about 3 minutes.', null, null],
    ['Meet the shortlisted ones', 'They already picked an interview time. Confirm it, meet them, mark who joined.', '/admin/jobs', 'Applications'],
  ];
  return (
    <section className="guide card card-pad" aria-label="How Kaamyab works">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div><h2>How Kaamyab works</h2><p className="card-sub" style={{ margin: '4px 0 0' }}>Four steps. Kaamyab does the third one for you.</p></div>
        <button className="btn btn-ghost btn-sm" onClick={close} aria-label="Close this guide"><X size={16} /> Close</button>
      </div>
      <ol className="guide-steps">
        {steps.map(([t, s, to, cta], i) => (
          <li key={t}>
            <span className="n">{i + 1}</span>
            <div><b>{t}</b><p>{s}</p>{to && <Link className="link-accent" to={to}>{cta}</Link>}</div>
          </li>
        ))}
      </ol>
    </section>
  );
}

const ROLE = { security: 'Security', housekeeping: 'Housekeeping', warehouse: 'Warehouse', delivery: 'Delivery' };

export default function Today() {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  useEffect(() => { api.get('/admin/today').then(setD).catch((e) => setError(e.message)); }, []);

  const go = (n) => {
    if (n.kind === 'plan') return navigate('/admin/plan');
    if (n.kind === 'warning') return navigate(`/admin/jobs/${n.jobId}/candidates`);
    if (n.kind === 'leads') return navigate(`/admin/jobs/${n.jobId}/lead-requests`);
    return navigate(n.jobId ? `/admin/jobs/${n.jobId}/candidates/${n.candidateId}` : `/admin/candidates/${n.candidateId}`);
  };
  const date = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' });

  return (
    <Shell>
      <div className="ag-head">
        <div>
          <div className="crumb">{date}</div>
          <h1>Today</h1>
        </div>
        <div className="actions">
          <Link className="btn btn-black" to="/admin/jobs/new"><Plus size={17} /> New job</Link>
        </div>
      </div>
      <HowItWorks />
      <ErrorBox error={error} />
      {!d && !error && <Loading />}
      {d && (
        <>
          <div className="kpis" aria-label="Last 7 days">
            <div className="kpi">
              <div className="k">Calls answered</div>
              <div className="v">{d.stats.calls}</div>
              <div className="s">{d.stats.afterHours} after office hours · {trend(d.stats.calls, d.stats.callsPrev)}</div>
            </div>
            <div className="kpi">
              <div className="k">Shortlisted</div>
              <div className="v">{d.stats.shortlisted}</div>
              <div className="s">Ready to interview · {trend(d.stats.shortlisted, d.stats.shortlistedPrev)}</div>
            </div>
            <div className="kpi">
              <div className="k">Interviews coming up</div>
              <div className="v">{d.stats.interviews}</div>
              <div className="s">{d.stats.interviewsToday ? `${d.stats.interviewsToday} today` : 'None today'} · next 7 days</div>
            </div>
            <div className="kpi">
              <div className="k">Joined</div>
              <div className="v">{d.stats.joined}</div>
              <div className="s">{d.stats.filled} of {d.stats.openings} openings filled</div>
            </div>
          </div>
          <p className="card-sub" style={{ margin: '-8px 0 20px' }}>Last 7 days, from your hiring line. Calls after office hours are ones nobody at your desk would have picked up.</p>

          <div className="grid-2">
            <section className="card" aria-labelledby="ny">
              <div className="card-head"><h2 id="ny">Needs you</h2><span className="meta">{d.needs.length ? `${d.needs.length} to do` : ''}</span></div>
              {d.needs.length === 0 && <p className="card-sub" style={{ padding: '0 24px 20px' }}>Nothing waiting. Every call was handled.</p>}
              <ul className="needs">
                {d.needs.map((n, i) => (
                  <li key={i}>
                    <div>
                      <div className="t">{n.title}</div>
                      <div className="s">{n.sub}{n.at ? ` · ${ago(n.at)}` : ''}{n.phone ? <> · <span className="mono">{n.phone}</span></> : null}</div>
                    </div>
                    <button className="btn btn-white btn-sm" onClick={() => go(n)}>{n.action}</button>
                  </li>
                ))}
              </ul>
            </section>

            <section className="card" aria-labelledby="iv">
              <div className="card-head"><h2 id="iv">Interviews</h2><span className="meta">Next 7 days</span></div>
              {d.interviews.length === 0 && <p className="card-sub" style={{ padding: '0 24px 20px' }}>No interviews booked yet. Shortlisted callers pick a slot on the call.</p>}
              <ul className="needs">
                {d.interviews.map((iv) => {
                  const w = when(iv.at);
                  return (
                    <li key={iv.candidateId} className="click" style={{ cursor: 'pointer' }} onClick={() => navigate(`/admin/jobs/${iv.jobId}/candidates/${iv.candidateId}`)}>
                      <div>
                        <div className="t">{iv.name}</div>
                        <div className="s">{iv.number && <span className="num-tag">{iv.number}</span>}{iv.job}</div>
                      </div>
                      <div style={{ textAlign: 'right', fontSize: 14 }}>
                        <div style={{ fontWeight: 500 }}>{iv.today ? 'Today' : w.day}</div>
                        <div className="card-sub" style={{ margin: 0 }}>{w.time}</div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          </div>

          <section className="card" aria-labelledby="oj" style={{ marginBottom: 20 }}>
            <div className="card-head"><h2 id="oj">Open jobs</h2><span className="meta">{d.stats.openJobs} jobs · calls in the last 7 days</span></div>
            <table className="tbl">
              <thead><tr><th>Job</th><th>Filled</th><th className="r">Calls this week</th><th className="r">Shortlisted</th><th className="r">Interviews booked</th><th>Last call</th><th /></tr></thead>
              <tbody>
                {d.jobs.map((j) => (
                  <tr key={j.id} className="click" onClick={() => navigate(`/admin/jobs/${j.id}/candidates`)}>
                    <td>
                      <span className="num-tag" style={{ marginRight: 12 }}>{j.number}</span>{j.label}
                      {j.client && <div className="sub">{j.client}</div>}
                      {j.warning && <div className="sub" style={{ color: 'var(--accent-ink)' }}>{j.warning}</div>}
                    </td>
                    <td style={{ minWidth: 140 }}>
                      <div style={{ fontSize: 14 }}>{j.filled} of {j.openings}</div>
                      <div style={{ height: 6, borderRadius: 3, background: 'var(--track)', marginTop: 6 }} aria-hidden="true">
                        <div style={{ height: 6, borderRadius: 3, width: `${j.openings ? Math.min(100, (j.filled / j.openings) * 100) : 0}%`, background: 'var(--accent)' }} />
                      </div>
                    </td>
                    <td className="r">{j.calls}</td>
                    <td className="r">{j.shortlisted}</td>
                    <td className="r">{j.interviews}</td>
                    <td>{j.lastCall ? ago(j.lastCall) : 'No calls yet'}</td>
                    <td className="r"><button className="link-accent" onClick={(e) => { e.stopPropagation(); navigate(`/admin/jobs/${j.id}/share`); }}>Share</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <div className="grid-2e" style={{ marginBottom: 20 }}>
            <section className="card card-pad" aria-labelledby="pl">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <h2 id="pl" style={{ fontSize: 18 }}>{d.plan.name}</h2>
                <Link className="link-accent" to="/admin/plan">{d.plan.key === 'trial' ? 'Pick a pack' : 'See plan'}</Link>
              </div>
              <div style={{ fontSize: 30, fontWeight: 600, margin: '10px 0 4px' }}>{d.plan.left} <span style={{ fontSize: 16, fontWeight: 400, color: 'var(--muted)' }}>of {d.plan.allowance} candidates left</span></div>
              <div className="card-sub" style={{ margin: 0 }}>You pay only for shortlisted candidates. {d.plan.key === 'trial' ? 'Free trial.' : `Renews ${dateText(d.plan.renewsOn)}.`}</div>
            </section>
            <section className="card card-pad" aria-labelledby="wt">
              <h2 id="wt" style={{ fontSize: 18 }}>Work callers asked for that you have no job for</h2>
              {d.wanted.length === 0 && <p className="card-sub">Nobody this week. Every caller found a matching job.</p>}
              {d.wanted.length > 0 && (
                <>
                  <ul style={{ listStyle: 'none', padding: 0, margin: '12px 0 0' }}>
                    {d.wanted.map((w) => <li key={w.role} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', fontSize: 15 }}><span>{ROLE[w.role] || w.role}</span><span className="mono">{w.n} caller{w.n > 1 ? 's' : ''}</span></li>)}
                  </ul>
                  <p className="card-sub">Worth asking your clients for this kind of job. Callers who agreed to more calls can be called when one opens.</p>
                </>
              )}
            </section>
          </div>
        </>
      )}
    </Shell>
  );
}
