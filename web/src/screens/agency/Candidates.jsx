import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Copy, Lock, MessageCircle, Phone, Power, RotateCcw, Search, Share2, Users, X } from 'lucide-react';
import { api } from '../../api.js';
import { Avatar, seedOf } from '../../components.jsx';
import ConfirmDialog from './ConfirmDialog.jsx';
import ConfirmCall, { RESULT } from './ConfirmCall.jsx';
import Shell, { ErrorBox, Loading, ago, useAgency } from './Shell.jsx';
import { adminLocale, useT } from './lang.jsx';

// The job's Applications page, in the layout of the original job dashboard:
// job header, four numbers, status tabs with search, then one row per caller.
const TABS = [['new', 'New'], ['shortlisted', 'Shortlisted'], ['review', 'Needs review'], ['callback', 'Call back'], ['not_fit', 'Not fit'], ['joined', 'Joined']];
const TAB_HELP = {
  new: 'Everyone who called since you last opened this job.',
  shortlisted: 'Met every must-have and picked an interview time. Confirm the interview.',
  review: 'Kaamyab was not sure about an answer. Read the call and decide.',
  callback: 'Asked to talk to a person, or the call dropped. Call them back.',
  not_fit: 'Missed a must-have. Kaamyab offered them your other jobs.',
  joined: 'Started work. They no longer show to any agency.',
};
// The last confirm call on a row: [pill class, text].
const AVAIL = { calling: 'calling', confirmed: 'fit', not_available: 'not_fit', not_applied: 'not_fit', human: 'review', unclear: 'review', no_answer: 'callback' };
const JOIN = { today: 'Today', tomorrow: 'Tomorrow', dayafter: 'Day after tomorrow', immediately: 'Immediately', nextweek: 'Next week', monday: 'Monday', tuesday: 'Tuesday', wednesday: 'Wednesday', thursday: 'Thursday', friday: 'Friday', saturday: 'Saturday', sunday: 'Sunday' };
const PILL = { fit: ['fit', 'Shortlisted'], rematched: ['fit', 'Shortlisted (other job)'], review: ['review', 'Needs review'], callback: ['callback', 'Call back'], calling: ['calling', 'Calling'], on_call: ['on_call', 'On the call'], not_fit: ['not_fit', 'Not fit'] };
export const fmtPhone = (p = '') => (/^\d{10}$/.test(p) ? `+91 ${p.slice(0, 5)} ${p.slice(5)}` : p || '');
const dates = (j, t) => {
  const f = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString(adminLocale(), { day: 'numeric', month: 'short' });
  return j.endDate && j.endDate !== j.startDate ? t('{from} to {to}', { from: f(j.startDate), to: f(j.endDate) }) : f(j.startDate);
};

export default function Candidates() {
  return <Shell><Inner /></Shell>;
}

