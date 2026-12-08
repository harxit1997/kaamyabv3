import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { api } from '../../api.js';
import Shell, { ErrorBox, Loading, inr, useAgency } from './Shell.jsx';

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

function JobsInner() {
  const { jobs, error, setJobs } = useAgencyJobs();
  const [tab, setTab] = useState('open');
  const navigate = useNavigate();
  const toggle = async (j) => {
    const updated = await api.post(`/admin/jobs/${j.id}/status`, { open: j.status !== 'open' });
    setJobs((list) => list.map((x) => (x.id === j.id ? { ...x, status: updated.status } : x)));
  };
  const list = (jobs || []).filter((j) => (tab === 'open' ? j.status === 'open' : j.status !== 'open'));
  return (
    <>
      <div className="ag-head">
        <div><h1>Jobs</h1><p>Every job has a 3-digit number. Callers never need it: the line asks where they live and what work they want, then reads matching jobs.</p></div>
        <div className="actions"><Link className="btn btn-black" to="/admin/jobs/new"><Plus size={17} /> New job</Link></div>
      </div>
      <ErrorBox error={error} />
      <div className="seg" role="group" aria-label="Job status">
        {['open', 'closed'].map((t) => <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>{t === 'open' ? 'Open' : 'Closed'}<span className="c">{(jobs || []).filter((j) => (t === 'open' ? j.status === 'open' : j.status !== 'open')).length}</span></button>)}
      </div>
      {!jobs && !error && <Loading />}
      {jobs && (
        <section className="card">
          <table className="tbl">
            <thead><tr><th>Job</th><th>Client</th><th className="r">Pay</th><th>Shift</th><th className="r">Calls</th><th className="r">Booked</th><th /></tr></thead>
            <tbody>
              {list.map((j) => (
                <tr key={j.id} className="click" onClick={() => navigate(`/admin/jobs/${j.id}/candidates`)}>
                  <td><span className="num-tag" style={{ marginRight: 12 }}>{j.number}</span>{j.roleEn} · {j.areaEn}</td>
                  <td>{j.client || ''}</td>
                  <td className="r">{inr(j.pay)}</td>
                  <td>{j.shiftEn}</td>
                  <td className="r">{j.applicants}</td>
                  <td className="r">{j.booked}</td>
                  <td className="r" style={{ whiteSpace: 'nowrap' }}>
                    {j.status === 'open' && <button className="link-accent" style={{ marginRight: 16 }} onClick={(e) => { e.stopPropagation(); navigate(`/admin/jobs/${j.id}/share`); }}>Get candidates</button>}
                    <button className="btn btn-white btn-sm" onClick={(e) => { e.stopPropagation(); toggle(j); }}>{j.status === 'open' ? 'Close' : 'Reopen'}</button>
                  </td>
                </tr>
              ))}
              {list.length === 0 && <tr><td colSpan={7} style={{ color: 'var(--muted)' }}>No {tab} jobs.</td></tr>}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}

export default function AgJobs() {
  return <Shell><JobsInner /></Shell>;
}
