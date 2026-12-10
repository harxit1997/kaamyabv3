import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Copy, Lock, MessageCircle, Phone, Power, RotateCcw, Search, Share2, Users, X } from 'lucide-react';
import { api } from '../../api.js';
import { Avatar, seedOf } from '../../components.jsx';
import ConfirmDialog from './ConfirmDialog.jsx';
import Shell, { ErrorBox, Loading, ago, useAgency } from './Shell.jsx';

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
const PILL = { fit: ['fit', 'Shortlisted'], rematched: ['fit', 'Shortlisted (other job)'], review: ['review', 'Needs review'], callback: ['callback', 'Call back'], calling: ['calling', 'Calling'], on_call: ['on_call', 'On the call'], not_fit: ['not_fit', 'Not fit'] };
export const fmtPhone = (p = '') => (/^\d{10}$/.test(p) ? `+91 ${p.slice(0, 5)} ${p.slice(5)}` : p || '');
const dates = (j) => {
  const f = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  return j.endDate && j.endDate !== j.startDate ? `${f(j.startDate)} to ${f(j.endDate)}` : f(j.startDate);
};

export default function Candidates() {
  return <Shell><Inner /></Shell>;
}

function Inner() {
  const { id } = useParams();
  const navigate = useNavigate();
  const agency = useAgency();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState(null);
  const [q, setQ] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = (first = false) => api.get(`/admin/jobs/${id}/candidates`).then((x) => {
    setD(x);
    // Open on what is new since the last visit, else on the shortlist.
    if (first) {
      setTab((t) => t || (x.counts.new ? 'new' : 'shortlisted'));
      api.post(`/admin/jobs/${id}/seen`, {}).catch(() => {});
    }
  }).catch((e) => setError(e.message));
  useEffect(() => {
    setD(null); setTab(null); load(true);
    // Calls finishing on the hiring line show up without a refresh.
    const t = setInterval(() => load(false), 6000);
    return () => clearInterval(t);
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

  return (
    <>
      <Link to="/admin/jobs" className="back-pill" style={{ marginBottom: 14 }}><ChevronLeft size={18} /> Jobs</Link>
      <ErrorBox error={error} />
      {!d && !error && <Loading />}
      {job && (
        <>
          <div className="page-head">
            <div>
              <div className="kicker"><span className="num-tag" style={{ marginRight: 8 }}>{job.number}</span>{job.status === 'open' ? 'Open job' : 'Closed job'}{job.term === 'short' ? ` · ${dates(job)}` : ''}</div>
              <h1 className="title">{job.label}</h1>
              <p className="subtitle">{[job.shift, job.pay, job.client].filter(Boolean).join(' · ')}</p>
            </div>
            <div className="head-actions">
              <Link className="btn btn-black" to={`/admin/leads?job=${id}`}><Users size={16} /> Find more on Kaamyab</Link>
              <button className="btn btn-outline" onClick={copyLink}><Copy size={15} /> {copied ? 'Copied' : 'Apply link'}</button>
              <Link className="btn btn-outline" to={`/admin/jobs/${id}/share`}><Share2 size={15} /> Share</Link>
              <button className="btn btn-outline" onClick={() => toggleJob()} disabled={busy}>
                {job.status === 'open' ? <><Power size={15} /> Close job</> : <><RotateCcw size={15} /> Reopen job</>}
              </button>
            </div>
          </div>

          <section className="stats" aria-label="This job's numbers">
            <div className="stat"><div className="stat-label">Calls answered</div><div className="stat-value">{job.called}</div><div className="stat-note">{d.counts.new ? `${d.counts.new} new since your last visit` : 'Nothing new since your last visit'}</div></div>
            <div className="stat"><div className="stat-label">Shortlisted</div><div className="stat-value">{d.counts.shortlisted}</div><div className="stat-note">Met every must-have</div></div>
            <div className="stat solid"><div className="stat-label">Interviews booked</div><div className="stat-value">{job.booked}</div><div className="stat-note">{job.term === 'short' ? `${job.confirmed} of ${job.openings} said yes` : `${job.filled} of ${job.openings} filled`}</div></div>
            <div className="stat warn"><div className="stat-label">Needs your review</div><div className="stat-value">{d.counts.review}</div><div className="stat-note">{d.counts.callback ? `${d.counts.callback} to call back` : ' '}</div></div>
          </section>

          <div className="filter-bar">
            <div className="segmented" role="group" aria-label="Filter candidates" style={{ marginBottom: 0 }}>
              {TABS.map(([k, l]) => <button key={k} aria-pressed={cur === k} onClick={() => setTab(k)}>{l}<b>{d.counts[k] ?? 0}</b></button>)}
            </div>
            <label className="search-box">
              <Search size={17} aria-hidden="true" />
              <span className="sr-only">Search candidates</span>
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or mobile" />
              {q && <button type="button" onClick={() => setQ('')} aria-label="Clear search"><X size={15} /></button>}
            </label>
          </div>
          <p className="tab-help">{TAB_HELP[cur]}</p>

          <div className="table" role="list">
            <div className="crow chead" aria-hidden="true">
              <span>Candidate</span><span>Contact</span><span className="col-lang">Language</span><span>Status</span><span className="col-sum">Summary</span><span className="col-score">Fit</span>
            </div>
            {rows.length === 0 && <div className="empty">{q ? 'No candidates match.' : cur === 'new' ? 'Nobody new since your last visit.' : 'Nobody here yet. Share the job to get more calls.'}</div>}
            {rows.map((r) => {
              const [cls, label] = r.placement || cur === 'joined' ? ['fit', 'Joined'] : PILL[r.status] || ['rematched', r.status];
              const sub = r.placement || cur === 'joined' ? `Joined ${new Date(r.joinedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`
                : r.status === 'callback' && r.retryAt ? `${r.note || 'Call dropped'} · retry at ${r.retryAt}`
                  : r.slotLabel && ['fit', 'rematched'].includes(r.status) ? `Interview ${r.slotLabel}`
                    : [r.area, r.referrer ? `Referred by ${r.referrer}` : r.channel, ago(r.at)].filter(Boolean).join(' · ');
              const clickable = !r.placement;
              return (
                <div key={r.id} role="listitem" tabIndex={clickable ? 0 : -1} className={`crow ${clickable ? 'clickable' : ''}`}
                  onClick={() => clickable && open(r)} onKeyDown={(e) => clickable && e.key === 'Enter' && open(r)}
                  aria-label={`${r.name}, ${label}${clickable ? '. Open scorecard' : ''}`}>
                  <div className="row-person">
                    <Avatar initials={r.initials} seed={seedOf(r.name)} />
                    <div style={{ minWidth: 0 }}>
                      <div className="row-name">{r.name}{r.isNew && cur !== 'new' && <span className="new-dot" title="New since your last visit" />}</div>
                      <div className="row-note">{sub}</div>
                    </div>
                  </div>
                  <div className="contact-cell" onClick={(e) => e.stopPropagation()}>
                    {r.phone ? (
                      <>
                        <span className="phone-text">{fmtPhone(r.phone)}</span>
                        <span className="contact-btns">
                          <a href={`tel:+91${r.phone}`} aria-label={`Call ${r.name}`} title="Call"><Phone size={14} /></a>
                          <a href={`https://wa.me/91${r.phone}`} target="_blank" rel="noreferrer" aria-label={`WhatsApp ${r.name}`} title="WhatsApp"><MessageCircle size={14} /></a>
                        </span>
                      </>
                    ) : <span className="row-note" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Lock size={13} /> {r.placement ? 'In your workers' : 'After they say yes'}</span>}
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
          <p className="footnote">Fit = must-haves met on the call, an estimate. Click a row for the full scorecard, answers and the call. Joined workers no longer show to any agency.</p>
        </>
      )}
      {job && (
        <ConfirmDialog
          open={asking}
          title={`Are you sure you want to ${job.status === 'open' ? 'close' : 'reopen'} job ${job.number}, ${job.label}?`}
          body={job.status === 'open' ? "It moves to Closed, and callers to your hiring line are no longer offered it. You can reopen it at any time." : "It moves back to your open jobs, and callers to your hiring line can be offered it again."}
          confirmLabel={job.status === 'open' ? 'Close job' : 'Reopen job'}
          onConfirm={() => toggleJob(true)}
          onCancel={() => setAsking(false)}
        />
      )}
    </>
  );
}
