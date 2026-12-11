import { useEffect, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Lock, PhoneCall } from 'lucide-react';
import { api } from '../../api.js';
import Shell, { ErrorBox, Loading, ago } from './Shell.jsx';
import { CALL } from './WorkerHistory.jsx';
import { useAgencyJobs } from './AgJobs.jsx';
import { adminLocale, useT } from './lang.jsx';
import CallProgress, { canDial, canPlay } from './CallProgress.jsx';
import ConfirmCall from './ConfirmCall.jsx';

/** "Available · checked 2 days ago" from the last availability call (nothing if never checked). */
export function Checked({ c }) {
  const t = useT();
  if (!c?.at) return null;
  const ok = c.status === 'available';
  return <span className={`pill ${ok ? 'fit' : ''}`} style={{ marginLeft: 10 }}>{t(ok ? 'Available · checked {when}' : 'Not looking · checked {when}', { when: ago(c.at) })}</span>;
}

const LANG = { hi: 'Hindi', mr: 'Marathi', en: 'English' };
const JOIN = { today: 'Today', thisweek: 'This week', nextweek: 'Next week', later: 'Later' };
const LEVEL = { helper: 'Helper', skilled: 'Works on their own', head: 'Can lead a team' };
const WORK = { full_time: 'Full-time', daily: 'Daily wage', per_job: 'Per job' };
const UNIT = { month: 'expects a month', day: 'expects a day', job: 'expects a job' };
const rupees = (n) => `₹${Number(n).toLocaleString(adminLocale())}`;

/** A short "How this works" note: numbered steps, then the rules in plain words. */
// "Last checked in" filter on Hire from the Kaamyab network: days, 0 = any time.
const SINCE = [[0, 'Any time'], [7, 'Last 7 days'], [30, 'Last 30 days'], [90, 'Last 3 months'], [180, 'Last 6 months']];
const DAY = 24 * 60 * 60 * 1000;
const byFit = (list) => [...list].sort((a, b) => b.fit - a.fit || b.intent - a.intent);

/** "How this works" as three step cards (Hire from the network, Kaamyab leads). A step with `go` is a
 * button, with `to` a link, with neither a plain card. */
function StepCards({ steps, on }) {
  const t = useT();
  return (
    <section className="steps" aria-label={t('How this works')}>
      {steps.map((s) => {
        const body = (
          <>
            <span className="step-n">{s.n}</span>
            <h3>{s.title}</h3>
            <p>{s.text}</p>
            <div className="step-stat">{s.stat}</div>
            {s.link && <span className="step-link">{s.link} <ArrowRight size={15} /></span>}
          </>
        );
        const cls = `step-card ${on === s.n ? 'on' : ''}`;
        const cur = on === s.n ? 'step' : undefined;
        if (s.to) return <Link key={s.n} className={cls} to={s.to} aria-current={cur}>{body}</Link>;
        if (s.go) return <button key={s.n} type="button" className={cls} onClick={s.go} aria-current={cur}>{body}</button>;
        return <div key={s.n} className={`${cls} static`}>{body}</div>;
      })}
    </section>
  );
}

/** Contacts left for calling workers from the Kaamyab network, with a way to buy more. */
export function ContactsLeft({ c, to = '/admin/plan#contacts' }) {
  const t = useT();
  if (!c) return null;
  return (
    <div className={`contacts-bar ${c.left ? '' : 'empty'}`} role="status">
      <span><b className="mono">{c.left}</b> {t(c.left === 1 ? 'contact left for the Kaamyab network' : 'contacts left for the Kaamyab network')}</span>
      <Link className="btn btn-white btn-sm" style={{ marginLeft: 'auto' }} to={to}>{t('Buy contacts')}</Link>
    </div>
  );
}

/** A percentage with a short bar under it (fit or intent; estimates). */
/**
 * A worker Kaamyab is still calling: "Call now" / "Call again" on the phone line, or "Play the call
 * (demo)", the same short availability call run here with you answering as the worker.
 */
function useLeadCall(base, reload, setError) {
  const [running, setRunning] = useState(null);
  const [dialing, setDialing] = useState('');
  const play = async (w) => {
    try {
      const r = await api.post(`${base}/lead-requests/${w.call.leadRequestId}/play`, {});
      setRunning({ ...r.call, name: w.name });
    } catch (e) { setError(e.message); }
  };
  const dial = async (w) => {
    setDialing(w.call.leadRequestId);
    try { await api.post(`${base}/lead-requests/${w.call.leadRequestId}/dial`, {}); await reload(); } catch (e) { setError(e.message); } finally { setDialing(''); }
  };
  const modal = running ? <ConfirmCall lead base={base} call={running} onClose={() => { setRunning(null); reload(); }} /> : null;
  return { play, dial, dialing, modal };
}

/** The buttons for a worker Kaamyab is still calling (see useLeadCall). */
function LeadCallButtons({ w, phoneLine, lc }) {
  const t = useT();
  if (w.call?.status !== 'calling') return null;
  return (
    <>
      {canDial(phoneLine, w.call.dial) && <button className="btn btn-black" disabled={lc.dialing === w.call.leadRequestId} onClick={() => lc.dial(w)}>{lc.dialing === w.call.leadRequestId ? t('Calling…') : w.call.dial ? t('Call again') : t('Call now')}</button>}
      {canPlay(w.call.dial) && <button className="btn btn-white" onClick={() => lc.play(w)}>{t('Play the call (demo)')}</button>}
    </>
  );
}

function Meter({ v, good }) {
  return <span className={`meter ${good ? 'good' : ''}`}><span className="mono">{v}%</span><span className="meter-bar"><span style={{ width: `${Math.max(0, Math.min(100, v))}%` }} /></span></span>;
}

