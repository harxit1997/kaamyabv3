import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { api } from '../../api.js';
import Shell, { ErrorBox, JobSelect, Loading, ago } from './Shell.jsx';
import { useAgencyJobs } from './AgJobs.jsx';

const LANG = { hi: 'Hindi', mr: 'Marathi', en: 'English' };

export default function SoftLeads() {
  return <Shell><Inner /></Shell>;
}

function Inner() {
  const { jobs } = useAgencyJobs();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const open = (jobs || []).filter((j) => j.status === 'open' && Number(j.number) >= 214);
  const jobId = params.get('job') || open[0]?.id || null;
  const job = (jobs || []).find((j) => j.id === jobId);
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('network');
  const [picked, setPicked] = useState([]);
  const [focus, setFocus] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!jobId) return;
    setD(null); setPicked([]); setFocus(null);
    api.get(`/admin/jobs/${jobId}/soft-leads`).then((x) => {
      setD(x);
      const first = x.network.length ? 'network' : 'own';
      setTab(first);
      setPicked(x[first].filter((r) => r.fit === 100).slice(0, 3).map((r) => r.id));
    }).catch((e) => setError(e.message));
  }, [jobId]);

  const rows = d ? d[tab] : [];
  const f = rows.find((r) => r.id === focus) || rows[0];
  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const request = async (ids) => {
    setBusy(true); setError('');
    try {
      await api.post(`/admin/jobs/${jobId}/lead-requests`, { workerIds: ids });
      navigate(`/admin/jobs/${jobId}/lead-requests`);
    } catch (e) { setError(e.message); setBusy(false); }
  };
  const first = f?.name?.split(' ')[0];

  return (
    <>
      <div className="ag-head">
        <div>
          {job && <div className="crumb"><span className="num-tag">{job.number}</span>{job.roleEn} · {job.areaEn}</div>}
          <h1>More candidates</h1>
          <p>Workers Kaamyab has already interviewed who agreed to calls about other jobs. Pick the ones you like: Kaamyab calls each one about this job. Their number unlocks only if they say yes. Anyone in a job right now is never shown.</p>
        </div>
        {jobs && open.length > 0 && <JobSelect jobs={open} value={jobId} onChange={(v) => setParams({ job: v })} />}
      </div>
      <ErrorBox error={error} />
      {(!jobs || (jobId && !d)) && !error && <Loading />}
      {d && (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div className="seg" role="group" aria-label="Lead source">
              <button aria-pressed={tab === 'own'} onClick={() => { setTab('own'); setPicked([]); }}>Your past callers<span className="c">{d.own.length}</span><span className="est">count as 1</span></button>
              <button aria-pressed={tab === 'network'} onClick={() => { setTab('network'); setPicked([]); }}>Kaamyab network<span className="c">{d.network.length}</span><span className="est" style={{ color: 'var(--accent-ink)' }}>count as 2</span></button>
            </div>
            <span className="hint-line" style={{ marginBottom: 18 }}><Lock size={15} /> {d.hiddenPlaced} workers hidden because they are in a job</span>
          </div>
          <div className="grid-2">
            <section className="card">
              <table className="tbl">
                <thead><tr><th style={{ width: 40 }} /><th>Worker</th><th>Area</th><th className="r">Fit</th><th className="r">Intent</th><th className="r">Last active</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className={`click ${f?.id === r.id ? 'sel' : ''}`} onClick={() => setFocus(r.id)}>
                      <td><input type="checkbox" className="chk" aria-label={`Pick ${r.name}`} checked={picked.includes(r.id)} onChange={() => toggle(r.id)} onClick={(e) => e.stopPropagation()} /></td>
                      <td><div>{r.name}</div><div className="sub">{r.roles.join(', ')}{r.experience ? ` · ${r.experience} years` : ''}</div></td>
                      <td><div>{r.area}{r.km !== null ? ` · ${r.km} km` : ''}</div><div className="sub">{r.languages.map((l) => LANG[l]).join(', ')}</div></td>
                      <td className="r">{r.fit}%</td>
                      <td className="r">{r.intent}%</td>
                      <td className="r">{ago(r.lastActive)}</td>
                    </tr>
                  ))}
                  {rows.length === 0 && <tr><td colSpan={6} style={{ color: 'var(--muted)' }}>No matching workers right now.</td></tr>}
                </tbody>
              </table>
              <p className="card-sub" style={{ padding: '14px 24px 18px', margin: 0, borderTop: '1px solid var(--border)' }}>Showing {rows.length} {tab === 'network' ? 'workers from other agencies' : 'of your past callers'}, ranked by fit, then intent. Fit and intent are estimates from the last call.</p>
            </section>

            {f && (
              <section className="card card-pad lead-side">
                <div style={{ display: 'flex', justifyContent: 'space-between' }}><h2 style={{ fontSize: 24 }}>{f.name}</h2><span style={{ color: 'var(--accent-ink)', fontSize: 14 }}>{f.source === 'network' ? 'Network' : 'Your caller'}</span></div>
                <div className="card-sub">{f.roles.join(', ')}{f.experience ? ` · ${f.experience} years` : ''}</div>
                <div className="kv">
                  <div><span className="k">Lives in</span><span className="v">{f.area}{f.km !== null ? `, ${f.km} km from ${job?.areaEn}` : ''}</span></div>
                  <div><span className="k">Fit for job {job?.number}</span><span className="v">{f.fit}%, {f.fitDetail}</span></div>
                  <div><span className="k">Intent</span><span className="v">{f.intent}%{f.intentDetail ? `: ${f.intentDetail.charAt(0).toLowerCase()}${f.intentDetail.slice(1)}` : ''}</span></div>
                  <div><span className="k">Said they are looking</span><span className="v">{ago(f.lastActive)}</span></div>
                  <div><span className="k">Phone number</span><span className="v hint-line"><Lock size={14} /> Unlocks when they say yes</span></div>
                </div>
                <h2 style={{ fontSize: 16, marginTop: 18 }}>What happens next</h2>
                <ol className="steps-list">
                  <li>Kaamyab calls {first} about job {job?.number}</li>
                  <li>If they want it, they answer the job's questions on that call</li>
                  <li>Their number and scorecard unlock for you</li>
                </ol>
                <div className="pack"><b>{tab === 'network' ? 'Counts as 2 candidates from your pack' : 'Counts as 1 candidate from your pack'}</b>Only if they say yes and are shortlisted for this job. No answer, not interested or already working costs nothing.</div>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 14 }}>
                  <button className="btn btn-black" style={{ flex: 1 }} disabled={busy || picked.length === 0} onClick={() => request(picked)}>Call {picked.length} selected</button>
                  <button className="btn btn-white" disabled={busy} onClick={() => request([f.id])}>Call {first} only</button>
                </div>
              </section>
            )}
          </div>
        </>
      )}
    </>
  );
}
