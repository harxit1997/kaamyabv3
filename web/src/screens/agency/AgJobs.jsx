import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CalendarDays, ClipboardList, Power, RotateCcw, Search, X } from 'lucide-react';
import { api } from '../../api.js';
import ConfirmDialog from './ConfirmDialog.jsx';
import Shell, { ErrorBox, Loading, ago, useAgency } from './Shell.jsx';

/** Hook: this agency's jobs, newest number first. */
export function useAgencyJobs() {
  const agency = useAgency();
  const [jobs, setJobs] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!agency) return;
    api.get('/admin/jobs')
      .then((all) => setJobs(all.filter((j) => j.agencyId === agency.id).sort((a, b) => Number(b.number) - Number(a.number))))
      .catch((e) => setError(e.message));
  }, [agency]);
  return { jobs, error, setJobs };
}

const LANG = { hi: 'Hindi', mr: 'Marathi', en: 'English' };
const day = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const dates = (j) => (j.endDate && j.endDate !== j.startDate ? `${day(j.startDate)} to ${day(j.endDate)}` : day(j.startDate));
const startsIn = (n) => (n === null ? '' : n < 0 ? 'Started' : n === 0 ? 'Starts today' : n === 1 ? 'Starts tomorrow' : `Starts in ${n} days`);

const SORTS = {
  newest: { label: 'Newest first', fn: (a, b) => Number(b.number) - Number(a.number) },
  new: { label: 'Most new calls', fn: (a, b) => b.newCalls - a.newCalls || Number(b.number) - Number(a.number) },
  review: { label: 'Most to review', fn: (a, b) => b.review - a.review || Number(b.number) - Number(a.number) },
  open: { label: 'Most places left', fn: (a, b) => (b.openings - b.filled) - (a.openings - a.filled) },
};
const TABS = [['long', 'Long-term'], ['short', 'Short-term'], ['closed', 'Closed']];

function Bar({ value, of }) {
  const pct = of ? Math.min(100, Math.round((value / of) * 100)) : 0;
  return <div className="bar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></div>;
}

/** One job, in the card layout of the original Jobs page. */
function JobCard({ j, onOpen, onStatus, busy }) {
  const closed = j.status !== 'open';
  const stop = (fn) => (e) => { e.stopPropagation(); fn(); };
  return (
    <article className="job-card clickable" onClick={onOpen} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onOpen()} aria-label={`Job ${j.number}, ${j.label}: open applications`}>
      <div className="job-card-head">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
          <h3>{j.role} · {j.area}</h3>
          <span className="job-num"><span className="lbl">Job ID:</span> {j.number}</span>
        </div>
        <p>{j.address || j.client}</p>
      </div>
      <div className="job-card-body">
        <div className="job-meta">
          {j.term === 'short' && j.startDate && <span className="chip"><CalendarDays size={13} /> {dates(j)}{!closed && j.startsIn !== null ? ` · ${startsIn(j.startsIn)}` : ''}</span>}
          {j.shift && <span className="chip">{j.shift}</span>}
          {j.pay && <span className="chip">{j.pay}</span>}
          {j.openings > 0 && <span className="chip">{j.openings} openings</span>}
          {j.languages?.length > 0 && <span className="chip">{j.languages.map((l) => LANG[l] || l).join(' · ')}</span>}
          {!closed && j.newCalls > 0 && <span className="chip chip-new">{j.newCalls} new</span>}
        </div>
        <div className="job-numbers">
          <div><b>{j.calls}</b>called</div>
          <div><b>{j.term === 'short' ? j.confirmed : j.shortlisted}</b>{j.term === 'short' ? 'said yes' : 'shortlisted'}</div>
          <div className={j.review ? 'warn' : ''}><b>{j.review}</b>to review</div>
          <div><b>{j.interviews}</b>interviews</div>
        </div>
        <div className="job-fill">
          <div className="job-fill-row"><span>Filled</span><span className="mono">{j.filled} of {j.openings}</span></div>
          <Bar value={j.filled} of={j.openings} />
          <div className="job-fill-sub">{j.lastCall ? `Last call ${ago(j.lastCall)}` : 'No calls yet'}</div>
        </div>
        {j.warning && !closed && <p className="job-warn">{j.warning}</p>}
        <div className="job-actions">
          <button className="btn btn-primary btn-sm" onClick={stop(onOpen)}><ClipboardList size={15} /> Review</button>
          <button className="btn btn-outline btn-sm" onClick={stop(onStatus)} disabled={busy}>
            {closed ? <><RotateCcw size={14} /> Reopen</> : <><Power size={14} /> Close</>}
          </button>
        </div>
      </div>
    </article>
  );
}

