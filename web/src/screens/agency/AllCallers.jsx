import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import { api } from '../../api.js';
import Shell, { ErrorBox, Loading, ago } from './Shell.jsx';
import { useT } from './lang.jsx';

const PILL = { Shortlisted: 'fit', Joined: 'fit', 'Needs review': 'review', 'Call back': 'callback', Calling: 'calling', 'On the call': 'on_call', 'Not fit': 'not_fit' };
const ROLE = { security: 'Security', housekeeping: 'Housekeeping', warehouse: 'Warehouse', delivery: 'Delivery' };

/** Every call to the hiring line, newest first, across all jobs (and callers with no matching job). */
export default function AllCallers() {
  return <Shell><Inner /></Shell>;
}

function Inner() {
  const t = useT();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const navigate = useNavigate();
  useEffect(() => {
    const timer = setTimeout(() => api.get(`/admin/callers${q ? `?q=${encodeURIComponent(q)}` : ''}`).then(setRows).catch((e) => setError(e.message)), q ? 250 : 0);
    return () => clearTimeout(timer);
  }, [q]);
  const open = (r) => navigate(r.job ? `/admin/jobs/${r.job.id}/candidates/${r.id}` : `/admin/candidates/${r.id}`);

  return (
    <>
      <div className="ag-head">
        <div>
          <h1>{t('All callers')}</h1>
          <p>{t('Everyone who called your hiring line, for any job, including callers with no matching job yet.')}</p>
        </div>
        <div className="actions">
          <div className="fld" style={{ minWidth: 260 }}>
            <label htmlFor="q"><Search size={13} style={{ verticalAlign: -2 }} /> {t('Search')}</label>
            <input id="q" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Name or phone number')} />
          </div>
        </div>
      </div>
      <ErrorBox error={error} />
      {!rows && !error && <Loading />}
      {rows && rows.length > 0 && (
        <div className="chips-row" role="group" aria-label={t('Status')} style={{ marginBottom: 14 }}>
          <button className="chip-toggle" aria-pressed={!status} onClick={() => setStatus('')}>{t('Everyone')}<span className="c">{rows.length}</span></button>
          {[...new Set(rows.map((r) => r.status))].map((st) => (
            <button key={st} className="chip-toggle" aria-pressed={status === st} onClick={() => setStatus(st)}>{t(st)}<span className="c">{rows.filter((r) => r.status === st).length}</span></button>
          ))}
        </div>
      )}
      {rows && (
        <section className="card">
          {rows.length === 0 && <p className="card-sub" style={{ padding: 24 }}>{q ? t('No callers match that search.') : t('No callers yet.')}</p>}
          {rows.length > 0 && (
            <div className="tbl-wrap"><table className="tbl">
              <thead><tr><th>{t('Caller')}</th><th>{t('Job')}</th><th>{t('Status')}</th><th>{t('Called')}</th></tr></thead>
              <tbody>
                {rows.filter((r) => !status || r.status === status).map((r) => (
                  <tr key={r.id} className="click" onClick={() => open(r)}>
                    <td><span className="strong">{r.name}</span><div className="sub">{[r.language, r.area].filter(Boolean).join(' · ')}</div></td>
                    <td>
                      {r.job ? <><span className="num-tag" style={{ marginRight: 10 }}>{r.job.number}</span>{r.job.label}</> : <span className="card-sub" style={{ margin: 0 }}>{t('No job picked')}</span>}
                      {r.wanted && <div className="sub">{t('Wants {work} work', { work: r.wanted.split(', ').map((w) => (ROLE[w] ? t(ROLE[w]) : w)).join(', ')[t.lang === 'en' ? 'toLowerCase' : 'toString']() })}</div>}
                    </td>
                    <td><span className={`pill ${PILL[r.status] || 'rematched'}`}>{t(r.status)}</span></td>
                    <td>{ago(r.at)}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
        </section>
      )}
    </>
  );
}
