import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../api.js';
import { setCallAuth } from '../../callAuth.js';
import Shell, { ErrorBox, Loading, ago } from './Shell.jsx';

const WHAT = {
  accepted: ['Said yes, interviewed', 'ok'],
  calling: ['Calling now', 'warn'],
  declined: ['Not interested in this job', ''],
  no_answer: ['No answer', ''],
  placed: ['Already working', ''],
};

export default function LeadRequests() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api.get(`/admin/jobs/${id}/lead-requests`).then(setD).catch((e) => setError(e.message)); }, [id]);

  // Demo: with no phone line set up, take the lead's call in the browser, as the worker would.
  const play = async (lr) => {
    try {
      const r = await api.post(`/admin/lead-requests/${lr.id}/play`);
      setCallAuth(r.id, r.token);
      navigate(`/line/${r.id}`);
    } catch (e) { setError(e.message); }
  };
  const list = d?.list || [];
  const count = (s) => list.filter((l) => (Array.isArray(s) ? s.includes(l.status) : l.status === s)).length;

  return (
    <Shell>
      <ErrorBox error={error} />
      {!d && !error && <Loading />}
      {d && (
        <>
          <div className="ag-head">
            <div><div className="crumb"><span className="num-tag">{d.job.number}</span>{d.job.label}</div><h1>Calls to past callers</h1></div>
            <div className="actions"><Link className="btn btn-white" to={`/admin/leads?job=${id}`}>Request more leads</Link></div>
          </div>
          <div className="kpis">
            <div className="kpi"><div className="k">Requested</div><div className="v">{list.length}</div><div className="s">Leads for job {d.job.number}</div></div>
            <div className="kpi"><div className="k">Said yes</div><div className="v">{count('accepted')}</div><div className="s">Numbers unlocked for you</div></div>
            <div className="kpi"><div className="k">Still calling</div><div className="v">{count('calling')}</div><div className="s">Up to 3 tries in 48 hours</div></div>
            <div className="kpi"><div className="k">No charge</div><div className="v">{count(['declined', 'no_answer', 'placed'])}</div><div className="s">No answer, not interested or in a job</div></div>
          </div>
          <section className="card">
            <table className="tbl">
              <thead><tr><th>Worker</th><th>What happened on the call</th><th>Phone number</th><th className="r">From your pack</th></tr></thead>
              <tbody>
                {list.map((l) => {
                  const [what, tone] = WHAT[l.status] || [l.status, ''];
                  const sub = l.status === 'accepted' ? `Fit ${l.fit ?? '–'}% · intent ${l.intent ?? '–'}% · ${ago(l.at)}`
                    : l.status === 'calling' ? `Try ${Math.min(3, l.tries + 1)} of 3`
                      : l.status === 'no_answer' ? `${l.tries} tries in 48 hours`
                        : l.status === 'declined' ? 'Still open to other jobs' : '';
                  return (
                    <tr key={l.id}>
                      <td><div>{l.name}</div><div className="sub">{l.area}{l.km !== null ? ` · ${l.km} km` : ''}</div></td>
                      <td><div><span className={`dot ${tone}`} />{what}</div><div className="sub" style={{ marginLeft: 16 }}>{sub}</div></td>
                      <td>{l.phone ? <span className="mono">{l.phone.replace(/(\d{5})(\d{5})/, '$1 $2')}</span> : <span className="card-sub">Locked</span>}
                        {l.status === 'calling' && <button className="link-accent" style={{ marginLeft: 14 }} onClick={() => play(l)}>Play the call (demo)</button>}
                        {l.status === 'accepted' && l.candidateId && <Link className="link-accent" style={{ marginLeft: 14 }} to={`/admin/jobs/${id}/candidates/${l.candidateId}`}>Scorecard</Link>}
                      </td>
                      <td className="r">{l.status === 'accepted' ? (l.charged ? '2 candidates if shortlisted' : '1 candidate if shortlisted') : l.status === 'calling' ? '–' : 'Nothing'}</td>
                    </tr>
                  );
                })}
                {list.length === 0 && <tr><td colSpan={4} style={{ color: 'var(--muted)' }}>No lead requests for this job yet.</td></tr>}
              </tbody>
            </table>
          </section>
          <div className="banner">
            <div>Workers who said yes now appear in <b>Candidates</b> for job {d.job.number} with their full scorecard</div>
            <Link className="btn btn-white" to={`/admin/jobs/${id}/candidates`}>Open candidates</Link>
          </div>
        </>
      )}
    </Shell>
  );
}
