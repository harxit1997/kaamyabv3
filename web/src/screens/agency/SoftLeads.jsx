import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Lock, PhoneCall } from 'lucide-react';
import { api } from '../../api.js';
import Shell, { ErrorBox, Loading, ago } from './Shell.jsx';
import { CALL } from './WorkerHistory.jsx';
import { useAgencyJobs } from './AgJobs.jsx';
import { adminLocale, useT } from './lang.jsx';

const LANG = { hi: 'Hindi', mr: 'Marathi', en: 'English' };
const JOIN = { today: 'Today', thisweek: 'This week', nextweek: 'Next week', later: 'Later' };
const LEVEL = { helper: 'Helper', skilled: 'Works on their own', head: 'Can lead a team' };
const WORK = { full_time: 'Full-time', daily: 'Daily wage', per_job: 'Per job' };
const UNIT = { month: 'expects a month', day: 'expects a day', job: 'expects a job' };
const rupees = (n) => `₹${Number(n).toLocaleString(adminLocale())}`;

/** A short "How this works" note: numbered steps, then the rules in plain words. */
const byFit = (list) => [...list].sort((a, b) => b.fit - a.fit || b.intent - a.intent);

function HowItWorks({ steps, rules }) {
  const t = useT();
  return (
    <section className="note-box" aria-label={t('How this works')}>
      <h2>{t('How this works')}</h2>
      <ol className="steps-list">{steps.map((s) => <li key={s}>{s}</li>)}</ol>
      {rules?.length > 0 && <ul className="rules">{rules.map((r) => <li key={r}>{r}</li>)}</ul>}
    </section>
  );
}

/** A percentage with a short bar under it (fit or intent; estimates). */
function Meter({ v, good }) {
  return <span className={`meter ${good ? 'good' : ''}`}><span className="mono">{v}%</span><span className="meter-bar"><span style={{ width: `${Math.max(0, Math.min(100, v))}%` }} /></span></span>;
}

export default function SoftLeads() {
  const [params, setParams] = useSearchParams();
  const mode = ['trades', 'unskilled'].includes(params.get('view')) ? params.get('view') : 'job';
  return (
    <Shell>
      <SoftLeadsInner mode={mode} setParams={setParams} />
    </Shell>
  );
}

function SoftLeadsInner({ mode, setParams }) {
  const t = useT();
  return (
    <>
      <div className="ag-head">
        <div>
          <h1>{t('Kaamyab leads')}</h1>
          <p>{t('Workers who already called Kaamyab and said they want work. Kaamyab calls the ones you pick; you get their number when they say yes.')}</p>
        </div>
      </div>
      <div className="seg" role="group" aria-label={t('Kaamyab leads')}>
        <button aria-pressed={mode === 'job'} onClick={() => setParams({})}>{t('For one of your jobs')}</button>
        <button aria-pressed={mode === 'trades'} onClick={() => setParams({ view: 'trades' })}>{t('Skilled trades')}</button>
        <button aria-pressed={mode === 'unskilled'} onClick={() => setParams({ view: 'unskilled' })}>{t('Unskilled trades')}</button>
      </div>
      {mode === 'job' ? <ForJob /> : <Trades key={mode} kind={mode === 'unskilled' ? 'unskilled' : 'skilled'} />}
    </>
  );
}

// ------------------------------------------------------------------ for a job

