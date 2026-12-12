import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../../api.js';
import { Check, Copy } from 'lucide-react';
import Shell, { ErrorBox, Loading, ago, useAgency } from './Shell.jsx';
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

/** The four steps of using Kaamyab, on one line, with who does each. Step 3 is Kaamyab's. */
function HowItWorks() {
  const t = useT();
  const you = t('You');
  const steps = [
    [you, t('Post a job'), t('Describe the role, location and requirements. That is all Kaamyab needs.')],
    [you, t('Share your hiring line'), t('Promote the job where you already do: WhatsApp groups, posters, job boards. Every listing points to one number.')],
    [t('Kaamyab, always on'), t('Kaamyab interviews every caller'), t('In Hindi, Marathi or English, whichever the caller prefers. Day or night, the line never goes unanswered.'), true],
    [you, t('Meet your shortlist'), t('Skip the screening calls. Every candidate comes scored on how well they match the job and how much they want it.'), false, true],
  ];
  return (
    <section className="guide card card-pad" aria-labelledby="how">
      <h2 id="how">{t('Hire without making a single screening call')}</h2>
      <ol className="flow">
        {steps.map(([who, title, text, ours, scores], i) => (
          <li key={i} className={ours ? 'ours' : ''}>
            <div className="flow-node"><span className="n">{i + 1}</span><span className="who">{who}</span></div>
            <b>{title}</b>
            <p>{text}</p>
            {scores && <div className="flow-scores"><span className="fs fit">{t('Fit score')}</span><span className="fs intent">{t('Intent score')}</span></div>}
          </li>
        ))}
      </ol>
    </section>
  );
}

const hourLabel = (h) => new Date(Date.UTC(2020, 0, 1, h)).toLocaleTimeString(adminLocale(), { hour: 'numeric', timeZone: 'UTC' }).toLowerCase();

/** The hiring line, front and centre: the number, that it answers around the clock, and the
 *  calls this week that came when the office was closed, drawn on a 24-hour strip. */
function HiringLine({ stats }) {
  const t = useT();
  const agency = useAgency();
  const [copied, setCopied] = useState(false);
  const hours = stats.byHour || Array(24).fill(0);
  const [open, close] = stats.office || [10, 19];
  const top = Math.max(1, ...hours);
  const ready = agency?.line?.ready;
  const copy = () => {
    navigator.clipboard?.writeText(agency.hiringNumber).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800); }).catch(() => {});
  };
  return (
    <section className="line-hero" aria-labelledby="line-title">
      <div className="lh-left">
        <h2 id="line-title">{t('Your hiring line')}</h2>
        <div className="lh-num">{agency?.hiringNumber || ' '}</div>
        <div className={`lh-live ${ready ? '' : 'off'}`}>
          <span className={`lh-dot ${ready ? '' : 'off'}`} aria-hidden="true" />
          {ready ? t('Answering now, 24×7') : t('Not on a phone line yet')}
        </div>
        <p className="lh-sub">{t('One number for all your jobs. Kaamyab picks up every call, in Hindi, Marathi or English.')}</p>
        {agency?.hiringNumber && (
          <button className="lh-copy" onClick={copy}>
            {copied ? <Check size={17} strokeWidth={2} /> : <Copy size={17} strokeWidth={1.8} />}
            {copied ? t('Copied') : t('Copy number')}
          </button>
        )}
      </div>
      <div className="lh-right">
        <div className="lh-proof">
          <span className="lh-big">{stats.afterHours}</span>
          <span className="lh-proof-t">
            <b>{t('calls came while your office was closed')}</b>
            <span>{t('Kaamyab answered every one. {n} calls in all this week.', { n: stats.calls })}</span>
          </span>
        </div>
        <div className="lh-day" role="img" aria-label={t('{a} of {n} calls this week came outside office hours', { a: stats.afterHours, n: stats.calls })}>
          <div className="lh-office" style={{ left: `${(open / 24) * 100}%`, width: `${((close - open) / 24) * 100}%` }}>
            <span>{t('Office hours')}</span>
          </div>
          <div className="lh-bars">
            {hours.map((n, h) => (
              <span key={h} className={h >= open && h < close ? 'in' : 'out'} style={{ height: n ? `${12 + (n / top) * 88}%` : '3px' }} title={`${hourLabel(h)}: ${n}`} />
            ))}
          </div>
          <div className="lh-axis" aria-hidden="true">
            {[0, 6, 12, 18].map((h) => <span key={h} style={{ left: `${(h / 24) * 100}%` }}>{hourLabel(h)}</span>)}
          </div>
        </div>
        <div className="lh-legend" aria-hidden="true">
          <span><i className="out" />{t('Office closed')}</span>
          <span><i className="in" />{t('Office open')}</span>
        </div>
      </div>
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
      <ErrorBox error={error} />
      {!d && !error && <Loading />}
      {d && (
        <>
          <HiringLine stats={d.stats} />
          <HowItWorks />
          <div className="kpis kpis-3" aria-label={t('Last 7 days')}>
            <div className="kpi">
              <div className="k">{t('Shortlisted')}</div>
              <div className="v">{d.stats.shortlisted}</div>
              <div className="s">{t('Ready to meet')} · {trend(t, d.stats.shortlisted, d.stats.shortlistedPrev)}</div>
            </div>
            <div className="kpi">
              <div className="k">{t('Interviews booked')}</div>
              <div className="v">{d.stats.interviews}</div>
              <div className="s">{d.stats.interviewsToday ? t('{n} today', { n: d.stats.interviewsToday }) : t('None today')} · {t('next 7 days')}</div>
            </div>
            <div className="kpi">
              <div className="k">{t('Joined this week')}</div>
              <div className="v">{d.stats.joined}</div>
              <div className="s">{t('{filled} of {openings} openings filled', { filled: d.stats.filled, openings: d.stats.openings })}</div>
            </div>
          </div>

          <div className="grid-2">
            <section className="card" aria-labelledby="ny">
              <div className="card-head"><h2 id="ny">{t('Needs you')}</h2><span className="meta">{d.needs.length ? t('{n} to do', { n: d.needs.length }) : ''}</span></div>
              {d.needs.length === 0 && <p className="card-sub" style={{ padding: '0 24px 20px' }}>{t('Nothing waiting. Kaamyab handled every call.')}</p>}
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
            <div className="card-head"><h2 id="oj">{t('Open jobs')}</h2></div>
            <div className="tbl-wrap"><table className="tbl">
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
            </table></div>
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
              <h2 id="wt" style={{ fontSize: 18 }}>{t("Callers wanting work you don't have")}</h2>
              {d.wanted.length === 0 && <p className="card-sub">{t('Every caller this week matched one of your jobs.')}</p>}
              {d.wanted.length > 0 && (
                <>
                  <ul style={{ listStyle: 'none', padding: 0, margin: '12px 0 0' }}>
                    {d.wanted.map((w) => <li key={w.role} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', fontSize: 15 }}><span>{ROLE[w.role] ? t(ROLE[w.role]) : w.label || w.role}</span><span className="mono">{w.n > 1 ? t('{n} callers', { n: w.n }) : t('1 caller')}</span></li>)}
                  </ul>
                  <p className="card-sub">{t('They are saved in the Kaamyab network. Ask your clients for this work and we can call them back.')}</p>
                </>
              )}
            </section>
          </div>
        </>
      )}
    </>
  );
}
