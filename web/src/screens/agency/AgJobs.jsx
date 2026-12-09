import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { api } from '../../api.js';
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

const day = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const dates = (j) => (j.endDate && j.endDate !== j.startDate ? `${day(j.startDate)} to ${day(j.endDate)}` : day(j.startDate));
const startsIn = (n) => (n === null ? '' : n < 0 ? 'Started' : n === 0 ? 'Starts today' : n === 1 ? 'Starts tomorrow' : `Starts in ${n} days`);

function Bar({ value, of }) {
  const pct = of ? Math.min(100, Math.round((value / of) * 100)) : 0;
  return <div className="bar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></div>;
}

function LongTerm({ rows, open, onClose }) {
  if (!rows.length) return <p className="card-sub">No long-term jobs open. Add one with New job.</p>;
  return (
    <section className="card">
      <table className="tbl">
        <thead><tr><th>Job</th><th className="r">New</th><th className="r">Shortlisted</th><th className="r">Needs review</th><th className="r">Interviews</th><th style={{ width: 170 }}>Filled</th><th className="r">Last call</th><th /></tr></thead>
        <tbody>
          {rows.map((j) => (
            <tr key={j.id} className="click" onClick={() => open(j)}>
              <td><div><span className="num-tag" style={{ marginRight: 10 }}>{j.number}</span>{j.label}</div><div className="sub">{[j.client, j.pay].filter(Boolean).join(' · ')}</div>{j.warning && <div className="sub" style={{ color: 'var(--warn-ink, #8a5a00)' }}>{j.warning}</div>}</td>
              <td className="r">{j.newCalls ? <span className="badge-new">{j.newCalls}</span> : <span className="faint">0</span>}</td>
              <td className="r">{j.shortlisted}</td>
              <td className="r">{j.review}</td>
              <td className="r">{j.interviews}</td>
              <td><div className="mono" style={{ fontSize: 13, marginBottom: 6 }}>{j.filled} of {j.openings}</div><Bar value={j.filled} of={j.openings} /></td>
              <td className="r">{j.lastCall ? ago(j.lastCall) : 'No calls yet'}</td>
              <td className="r" style={{ whiteSpace: 'nowrap' }}><button className="btn btn-white btn-sm" onClick={(e) => { e.stopPropagation(); onClose(j); }}>Close</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function ShortTerm({ rows, open, navigate }) {
  if (!rows.length) return <p className="card-sub">No short-term jobs. For an event or cover during festivals, choose Short-term or One event in New job.</p>;
  return (
    <div className="st-grid">
      {rows.map((j) => (
        <section key={j.id} className="card card-pad click" onClick={() => open(j)}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
            <div><span className="num-tag" style={{ marginRight: 8 }}>{j.number}</span><b>{j.label}</b></div>
            <span className={`st-when ${j.startsIn !== null && j.startsIn <= 2 ? 'soon' : ''}`}>{startsIn(j.startsIn)}</span>
          </div>
          <div className="card-sub" style={{ marginTop: 6 }}>{[dates(j), j.client, j.pay].filter(Boolean).join(' · ')}</div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: 16 }}>
            <span className="mono" style={{ fontSize: 28 }}>{j.confirmed}</span><span className="card-sub">of {j.openings} said yes</span>
          </div>
          <Bar value={j.confirmed} of={j.openings} />
          <div className="card-sub" style={{ marginTop: 12 }}>{j.newCalls ? `${j.newCalls} new · ` : ''}{j.review} to review · {j.calls} calls</div>
          {j.confirmed < j.openings && (
            <button className="btn btn-white btn-sm" style={{ marginTop: 14 }} onClick={(e) => { e.stopPropagation(); navigate(`/admin/leads?job=${j.id}`); }}>
              Find {j.openings - j.confirmed} more on Kaamyab
            </button>
          )}
        </section>
      ))}
    </div>
  );
}

function JobsInner() {
  const agency = useAgency();
  const navigate = useNavigate();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('long');
  const load = () => api.get('/admin/board').then(setD).catch((e) => setError(e.message));
  useEffect(() => { if (agency) load(); }, [agency]); // eslint-disable-line react-hooks/exhaustive-deps
  const open = (j) => navigate(`/admin/jobs/${j.id}/candidates`);
  const setStatus = async (j, isOpen) => { await api.post(`/admin/jobs/${j.id}/status`, { open: isOpen }); load(); };
  const TABS = [['long', 'Long-term'], ['short', 'Short-term'], ['closed', 'Closed']];

  return (
    <>
      <div className="ag-head">
        <div><h1>Jobs</h1><p>Open a job to see its applications. New counts calls since you last opened it.</p></div>
        <div className="actions"><Link className="btn btn-black" to="/admin/jobs/new"><Plus size={17} /> New job</Link></div>
      </div>
      <ErrorBox error={error} />
      {!d && !error && <Loading />}
      {d && (
        <>
          <div className="seg" role="group" aria-label="Jobs">
            {TABS.map(([k, l]) => <button key={k} aria-pressed={tab === k} onClick={() => setTab(k)}>{l}<span className="c">{d[k].length}</span></button>)}
          </div>
          {tab === 'long' && <LongTerm rows={d.long} open={open} onClose={(j) => setStatus(j, false)} />}
          {tab === 'short' && <ShortTerm rows={d.short} open={open} navigate={navigate} />}
          {tab === 'closed' && (
            <section className="card">
              <table className="tbl">
                <thead><tr><th>Job</th><th>Kind</th><th className="r">Calls</th><th className="r">Filled</th><th /></tr></thead>
                <tbody>
                  {d.closed.map((j) => (
                    <tr key={j.id} className="click" onClick={() => open(j)}>
                      <td><span className="num-tag" style={{ marginRight: 10 }}>{j.number}</span>{j.label}<div className="sub">{j.client}</div></td>
                      <td>{j.term === 'short' ? `Short-term · ${dates(j)}` : 'Long-term'}</td>
                      <td className="r">{j.calls}</td>
                      <td className="r">{j.filled} of {j.openings}</td>
                      <td className="r"><button className="btn btn-white btn-sm" onClick={(e) => { e.stopPropagation(); setStatus(j, true); }}>Reopen</button></td>
                    </tr>
                  ))}
                  {!d.closed.length && <tr><td colSpan={5} style={{ color: 'var(--muted)' }}>No closed jobs.</td></tr>}
                </tbody>
              </table>
            </section>
          )}
        </>
      )}
    </>
  );
}

export default function AgJobs() {
  return <Shell><JobsInner /></Shell>;
}
