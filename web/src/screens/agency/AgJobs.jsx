import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CalendarDays, ChevronRight, Power, RotateCcw, Search, ShieldCheck, Users, X } from 'lucide-react';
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
  latest: { label: 'Latest call', fn: (a, b) => (b.lastCall || 0) - (a.lastCall || 0) || Number(b.number) - Number(a.number) },
  new: { label: 'Most new calls', fn: (a, b) => b.newCalls - a.newCalls || b.review - a.review || b.calls - a.calls || Number(b.number) - Number(a.number) },
  newest: { label: 'Newest first', fn: (a, b) => Number(b.number) - Number(a.number) },
  review: { label: 'Most to review', fn: (a, b) => b.review - a.review || Number(b.number) - Number(a.number) },
  open: { label: 'Most places left', fn: (a, b) => (b.openings - b.filled) - (a.openings - a.filled) },
};
const TABS = [['open', 'Open'], ['closed', 'Closed']];

function Bar({ value, of }) {
  const pct = of ? Math.min(100, Math.round((value / of) * 100)) : 0;
  return <div className="bar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></div>;
}

/** One job as a card: what it is, then how hiring is going. */
function JobCard({ j, onOpen, onStatus, busy }) {
  const t = useT();
  const closed = j.status !== 'open';
  const stop = (fn) => (e) => { e.stopPropagation(); fn(); };
  const shift = j.shift ? j.shift.charAt(0).toUpperCase() + j.shift.slice(1) : '';
  const stats = [
    [j.calls, t('calls')],
    [j.term === 'short' ? j.confirmed : j.shortlisted, j.term === 'short' ? t('said yes') : t('shortlisted')],
    [j.review, t('to review'), j.review > 0],
    [j.interviews, t('interviews')],
  ];
  return (
    <article className={`jc ${closed ? 'jc-closed' : ''}`} onClick={onOpen} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onOpen()} aria-label={t('Job {num}, {label}: open applications', { num: j.number, label: j.label })}>
      <header className="jc-head">
        <div className="jc-top">
          <span className="jc-num">{t('Job')} {j.number}</span>
          {!closed && j.newCalls > 0 && <span className="chip chip-new">{t(j.newCalls === 1 ? '1 new call' : '{n} new calls', { n: j.newCalls })}</span>}
        </div>
        <h3>{j.role} <span>· {j.area}</span></h3>
        <p className="jc-where">{j.address || j.client}</p>
      </header>
      <div className="jc-body">
        <p className="jc-terms">{[shift, j.pay].filter(Boolean).join(' · ')}</p>
        {j.term === 'short' && j.startDate && (
          <span className="jc-dates"><CalendarDays size={13} aria-hidden="true" /> {t(j.duration === 'event' ? 'One event' : 'Short-term')} · {dates(j, t)}{!closed && j.startsIn !== null ? ` · ${startsIn(j.startsIn, t)}` : ''}</span>
        )}
      </div>
      <dl className="jc-stats">
        {stats.map(([n, l, hot]) => <div key={l} className={hot ? 'hot' : ''}><dt>{l}</dt><dd>{n}</dd></div>)}
      </dl>
      <div className="jc-fill">
        <div className="jc-fill-row"><span>{t('Filled')}</span><span className="mono">{t('{n} of {total}', { n: j.filled, total: j.openings })}</span></div>
        <Bar value={j.filled} of={j.openings} />
      </div>
      {j.warning && !closed && <p className="job-warn">{j.warning}</p>}
      <footer className="jc-foot">
        <span className="jc-last">{j.lastCall ? t('Last call {ago}', { ago: ago(j.lastCall) }) : t('No calls yet')}</span>
        <button className="icon-btn" onClick={stop(onStatus)} disabled={busy} aria-label={closed ? t('Reopen job') : t('Close job')} title={closed ? t('Reopen job') : t('Close job')}>
          {closed ? <RotateCcw size={16} /> : <Power size={16} />}
        </button>
        <button className="btn btn-outline btn-sm" onClick={stop(onOpen)}>{t('See applicants')} <ChevronRight size={16} aria-hidden="true" /></button>
      </footer>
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

  // Old links used long and short; both are now the one Open list.
  const tab = params.get('tab') === 'closed' ? 'closed' : 'open';
  const q = params.get('q') || '';
  const role = params.get('role') || '';
  const area = params.get('area') || '';
  const lang = params.get('lang') || '';
  const sort = SORTS[params.get('sort')] ? params.get('sort') : 'latest';
  const setParam = (patch) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (!v || (k === 'tab' && v === 'open') || (k === 'sort' && v === 'latest')) next.delete(k);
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
  const all = useMemo(() => (board ? { open: [...board.long, ...board.short].map(withDetails), closed: board.closed.map(withDetails) } : null), [board, details]); // eslint-disable-line react-hooks/exhaustive-deps

  const pool = all ? [...all.open, ...all.closed] : [];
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

  const empty = tab === 'open' ? t('No open jobs. Add one with Post a job.') : t('No closed jobs.');

  return (
    <>
      <div className="page-head">
        <div>
          <div className="kicker">{agency ? `${agency.name} · ${agency.city}` : ''}</div>
          <h1 className="title">{t('Jobs')}</h1>
          <p className="subtitle">{t('Every job you have posted, and how hiring is going for each.')}</p>
        </div>
      </div>
      <section className="net-panel" aria-labelledby="net-h">
        <span className="np-icon" aria-hidden="true"><Users size={22} /></span>
        <div className="np-text">
          <h2 id="net-h">{t("Hire from Kaamyab's network")}</h2>
          <p>{t('Workers across Pune who called Kaamyab looking for work. Pick the ones who fit, and Kaamyab calls each of them for you.')}</p>
          <p className="np-promise"><ShieldCheck size={16} aria-hidden="true" /> {t("You get a worker's contact only when they confirm they are available now.")}</p>
        </div>
        <Link className="btn btn-accent" to="/admin/jobs/network">{t('Find workers')} <ChevronRight size={17} aria-hidden="true" /></Link>
      </section>
      <ErrorBox error={error} />
      {!all && !error && <Loading />}
      {all && (
        <>
          <div className="jobs-bar">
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
            <select aria-label={t('Sort')} value={sort} onChange={(e) => setParam({ sort: e.target.value })}>
              {Object.entries(SORTS).map(([k, s]) => <option key={k} value={k}>{t(s.label)}</option>)}
            </select>
            {anyFilter && <button className="btn btn-ghost btn-sm" onClick={() => setParam({ q: '', role: '', area: '', lang: '' })}>{t('Clear filters')}</button>}
          </div>
          </div>

          {shown.length === 0 && <div className="empty card">{anyFilter ? t('No jobs match these filters.') : empty}</div>}
          <div className="jc-grid">
            {shown.map((j) => <JobCard key={j.id} j={j} onOpen={() => open(j)} onStatus={() => setStatus(j)} busy={busyId === j.id} />)}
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
