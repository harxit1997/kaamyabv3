import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Search, X } from 'lucide-react';
import { api } from '../../api.js';
import Shell, { ErrorBox, Loading, ago, inr } from './Shell.jsx';
import { useT } from './lang.jsx';

// Callers: everyone who called the hiring line, newest first, in two tabs. Each tab shows only what
// its call asks:
//   Interested in a listed job: the job, must-haves met, distance, expected pay, start, status.
//     A row opens the caller under that job (their scorecard in the job's applications).
//   Wanted other work: the work they want, experience, area, Aadhaar, age, pay, start, more calls.
//     A row opens their profile card.
// Filters live in the URL (?tab=other&job=job-214&status=...&q=...).

const PILL = { Shortlisted: 'fit', Joined: 'fit', 'Needs review': 'review', 'Call back': 'callback', Calling: 'calling', 'On the call': 'on_call', 'Not fit': 'not_fit' };
const CALL_PILL = { Finished: 'rematched', 'Ended early': 'callback', 'Asked for a person': 'review', 'On the call': 'on_call' };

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
  // Old links (?listed=no) open the second tab.
  const tab = params.get('tab') === 'other' || params.get('listed') === 'no' ? 'other' : 'listed';
  const job = tab === 'listed' ? params.get('job') || '' : '';
  const status = params.get('status') || '';
  const set = (patch) => {
    const next = new URLSearchParams(params);
    next.delete('listed');
    for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k));
    setParams(next, { replace: true });
  };

  useEffect(() => {
    const timer = setTimeout(() => api.get(`/admin/callers${q ? `?q=${encodeURIComponent(q)}` : ''}`).then(setRows).catch((e) => setError(e.message)), q ? 250 : 0);
    return () => clearTimeout(timer);
  }, [q]);

  const listed = useMemo(() => (rows || []).filter((r) => r.listed), [rows]);
  const other = useMemo(() => (rows || []).filter((r) => !r.listed), [rows]);
  const inTab = tab === 'listed' ? listed : other;
  const statusOf = (r) => (tab === 'listed' ? r.status : r.call);
  const jobs = useMemo(() => [...new Map(listed.map((r) => [r.job.id, r.job])).values()].sort((a, b) => Number(b.number) - Number(a.number)), [listed]);
  const statuses = [...new Set(inTab.map(statusOf))];
  const shown = inTab.filter((r) => !job || r.job?.id === job).filter((r) => !status || statusOf(r) === status);
  const anyFilter = q || job || status;
  const open = (r) => navigate(r.job ? `/admin/jobs/${r.job.id}/candidates/${r.id}` : `/admin/candidates/${r.id}`);
  const row = (r) => ({ className: 'click', tabIndex: 0, onClick: () => open(r), onKeyDown: (e) => e.key === 'Enter' && open(r) });

  const said = (v) => v || <span className="muted">{t('Not said')}</span>;
  const yesNo = (v) => (v === true ? t('Yes') : v === false ? t('No') : <span className="muted">{t('Not said')}</span>);
  const pay = (p) => (p ? (p.unit === 'day' ? t('{pay} a day', { pay: inr(p.value) }) : t('{pay} a month', { pay: inr(p.value) })) : <span className="muted">{t('Not said')}</span>);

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
            <div className="segmented" role="tablist" aria-label={t('Callers')}>
              <button role="tab" aria-pressed={tab === 'listed'} aria-selected={tab === 'listed'} onClick={() => set({ tab: '', status: '' })}>{t('Interested in a listed job')}<b>{listed.length}</b></button>
              <button role="tab" aria-pressed={tab === 'other'} aria-selected={tab === 'other'} onClick={() => set({ tab: 'other', job: '', status: '' })}>{t('Wanted other work')}<b>{other.length}</b></button>
            </div>
            <div className="toolbar" role="search">
              <label className="search-box">
                <Search size={17} aria-hidden="true" />
                <span className="sr-only">{t('Search')}</span>
                <input value={q} onChange={(e) => set({ q: e.target.value })} placeholder={t('Name or phone number')} />
                {q && <button type="button" onClick={() => set({ q: '' })} aria-label={t('Clear search')}><X size={15} /></button>}
              </label>
              {tab === 'listed' && (
                <select aria-label={t('Job')} value={job} onChange={(e) => set({ job: e.target.value })}>
                  <option value="">{t('All jobs')}</option>
                  {jobs.map((j) => <option key={j.id} value={j.id}>{j.number} · {j.label}</option>)}
                </select>
              )}
              <select aria-label={t('Status')} value={status} onChange={(e) => set({ status: e.target.value })}>
                <option value="">{t('Any status')}</option>
                {statuses.map((s) => <option key={s} value={s}>{t(s)}</option>)}
              </select>
              {anyFilter && <button className="btn btn-ghost btn-sm" onClick={() => set({ q: '', job: '', status: '' })}>{t('Clear filters')}</button>}
            </div>
          </div>

          <section className="card">
            {shown.length === 0 && <p className="card-sub" style={{ padding: 24 }}>{anyFilter ? t('No callers match these filters.') : tab === 'listed' ? t('No callers yet.') : t('Every caller picked one of your jobs.')}</p>}

            {shown.length > 0 && tab === 'listed' && (
              <div className="tbl-wrap"><table className="tbl">
                <thead>
                  <tr>
                    <th>{t('Caller')}</th>
                    <th>{t('Job')}</th>
                    <th>{t('Must-haves')}</th>
                    <th className="r">{t('Distance')}</th>
                    <th className="r">{t('Expected pay')}</th>
                    <th>{t('Can join')}</th>
                    <th>{t('Status')}</th>
                    <th>{t('Called')}</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => (
                    <tr key={r.id} {...row(r)}>
                      <td><span className="strong">{r.name}</span><div className="sub">{[r.language, r.area].filter(Boolean).join(' · ')}</div></td>
                      <td><span className="num-tag" style={{ marginRight: 10 }}>{r.job.number}</span>{r.job.label}</td>
                      <td>{r.jobCall?.must ? t('{met} of {total} met', { met: r.jobCall.must.met, total: r.jobCall.must.total }) : <span className="muted">{t('Not reached')}</span>}</td>
                      <td className="r mono">{r.jobCall?.km != null ? t('{km} km', { km: r.jobCall.km }) : '–'}</td>
                      <td className="r">{pay(r.jobCall?.pay)}</td>
                      <td>{said(r.jobCall?.join)}</td>
                      <td><span className={`pill ${PILL[r.status] || 'rematched'}`}>{t(r.status)}</span></td>
                      <td>{ago(r.at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            )}

            {shown.length > 0 && tab === 'other' && (
              <div className="tbl-wrap"><table className="tbl">
                <thead>
                  <tr>
                    <th>{t('Caller')}</th>
                    <th>{t('Wants')}</th>
                    <th>{t('Experience')}</th>
                    <th>{t('Aadhaar')}</th>
                    <th className="r">{t('Age')}</th>
                    <th className="r">{t('Expected pay')}</th>
                    <th>{t('Can join')}</th>
                    <th>{t('More calls')}</th>
                    <th>{t('Call')}</th>
                    <th>{t('Called')}</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => {
                    const p = r.profile || {};
                    return (
                      <tr key={r.id} {...row(r)}>
                        <td><span className="strong">{r.name}</span><div className="sub">{[r.language, p.area].filter(Boolean).join(' · ')}</div></td>
                        <td>{said(p.wanted)}</td>
                        <td>{said(p.experience)}</td>
                        <td>{yesNo(p.aadhaar)}</td>
                        <td className="r mono">{p.age || '–'}</td>
                        <td className="r">{pay(p.pay)}</td>
                        <td>{said(p.join)}</td>
                        <td>{p.moreCalls === true ? t('Yes') : p.moreCalls === false ? t('No') : <span className="muted">{t('Not asked')}</span>}</td>
                        <td><span className={`pill ${CALL_PILL[r.call] || 'rematched'}`}>{t(r.call)}</span></td>
                        <td>{ago(r.at)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table></div>
            )}
          </section>
        </>
      )}
    </>
  );
}