function Inner() {
  const t = useT();
  const { id } = useParams();
  const navigate = useNavigate();
  const agency = useAgency();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState(null);
  const [q, setQ] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  // Confirm calls: ticked rows, the calls waiting to run in the browser, and the one open now.
  const [picked, setPicked] = useState([]);
  const [calls, setCalls] = useState({ list: [], phoneReady: false });
  const [running, setRunning] = useState(null);
  const [notice, setNotice] = useState('');
  const loadCalls = () => api.get(`/admin/jobs/${id}/confirm-calls`).then(setCalls).catch(() => {});

  const load = (first = false) => api.get(`/admin/jobs/${id}/candidates`).then((x) => {
    setD(x);
    // Open on what is new since the last visit, else on the shortlist.
    if (first) {
      setTab((cur0) => cur0 || (x.counts.new ? 'new' : 'shortlisted'));
      api.post(`/admin/jobs/${id}/seen`, {}).catch(() => {});
    }
  }).catch((e) => setError(e.message));
  useEffect(() => {
    setD(null); setTab(null); setPicked([]); load(true); loadCalls();
    // Calls finishing on the hiring line show up without a refresh.
    const timer = setInterval(() => { load(false); loadCalls(); }, 6000);
    return () => clearInterval(timer);
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const cur = tab || 'shortlisted';
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const digits = needle.replace(/\D/g, '');
    return (d?.tabs[cur] || []).filter((r) => !needle || r.name.toLowerCase().includes(needle) || (digits.length >= 3 && (r.phone || '').includes(digits)));
  }, [d, cur, q]);

  const job = d?.job;
  const copyLink = () => {
    navigator.clipboard?.writeText(`${location.origin}/j/${agency?.slug}/${job.number}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const [asking, setAsking] = useState(false);
  const toggleJob = async (sure = false) => {
    if (sure !== true) return setAsking(true);
    setAsking(false);
    setBusy(true);
    try { await api.post(`/admin/jobs/${id}/status`, { open: job.status !== 'open' }); await load(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const open = (r) => navigate(`/admin/jobs/${id}/candidates/${r.id}`);
  const canPick = (r) => !!r.phone && !r.placement && cur !== 'joined' && !['calling', 'on_call'].includes(r.status);
  const pickable = rows.filter(canPick);
  const allPicked = pickable.length > 0 && pickable.every((r) => picked.includes(r.id));
  const toggle = (rid) => setPicked((p) => (p.includes(rid) ? p.filter((x) => x !== rid) : [...p, rid]));
  const toggleAll = () => setPicked(allPicked ? [] : pickable.map((r) => r.id));
  const waiting = calls.list.filter((c) => c.mode === 'browser' && c.status === 'queued');
  const callToConfirm = async () => {
    setBusy(true); setError(''); setNotice('');
    try {
      const r = await api.post(`/admin/jobs/${id}/confirm-calls`, { candidateIds: picked });
      const browser = r.created - r.phone;
      setNotice([
        r.phone ? t(r.phone === 1 ? 'Kaamyab is calling 1 worker on the phone.' : 'Kaamyab is calling {n} workers on the phone.', { n: r.phone }) : '',
        browser ? t(browser === 1 ? '1 call is ready to run here.' : '{n} calls are ready to run here.', { n: browser }) : '',
        r.skipped.length ? t(r.skipped.length === 1 ? '1 skipped: already being called or already working.' : '{n} skipped: already being called or already working.', { n: r.skipped.length }) : '',
      ].filter(Boolean).join(' '));
      setPicked([]);
      await Promise.all([load(), loadCalls()]);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const retry = async (callId) => {
    setBusy(true);
    try { await api.post(`/admin/confirm-calls/${callId}/retry`, {}); await Promise.all([load(), loadCalls()]); } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const availText = (a) => (a.status === 'confirmed' && a.join ? t('Confirmed: can start {when}', { when: t(JOIN[a.join] || 'soon') }) : t(RESULT[a.status] || a.status));

  return (
    <>
      <Link to="/admin/jobs" className="back-pill" style={{ marginBottom: 14 }}><ChevronLeft size={18} /> {t('Jobs')}</Link>
      <ErrorBox error={error} />
      {!d && !error && <Loading />}
      {job && (
        <>
          <div className="page-head">
            <div>
              <div className="kicker"><span className="num-tag" style={{ marginRight: 8 }}>{job.number}</span>{job.status === 'open' ? t('Open job') : t('Closed job')}{job.term === 'short' ? ` · ${dates(job, t)}` : ''}</div>
              <h1 className="title">{job.label}</h1>
              <p className="subtitle">{[job.shift, job.pay, job.client].filter(Boolean).join(' · ')}</p>
            </div>
            <div className="head-actions">
              <Link className="btn btn-black" to={`/admin/leads?job=${id}`}><Users size={16} /> {t('Find more on Kaamyab')}</Link>
              {d.leadCalls > 0 && <Link className="btn btn-outline" to={`/admin/jobs/${id}/lead-requests`}><Phone size={15} /> {t('Kaamyab lead calls ({n})', { n: d.leadCalls })}</Link>}
              <button className="btn btn-outline" onClick={copyLink}><Copy size={15} /> {copied ? t('Copied') : t('Apply link')}</button>
              <Link className="btn btn-outline" to={`/admin/jobs/${id}/share`}><Share2 size={15} /> {t('Share')}</Link>
              <button className="btn btn-outline" onClick={() => toggleJob()} disabled={busy}>
                {job.status === 'open' ? <><Power size={15} /> {t('Close job')}</> : <><RotateCcw size={15} /> {t('Reopen job')}</>}
              </button>
            </div>
          </div>

          <section className="stats" aria-label={t("This job's numbers")}>
            <div className="stat"><div className="stat-label">{t('Calls answered')}</div><div className="stat-value">{job.called}</div><div className="stat-note">{d.counts.new ? t('{n} new since your last visit', { n: d.counts.new }) : t('Nothing new since your last visit')}</div></div>
            <div className="stat"><div className="stat-label">{t('Shortlisted')}</div><div className="stat-value">{d.counts.shortlisted}</div><div className="stat-note">{t('Met every must-have')}</div></div>
            <div className="stat solid"><div className="stat-label">{t('Interviews booked')}</div><div className="stat-value">{job.booked}</div><div className="stat-note">{job.term === 'short' ? t('{n} of {total} said yes', { n: job.confirmed, total: job.openings }) : t('{n} of {total} filled', { n: job.filled, total: job.openings })}</div></div>
            <div className="stat warn"><div className="stat-label">{t('Needs your review')}</div><div className="stat-value">{d.counts.review}</div><div className="stat-note">{d.counts.callback ? t('{n} to call back', { n: d.counts.callback }) : ' '}</div></div>
          </section>

          <div className="filter-bar">
            <div className="segmented" role="group" aria-label={t('Filter candidates')} style={{ marginBottom: 0 }}>
              {TABS.map(([k, l]) => <button key={k} aria-pressed={cur === k} onClick={() => setTab(k)}>{t(l)}<b>{d.counts[k] ?? 0}</b></button>)}
            </div>
            <label className="search-box">
              <Search size={17} aria-hidden="true" />
              <span className="sr-only">{t('Search candidates')}</span>
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Search name or mobile')} />
              {q && <button type="button" onClick={() => setQ('')} aria-label={t('Clear search')}><X size={15} /></button>}
            </label>
          </div>
          <p className="tab-help">{t(TAB_HELP[cur])}</p>

          <div className="cf-bar" role="region" aria-label={t('Call to confirm')}>
            <label className="cf-all">
              <input type="checkbox" className="chk" checked={allPicked} disabled={!pickable.length}
                ref={(el) => { if (el) el.indeterminate = picked.length > 0 && !allPicked; }} onChange={toggleAll} />
              {picked.length ? t(picked.length === 1 ? '1 worker selected' : '{n} workers selected', { n: picked.length }) : t('Tick workers to call them')}
            </label>
            <span className="cf-bar-note">{calls.phoneReady ? t('Kaamyab calls each one from your hiring number and asks if they applied and are still free.') : t('No phone line yet: you run each call here, answering as the worker.')}</span>
            <button className="btn btn-black btn-sm" disabled={busy || !picked.length} onClick={callToConfirm}>
              <Phone size={14} /> {picked.length ? t(picked.length === 1 ? 'Call 1 to confirm' : 'Call {n} to confirm', { n: picked.length }) : t('Call to confirm')}
            </button>
          </div>
          {notice && <p className="cf-notice" role="status">{notice}</p>}
          {waiting.some((c) => c.note?.startsWith('Phone call not placed')) && (
            <p className="cf-notice" role="status">{waiting.some((c) => /401|Unauthori/i.test(c.note || '')) ? t('The phone call could not be placed (Sarvam refused the API key), so these calls run here.') : t('The phone call could not be placed, so these calls run here.')}</p>
          )}
          {waiting.length > 0 && (
            <div className="cf-waiting">
              <span>{t(waiting.length === 1 ? '1 call to run here:' : '{n} calls to run here:', { n: waiting.length })}</span>
              {waiting.map((c) => <button key={c.id} className="btn btn-outline btn-sm" onClick={() => setRunning(c)}>{t('Run call with {name}', { name: c.name.split(' ')[0] })}</button>)}
            </div>
          )}

          <div className="table" role="list">
            <div className="crow chead" aria-hidden="true">
              <span>{t('Candidate')}</span><span>{t('Contact')}</span><span className="col-lang">{t('Language')}</span><span>{t('Status')}</span><span className="col-sum">{t('Summary')}</span><span className="col-score">{t('Fit')}</span>
            </div>
            {rows.length === 0 && <div className="empty">{q ? t('No candidates match.') : cur === 'new' ? t('Nobody new since your last visit.') : t('Nobody here yet. Share the job to get more calls.')}</div>}
            {rows.map((r) => {
              const [cls, labelEn] = r.placement || cur === 'joined' ? ['fit', 'Joined'] : PILL[r.status] || ['rematched', r.status];
              const label = PILL[r.status] || labelEn === 'Joined' ? t(labelEn) : labelEn;
              const sub = r.placement || cur === 'joined' ? t('Joined {date}', { date: new Date(r.joinedAt).toLocaleDateString(adminLocale(), { day: 'numeric', month: 'short' }) })
                : r.status === 'callback' && r.retryAt ? `${r.note || t('Call dropped')} · ${t('retry at {time}', { time: r.retryAt })}`
                  : r.slotLabel && ['fit', 'rematched'].includes(r.status) ? t('Interview {when}', { when: r.slotLabel })
                    : [r.area, r.referrer ? t('Referred by {name}', { name: r.referrer }) : r.channel, ago(r.at)].filter(Boolean).join(' · ');
              const clickable = !r.placement;
              return (
                <div key={r.id} role="listitem" tabIndex={clickable ? 0 : -1} className={`crow ${clickable ? 'clickable' : ''}`}
                  onClick={() => clickable && open(r)} onKeyDown={(e) => clickable && e.key === 'Enter' && open(r)}
                  aria-label={clickable ? t('{name}, {status}. Open scorecard', { name: r.name, status: label }) : `${r.name}, ${label}`}>
                  <div className="row-person">
                    {canPick(r) && <input type="checkbox" className="chk" aria-label={t('Select {name}', { name: r.name })} checked={picked.includes(r.id)} onChange={() => toggle(r.id)} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} />}
                    <Avatar initials={r.initials} seed={seedOf(r.name)} />
                    <div style={{ minWidth: 0 }}>
                      <div className="row-name">{r.name}{r.isNew && cur !== 'new' && <span className="new-dot" title={t('New since your last visit')} />}</div>
                      <div className="row-note">{sub}</div>
                      {r.availability && (
                        <div className="avail-line">
                          <span className={`pill sm ${AVAIL[r.availability.status] || 'calling'}`}>{availText(r.availability)}</span>
                          {r.availability.status === 'not_available' && r.availability.keepCalling === false && <span className="row-note">{t('Asked not to be called again')}</span>}
                          {['no_answer', 'unclear'].includes(r.availability.status) && r.availability.callId && (
                            <button type="button" className="link-btn" disabled={busy} onClick={(e) => { e.stopPropagation(); retry(r.availability.callId); }}>{t('Call again')}</button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="contact-cell" onClick={(e) => e.stopPropagation()}>
                    {r.phone ? (
                      <>
                        <span className="phone-text">{fmtPhone(r.phone)}</span>
                        <span className="contact-btns">
                          <a href={`tel:+91${r.phone}`} aria-label={t('Call {name}', { name: r.name })} title={t('Call')}><Phone size={14} /></a>
                          <a href={`https://wa.me/91${r.phone}`} target="_blank" rel="noreferrer" aria-label={t('WhatsApp {name}', { name: r.name })} title="WhatsApp"><MessageCircle size={14} /></a>
                        </span>
                      </>
                    ) : <span className="row-note" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Lock size={13} /> {r.placement ? t('In your workers') : t('After they say yes')}</span>}
                  </div>
                  <div className="row-cell col-lang">{r.language}</div>
                  <div><span className={`pill ${cls}`}>{label}</span></div>
                  <div className="row-summary col-sum">{r.summary}</div>
                  <div className={`row-score col-score ${r.fit === null || r.fit === undefined ? 'none' : ''}`}>
                    {r.fit !== null && r.fit !== undefined ? <>{r.total ? `${r.met}/${r.total}` : `${r.fit}%`}{clickable && <ChevronRight size={16} />}</> : '–'}
                  </div>
                </div>
              );
            })}
          </div>
          <p className="footnote">{t('Fit = must-haves met on the call, an estimate. Click a row for the full scorecard, answers and the call. Joined workers no longer show to any agency.')}</p>
        </>
      )}
      {running && <ConfirmCall call={running} onClose={() => { setRunning(null); load(); loadCalls(); }} />}
      {job && (
        <ConfirmDialog
          open={asking}
          title={t(job.status === 'open' ? 'Are you sure you want to close job {num}, {label}?' : 'Are you sure you want to reopen job {num}, {label}?', { num: job.number, label: job.label })}
          body={job.status === 'open' ? t('It moves to Closed, and callers to your hiring line are no longer offered it. You can reopen it at any time.') : t('It moves back to your open jobs, and callers to your hiring line can be offered it again.')}
          confirmLabel={job.status === 'open' ? t('Close job') : t('Reopen job')}
          onConfirm={() => toggleJob(true)}
          onCancel={() => setAsking(false)}
        />
      )}
    </>
  );
}
