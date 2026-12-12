import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Search, X } from 'lucide-react';
import { api } from '../../api.js';
import Shell, { ErrorBox, Loading, ago } from './Shell.jsx';
import { useT } from './lang.jsx';

// Callers: everyone who called the hiring line, newest first. The Jobs view lists callers under each
// job; this view lists every caller once per call, with one flag: interested in a listed job?
//   yes -> the row opens the caller under that job (their scorecard in the job's applications)
//   no  -> the row opens their profile card (what they want, experience, area, pay)
// Filters: the flag, one job, status, and a search. They live in the URL (?listed=no&job=job-214).

const PILL = { Shortlisted: 'fit', Joined: 'fit', 'Needs review': 'review', 'Call back': 'callback', Calling: 'calling', 'On the call': 'on_call', 'Not fit': 'not_fit', 'Wanted other work': 'rematched' };
const LISTED = [['', 'Everyone'], ['yes', 'Interested in a listed job'], ['no', 'Wanted other work']];

export default function AllCallers() {
  return <Shell><Inner /></Shell>;
}

function Inner() {
  const t = useT();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const q = params.get('q') || '';
  const listed = ['yes', 'no'].includes(params.get('listed')) ? params.get('listed') : '';
  const job = params.get('job') || '';
  const status = params.get('status') || '';
  const set = (patch) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k));
    setParams(next, { replace: true });
  };

  useEffect(() => {
    const timer = setTimeout(() => api.get(`/admin/callers${q ? `?q=${encodeURIComponent(q)}` : ''}`).then(setRows).catch((e) => setError(e.message)), q ? 250 : 0);
    return () => clearTimeout(timer);
  }, [q]);

  // The jobs callers picked, for the job filter (newest number first).
  const jobs = useMemo(() => [...new Map((rows || []).filter((r) => r.job).map((r) => [r.job.id, r.job])).values()].sort((a, b) => Number(b.number) - Number(a.number)), [rows]);
  const count = (v) => (rows || []).filter((r) => (v === 'yes' ? r.listed : v === 'no' ? !r.listed : true)).length;
  const shown = (rows || [])
    .filter((r) => (listed === 'yes' ? r.listed : listed === 'no' ? !r.listed : true))
    .filter((r) => !job || r.job?.id === job)
    .filter((r) => !status || r.status === status);
  const statuses = [...new Set((rows || []).map((r) => r.status))];
  const anyFilter = q || listed || job || status;
  const open = (r) => navigate(r.job ? `/admin/jobs/${r.job.id}/candidates/${r.id}` : `/admin/candidates/${r.id}`);

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="title">{t('Callers')}</h1>
          <p className="subtitle">{t('Everyone who called your hiring line. Open a caller to see their answers and the call.')}</p>
        </div>
      </div>
      <ErrorBox error={error} />
      {!rows && !error && <Loading />}
      {rows && (
        <>
          <div className="jobs-bar">
            <div className="segmented" role="tablist" aria-label={t('Interested in a listed job?')}>
              {LISTED.map(([k, l]) => (
                <button key={k || 'all'} role="tab" aria-pressed={listed === k} aria-selected={listed === k} onClick={() => set({ listed: k, job: k === 'no' ? '' : job })}>{t(l)}<b>{count(k)}</b></button>
              ))}
            </div>
            <div className="toolbar" role="search">
              <label className="search-box">
                <Search size={17} aria-hidden="true" />
                <span className="sr-only">{t('Search')}</span>
                <input value={q} onChange={(e) => set({ q: e.target.value })} placeholder={t('Name or phone number')} />
                {q && <button type="button" onClick={() => set({ q: '' })} aria-label={t('Clear search')}><X size={15} /></button>}
              </label>
              {listed !== 'no' && (
                <select aria-label={t('Job')} value={job} onChange={(e) => set({ job: e.target.value, listed: e.target.value ? 'yes' : listed })}>
                  <option value="">{t('All jobs')}</option>
                  {jobs.map((j) => <option key={j.id} value={j.id}>{j.number} · {j.label}</option>)}
                </select>
              )}
              <select aria-label={t('Status')} value={status} onChange={(e) => set({ status: e.target.value })}>
                <option value="">{t('Any status')}</option>
                {statuses.map((s) => <option key={s} value={s}>{t(s)}</option>)}
              </select>
              {anyFilter && <button className="btn btn-ghost btn-sm" onClick={() => set({ q: '', listed: '', job: '', status: '' })}>{t('Clear filters')}</button>}
            </div>
          </div>

          <section className="card">
            {shown.length === 0 && <p className="card-sub" style={{ padding: 24 }}>{anyFilter ? t('No callers match these filters.') : t('No callers yet.')}</p>}
            {shown.length > 0 && (
              <div className="tbl-wrap"><table className="tbl">
                <thead>
                  <tr>
                    <th>{t('Caller')}</th>
                    <th>{t('Listed job?')}</th>
                    <th>{t('Job, or the work they want')}</th>
                    <th>{t('Status')}</th>
                    <th>{t('Called')}</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => (
                    <tr key={r.id} className="click" tabIndex={0} onClick={() => open(r)} onKeyDown={(e) => e.key === 'Enter' && open(r)}>
                      <td><span className="strong">{r.name}</span><div className="sub">{[r.language, r.area].filter(Boolean).join(' · ')}</div></td>
                      <td><span className={`pill ${r.listed ? 'fit' : 'rematched'}`}>{r.listed ? t('Yes') : t('No')}</span></td>
                      <td>
                        {r.job
                          ? <><span className="num-tag" style={{ marginRight: 10 }}>{r.job.number}</span>{r.job.label}</>
                          : <>{t('Wants: {work}', { work: r.profile?.wanted || t('Not said') })}{r.profile?.experience && <div className="sub">{r.profile.experience}</div>}</>}
                      </td>
                      <td><span className={`pill ${PILL[r.status] || 'rematched'}`}>{t(r.status)}</span></td>
                      <td>{ago(r.at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            )}
          </section>
        </>
      )}
    </>
  );
}
