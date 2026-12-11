import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CalendarDays, ClipboardList, Power, RotateCcw, Search, Users, X } from 'lucide-react';
import { api } from '../../api.js';
import ConfirmDialog from './ConfirmDialog.jsx';
import Shell, { ErrorBox, Loading, ago, useAgency } from './Shell.jsx';
import { adminLocale, useT } from './lang.jsx';

/** Hook: this agency's jobs, newest number first. */
export function useAgencyJobs() {
  const agency = useAgency();
  const [jobs, setJobs] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!agency || agency.shop) return; // a shop has no posted jobs
    api.get('/admin/jobs')
      .then((all) => setJobs(all.filter((j) => j.agencyId === agency.id).sort((a, b) => Number(b.number) - Number(a.number))))
      .catch((e) => setError(e.message));
  }, [agency]);
  return { jobs, error, setJobs };
}

const LANG = { hi: 'Hindi', mr: 'Marathi', en: 'English' };
const day = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString(adminLocale(), { day: 'numeric', month: 'short' });
const dates = (j, t) => (j.endDate && j.endDate !== j.startDate ? t('{from} to {to}', { from: day(j.startDate), to: day(j.endDate) }) : day(j.startDate));
const startsIn = (n, t) => (n === null ? '' : n < 0 ? t('Started') : n === 0 ? t('Starts today') : n === 1 ? t('Starts tomorrow') : t('Starts in {n} days', { n }));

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
  const t = useT();
  const closed = j.status !== 'open';
  const stop = (fn) => (e) => { e.stopPropagation(); fn(); };
  return (
    <article className="job-card clickable" onClick={onOpen} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onOpen()} aria-label={t('Job {num}, {label}: open applications', { num: j.number, label: j.label })}>
      <div className="job-card-head">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
          <h3>{j.role} · {j.area}</h3>
          <span className="job-num"><span className="lbl">{t('Job ID:')}</span> {j.number}</span>
        </div>
        <p>{j.address || j.client}</p>
      </div>
      <div className="job-card-body">
        <div className="job-meta">
          {j.term === 'short' && j.startDate && <span className="chip"><CalendarDays size={13} /> {dates(j, t)}{!closed && j.startsIn !== null ? ` · ${startsIn(j.startsIn, t)}` : ''}</span>}
          {j.shift && <span className="chip">{j.shift}</span>}
          {j.pay && <span className="chip">{j.pay}</span>}
          {j.openings > 0 && <span className="chip">{t(j.openings === 1 ? '1 opening' : '{n} openings', { n: j.openings })}</span>}
          {j.languages?.length > 0 && <span className="chip">{j.languages.map((l) => (LANG[l] ? t(LANG[l]) : l)).join(' · ')}</span>}
          {!closed && j.newCalls > 0 && <span className="chip chip-new">{t('{n} new', { n: j.newCalls })}</span>}
        </div>
        <div className="job-numbers">
          <div><b>{j.calls}</b>{t('called')}</div>
          <div><b>{j.term === 'short' ? j.confirmed : j.shortlisted}</b>{j.term === 'short' ? t('said yes') : t('shortlisted')}</div>
          <div className={j.review ? 'warn' : ''}><b>{j.review}</b>{t('to review')}</div>
          <div><b>{j.interviews}</b>{t('interviews')}</div>
        </div>
        <div className="job-fill">
          <div className="job-fill-row"><span>{t('Filled')}</span><span className="mono">{t('{n} of {total}', { n: j.filled, total: j.openings })}</span></div>
          <Bar value={j.filled} of={j.openings} />
          <div className="job-fill-sub">{j.lastCall ? t('Last call {ago}', { ago: ago(j.lastCall) }) : t('No calls yet')}</div>
        </div>
        {j.warning && !closed && <p className="job-warn">{j.warning}</p>}
        <div className="job-actions">
          <button className="btn btn-primary btn-sm" onClick={stop(onOpen)}><ClipboardList size={15} /> {t('Review')}</button>
          <button className="btn btn-outline btn-sm" onClick={stop(onStatus)} disabled={busy}>
            {closed ? <><RotateCcw size={14} /> {t('Reopen')}</> : <><Power size={14} /> {t('Close')}</>}
          </button>
        </div>
      </div>
    </article>
  );
}