function ForJob() {
  const t = useT();
  const { jobs } = useAgencyJobs();
  const [params, setParams] = useSearchParams();
  const [summary, setSummary] = useState(null);
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [picked, setPicked] = useState([]);
  const [focus, setFocus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(0);
  const [warn, setWarn] = useState('');
  // The warning for a worker who cannot be called again goes away after 5 seconds.
  useEffect(() => {
    if (!warn) return undefined;
    const timer = setTimeout(() => setWarn(''), 5000);
    return () => clearTimeout(timer);
  }, [warn]);

  useEffect(() => { api.get('/admin/leads/summary').then(setSummary).catch((e) => setError(e.message)); }, []);
  // Open on the job asked for, else the open job with the most workers to call.
  const jobId = params.get('job') || summary?.[0]?.jobId || null;
  const job = (jobs || []).find((j) => j.id === jobId);

  const load = () => api.get(`/admin/jobs/${jobId}/soft-leads`).then(setD).catch((e) => setError(e.message));
  useEffect(() => {
    if (!jobId) return;
    setD(null); setPicked([]); setFocus(null); setSent(0);
    api.get(`/admin/jobs/${jobId}/soft-leads`).then((x) => {
      setD(x);
      setPicked(byFit([...x.own, ...x.network]).filter((r) => r.fit === 100).slice(0, 3).map((r) => r.id));
    }).catch((e) => setError(e.message));
  }, [jobId]);

  // One list: your past callers and other agencies' callers together, best fit first, then intent.
  // Workers Kaamyab already called for this job stay below them, with how the call went.
  const called = d ? [...(d.called || [])].sort((a, b) => b.call.at - a.call.at) : [];
  const rows = d ? [...byFit([...d.own, ...d.network]), ...called] : [];
  const callable = rows.filter((r) => r.canCall);
  const stillCalling = called.some((r) => r.call.status === 'calling');
  // Calls finish in the background; refresh the statuses while any is still going.
  useEffect(() => {
    if (!stillCalling) return undefined;
    const timer = setInterval(load, 15000);
    return () => clearInterval(timer);
  }, [stillCalling, jobId]);
  const f = rows.find((r) => r.id === focus) || rows[0];
  const toggle = (id) => {
    const r = rows.find((x) => x.id === id);
    if (!r) return;
    if (!r.canCall) {
      // Said yes, said no, or being called now: nothing to tick; say why instead.
      const v = { name: r.name, num: job?.number || '' };
      setWarn(r.call?.status === 'accepted' ? t('{name} already said yes to job {num}.', v)
        : r.call?.status === 'declined' ? t('{name} already said no to job {num}.', v)
          : r.call?.status === 'calling' ? t('Kaamyab is already calling {name} about job {num}.', v)
            : t('Kaamyab cannot call them again for this job.'));
      return;
    }
    setWarn('');
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  };
  const allPicked = callable.length > 0 && callable.every((r) => picked.includes(r.id));
  const toggleAll = () => setPicked(allPicked ? [] : callable.map((r) => r.id));
  const request = async (ids) => {
    setBusy(true); setError('');
    try {
      const r = await api.post(`/admin/jobs/${jobId}/lead-requests`, { workerIds: ids });
      setSent(r.requested); setPicked([]);
      await load();
      api.get('/admin/leads/summary').then(setSummary).catch(() => {});
    } catch (e) { setError(e.message); }
    setBusy(false);
  };
  const callTag = (r, withTime = true) => {
    const [label, tone] = CALL[r.call.status] || [r.call.status, ''];
    return <span className="call-tag"><span className={`dot ${tone}`} />{CALL[r.call.status] ? t(label) : label}{withTime ? ` · ${ago(r.call.at)}` : ''}</span>;
  };
  const first = f?.name?.split(' ')[0];
  const label = (s) => {
    const j = (jobs || []).find((x) => x.id === s.jobId);
    const n = s.own + s.network;
    return `${t('Job ID: {num}', { num: s.number })} · ${j ? `${j.role} · ${j.area}` : ''} (${n ? t('{n} to call', { n }) : t('nobody yet')})`;
  };

  return (
    <>
      <ErrorBox error={error} />
      {(!jobs || !summary) && !error && <Loading />}
      {summary && summary.length === 0 && <p className="card-sub">{t('You have no open jobs. Add a job first; Kaamyab then finds past callers who fit it.')}</p>}
      {summary && summary.length > 0 && (
        <>
          <div className="lead-bar">
            <div className="fld">
              <label htmlFor="job-pick">{t('Find workers for')}</label>
              <select id="job-pick" value={jobId || ''} onChange={(e) => setParams({ job: e.target.value })}>
                {summary.map((s) => <option key={s.jobId} value={s.jobId}>{label(s)}</option>)}
              </select>
            </div>
          </div>
          {jobId && !d && !error && <Loading />}
          {d && sent > 0 && (
            <div className="banner" role="status">
              <div>{t(sent === 1 ? 'Kaamyab is calling 1 worker about job {num}. They stay in this list, and the status changes when the call ends.' : 'Kaamyab is calling {n} workers about job {num}. They stay in this list, and the status changes when the calls end.', { n: sent, num: job?.number || '' })}</div>
              <Link className="btn btn-white" to={`/admin/jobs/${jobId}/lead-requests`}>{t('See all calls for this job')}</Link>
            </div>
          )}
          {d && !sent && called.length > 0 && (
            <p className="card-sub" style={{ marginBottom: 12 }}>{t(called.length === 1 ? 'Kaamyab has called 1 worker for this job.' : 'Kaamyab has called {n} workers for this job.', { n: called.length })} <Link className="link-accent" to={`/admin/jobs/${jobId}/lead-requests`}>{t('See all calls for this job')}</Link></p>
          )}
          {d && (
            <div className="grid-2">
              <div>
                <section className="card lead-list">
                  {rows.length > 0 && (
                    <div className="pick-bar top">
                      <span>{picked.length ? t(picked.length === 1 ? '1 worker selected' : '{n} workers selected', { n: picked.length }) : t('No workers selected')}</span>
                      {callable.length > 0 && <button type="button" className="btn btn-ghost btn-sm" onClick={toggleAll}>{allPicked ? t('Clear selection') : t('Select all {n}', { n: callable.length })}</button>}
                      <button type="button" className="btn btn-black btn-sm" style={{ marginLeft: 'auto' }} disabled={busy || picked.length === 0} onClick={() => request(picked)}>{picked.length ? t(picked.length === 1 ? 'Call 1 selected worker' : 'Call {n} selected workers', { n: picked.length }) : t('Select workers to call')}</button>
                      {warn && <div className="pick-warn" role="status">{warn}</div>}
                    </div>
                  )}
                  <table className="tbl">
                    <thead><tr><th style={{ width: 40 }}><input type="checkbox" className="chk" aria-label={t('Select all')} title={t('Select all')} checked={allPicked} ref={(el) => { if (el) el.indeterminate = picked.length > 0 && !allPicked; }} onChange={toggleAll} disabled={callable.length === 0} /></th><th>{t('Worker')}</th><th>{t('Lives in')}</th><th className="r" title={t("How many of this job's must-haves they meet, from their last call")}>{t('Fit')}</th><th className="r" title={t('How keen they sounded on their last call')}>{t('Intent')}</th><th className="r" title={t('The last time they spoke to Kaamyab and said they want work')}>{t('Last checked in')}</th></tr></thead>
                    <tbody>
                      {rows.map((r, i) => [
                        called.length > 0 && (i === 0 || (r.call && !rows[i - 1].call)) && (
                          <tr key={`grp-${r.id}`} className="grp"><td colSpan={6}>{r.call ? t('Already called for this job ({n})', { n: called.length }) : t('To call ({n})', { n: rows.length - called.length })}</td></tr>
                        ),
                        <tr key={r.id} className={`click ${f?.id === r.id ? 'sel' : ''} ${picked.includes(r.id) ? 'picked' : ''} ${r.call ? 'called' : ''}`} onClick={() => { setFocus(r.id); toggle(r.id); }}>
                          <td><input type="checkbox" aria-label={t('Select {name}', { name: r.name })} checked={picked.includes(r.id)} aria-disabled={!r.canCall} className={`chk ${r.canCall ? '' : 'off'}`} title={r.canCall ? undefined : t('Already called for this job')} onChange={() => { setFocus(r.id); toggle(r.id); }} onClick={(e) => e.stopPropagation()} /></td>
                          <td><div>{r.name}</div><div className="sub">{r.roles.join(', ')}{r.experience ? ` · ${t(r.experience === 1 ? '1 year' : '{n} years', { n: r.experience })}` : ''}</div>{r.call && callTag(r, false)}</td>
                          <td><div>{r.area}{r.km !== null ? ` · ${r.km} km` : ''}</div><div className="sub">{r.languages.map((l) => t(LANG[l])).join(', ')}</div></td>
                          <td className="r"><Meter v={r.fit} good={r.fit === 100} /></td>
                          <td className="r"><Meter v={r.intent} /></td>
                          <td className="r">{ago(r.lastActive)}</td>
                        </tr>,
                      ])}
                      {rows.length === 0 && (
                        <tr><td colSpan={6} style={{ color: 'var(--muted)' }}>
                          {t('Nobody fits this job right now.')}
                        </td></tr>
                      )}
                    </tbody>
                  </table>
                  <p className="tbl-foot">{t("Best fit first. Fit: how many of this job's must-haves they meet. Intent: how keen they sounded. Both are estimates from their last call.")}</p>
                </section>
                <HowItWorks
                  steps={[t('Select the workers you want Kaamyab to call.'), t("Kaamyab calls each one about job {num} and asks this job's questions.", { num: job?.number || '' }), t("If they say yes, they appear in the job's applications with their number and full call.")]}
                  rules={[
                    t('Only workers who agreed to be called about other jobs, and who checked in during the last 30 days.'),
                    d.hiddenPlaced ? t('Anyone in a job right now is never shown ({n} hidden today).', { n: d.hiddenPlaced }) : t('Anyone in a job right now is never shown.'),
                    t('No answer, or not interested: nothing is used from your pack.'),
                  ]}
                />
              </div>

              {f ? (
                <section className="card card-pad lead-side" aria-live="polite">
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}><h2 style={{ fontSize: 24 }}>{f.name}</h2><span className={`src-tag ${f.source === 'network' ? 'net' : ''}`}>{f.source === 'network' ? t('Called another agency') : t('Called you before')}</span></div>
                  <div className="card-sub">{f.roles.join(', ')}{f.experience ? ` · ${t(f.experience === 1 ? '1 year' : '{n} years', { n: f.experience })}` : ''}</div>
                  <div className="kv">
                    <div><span className="k">{t('Lives in')}</span><span className="v">{f.area}{f.km !== null ? `, ${t('{km} km from {area}', { km: f.km, area: job?.area || '' })}` : ''}</span></div>
                    <div><span className="k">{t('Fit for job {num}', { num: job?.number || '' })}</span><span className="v">{f.fit}%, {f.fitDetail}</span></div>
                    <div><span className="k">{t('Intent')}</span><span className="v">{f.intent}%{f.intentDetail ? `: ${f.intentDetail.charAt(0).toLowerCase()}${f.intentDetail.slice(1)}` : ''}</span></div>
                    <div><span className="k">{t('Last checked in')}</span><span className="v">{ago(f.lastActive)}</span></div>
                    {f.call && <div><span className="k">{t('Kaamyab call')}</span><span className="v">{callTag(f)}{f.call.times > 1 ? ` · ${t('asked {n} times', { n: f.call.times })}` : ''}</span></div>}
                    <div><span className="k">{t('Phone number')}</span>{f.call?.status === 'accepted' ? <span className="v">{t('On the scorecard')}</span> : <span className="v hint-line" style={{ justifyContent: 'flex-end' }}><Lock size={14} /> {t('After they say yes')}</span>}</div>
                    <div><span className="k">{t('From your pack')}</span><span className="v">{f.source === 'network' ? t('2 candidates, only if shortlisted') : t('1 candidate, only if shortlisted')}</span></div>
                  </div>
                  {f.call && !f.canCall && (
                    <p className="side-note">{f.call.status === 'calling' ? t('Kaamyab is calling them now. Up to 3 tries in 48 hours.')
                      : f.call.status === 'accepted' ? t('They said yes to job {num}. Their number and the full call are on the scorecard.', { num: job?.number || '' })
                        : f.call.status === 'declined' ? t('They said no to job {num}. They stay open to other jobs.', { num: job?.number || '' })
                          : t('Kaamyab cannot call them again for this job.')}</p>
                  )}
                  <div className="side-actions">
                    {f.canCall && <button className="btn btn-black" disabled={busy} onClick={() => request([f.id])}>{f.call ? t('Call {name} again', { name: first || '' }) : t('Call {name}', { name: first || '' })}</button>}
                    {f.call?.status === 'accepted' && f.call.candidateId && <Link className="btn btn-black" to={`/admin/jobs/${jobId}/candidates/${f.call.candidateId}`}>{t('Open scorecard')}</Link>}
                    <Link className="btn btn-white" to={`/admin/workers/${f.id}`}>{t('See call history')}</Link>
                  </div>
                </section>
              ) : <div />}
            </div>
          )}
        </>
      )}
    </>
  );
}

