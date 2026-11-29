import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, ClipboardList, Copy, Plus, Power, RotateCcw, Search, X } from 'lucide-react';
import { api } from '../api.js';
import { RecruiterLayout, rupees } from '../components.jsx';

const LANG = { hi: 'Hindi', mr: 'Marathi', en: 'English' };
const PAGE_SIZE = 10;
const SORTS = {
  newest: { label: 'Newest first', fn: (a, b, tab) => (tab === 'closed' ? (b.closedAt || 0) - (a.closedAt || 0) : b.createdAt - a.createdAt) },
  applicants: { label: 'Most applicants', fn: (a, b) => b.applicants - a.applicants },
  review: { label: 'Most to review', fn: (a, b) => b.needsReview - a.needsReview },
  pay: { label: 'Highest pay', fn: (a, b) => b.pay - a.pay },
  oldest: { label: 'Oldest first', fn: (a, b, tab) => (tab === 'closed' ? (a.closedAt || 0) - (b.closedAt || 0) : a.createdAt - b.createdAt) },
};
const fmtDate = (ms) => (ms ? new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '–');

/**
 * Admin home: all jobs in two tabs. Open jobs are tiles (few, active); closed jobs are a compact,
 * paginated table so a long history stays easy to scan. Search and filters apply to both tabs and
 * live in the URL, so the browser Back button keeps them.
 */