function JobsInner() {
  const agency = useAgency();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [board, setBoard] = useState(null);
  const [details, setDetails] = useState({});
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [closing, setClosing] = useState(null); // job waiting for 'are you sure' (close or reopen)

  const tab = TABS.some(([k]) => k === params.get('tab')) ? params.get('tab') : 'long';
  const q = params.get('q') || '';
  const role = params.get('role') || '';
  const area = params.get('area') || '';
  const lang = params.get('lang') || '';
  const sort = SORTS[params.get('sort')] ? params.get('sort') : 'newest';
  const setParam = (patch) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (!v || (k === 'tab' && v === 'long') || (k === 'sort' && v === 'newest')) next.delete(k);
      else next.set(k, v);
    }
    setParams(next, { replace: true });
  };

  // The board has the counts; the jobs list has shift, address and languages for the cards.
  const load = () => Promise.all([api.get('/admin/board'), api.get('/admin/jobs')])
    .then(([b, list]) => { setBoard(b); setDetails(Object.fromEntries(list.map((j) => [j.id, j]))); })
    .catch((e) => setError(e.message));
  useEffect(() => { if (agency) load(); }, [agency]); // eslint-disable-line react-hooks/exhaustive-deps

  const withDetails = (r) => {
    const d = details[r.id] || {};
    return { ...r, address: d.address, shift: d.shiftEn, languages: d.languages || [], roleKey: d.roleKey, areaKey: d.areaKey };
  };
  const all = useMemo(() => (board ? { long: board.long.map(withDetails), short: board.short.map(withDetails), closed: board.closed.map(withDetails) } : null), [board, details]); // eslint-disable-line react-hooks/exhaustive-deps

  const pool = all ? [...all.long, ...all.short, ...all.closed] : [];
  const roles = [...new Map(pool.filter((j) => j.roleKey).map((j) => [j.roleKey, j.role])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const areas = [...new Map(pool.filter((j) => j.areaKey).map((j) => [j.areaKey, j.area])).entries()].sort((a, b) => a[1].localeCompare(b[1]));

  const shown = useMemo(() => {
    if (!all) return [];
    const needle = q.trim().toLowerCase();
    return all[tab]
      .filter((j) => !role || j.roleKey === role)
      .filter((j) => !area || j.areaKey === area)
      .filter((j) => !lang || j.languages.includes(lang))
      .filter((j) => !needle || [j.number, j.role, j.area, j.address, j.client, j.shift].join(' ').toLowerCase().includes(needle))
      .sort(SORTS[sort].fn);
  }, [all, tab, q, role, area, lang, sort]);
  const anyFilter = q || role || area || lang;

  const open = (j) => navigate(`/admin/jobs/${j.id}/candidates`);
  const setStatus = async (j, sure = false) => {
    if (!sure) return setClosing(j);
    setClosing(null);
    setBusyId(j.id);
    try { await api.post(`/admin/jobs/${j.id}/status`, { open: j.status !== 'open' }); await load(); } finally { setBusyId(''); }
  };

  const empty = tab === 'long' ? 'No long-term jobs open. Add one with Post a job.'
    : tab === 'short' ? 'No short-term jobs. For an event or cover during festivals, choose Short-term or One event in Post a job.'
      : 'No closed jobs.';

  return (
    <>
      <div className="page-head">
        <div>
          <div className="kicker">{agency ? `${agency.name} · ${agency.city}` : ''}</div>
          <h1 className="title">Jobs</h1>
          <p className="subtitle">Open a job to see everyone who called, their call results and contact details.</p>
        </div>
      </div>
      <ErrorBox error={error} />
      {!all && !error && <Loading />}
      {all && (
        <>
          <div className="segmented" role="tablist" aria-label="Jobs">
            {TABS.map(([k, l]) => <button key={k} role="tab" aria-pressed={tab === k} aria-selected={tab === k} onClick={() => setParam({ tab: k })}>{l}<b>{all[k].length}</b></button>)}
          </div>

          <div className="toolbar" role="search">
            <label className="search-box">
              <Search size={17} aria-hidden="true" />
              <span className="sr-only">Search jobs</span>
              <input value={q} onChange={(e) => setParam({ q: e.target.value })} placeholder="Search job number, role, area, address…" />
              {q && <button type="button" onClick={() => setParam({ q: '' })} aria-label="Clear search"><X size={15} /></button>}
            </label>
            <select aria-label="Filter by role" value={role} onChange={(e) => setParam({ role: e.target.value })}>
              <option value="">All roles</option>
              {roles.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
            <select aria-label="Filter by area" value={area} onChange={(e) => setParam({ area: e.target.value })}>
              <option value="">All areas</option>
              {areas.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
            <select aria-label="Filter by language" value={lang} onChange={(e) => setParam({ lang: e.target.value })}>
              <option value="">All languages</option>
              {Object.entries(LANG).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
            <select aria-label="Sort" value={sort} onChange={(e) => setParam({ sort: e.target.value })}>
              {Object.entries(SORTS).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}
            </select>
            {anyFilter && <button className="btn btn-ghost btn-sm" onClick={() => setParam({ q: '', role: '', area: '', lang: '' })}>Clear filters</button>}
          </div>

          {shown.length === 0 && <div className="empty card">{anyFilter ? 'No jobs match these filters.' : empty}</div>}
          <div className="job-grid">
            {shown.map((j) => (
              <JobCard key={j.id} j={j} onOpen={() => open(j)} onStatus={() => setStatus(j)} busy={busyId === j.id} />
            ))}
          </div>
        </>
      )}
      <ConfirmDialog
        open={!!closing}
        title={closing ? `Are you sure you want to ${closing.status === 'open' ? 'close' : 'reopen'} job ${closing.number}, ${closing.role} · ${closing.area}?` : ''}
        body={closing?.status === 'open' ? "It moves to Closed, and callers to your hiring line are no longer offered it. You can reopen it at any time." : "It moves back to your open jobs, and callers to your hiring line can be offered it again."}
        confirmLabel={closing?.status === 'open' ? 'Close job' : 'Reopen job'}
        onConfirm={() => setStatus(closing, true)}
        onCancel={() => setClosing(null)}
      />
    </>
  );
}

export default function AgJobs() {
  return <Shell><JobsInner /></Shell>;
}