// ------------------------------------------------------------------ skilled trades

const initials = (name) => name.replace('.', '').split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
const SOON = new Set(['today', 'thisweek']);

/**
 * Barbers, cooks, carpenters, plumbers, electricians who called Kaamyab and want work. Each card shows
 * what an employer decides on (skills, level, tools, last job, pay, when they can start); the full
 * name, number and call recording unlock when the worker says yes to the agency's job.
 */
// Names that also say what callers call the work (they say "watchman", "safai", ...).
const ALSO = { security_guard: 'Security guard / watchman', housekeeping: 'Housekeeping / cleaner / sweeper' };

/** Skilled trades or unskilled trades: workers by kind of work, not tied to one job. */
function Trades({ kind = 'skilled' }) {
  const skilled = kind === 'skilled';
  const t = useT();
  const { jobs } = useAgencyJobs();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [trade, setTrade] = useState('');
  const [busy, setBusy] = useState('');
  useEffect(() => { api.get(`/admin/trades?kind=${kind}`).then(setD).catch((e) => setError(e.message)); }, []);
  const rows = (d?.workers || []).filter((w) => !trade || w.tradeKeys.includes(trade));
  const jobFor = (w) => (jobs || []).find((j) => j.id === w.jobId);
  const ask = async (w) => {
    setBusy(w.id); setError('');
    try {
      await api.post(`/admin/jobs/${w.jobId}/lead-requests`, { workerIds: [w.id] });
      await api.get(`/admin/trades?kind=${kind}`).then(setD);
    } catch (e) { setError(e.message); }
    setBusy('');
  };
  const soon = rows.filter((w) => SOON.has(w.joinKey)).length;
  const tradeWord = (w) => w.trade.split(',')[0];
  const nameOf = (x) => (!skilled && ALSO[x.key] ? t(ALSO[x.key]) : x.name);
  const tradeName = trade ? nameOf(d?.trades.find((x) => x.key === trade) || {}) : null;
  const chips = (d?.trades || []).filter((x) => skilled || x.count > 0);

  return (
    <>
      <ErrorBox error={error} />
      {!d && !error && <Loading />}
      {d && (
        <>
          <div className="lead-bar">
            <div className="chips-row" role="group" aria-label={skilled ? t('Trade') : t('Kind of work')}>
              <button className="chip-toggle" aria-pressed={!trade} onClick={() => setTrade('')}>{skilled ? t('All trades') : t('All work')}<span className="c">{d.workers.length}</span></button>
              {chips.map((x) => <button key={x.key} className="chip-toggle" aria-pressed={trade === x.key} onClick={() => setTrade(x.key)}>{nameOf(x)}<span className="c">{x.count}</span></button>)}
            </div>
          </div>
          {rows.length > 0 && (
            <p className="trade-sum">
              <b>{tradeName
                ? t(rows.length > 1 ? '{n} workers ({trade})' : '1 worker ({trade})', { n: rows.length, trade: tradeName })
                : skilled ? t(rows.length > 1 ? '{n} skilled workers' : '1 skilled worker', { n: rows.length }) : t(rows.length > 1 ? '{n} workers' : '1 worker', { n: rows.length })}</b>{' '}
              {soon ? t('want work in Pune, {n} can start this week.', { n: soon }) : t('want work in Pune.')}{' '}
              {t('Everyone here spoke to Kaamyab in the last 30 days.')}
            </p>
          )}
          {rows.length === 0 && <p className="card-sub">{skilled ? t('Nobody in this trade has checked in during the last 30 days.') : t('Nobody for this work has checked in during the last 30 days.')}</p>}

          <div className="trade-list">
            {rows.map((w) => {
              const j = jobFor(w);
              return (
                <article key={w.id} className="trade-card card">
                  <div className="tc-main">
                    <div className="tc-who">
                      <span className="av av-navy">{initials(w.name)}</span>
                      <div>
                        <div className="tc-name">{w.name}{w.phoneChecked && <span className="check-badge" style={{ marginLeft: 10 }}><PhoneCall size={12} /> {t('Phone checked')}</span>}</div>
                        <div className="sub">{[w.trade, w.experience ? t(w.experience === 1 ? '1 year' : '{n} years', { n: w.experience }) : null, LEVEL[w.level] ? t(LEVEL[w.level]) : null].filter(Boolean).join(' · ')}</div>
                      </div>
                    </div>
                    {(w.skills || w.tools) && (
                      <div className="tc-skills">
                        {(w.skills || '').split(/,\s*|;\s*/).filter((s) => s && !/own tools/i.test(s)).map((s) => <span key={s} className="skill">{s.charAt(0).toUpperCase() + s.slice(1)}</span>)}
                        {w.tools && <span className="skill tools">{t('Own tools')}</span>}
                      </div>
                    )}
                    <dl className="tc-facts">
                      <div><dt>{t('Last worked')}</dt><dd>{w.lastPlace || t('Not said')}</dd></div>
                      <div><dt>{t('Lives in')}</dt><dd>{w.area}{w.travelKm ? `, ${t('travels up to {km} km', { km: w.travelKm })}` : ''}</dd></div>
                      <div><dt>{t('Can start')}</dt><dd>{[JOIN[w.joinKey], WORK[w.workType]].filter(Boolean).map((x) => t(x)).join(' · ') || t('Not said')}</dd></div>
                      <div><dt>{t('Also')}</dt><dd>{[w.age ? t('{n} years old', { n: w.age }) : null, w.aadhaar ? t('Has Aadhaar') : null, w.languages.map((l) => t(LANG[l])).join(', ')].filter(Boolean).join(' · ')}</dd></div>
                    </dl>
                  </div>
                  <div className="tc-side">
                    <div className="tc-pay mono">{w.expectedPay ? rupees(w.expectedPay) : '–'}</div>
                    <div className="sub">{w.expectedPay ? t(UNIT[w.payUnit] || 'expects a month') : t('Pay not said')}</div>
                    <div className="sub" style={{ marginTop: 6 }}>{t('Checked in {when}', { when: ago(w.lastActive) })}</div>
                    <div style={{ marginTop: 'auto', paddingTop: 14 }}>
                      {w.call ? <span className="call-tag"><span className={`dot ${(CALL[w.call.status] || [])[1] || ''}`} />{CALL[w.call.status] ? t(CALL[w.call.status][0]) : w.call.status} · {ago(w.call.at)}</span>
                        : j ? <button className="btn btn-black" style={{ width: '100%' }} disabled={busy === w.id} onClick={() => ask(w)}>{t('Call about job {num}', { num: j.number })}</button>
                          : <Link className="btn btn-white" style={{ width: '100%' }} to="/admin/jobs/new">{t('Add a job for {trade}', { trade: tradeWord(w) })}</Link>}
                      <Link className="link-accent" style={{ display: 'inline-block', marginTop: 10 }} to={`/admin/workers/${w.id}`}>{t('See call history')}</Link>
                    </div>
                  </div>
                  <div className="tc-lock"><Lock size={13} /> {t('When they say yes to your job you get their full name, phone number and the call recording.')}</div>
                </article>
              );
            })}
          </div>

          <HowItWorks
            steps={[t('Find a worker you like.'), skilled ? t('Kaamyab calls them about your job and asks its questions. You need an open job for that trade; adding one takes two minutes.') : t('Kaamyab calls them about your job and asks its questions. You need an open job for that kind of work; adding one takes two minutes.'), t("If they say yes, you get their full name, number and the call, in that job's applications.")]}
            rules={[
              t('Phone checked: they called Kaamyab from their own number.'),
              t('Skills, past work and documents are what they told Kaamyab. Meet them, see their work and check their Aadhaar before they start.'),
              t('No answer, or not interested: nothing is used from your pack.'),
            ]}
          />
        </>
      )}
    </>
  );
}