function JobsInner() {
  const t = useT();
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
    return { ...r, address: d.address, shift: d.shift, languages: d.languages || [], roleKey: d.roleKey, areaKey: d.areaKey };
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

  const empty = tab === 'long' ? t('No long-term jobs open. Add one with Post a job.')
    : tab === 'short' ? t('No short-term jobs. For an event or cover during festivals, choose Short-term or One event in Post a job.')
      : t('No closed jobs.');

  return (
    <>
      <div className="page-head">
        <div>
          <div className="kicker">{agency ? `${agency.name} · ${agency.city}` : ''}</div>
          <h1 className="title">{t('Jobs')}</h1>
          <p className="subtitle">{t('Open a job to see everyone who called, their call results and contact details.')}</p>
        </div>
      </div>
      <section className="card card-pad net-card">
        <div>
          <h2>{t('Need more people for a job?')}</h2>
          <p className="card-sub">{t('Hire from the Kaamyab network: workers who called you or other agencies before and said they want work. Kaamyab calls the ones you pick; you get their number when they say yes.')}</p>
        </div>
        <Link className="btn btn-black" to="/admin/jobs/network"><Users size={16} /> {t('Hire from our network')}</Link>
      </section>
      <ErrorBox error={error} />
      {!all && !error && <Loading />}
      {all && (
        <>
          <div className="segmented" role="tablist" aria-label={t('Jobs')}>
            {TABS.map(([k, l]) => <button key={k} role="tab" aria-pressed={tab === k} aria-selected={tab === k} onClick={() => setParam({ tab: k })}>{t(l)}<b>{all[k].length}</b></button>)}
          </div>

          <div className="toolbar" role="search">
            <label className="search-box">
              <Search size={17} aria-hidden="true" />
              <span className="sr-only">{t('Search jobs')}</span>
              <input value={q} onChange={(e) => setParam({ q: e.target.value })} placeholder={t('Search job number, role, area, address…')} />
              {q && <button type="button" onClick={() => setParam({ q: '' })} aria-label={t('Clear search')}><X size={15} /></button>}
            </label>
            <select aria-label={t('Filter by role')} value={role} onChange={(e) => setParam({ role: e.target.value })}>
              <option value="">{t('All roles')}</option>
              {roles.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
            <select aria-label={t('Filter by area')} value={area} onChange={(e) => setParam({ area: e.target.value })}>
              <option value="">{t('All areas')}</option>
              {areas.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
            <select aria-label={t('Filter by language')} value={lang} onChange={(e) => setParam({ lang: e.target.value })}>
              <option value="">{t('All languages')}</option>
              {Object.entries(LANG).map(([k, label]) => <option key={k} value={k}>{t(label)}</option>)}
            </select>
            <select aria-label={t('Sort')} value={sort} onChange={(e) => setParam({ sort: e.target.value })}>
              {Object.entries(SORTS).map(([k, s]) => <option key={k} value={k}>{t(s.label)}</option>)}
            </select>
            {anyFilter && <button className="btn btn-ghost btn-sm" onClick={() => setParam({ q: '', role: '', area: '', lang: '' })}>{t('Clear filters')}</button>}
          </div>

          {shown.length === 0 && <div className="empty card">{anyFilter ? t('No jobs match these filters.') : empty}</div>}
          <div className="job-grid">
            {shown.map((j) => (
              <JobCard key={j.id} j={j} onOpen={() => open(j)} onStatus={() => setStatus(j)} busy={busyId === j.id} />
            ))}
          </div>
        </>
      )}
      <ConfirmDialog
        open={!!closing}
        title={closing ? t(closing.status === 'open' ? 'Are you sure you want to close job {num}, {label}?' : 'Are you sure you want to reopen job {num}, {label}?', { num: closing.number, label: `${closing.role} · ${closing.area}` }) : ''}
        body={closing?.status === 'open' ? t('It moves to Closed, and callers to your hiring line are no longer offered it. You can reopen it at any time.') : t('It moves back to your open jobs, and callers to your hiring line can be offered it again.')}
        confirmLabel={closing?.status === 'open' ? t('Close job') : t('Reopen job')}
        onConfirm={() => setStatus(closing, true)}
        onCancel={() => setClosing(null)}
      />
    </>
  );
}

export default function AgJobs() {
  return <Shell><JobsInner /></Shell>;
}