// Kaamyab leads: Skilled trades and Unskilled trades. Hiring from the network for one job is its
// own page, opened from the job (HireNetwork.jsx); old links with ?job= go there.
export default function SoftLeads() {
  const [params, setParams] = useSearchParams();
  if (params.get('job')) return <Navigate to={`/admin/jobs/network?job=${params.get('job')}`} replace />;
  const mode = params.get('view') === 'unskilled' ? 'unskilled' : 'trades';
  return (
    <Shell>
      <SoftLeadsInner mode={mode} setParams={setParams} />
    </Shell>
  );
}

/** Kaamyab leads for a shop or small business: the same two tabs, no posted jobs needed. */
export function ShopLeads() {
  const [params, setParams] = useSearchParams();
  const mode = params.get('view') === 'unskilled' ? 'unskilled' : 'trades';
  return (
    <Shell shop>
      <SoftLeadsInner mode={mode} setParams={setParams} shop />
    </Shell>
  );
}

function SoftLeadsInner({ mode, setParams, shop = false }) {
  const t = useT();
  return (
    <>
      <div className="ag-head">
        <div>
          <h1>{t('Kaamyab leads')}</h1>
          <p>{shop ? t('Workers who already called Kaamyab and said they want work. Pick who you like, tell Kaamyab the pay and timing, and Kaamyab calls them. You get their number when they say yes.') : t('Workers who already called Kaamyab and said they want work. Kaamyab calls the ones you pick; you get their number when they say yes.')}</p>
        </div>
      </div>
      <div className="seg" role="group" aria-label={t('Kaamyab leads')}>
        <button aria-pressed={mode === 'trades'} onClick={() => setParams({})}>{t('Skilled trades')}</button>
        <button aria-pressed={mode === 'unskilled'} onClick={() => setParams({ view: 'unskilled' })}>{t('Unskilled trades')}</button>
      </div>
      <Trades key={mode} kind={mode === 'unskilled' ? 'unskilled' : 'skilled'} shop={shop} />
    </>
  );
}

// ------------------------------------------------------------------ for a job