export default function Jobs() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [jobs, setJobs] = useState(null);
  const [copied, setCopied] = useState('');
  const [busyId, setBusyId] = useState('');

  const tab = params.get('tab') === 'closed' ? 'closed' : 'open';
  const q = params.get('q') || '';
  const role = params.get('role') || '';
  const area = params.get('area') || '';
  const lang = params.get('lang') || '';
  const sort = SORTS[params.get('sort')] ? params.get('sort') : 'newest';
  const page = Math.max(1, Number(params.get('page')) || 1);

  const setParam = (patch) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v === '' || v === null || v === undefined || (k === 'tab' && v === 'open') || (k === 'sort' && v === 'newest') || (k === 'page' && v === 1)) next.delete(k);
      else next.set(k, String(v));
    }
    if (!('page' in patch)) next.delete('page'); // any filter change goes back to page 1
    setParams(next, { replace: true });
  };

  useEffect(() => { api.get('/admin/jobs').then(setJobs).catch(() => setJobs([])); }, []);

  const roles = useMemo(() => [...new Map((jobs || []).map((j) => [j.roleKey, j.roleEn])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [jobs]);
  const areas = useMemo(() => [...new Map((jobs || []).map((j) => [j.areaKey, j.areaEn])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [jobs]);
  const counts = useMemo(() => ({ open: (jobs || []).filter((j) => j.status === 'open').length, closed: (jobs || []).filter((j) => j.status !== 'open').length }), [jobs]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (jobs || [])
      .filter((j) => (tab === 'open' ? j.status === 'open' : j.status !== 'open'))
      .filter((j) => !role || j.roleKey === role)
      .filter((j) => !area || j.areaKey === area)
      .filter((j) => !lang || j.languages.includes(lang))
      .filter((j) => !needle || [j.roleEn, j.areaEn, j.address, j.id, j.shiftEn].join(' ').toLowerCase().includes(needle))
      .sort((a, b) => SORTS[sort].fn(a, b, tab));
  }, [jobs, tab, q, role, area, lang, sort]);

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const shown = tab === 'closed' ? filtered.slice((Math.min(page, pages) - 1) * PAGE_SIZE, Math.min(page, pages) * PAGE_SIZE) : filtered;
  const anyFilter = q || role || area || lang;

  const toggle = async (j, e) => {
    e?.stopPropagation();
    setBusyId(j.id);
    try {
      const updated = await api.post(`/admin/jobs/${j.id}/status`, { open: j.status !== 'open' });
      setJobs((list) => list.map((x) => (x.id === j.id ? updated : x)));
    } finally {
      setBusyId('');
    }
  };
  const copy = (id, e) => {
    e.stopPropagation();
    navigator.clipboard?.writeText(`${location.origin}/jobs/${id}`);
    setCopied(id);
    setTimeout(() => setCopied(''), 1500);
  };
  const review = (j, e) => { e?.stopPropagation(); navigate(`/admin/jobs/${j.id}`); };

  return (
    <RecruiterLayout>
      <div className="page-head">
        <div>
          <div className="kicker">QuickStaff · Pune</div>
          <h1 className="title">Jobs</h1>
          <p className="subtitle">Open a job to see everyone who applied, their call results and contact details.</p>
        </div>
        <Link to="/admin/jobs/new" className="btn btn-black btn-lg"><Plus size={18} strokeWidth={2.6} /> New job</Link>
      </div>

      <div className="segmented" role="tablist" aria-label="Job status">
        <button role="tab" aria-pressed={tab === 'open'} aria-selected={tab === 'open'} onClick={() => setParam({ tab: 'open' })}>Open jobs<b>{jobs ? counts.open : ''}</b></button>
        <button role="tab" aria-pressed={tab === 'closed'} aria-selected={tab === 'closed'} onClick={() => setParam({ tab: 'closed' })}>Closed jobs<b>{jobs ? counts.closed : ''}</b></button>
      </div>

      <div className="toolbar" role="search">
        <label className="search-box">
          <Search size={17} aria-hidden="true" />
          <span className="sr-only">Search jobs</span>
          <input value={q} onChange={(e) => setParam({ q: e.target.value })} placeholder="Search role, area, address…" />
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

      {jobs && filtered.length === 0 && (
        <div className="empty card">{anyFilter ? 'No jobs match these filters.' : tab === 'open' ? 'No open jobs. Post one to start screening.' : 'No closed jobs yet.'}</div>
      )}

      {tab === 'open' ? (
        <div className="job-grid">
          {!jobs && [0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 260, borderRadius: 22 }} />)}
          {shown.map((j) => (
            <article key={j.id} className="job-card clickable" onClick={() => review(j)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && review(j)} aria-label={`${j.roleEn} ${j.areaEn}: open dashboard`}>
              <div className="job-card-head">
                <h3>{j.roleEn} · {j.areaEn}</h3>
                <p>{j.address}</p>
              </div>
              <div className="job-card-body">
                <div className="job-meta">
                  <span className="chip">{j.shiftEn}</span>
                  <span className="chip">{rupees(j.pay)}/month{j.pf ? ' + PF' : ''}</span>
                  {j.openings && <span className="chip">{j.openings} openings</span>}
                  <span className="chip">{j.languages.map((l) => LANG[l]).join(' · ')}</span>
                </div>
                <div className="job-numbers">
                  <div><b>{j.applicants}</b>applied</div>
                  <div><b>{j.booked}</b>booked</div>
                  <div className={j.needsReview ? 'warn' : ''}><b>{j.needsReview}</b>to review</div>
                </div>
                <div className="job-actions">
                  <button className="btn btn-primary btn-sm" onClick={(e) => review(j, e)}><ClipboardList size={15} /> Review</button>
                  <button className="btn btn-outline btn-sm" onClick={(e) => copy(j.id, e)} title={`${location.host}/jobs/${j.id}`}><Copy size={14} /> {copied === j.id ? 'Copied' : 'Apply link'}</button>
                  <button className="btn btn-outline btn-sm" onClick={(e) => toggle(j, e)} disabled={busyId === j.id}><Power size={14} /> Close</button>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <>
          {(shown.length > 0 || !jobs) && (
            <div className="table" role="table" aria-label="Closed jobs">
              <div className="jrow jhead" role="row">
                <span role="columnheader">Job</span><span role="columnheader">Pay and shift</span><span role="columnheader">Closed on</span>
                <span role="columnheader" className="num">Applied</span><span role="columnheader" className="num">Booked</span><span role="columnheader" className="num">Review</span><span role="columnheader" />
              </div>
              {!jobs && <div className="jrow"><div className="skeleton" style={{ height: 36, gridColumn: '1 / -1' }} /></div>}
              {shown.map((j) => (
                <div key={j.id} className="jrow clickable" role="row" onClick={() => review(j)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && review(j)}>
                  <span role="cell"><b>{j.roleEn} · {j.areaEn}</b><small>{j.address}</small></span>
                  <span role="cell">{rupees(j.pay)}/month<small>{j.shiftEn}</small></span>
                  <span role="cell">{fmtDate(j.closedAt)}<small>Posted {fmtDate(j.createdAt)}</small></span>
                  <span role="cell" className="num">{j.applicants}</span>
                  <span role="cell" className="num">{j.booked}</span>
                  <span role="cell" className={`num ${j.needsReview ? 'warn' : ''}`}>{j.needsReview}</span>
                  <span role="cell" className="jactions">
                    <button className="btn btn-primary btn-sm" onClick={(e) => review(j, e)}><ClipboardList size={14} /> Review</button>
                    <button className="btn btn-outline btn-sm" onClick={(e) => toggle(j, e)} disabled={busyId === j.id} title="Reopen job"><RotateCcw size={14} /> Reopen</button>
                  </span>
                </div>
              ))}
            </div>
          )}
          {pages > 1 && (
            <nav className="pager" aria-label="Pages">
              <button className="btn btn-outline btn-sm" disabled={page <= 1} onClick={() => setParam({ page: page - 1 })}><ChevronLeft size={15} /> Previous</button>
              <span>Page {Math.min(page, pages)} of {pages} · {filtered.length} jobs</span>
              <button className="btn btn-outline btn-sm" disabled={page >= pages} onClick={() => setParam({ page: page + 1 })}>Next <ChevronRight size={15} /></button>
            </nav>
          )}
        </>
      )}
    </RecruiterLayout>
  );
}
