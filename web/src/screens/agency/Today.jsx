import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { X } from 'lucide-react';
import { api } from '../../api.js';
import Shell, { ErrorBox, Loading, ago } from './Shell.jsx';
import { adminLocale, useT } from './lang.jsx';

const when = (ms) => {
  const d = new Date(ms);
  const day = d.toLocaleDateString(adminLocale(), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
  const time = d.toLocaleTimeString(adminLocale(), { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }).toLowerCase();
  return { day, time };
};
const dateText = (ms) => new Date(ms).toLocaleDateString(adminLocale(), { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });

/** "up from 12 last week" / "down from 30 last week" / "same as last week". */
function trend(t, now, prev) {
  if (!prev) return t('this week');
  if (now === prev) return t('same as last week');
  return now > prev ? t('up from {n} last week', { n: prev }) : t('down from {n} last week', { n: prev });
}

/** First-run guide: the four steps of using Kaamyab, each a link. Closed for good once dismissed. */
function HowItWorks() {
  const t = useT();
  const [open, setOpen] = useState(() => localStorage.getItem('kaamyab.guide') !== 'closed');
  if (!open) return null;
  const close = () => { localStorage.setItem('kaamyab.guide', 'closed'); setOpen(false); };
  const steps = [
    [t('Add a job'), t('What work, where, the pay, and who can do it.'), '/admin/jobs/new', t('New job')],
    [t('Share your hiring number'), t('Send it on WhatsApp or put it on a poster. Workers just call it.'), '/admin/jobs', t('Jobs')],
    [t('Kaamyab interviews every caller'), t('Day or night, in Marathi, Hindi or English. Each call takes about 3 minutes.'), null, null],
    [t('Meet the shortlisted ones'), t('They already picked an interview time. Confirm it, meet them, mark who joined.'), '/admin/jobs', t('Applications')],
  ];
  return (
    <section className="guide card card-pad" aria-label={t('How Kaamyab works')}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div><h2>{t('How Kaamyab works')}</h2><p className="card-sub" style={{ margin: '4px 0 0' }}>{t('Four steps. Kaamyab does the third one for you.')}</p></div>
        <button className="btn btn-ghost btn-sm" onClick={close} aria-label={t('Close this guide')}><X size={16} /> {t('Close')}</button>
      </div>
      <ol className="guide-steps">
        {steps.map(([title, s, to, cta], i) => (
          <li key={i}>
            <span className="n">{i + 1}</span>
            <div><b>{title}</b><p>{s}</p>{to && <Link className="link-accent" to={to}>{cta}</Link>}</div>
          </li>
        ))}
      </ol>
    </section>
  );
}

const ROLE = { security: 'Security', housekeeping: 'Housekeeping', warehouse: 'Warehouse', delivery: 'Delivery' };

export default function Today() {
  return <Shell><TodayInner /></Shell>;
}

function TodayInner() {
  const t = useT();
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
  const date = new Date().toLocaleDateString(adminLocale(), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' });

  return (
    <>
      <div className="ag-head">
        <div>
          <div className="crumb">{date}</div>
          <h1>{t('Today')}</h1>
        </div>
      </div>
      <HowItWorks />
      <ErrorBox error={error} />
      {!d && !error && <Loading />}
      {d && (
        <>
          <div className="kpis" aria-label={t('Last 7 days')}>
            <div className="kpi">
              <div className="k">{t('Calls answered')}</div>
              <div className="v">{d.stats.calls}</div>
              <div className="s">{t('{n} after office hours', { n: d.stats.afterHours })} · {trend(t, d.stats.calls, d.stats.callsPrev)}</div>
            </div>
            <div className="kpi">
              <div className="k">{t('Shortlisted')}</div>
              <div className="v">{d.stats.shortlisted}</div>
              <div className="s">{t('Ready to interview')} · {trend(t, d.stats.shortlisted, d.stats.shortlistedPrev)}</div>
            </div>
            <div className="kpi">
              <div className="k">{t('Interviews coming up')}</div>
              <div className="v">{d.stats.interviews}</div>
              <div className="s">{d.stats.interviewsToday ? t('{n} today', { n: d.stats.interviewsToday }) : t('None today')} · {t('next 7 days')}</div>
            </div>
            <div className="kpi">
              <div className="k">{t('Joined')}</div>
              <div className="v">{d.stats.joined}</div>
              <div className="s">{t('{filled} of {openings} openings filled', { filled: d.stats.filled, openings: d.stats.openings })}</div>
            </div>
          </div>
          <p className="card-sub" style={{ margin: '-8px 0 20px' }}>{t('Last 7 days, from your hiring line. Calls after office hours are ones nobody at your desk would have picked up.')}</p>

          <div className="grid-2">
            <section className="card" aria-labelledby="ny">
              <div className="card-head"><h2 id="ny">{t('Needs you')}</h2><span className="meta">{d.needs.length ? t('{n} to do', { n: d.needs.length }) : ''}</span></div>
              {d.needs.length === 0 && <p className="card-sub" style={{ padding: '0 24px 20px' }}>{t('Nothing waiting. Every call was handled.')}</p>}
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
              <div className="card-head"><h2 id="iv">{t('Interviews')}</h2><span className="meta">{t('Next 7 days')}</span></div>
              {d.interviews.length === 0 && <p className="card-sub" style={{ padding: '0 24px 20px' }}>{t('No interviews booked yet. Shortlisted callers pick a slot on the call.')}</p>}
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
                        <div style={{ fontWeight: 500 }}>{iv.today ? t('Today') : w.day}</div>
                        <div className="card-sub" style={{ margin: 0 }}>{w.time}</div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          </div>

          <section className="card" aria-labelledby="oj" style={{ marginBottom: 20 }}>
            <div className="card-head"><h2 id="oj">{t('Open jobs')}</h2><span className="meta">{t('{n} jobs · calls in the last 7 days', { n: d.stats.openJobs })}</span></div>
            <table className="tbl">
              <thead><tr><th>{t('Job')}</th><th>{t('Filled')}</th><th className="r">{t('Calls this week')}</th><th className="r">{t('Shortlisted')}</th><th className="r">{t('Interviews booked')}</th><th>{t('Last call')}</th><th /></tr></thead>
              <tbody>
                {d.jobs.map((j) => (
                  <tr key={j.id} className="click" onClick={() => navigate(`/admin/jobs/${j.id}/candidates`)}>
                    <td>
                      <span className="num-tag" style={{ marginRight: 12 }}>{j.number}</span>{j.label}
                      {j.client && <div className="sub">{j.client}</div>}
                      {j.warning && <div className="sub" style={{ color: 'var(--accent-ink)' }}>{j.warning}</div>}
                    </td>
                    <td style={{ minWidth: 140 }}>
                      <div style={{ fontSize: 14 }}>{t('{filled} of {openings}', { filled: j.filled, openings: j.openings })}</div>
                      <div style={{ height: 6, borderRadius: 3, background: 'var(--track)', marginTop: 6 }} aria-hidden="true">
                        <div style={{ height: 6, borderRadius: 3, width: `${j.openings ? Math.min(100, (j.filled / j.openings) * 100) : 0}%`, background: 'var(--accent)' }} />
                      </div>
                    </td>
                    <td className="r">{j.calls}</td>
                    <td className="r">{j.shortlisted}</td>
                    <td className="r">{j.interviews}</td>
                    <td>{j.lastCall ? ago(j.lastCall) : t('No calls yet')}</td>
                    <td className="r"><button className="link-accent" onClick={(e) => { e.stopPropagation(); navigate(`/admin/jobs/${j.id}/share`); }}>{t('Share')}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <div className="grid-2e" style={{ marginBottom: 20 }}>
            <section className="card card-pad" aria-labelledby="pl">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <h2 id="pl" style={{ fontSize: 18 }}>{d.plan.name}</h2>
                <Link className="link-accent" to="/admin/plan">{d.plan.key === 'trial' ? t('Pick a pack') : t('See plan')}</Link>
              </div>
              <div style={{ fontSize: 30, fontWeight: 600, margin: '10px 0 4px' }}>{d.plan.left} <span style={{ fontSize: 16, fontWeight: 400, color: 'var(--muted)' }}>{t('of {n} candidates left', { n: d.plan.allowance })}</span></div>
              <div className="card-sub" style={{ margin: 0 }}>{t('You pay only for shortlisted candidates.')} {d.plan.key === 'trial' ? t('Free trial.') : t('Renews {date}.', { date: dateText(d.plan.renewsOn) })}</div>
            </section>
            <section className="card card-pad" aria-labelledby="wt">
              <h2 id="wt" style={{ fontSize: 18 }}>{t('Work callers asked for that you have no job for')}</h2>
              {d.wanted.length === 0 && <p className="card-sub">{t('Nobody this week. Every caller found a matching job.')}</p>}
              {d.wanted.length > 0 && (
                <>
                  <ul style={{ listStyle: 'none', padding: 0, margin: '12px 0 0' }}>
                    {d.wanted.map((w) => <li key={w.role} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', fontSize: 15 }}><span>{ROLE[w.role] ? t(ROLE[w.role]) : w.role}</span><span className="mono">{w.n > 1 ? t('{n} callers', { n: w.n }) : t('1 caller')}</span></li>)}
                  </ul>
                  <p className="card-sub">{t('Worth asking your clients for this kind of job. Callers who agreed to more calls can be called when one opens.')}</p>
                </>
              )}
            </section>
          </div>
        </>
      )}
    </>
  );
}