/** Past callers and network workers for one job; Kaamyab calls the ones picked. `onPick` switches job. */
export function ForJob({ jobId: wanted, onPick }) {
  const t = useT();
  const { jobs } = useAgencyJobs();
  const [summary, setSummary] = useState(null);
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [picked, setPicked] = useState([]);
  const [focus, setFocus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(0);
  const [warn, setWarn] = useState('');
  const [tab, setTab] = useState('tocall');
  const [since, setSince] = useState(0);
  // The warning for a worker who cannot be called again goes away after 5 seconds.
  useEffect(() => {
    if (!warn) return undefined;
    const timer = setTimeout(() => setWarn(''), 5000);
    return () => clearTimeout(timer);
  }, [warn]);

  useEffect(() => { api.get('/admin/leads/summary').then(setSummary).catch((e) => setError(e.message)); }, []);
  // Open on the job asked for, else the open job with the most workers to call.
  const jobId = wanted || summary?.[0]?.jobId || null;
  const job = (jobs || []).find((j) => j.id === jobId);

  const load = () => api.get(`/admin/jobs/${jobId}/soft-leads`).then(setD).catch((e) => setError(e.message));
  const lc = useLeadCall('/admin', () => load(), setError);
  useEffect(() => {
    if (!jobId) return;
    setD(null); setPicked([]); setFocus(null); setSent(0); setTab('tocall');
    api.get(`/admin/jobs/${jobId}/soft-leads`).then((x) => {
      setD(x);
      setPicked(byFit([...x.own, ...x.network]).filter((r) => r.fit === 100).slice(0, 3).map((r) => r.id));
    }).catch((e) => setError(e.message));
  }, [jobId]);

  // Two tabs: To call (your past callers and other agencies' callers together, best fit first, then
  // intent) and Called: see results (workers Kaamyab already called for this job, with how the call went). Both follow the check-in filter.
  const recent = (r) => !since || Date.now() - r.lastActive <= since * DAY;
  const called = d ? [...(d.called || [])].sort((a, b) => b.call.at - a.call.at).filter(recent) : [];
  const toCall = d ? byFit([...d.own, ...d.network]).filter(recent) : [];
  const rows = tab === 'called' ? called : toCall;
  const callable = rows.filter((r) => r.canCall);
  const allCalled = d?.called?.length || 0;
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
  // Select all works on what the tab and filter show; picks on the other tab are kept.
  const allPicked = callable.length > 0 && callable.every((r) => picked.includes(r.id));
  const toggleAll = () => setPicked((p) => (allPicked ? p.filter((id) => !callable.some((r) => r.id === id)) : [...new Set([...p, ...callable.map((r) => r.id)])]));
  const shownPicked = picked.filter((id) => callable.some((r) => r.id === id)).length;
  // Network workers need a contact each (calling one again for this job is free); own callers are free.
  const all = d ? [...d.own, ...d.network, ...(d.called || [])] : [];
  const needs = (ids) => ids.filter((id) => { const r = all.find((x) => x.id === id); return r?.source === 'network' && !r.call; }).length;
  const left = d?.contacts?.left ?? 0;
  const short = needs(picked) > left;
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

  // How it works, as three live steps for this job. The step the agency is on is highlighted.
  const nToCall = d ? d.own.length + d.network.length : null;
  const nYes = d ? (d.called || []).filter((r) => r.call.status === 'accepted').length : null;
  const onStep = !d ? 1 : nYes ? 3 : allCalled ? 2 : 1;
  const showTab = (k) => { setTab(k); setFocus(null); document.querySelector('.list-tools')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  const num = job?.number || '';
  const STEPS = [
    { n: 1, title: t('Pick workers'), text: t('Tick the workers who fit job {num}, best fit first. You see their area, fit and intent, not their number.', { num }), stat: nToCall === null ? '–' : t('{n} to call', { n: nToCall }), link: t('See who to call'), go: () => showTab('tocall') },
    { n: 2, title: t('Kaamyab calls them'), text: t("Kaamyab calls each one about job {num} and asks this job's questions, up to 3 tries in 48 hours. A worker from the Kaamyab network uses 1 contact.", { num }), stat: d ? t('{n} called', { n: allCalled }) : '–', link: t('See results'), go: () => showTab('called') },
    { n: 3, title: t('Yes means a new applicant'), text: t("Everyone who says yes joins the job's applications with their number and the full call. Each yes from the Kaamyab network costs {fee}; your own past callers are free.", { fee: rupees(d?.contacts?.yesFee || 499) }), stat: nYes === null ? '–' : t('{n} said yes', { n: nYes }), link: t('Open applications'), to: jobId ? `/admin/jobs/${jobId}/candidates` : null },
  ];

  return (
    <>
      <ErrorBox error={error} />
      {lc.modal}
      {(!jobs || !summary) && !error && <Loading />}
      {summary && summary.length === 0 && <p className="card-sub">{t('You have no open jobs. Add a job first; Kaamyab then finds past callers who fit it.')}</p>}
      {summary && summary.length > 0 && (
        <>
          <StepCards steps={STEPS} on={onStep} />
          {d && (
            <p className="steps-rules">
              {[t('Only workers who agreed to be called about other jobs, and who checked in during the last 6 months.'),
                d.hiddenPlaced ? t('Anyone in a job right now is never shown ({n} hidden today).', { n: d.hiddenPlaced }) : t('Anyone in a job right now is never shown.')].join(' · ')}
            </p>
          )}
          {d && <ContactsLeft c={d.contacts} />}
          <div className="lead-bar">
            <div className="fld">
              <label htmlFor="job-pick">{t('Find workers for')}</label>
              <select id="job-pick" value={jobId || ''} onChange={(e) => onPick(e.target.value)}>
                {job && !summary.some((s) => s.jobId === job.id) && <option value={job.id}>{`${t('Job ID: {num}', { num: job.number })} · ${job.role} · ${job.area}`}</option>}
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
          {d && !sent && allCalled > 0 && (
            <p className="card-sub" style={{ marginBottom: 12 }}>{t(allCalled === 1 ? 'Kaamyab has called 1 worker for this job.' : 'Kaamyab has called {n} workers for this job.', { n: allCalled })} <Link className="link-accent" to={`/admin/jobs/${jobId}/lead-requests`}>{t('See all calls for this job')}</Link></p>
          )}
          {d && (
            <div className="grid-2">
              <div>
                <div className="list-tools">
                  <div className="seg" role="tablist" aria-label={t('Workers for this job')}>
                    <button role="tab" aria-selected={tab === 'tocall'} aria-pressed={tab === 'tocall'} onClick={() => { setTab('tocall'); setFocus(null); }}>{t('To call ({n})', { n: toCall.length })}</button>
                    <button role="tab" aria-selected={tab === 'called'} aria-pressed={tab === 'called'} onClick={() => { setTab('called'); setFocus(null); }}>{t('Called: see results ({n})', { n: called.length })}</button>
                  </div>
                  <div className="fld inline">
                    <label htmlFor="since">{t('Last checked in')}</label>
                    <select id="since" value={since} onChange={(e) => {
                      // Untick anyone the new filter hides, so nobody out of view gets called.
                      const n = Number(e.target.value);
                      const seen = new Set([...(d.own || []), ...(d.network || []), ...(d.called || [])].filter((r) => !n || Date.now() - r.lastActive <= n * DAY).map((r) => r.id));
                      setSince(n); setFocus(null); setPicked((p) => p.filter((id) => seen.has(id)));
                    }}>
                      {SINCE.map(([n, l]) => <option key={n} value={n}>{t(l)}</option>)}
                    </select>
                  </div>
                </div>
                <section className="card lead-list">
                  {(rows.length > 0 || picked.length > 0) && (
                    <div className="pick-bar top">
                      <span>{picked.length ? t(picked.length === 1 ? '1 worker selected' : '{n} workers selected', { n: picked.length }) : t('No workers selected')}</span>
                      {callable.length > 0 && <button type="button" className="btn btn-ghost btn-sm" onClick={toggleAll}>{allPicked ? t('Clear selection') : t('Select all {n}', { n: callable.length })}</button>}
                      {picked.length > shownPicked && <span className="card-sub" style={{ margin: 0 }}>{t('{n} more on the other tab', { n: picked.length - shownPicked })}</span>}
                      {short
                        ? <Link className="btn btn-accent btn-sm" style={{ marginLeft: 'auto' }} to="/admin/plan#contacts">{t('Buy contacts to call')}</Link>
                        : <button type="button" className="btn btn-black btn-sm" style={{ marginLeft: 'auto' }} disabled={busy || picked.length === 0} onClick={() => request(picked)}>{picked.length ? t(picked.length === 1 ? 'Call 1 selected worker' : 'Call {n} selected workers', { n: picked.length }) : t('Select workers to call')}</button>}
                      {needs(picked) > 0 && <div className="pick-warn" style={{ color: short ? undefined : 'var(--muted)' }}>{short ? t('{n} of the picked workers are from the Kaamyab network and you have {left} contacts left.', { n: needs(picked), left }) : t('Uses {n} of your {left} contacts.', { n: needs(picked), left })}</div>}
                      {warn && <div className="pick-warn" role="status">{warn}</div>}
                    </div>
                  )}
                  <table className="tbl">
                    <thead><tr><th style={{ width: 40 }}><input type="checkbox" className="chk" aria-label={t('Select all')} title={t('Select all')} checked={allPicked} ref={(el) => { if (el) el.indeterminate = shownPicked > 0 && !allPicked; }} onChange={toggleAll} disabled={callable.length === 0} /></th><th>{t('Worker')}</th><th>{t('Lives in')}</th><th className="r" title={t("How many of this job's must-haves they meet, from their last call")}>{t('Fit')}</th><th className="r" title={t('How keen they sounded on their last call')}>{t('Intent')}</th><th className="r" title={t('The last time they spoke to Kaamyab and said they want work')}>{t('Last checked in')}</th></tr></thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.id} className={`click ${f?.id === r.id ? 'sel' : ''} ${picked.includes(r.id) ? 'picked' : ''} ${r.call ? 'called' : ''}`} onClick={() => { setFocus(r.id); toggle(r.id); }}>
                          <td><input type="checkbox" aria-label={t('Select {name}', { name: r.name })} checked={picked.includes(r.id)} aria-disabled={!r.canCall} className={`chk ${r.canCall ? '' : 'off'}`} title={r.canCall ? undefined : t('Already called for this job')} onChange={() => { setFocus(r.id); toggle(r.id); }} onClick={(e) => e.stopPropagation()} /></td>
                          <td><div>{r.name}<Checked c={r.checked} /></div><div className="sub">{r.roles.join(', ')}{r.experience ? ` · ${t(r.experience === 1 ? '1 year' : '{n} years', { n: r.experience })}` : ''}</div>{r.call && callTag(r, false)}</td>
                          <td><div>{r.area}{r.km !== null ? ` · ${r.km} km` : ''}</div><div className="sub">{r.languages.map((l) => t(LANG[l])).join(', ')}</div></td>
                          <td className="r"><Meter v={r.fit} good={r.fit === 100} /></td>
                          <td className="r"><Meter v={r.intent} /></td>
                          <td className="r">{ago(r.lastActive)}</td>
                        </tr>
                      ))}
                      {rows.length === 0 && (
                        <tr><td colSpan={6} style={{ color: 'var(--muted)' }}>
                          {since ? t('Nobody here checked in during this time. Pick a longer time.') : tab === 'called' ? t('Kaamyab has not called anyone for this job yet.') : t('Nobody fits this job right now.')}
                        </td></tr>
                      )}
                    </tbody>
                  </table>
                  <p className="tbl-foot">{t("Best fit first. Fit: how many of this job's must-haves they meet. Intent: how keen they sounded. Both are estimates from their last call.")}</p>
                </section>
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
                    <div><span className="k">{t('Cost')}</span><span className="v">{f.source === 'network' ? t('1 contact to call, {fee} if they say yes', { fee: rupees(d.contacts?.yesFee || 499) }) : t('1 candidate from your pack, only if shortlisted')}</span></div>
                  </div>
                  {f.call && !f.canCall && (
                    <p className="side-note">{f.call.status === 'calling' ? <CallProgress dial={f.call.dial} tries={f.call.tries} phoneLine={d.phoneLine} />
                      : f.call.status === 'accepted' ? t('They said yes to job {num}. Their number and the full call are on the scorecard.', { num: job?.number || '' })
                        : f.call.status === 'declined' ? t('They said no to job {num}. They stay open to other jobs.', { num: job?.number || '' })
                          : t('Kaamyab cannot call them again for this job.')}</p>
                  )}
                  <div className="side-actions">
                    {f.canCall && f.source === 'network' && !f.call && left < 1 && <Link className="btn btn-accent" to="/admin/plan#contacts">{t('Buy contacts to call')}</Link>}
                    {f.canCall && !(f.source === 'network' && !f.call && left < 1) && <button className="btn btn-black" disabled={busy} onClick={() => request([f.id])}>{f.call ? t('Call {name} again', { name: first || '' }) : t('Call {name}', { name: first || '' })}</button>}
                    <LeadCallButtons w={f} phoneLine={d.phoneLine} lc={lc} />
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

const SOON = new Set(['today', 'thisweek']);

/**
 * Barbers, cooks, carpenters, plumbers, electricians who called Kaamyab and want work. Each card shows
 * what an employer decides on (skills, level, tools, last job, pay, when they can start); the full
 * name, number and call recording unlock when the worker says yes to the agency's job.
 */
// Names that also say what callers call the work (they say "watchman", "safai", ...).
const ALSO = { security_guard: 'Security guard / watchman', housekeeping: 'Housekeeping / cleaner / sweeper' };

/** Skilled trades or unskilled trades: workers by kind of work, not tied to one job. Same layout as
 * Hire from the Kaamyab network: a short table, and the picked worker's details on the right. */
function Trades({ kind = 'skilled', shop = false }) {
  const base = shop ? '/shop' : '/admin';
  const buyAt = `${base}/plan#contacts`;
  const [asking, setAsking] = useState(null); // shop: the workers waiting for the pay-and-timing form
  const skilled = kind === 'skilled';
  const t = useT();
  const { jobs } = useAgencyJobs();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [trade, setTrade] = useState('');
  const [tab, setTab] = useState('tocall');
  const [focus, setFocus] = useState(null);
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(0);
  const [warn, setWarn] = useState('');
  const load = () => api.get(`${base}/trades?kind=${kind}`).then(setD).catch((e) => setError(e.message));
  const lc = useLeadCall(base, () => load(), setError);
  useEffect(() => { load(); }, []);
  useEffect(() => {
    if (!warn) return undefined;
    const timer = setTimeout(() => setWarn(''), 5000);
    return () => clearTimeout(timer);
  }, [warn]);

  const all = (d?.workers || []).filter((w) => !trade || w.tradeKeys.includes(trade));
  // Two tabs, as on Hire from the network: To call, and Called: see results (newest call first).
  const toCall = all.filter((w) => !w.call);
  const called = all.filter((w) => w.call).sort((a, b) => b.call.at - a.call.at);
  const rows = tab === 'called' ? called : toCall;
  const callable = rows.filter((w) => w.canCall);
  const stillCalling = (d?.workers || []).some((w) => w.call?.status === 'calling');
  // Calls finish in the background; refresh the statuses while any is still going.
  useEffect(() => {
    if (!stillCalling) return undefined;
    const timer = setInterval(load, 15000);
    return () => clearInterval(timer);
  }, [stillCalling]);

  const jobById = (id) => (jobs || []).find((j) => j.id === id);
  const left = d?.contacts?.left ?? 0;
  const fee = rupees(d?.contacts?.yesFee || 499);
  // Network workers need a contact each; calling one again is free; own past callers are free.
  const needs = (ids) => ids.filter((id) => { const w = (d?.workers || []).find((x) => x.id === id); return w?.source === 'network' && !w.call; }).length;
  // A shop's yes has no job number; an agency's names the job.
  const said = (w, v) => (shop
    ? (w.call?.status === 'accepted' ? t('{name} already said yes.', v) : w.call?.status === 'declined' ? t('{name} already said no.', v) : w.call?.status === 'calling' ? t('Kaamyab is already calling {name}.', v) : t('Kaamyab cannot call them again for this job.'))
    : (w.call?.status === 'accepted' ? t('{name} already said yes to job {num}.', v) : w.call?.status === 'declined' ? t('{name} already said no to job {num}.', v) : w.call?.status === 'calling' ? t('Kaamyab is already calling {name} about job {num}.', v) : t('Kaamyab cannot call them again for this job.')));
  const short = needs(picked) > left;
  const toggle = (w) => {
    if (!w.canCall) {
      const v = { name: w.name, num: jobById(w.call?.jobId || w.jobId)?.number || '' };
      setWarn(!shop && !w.jobId && !w.call ? t('You have no open job for this work yet. Kaamyab can call them once you post one.') : said(w, v));
      return;
    }
    setWarn('');
    setPicked((p) => (p.includes(w.id) ? p.filter((x) => x !== w.id) : [...p, w.id]));
  };
  const allPicked = callable.length > 0 && callable.every((w) => picked.includes(w.id));
  const toggleAll = () => setPicked((p) => (allPicked ? p.filter((id) => !callable.some((w) => w.id === id)) : [...new Set([...p, ...callable.map((w) => w.id)])]));
  const shownPicked = picked.filter((id) => callable.some((w) => w.id === id)).length;
  // Each worker is called about this agency's open job for their work, so the picks go out per job.
  // A shop first says the pay and timing (QuickRequest), then the calls go out.
  const sendShop = async (body) => {
    setBusy(true); setError(''); setSent(0);
    try {
      const r = await api.post('/shop/calls', body);
      setPicked((p) => p.filter((id) => !asking.includes(id)));
      setAsking(null);
      setSent(r.requested);
      await load();
    } catch (e) { setError(e.message); }
    setBusy(false);
  };
  const request = async (ids) => {
    if (shop) { setAsking(ids); setSent(0); setTimeout(() => document.getElementById('quick-request')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50); return; }
    setBusy(true); setError(''); setSent(0);
    const byJob = new Map();
    for (const id of ids) {
      const w = d.workers.find((x) => x.id === id);
      if (w?.jobId) byJob.set(w.jobId, [...(byJob.get(w.jobId) || []), id]);
    }
    let n = 0;
    try {
      for (const [jobId, workerIds] of byJob) n += (await api.post(`/admin/jobs/${jobId}/lead-requests`, { workerIds })).requested;
      setPicked((p) => p.filter((id) => !ids.includes(id)));
    } catch (e) { setError(e.message); }
    setSent(n);
    await load();
    setBusy(false);
  };
  const showTab = (k) => { setTab(k); setFocus(null); document.querySelector('.trade-sum, .list-tools')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };

  const soon = all.filter((w) => SOON.has(w.joinKey)).length;
  const nameOf = (x) => (!skilled && ALSO[x.key] ? t(ALSO[x.key]) : x.name);
  const tradeName = trade ? nameOf(d?.trades.find((x) => x.key === trade) || {}) : null;
  const chips = (d?.trades || []).filter((x) => skilled || x.count > 0);
  const years = (n) => (n ? t(n === 1 ? '1 year' : '{n} years', { n }) : null);
  const pay = (w) => (w.expectedPay ? `${rupees(w.expectedPay)} ${t(UNIT[w.payUnit] || 'expects a month')}` : t('Pay not said'));
  const start = (w) => [JOIN[w.joinKey], WORK[w.workType]].filter(Boolean).map((x) => t(x)).join(' · ') || t('Not said');
  const callTag = (w, withTime = true) => (
    <span className="call-tag"><span className={`dot ${(CALL[w.call.status] || [])[1] || ''}`} />{CALL[w.call.status] ? t(CALL[w.call.status][0]) : w.call.status}{withTime ? ` · ${ago(w.call.at)}` : ''}</span>
  );
  const f = rows.find((w) => w.id === focus) || rows[0];
  const j = f ? jobById(f.jobId) : null;
  const cj = f?.call ? jobById(f.call.jobId) : null;
  const mustBuy = f && f.canCall && f.source === 'network' && !f.call && left < 1;
  const skills = f ? (f.skills || '').split(/,\s*|;\s*/).filter((s) => s && !/own tools/i.test(s)) : [];
  const nYes = (d?.workers || []).filter((w) => w.call?.status === 'accepted').length;
  const nCalled = (d?.workers || []).filter((w) => w.call).length;
  const STEPS = [
    { n: 1, title: t('Find a worker'), text: skilled ? t('Pick a trade, then click a worker to see their skills, past work and pay. Their full name and number stay hidden.') : t('Pick a kind of work, then click a worker to see their past work, pay and when they can start. Their full name and number stay hidden.'), stat: t(toCall.length === 1 ? '1 worker' : '{n} workers', { n: toCall.length }), link: t('See who to call'), go: () => showTab('tocall') },
    { n: 2, title: t('Kaamyab calls them'), text: shop ? t('Tell Kaamyab the pay and timing. Kaamyab calls them, says what you offer and asks if they want it. Each worker called uses 1 contact.') : skilled ? t('Kaamyab calls them about your open job for that trade and asks its questions. A worker from the Kaamyab network uses 1 contact.') : t('Kaamyab calls them about your open job for that work and asks its questions. A worker from the Kaamyab network uses 1 contact.'), stat: t('{n} called', { n: nCalled }), link: t('See results'), go: () => showTab('called') },
    { n: 3, title: t('Pay only for a yes'), text: shop ? t('If they say yes, you get their full name, number and a short summary of the call. Each yes costs {fee}.', { fee }) : t('If they say yes, you get their full name, number and the call recording. Each yes from the Kaamyab network costs {fee}; your own past callers are free.', { fee }), stat: t('{n} said yes', { n: nYes }) + ` · ${t('{fee} per yes', { fee })}` },
  ];

  return (
    <>
      <ErrorBox error={error} />
      {lc.modal}
      {!d && !error && <Loading />}
      {d && (
        <>
          <StepCards steps={STEPS} on={nYes ? 3 : nCalled ? 2 : 1} />
          <p className="steps-rules">
            {[t('Phone checked: they called Kaamyab from their own number.'),
              t('Skills, past work and documents are what they told Kaamyab. Meet them, see their work and check their Aadhaar before they start.')].join(' · ')}
          </p>
          <ContactsLeft c={d.contacts} to={buyAt} />
          <div className="lead-bar">
            <div className="chips-row" role="group" aria-label={skilled ? t('Trade') : t('Kind of work')}>
              <button className="chip-toggle" aria-pressed={!trade} onClick={() => { setTrade(''); setFocus(null); }}>{skilled ? t('All trades') : t('All work')}<span className="c">{d.workers.length}</span></button>
              {chips.map((x) => <button key={x.key} className="chip-toggle" aria-pressed={trade === x.key} onClick={() => { setTrade(x.key); setFocus(null); }}>{nameOf(x)}<span className="c">{x.count}</span></button>)}
            </div>
          </div>
          {all.length > 0 && (
            <p className="trade-sum">
              <b>{tradeName
                ? t(all.length > 1 ? '{n} workers ({trade})' : '1 worker ({trade})', { n: all.length, trade: tradeName })
                : skilled ? t(all.length > 1 ? '{n} skilled workers' : '1 skilled worker', { n: all.length }) : t(all.length > 1 ? '{n} workers' : '1 worker', { n: all.length })}</b>{' '}
              {soon ? t('want work in Pune, {n} can start this week.', { n: soon }) : t('want work in Pune.')}{' '}
              {t('Everyone here spoke to Kaamyab in the last 6 months.')}
            </p>
          )}
          {all.length === 0 && <p className="card-sub">{skilled ? t('Nobody in this trade has checked in during the last 6 months.') : t('Nobody for this work has checked in during the last 6 months.')}</p>}
          {sent > 0 && (
            <div className="banner" role="status">
              <div>{t(sent === 1 ? 'Kaamyab is calling 1 worker. See how it went on the Called tab.' : 'Kaamyab is calling {n} workers. See how it went on the Called tab.', { n: sent })}</div>
              <button type="button" className="btn btn-white" onClick={() => { setSent(0); showTab('called'); }}>{t('See results')}</button>
            </div>
          )}

          {asking && <QuickRequest workers={d.workers.filter((w) => asking.includes(w.id))} trade={trade} trades={d.trades} last={d.lastTerms || {}} busy={busy} onSend={sendShop} onCancel={() => setAsking(null)} />}
          {all.length > 0 && (
            <div className="grid-2">
              <div>
                <div className="list-tools">
                  <div className="seg" role="tablist" aria-label={t('Workers')}>
                    <button role="tab" aria-selected={tab === 'tocall'} aria-pressed={tab === 'tocall'} onClick={() => { setTab('tocall'); setFocus(null); }}>{t('To call ({n})', { n: toCall.length })}</button>
                    <button role="tab" aria-selected={tab === 'called'} aria-pressed={tab === 'called'} onClick={() => { setTab('called'); setFocus(null); }}>{t('Called: see results ({n})', { n: called.length })}</button>
                  </div>
                </div>
                <section className="card lead-list">
                  {(rows.length > 0 || picked.length > 0) && (
                    <div className="pick-bar top">
                      <span>{picked.length ? t(picked.length === 1 ? '1 worker selected' : '{n} workers selected', { n: picked.length }) : t('No workers selected')}</span>
                      {callable.length > 0 && <button type="button" className="btn btn-ghost btn-sm" onClick={toggleAll}>{allPicked ? t('Clear selection') : t('Select all {n}', { n: callable.length })}</button>}
                      {picked.length > shownPicked && <span className="card-sub" style={{ margin: 0 }}>{t('{n} more on the other tab', { n: picked.length - shownPicked })}</span>}
                      {short
                        ? <Link className="btn btn-accent btn-sm" style={{ marginLeft: 'auto' }} to={buyAt}>{t('Buy contacts to call')}</Link>
                        : <button type="button" className="btn btn-black btn-sm" style={{ marginLeft: 'auto' }} disabled={busy || picked.length === 0} onClick={() => request(picked)}>{picked.length ? t(picked.length === 1 ? 'Call 1 selected worker' : 'Call {n} selected workers', { n: picked.length }) : t('Select workers to call')}</button>}
                      {needs(picked) > 0 && <div className="pick-warn" style={{ color: short ? undefined : 'var(--muted)' }}>{short ? t('{n} of the picked workers are from the Kaamyab network and you have {left} contacts left.', { n: needs(picked), left }) : t('Uses {n} of your {left} contacts.', { n: needs(picked), left })}</div>}
                      {warn && <div className="pick-warn" role="status">{warn}</div>}
                    </div>
                  )}
                  <table className="tbl">
                    <thead><tr><th style={{ width: 40 }}><input type="checkbox" className="chk" aria-label={t('Select all')} title={t('Select all')} checked={allPicked} ref={(el) => { if (el) el.indeterminate = shownPicked > 0 && !allPicked; }} onChange={toggleAll} disabled={callable.length === 0} /></th><th>{t('Worker')}</th><th>{t('Lives in')}</th><th className="r" title={t('Expected pay')}>{t('Pay')}</th><th className="r" title={t('The last time they spoke to Kaamyab and said they want work')}>{tab === 'called' ? t('Kaamyab call') : t('Last checked in')}</th></tr></thead>
                    <tbody>
                      {rows.map((w) => (
                        <tr key={w.id} className={`click ${f?.id === w.id ? 'sel' : ''} ${picked.includes(w.id) ? 'picked' : ''} ${w.call ? 'called' : ''}`} onClick={() => { setFocus(w.id); toggle(w); }}>
                          <td><input type="checkbox" aria-label={t('Select {name}', { name: w.name })} checked={picked.includes(w.id)} aria-disabled={!w.canCall} className={`chk ${w.canCall ? '' : 'off'}`} title={w.canCall ? undefined : (w.jobId || w.call ? t('Already called for this job') : t('No open job for this work'))} onChange={() => { setFocus(w.id); toggle(w); }} onClick={(e) => e.stopPropagation()} /></td>
                          <td><div>{w.name}<Checked c={w.checked} /></div><div className="sub">{[w.trade, years(w.experience)].filter(Boolean).join(' · ')}</div>{w.call && callTag(w, false)}</td>
                          <td><div>{w.area}</div><div className="sub">{w.languages.map((l) => t(LANG[l])).join(', ')}</div></td>
                          <td className="r"><div className="mono">{w.expectedPay ? rupees(w.expectedPay) : '–'}</div><div className="sub">{start(w)}</div></td>
                          <td className="r">{ago(tab === 'called' ? w.call.at : w.lastActive)}</td>
                        </tr>
                      ))}
                      {rows.length === 0 && (
                        <tr><td colSpan={5} style={{ color: 'var(--muted)' }}>{tab === 'called' ? t('Kaamyab has not called anyone here yet.') : t('Everyone here has been called. See how it went on the Called tab.')}</td></tr>
                      )}
                    </tbody>
                  </table>
                  <p className="tbl-foot">{shop ? t('When they say yes you get their full name, phone number and a summary of the call.') : t('When they say yes to your job you get their full name, phone number and the call recording.')}</p>
                </section>
              </div>

              {f ? (
                <section className="card card-pad lead-side" aria-live="polite">
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}><h2 style={{ fontSize: 24 }}>{f.name}</h2>{!shop && <span className={`src-tag ${f.source === 'network' ? 'net' : ''}`}>{f.source === 'network' ? t('Called another agency') : t('Called you before')}</span>}</div>
                  <div className="card-sub">{[f.trade, years(f.experience), LEVEL[f.level] ? t(LEVEL[f.level]) : null].filter(Boolean).join(' · ')}</div>
                  {f.phoneChecked && <span className="check-badge" style={{ marginTop: 10 }}><PhoneCall size={12} /> {t('Phone checked')}</span>}
                  {(skills.length > 0 || f.tools) && (
                    <div className="tc-skills">
                      {skills.map((s) => <span key={s} className="skill">{s.charAt(0).toUpperCase() + s.slice(1)}</span>)}
                      {f.tools && <span className="skill tools">{t('Own tools')}</span>}
                    </div>
                  )}
                  <div className="kv">
                    <div><span className="k">{t('Last worked')}</span><span className="v">{f.lastPlace || t('Not said')}</span></div>
                    <div><span className="k">{t('Lives in')}</span><span className="v">{f.area}{f.travelKm ? `, ${t('travels up to {km} km', { km: f.travelKm })}` : ''}</span></div>
                    <div><span className="k">{t('Can start')}</span><span className="v">{start(f)}</span></div>
                    <div><span className="k">{t('Expected pay')}</span><span className="v">{pay(f)}</span></div>
                    <div><span className="k">{t('Also')}</span><span className="v">{[f.age ? t('{n} years old', { n: f.age }) : null, f.aadhaar ? t('Has Aadhaar') : null, f.languages.map((l) => t(LANG[l])).join(', ')].filter(Boolean).join(' · ')}</span></div>
                    <div><span className="k">{t('Last checked in')}</span><span className="v">{ago(f.lastActive)}</span></div>
                    {!f.call && j && <div><span className="k">{t('Called about')}</span><span className="v">{t('Job ID: {num}', { num: j.number })} · {j.role}</span></div>}
                    {f.call && <div><span className="k">{t('Kaamyab call')}</span><span className="v">{callTag(f)}{cj ? ` · ${t('Job ID: {num}', { num: cj.number })}` : ''}</span></div>}
                    <div><span className="k">{t('Phone number')}</span>{f.contact ? <a className="v mono link-accent" href={`tel:${f.contact.phone}`}>{f.contact.phone}</a> : f.call?.status === 'accepted' ? <span className="v">{t('On the scorecard')}</span> : <span className="v hint-line" style={{ justifyContent: 'flex-end' }}><Lock size={14} /> {t('After they say yes')}</span>}</div>
                    <div><span className="k">{t('Cost')}</span><span className="v">{f.source === 'network' ? t('1 contact to call, {fee} if they say yes', { fee }) : t('1 candidate from your pack, only if shortlisted')}</span></div>
                  </div>
                  {f.call && !f.canCall && (
                    <p className="side-note">{f.call.status === 'calling' ? <CallProgress dial={f.call.dial} tries={f.call.tries} phoneLine={d.phoneLine} />
                      : f.call.status === 'accepted' ? (shop ? t('They said yes. Call them to fix a time to meet.') : t('They said yes to job {num}. Their number and the full call are on the scorecard.', { num: cj?.number || '' }))
                        : f.call.status === 'declined' ? (shop ? t('They said no. They stay open to other work.') : t('They said no to job {num}. They stay open to other jobs.', { num: cj?.number || '' }))
                          : t('Kaamyab cannot call them again for this job.')}</p>
                  )}
                  {mustBuy && <p className="side-note">{t('They first called another agency. Buy contacts to have Kaamyab call them.')}</p>}
                  {f.contact?.summary && <p className="side-note"><b>{t('From the call')}</b><br />{f.contact.summary}</p>}
                  {!shop && !f.call && !f.jobId && <p className="side-note">{t('You have no open job for this work yet. Kaamyab can call them once you post one.')}</p>}
                  <div className="side-actions">
                    {mustBuy && <Link className="btn btn-accent" to={buyAt}>{t('Buy contacts to call')}</Link>}
                    {f.canCall && !mustBuy && <button className="btn btn-black" disabled={busy} onClick={() => request([f.id])}>{f.call ? t('Call {name} again', { name: f.name.split(' ')[0] }) : shop ? t('Call {name}', { name: f.name.split(' ')[0] }) : t('Call about job {num}', { num: j?.number || '' })}</button>}
                    {shop && f.contact && <a className="btn btn-black" href={`tel:${f.contact.phone}`}>{t('Phone {name}', { name: f.name.split(' ')[0] })}</a>}
                    <LeadCallButtons w={f} phoneLine={d.phoneLine} lc={lc} />
                    {!shop && f.call?.status === 'accepted' && f.call.candidateId && <Link className="btn btn-black" to={`/admin/jobs/${f.call.jobId}/candidates/${f.call.candidateId}`}>{t('Open scorecard')}</Link>}
                    {!shop && f.call && <Link className="btn btn-white" to={`/admin/jobs/${f.call.jobId}/lead-requests`}>{t('See all calls for this job')}</Link>}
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

const NEEDED = [['today', 'Today'], ['thisweek', 'This week'], ['nextweek', 'Next week']];
let roleDefaults = null;

/**
 * A shop's call request: for each kind of work picked, the pay and timing Kaamyab should offer, and
 * when they need someone. Kaamyab reads exactly these to the worker; they are filled in from the
 * shop's last request for that work, or from what the workers expect.
 */
function QuickRequest({ workers, trade, trades, last, busy, onSend, onCancel }) {
  const t = useT();
  const [defs, setDefs] = useState(roleDefaults);
  useEffect(() => { if (!roleDefaults) api.get('/roles').then((r) => { roleDefaults = Object.fromEntries(r.map((x) => [x.key, x.defaults || {}])); setDefs(roleDefaults); }).catch(() => setDefs({})); }, []);
  const roleOf = (w) => (trade && w.tradeKeys.includes(trade) ? trade : w.tradeKeys[0]);
  const groups = [...new Set(workers.map(roleOf))].map((key) => ({ key, workers: workers.filter((w) => roleOf(w) === key) }));
  const nameOf = (key) => trades.find((x) => x.key === key)?.name || key;
  const [terms, setTerms] = useState({});
  const [needed, setNeeded] = useState(Object.values(last)[0]?.needed || 'thisweek');
  // Fill in each kind of work once: last request, else the middle of what they expect, else the role's usual.
  useEffect(() => {
    if (!defs) return;
    setTerms((cur) => {
      const next = { ...cur };
      for (const g of groups) {
        if (next[g.key]) continue;
        const pays = g.workers.map((w) => w.expectedPay).filter(Boolean).sort((a, b) => a - b);
        const unit = g.workers.find((w) => w.expectedPay)?.payUnit;
        const d = defs[g.key] || {};
        next[g.key] = last[g.key] || { pay: pays[Math.floor(pays.length / 2)] || d.pay || '', pay_unit: unit === 'day' ? 'day' : 'month', shift_start: d.shift_start || '09:00', shift_end: d.shift_end || '18:00' };
      }
      return next;
    });
  }, [defs, workers.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (key, patch) => setTerms((cur) => ({ ...cur, [key]: { ...cur[key], ...patch } }));
  const ready = groups.every((g) => Number(terms[g.key]?.pay) > 0);
  const send = (e) => {
    e.preventDefault();
    onSend({ needed, groups: groups.map((g) => ({ role_key: g.key, ...terms[g.key], pay: Number(terms[g.key].pay), workerIds: g.workers.map((w) => w.id) })) });
  };
  return (
    <form id="quick-request" className="card card-pad quick-req" onSubmit={send} aria-label={t('What Kaamyab should offer')}>
      <h2>{t('What Kaamyab should offer')}</h2>
      <p className="card-sub" style={{ marginTop: 4 }}>{t('Kaamyab reads this to each worker and asks if they want it. Nothing is posted as a job.')}</p>
      {groups.map((g) => (
        <div key={g.key} className="qr-row">
          <div className="qr-who"><b>{nameOf(g.key)}</b><div className="sub">{g.workers.map((w) => w.name).join(', ')}</div></div>
          <div className="fld">
            <label htmlFor={`pay-${g.key}`}>{t('Pay (₹, in hand)')}</label>
            <input id={`pay-${g.key}`} inputMode="numeric" value={terms[g.key]?.pay ?? ''} onChange={(e) => set(g.key, { pay: e.target.value.replace(/\D/g, '') })} required />
          </div>
          <div className="seg qr-unit" role="group" aria-label={t('Paid')}>
            <button type="button" aria-pressed={terms[g.key]?.pay_unit !== 'day'} onClick={() => set(g.key, { pay_unit: 'month' })}>{t('Per month')}</button>
            <button type="button" aria-pressed={terms[g.key]?.pay_unit === 'day'} onClick={() => set(g.key, { pay_unit: 'day' })}>{t('Per day')}</button>
          </div>
          <div className="fld">
            <label htmlFor={`from-${g.key}`}>{t('Timing')}</label>
            <div className="qr-time">
              <input id={`from-${g.key}`} type="time" value={terms[g.key]?.shift_start || ''} onChange={(e) => set(g.key, { shift_start: e.target.value })} required />
              <span>{t('to')}</span>
              <input type="time" aria-label={t('Until')} value={terms[g.key]?.shift_end || ''} onChange={(e) => set(g.key, { shift_end: e.target.value })} required />
            </div>
          </div>
        </div>
      ))}
      <div className="qr-foot">
        <div className="fld inline">
          <span className="k">{t('Needed from')}</span>
          <div className="seg" role="group" aria-label={t('Needed from')}>
            {NEEDED.map(([k, l]) => <button type="button" key={k} aria-pressed={needed === k} onClick={() => setNeeded(k)}>{t(l)}</button>)}
          </div>
        </div>
        <button type="button" className="btn btn-white" onClick={onCancel}>{t('Cancel')}</button>
        <button className="btn btn-black" disabled={busy || !ready}>{t(workers.length === 1 ? 'Call 1 worker' : 'Call {n} workers', { n: workers.length })}</button>
      </div>
    </form>
  );
}
