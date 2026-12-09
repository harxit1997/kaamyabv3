import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Lock, PhoneCall } from 'lucide-react';
import { api } from '../../api.js';
import Shell, { ErrorBox, Loading, ago } from './Shell.jsx';
import { useAgencyJobs } from './AgJobs.jsx';

const LANG = { hi: 'Hindi', mr: 'Marathi', en: 'English' };
const JOIN = { today: 'Today', thisweek: 'This week', nextweek: 'Next week', later: 'Later' };
const LEVEL = { helper: 'Helper', skilled: 'Works on their own', head: 'Can lead a team' };
const WORK = { full_time: 'Full-time', daily: 'Daily wage', per_job: 'Per job' };
const UNIT = { month: 'a month', day: 'a day', job: 'a job' };
const rupees = (n) => `₹${Number(n).toLocaleString('en-IN')}`;

/** A short "How this works" note: numbered steps, then the rules in plain words. */
function HowItWorks({ steps, rules }) {
  return (
    <section className="note-box" aria-label="How this works">
      <h2>How this works</h2>
      <ol className="steps-list">{steps.map((s) => <li key={s}>{s}</li>)}</ol>
      {rules?.length > 0 && <ul className="rules">{rules.map((r) => <li key={r}>{r}</li>)}</ul>}
    </section>
  );
}

/** A percentage with a short bar under it (fit or intent; estimates). */
function Meter({ v, good }) {
  return <span className={`meter ${good ? 'good' : ''}`}><span className="mono">{v}%</span><span className="meter-bar"><span style={{ width: `${Math.max(0, Math.min(100, v))}%` }} /></span></span>;
}

export default function SoftLeads() {
  const [params, setParams] = useSearchParams();
  const mode = params.get('view') === 'trades' ? 'trades' : 'job';
  return (
    <Shell>
      <div className="ag-head">
        <div>
          <h1>Kaamyab leads</h1>
          <p>Workers who already called Kaamyab and said they want work. Kaamyab calls the ones you pick; you get their number when they say yes.</p>
        </div>
      </div>
      <div className="seg" role="group" aria-label="Kaamyab leads">
        <button aria-pressed={mode === 'job'} onClick={() => setParams({})}>For one of your jobs</button>
        <button aria-pressed={mode === 'trades'} onClick={() => setParams({ view: 'trades' })}>Skilled trades</button>
      </div>
      {mode === 'trades' ? <Trades /> : <ForJob />}
    </Shell>
  );
}

// ------------------------------------------------------------------ for a job

function ForJob() {
  const { jobs } = useAgencyJobs();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [summary, setSummary] = useState(null);
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('network');
  const [picked, setPicked] = useState([]);
  const [focus, setFocus] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { api.get('/admin/leads/summary').then(setSummary).catch((e) => setError(e.message)); }, []);
  // Open on the job asked for, else the open job with the most workers to call.
  const jobId = params.get('job') || summary?.[0]?.jobId || null;
  const job = (jobs || []).find((j) => j.id === jobId);

  useEffect(() => {
    if (!jobId) return;
    setD(null); setPicked([]); setFocus(null);
    api.get(`/admin/jobs/${jobId}/soft-leads`).then((x) => {
      setD(x);
      const first = x.own.length || !x.network.length ? 'own' : 'network';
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
  const label = (s) => {
    const j = (jobs || []).find((x) => x.id === s.jobId);
    const n = s.own + s.network;
    return `${s.number} · ${j ? `${j.roleEn} · ${j.areaEn}` : ''} (${n ? `${n} to call` : 'nobody yet'})`;
  };

  return (
    <>
      <ErrorBox error={error} />
      {(!jobs || !summary) && !error && <Loading />}
      {summary && summary.length === 0 && <p className="card-sub">You have no open jobs. Add a job first; Kaamyab then finds past callers who fit it.</p>}
      {summary && summary.length > 0 && (
        <>
          <div className="lead-bar">
            <div className="fld">
              <label htmlFor="job-pick">Find workers for</label>
              <select id="job-pick" value={jobId || ''} onChange={(e) => setParams({ job: e.target.value })}>
                {summary.map((s) => <option key={s.jobId} value={s.jobId}>{label(s)}</option>)}
              </select>
            </div>
            {d && (
              <div className="seg" role="group" aria-label="Who to show" style={{ margin: 0 }}>
                <button aria-pressed={tab === 'own'} onClick={() => { setTab('own'); setPicked([]); }}>Your past callers<span className="c">{d.own.length}</span></button>
                <button aria-pressed={tab === 'network'} onClick={() => { setTab('network'); setPicked([]); }}>Callers of other agencies<span className="c">{d.network.length}</span></button>
              </div>
            )}
          </div>
          {jobId && !d && !error && <Loading />}
          {d && (
            <div className="grid-2">
              <div>
                <section className="card">
                  <table className="tbl">
                    <thead><tr><th style={{ width: 40 }} /><th>Worker</th><th>Lives in</th><th className="r" title="How many of this job's must-haves they meet, from their last call">Fit</th><th className="r" title="How keen they sounded on their last call">Intent</th><th className="r" title="The last time they spoke to Kaamyab and said they want work">Last checked in</th></tr></thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.id} className={`click ${f?.id === r.id ? 'sel' : ''}`} onClick={() => setFocus(r.id)}>
                          <td><input type="checkbox" className="chk" aria-label={`Pick ${r.name}`} checked={picked.includes(r.id)} onChange={() => toggle(r.id)} onClick={(e) => e.stopPropagation()} /></td>
                          <td><div>{r.name}</div><div className="sub">{r.roles.join(', ')}{r.experience ? ` · ${r.experience} years` : ''}</div></td>
                          <td><div>{r.area}{r.km !== null ? ` · ${r.km} km` : ''}</div><div className="sub">{r.languages.map((l) => LANG[l]).join(', ')}</div></td>
                          <td className="r"><Meter v={r.fit} good={r.fit === 100} /></td>
                          <td className="r"><Meter v={r.intent} /></td>
                          <td className="r">{ago(r.lastActive)}</td>
                        </tr>
                      ))}
                      {rows.length === 0 && (
                        <tr><td colSpan={6} style={{ color: 'var(--muted)' }}>
                          {tab === 'own' ? 'None of your past callers fit this job right now.' : 'Nobody from other agencies fits this job right now.'}
                          {d[tab === 'own' ? 'network' : 'own'].length > 0 && ` Try ${tab === 'own' ? 'Callers of other agencies' : 'Your past callers'}.`}
                        </td></tr>
                      )}
                    </tbody>
                  </table>
                  <p className="tbl-foot">Best fit first. Fit: how many of this job's must-haves they meet. Intent: how keen they sounded. Both are estimates from their last call.</p>
                </section>
                <HowItWorks
                  steps={['Tick the workers you like.', `Kaamyab calls each one about job ${job?.number || ''} and asks this job's questions.`, 'If they say yes, they appear in the job\'s applications with their number and full call.']}
                  rules={[
                    'Only workers who agreed to be called about other jobs, and who checked in during the last 30 days.',
                    `Anyone in a job right now is never shown${d.hiddenPlaced ? ` (${d.hiddenPlaced} hidden today)` : ''}.`,
                    'No answer, or not interested: nothing is used from your pack.',
                  ]}
                />
              </div>

              {f ? (
                <section className="card card-pad lead-side">
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}><h2 style={{ fontSize: 24 }}>{f.name}</h2><span className={`src-tag ${f.source === 'network' ? 'net' : ''}`}>{f.source === 'network' ? 'Called another agency' : 'Called you before'}</span></div>
                  <div className="card-sub">{f.roles.join(', ')}{f.experience ? ` · ${f.experience} years` : ''}</div>
                  <div className="kv">
                    <div><span className="k">Lives in</span><span className="v">{f.area}{f.km !== null ? `, ${f.km} km from ${job?.areaEn}` : ''}</span></div>
                    <div><span className="k">Fit for job {job?.number}</span><span className="v">{f.fit}%, {f.fitDetail}</span></div>
                    <div><span className="k">Intent</span><span className="v">{f.intent}%{f.intentDetail ? `: ${f.intentDetail.charAt(0).toLowerCase()}${f.intentDetail.slice(1)}` : ''}</span></div>
                    <div><span className="k">Last checked in</span><span className="v">{ago(f.lastActive)}</span></div>
                    <div><span className="k">Phone number</span><span className="v hint-line" style={{ justifyContent: 'flex-end' }}><Lock size={14} /> After they say yes</span></div>
                    <div><span className="k">From your pack</span><span className="v">{f.source === 'network' ? '2 candidates' : '1 candidate'}, only if shortlisted</span></div>
                  </div>
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 18 }}>
                    <button className="btn btn-black" style={{ flex: 1 }} disabled={busy || picked.length === 0} onClick={() => request(picked)}>{picked.length ? `Call ${picked.length} ticked` : 'Tick workers to call'}</button>
                    <button className="btn btn-white" disabled={busy} onClick={() => request([f.id])}>Call {first} only</button>
                  </div>
                </section>
              ) : <div />}
            </div>
          )}
        </>
      )}
    </>
  );
}

// ------------------------------------------------------------------ skilled trades

const initials = (name) => name.replace('.', '').split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
const SOON = new Set(['today', 'thisweek']);

/**
 * Barbers, cooks, carpenters, plumbers, electricians who called Kaamyab and want work. Each card shows
 * what an employer decides on (skills, level, tools, last job, pay, when they can start); the full
 * name, number and call recording unlock when the worker says yes to the agency's job.
 */
function Trades() {
  const { jobs } = useAgencyJobs();
  const navigate = useNavigate();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [trade, setTrade] = useState('');
  const [busy, setBusy] = useState('');
  useEffect(() => { api.get('/admin/trades').then(setD).catch((e) => setError(e.message)); }, []);
  const rows = (d?.workers || []).filter((w) => !trade || w.tradeKeys.includes(trade));
  const jobFor = (w) => (jobs || []).find((j) => j.id === w.jobId);
  const ask = async (w) => {
    setBusy(w.id); setError('');
    try {
      await api.post(`/admin/jobs/${w.jobId}/lead-requests`, { workerIds: [w.id] });
      navigate(`/admin/jobs/${w.jobId}/lead-requests`);
    } catch (e) { setError(e.message); setBusy(''); }
  };
  const soon = rows.filter((w) => SOON.has(w.joinKey)).length;
  const tradeWord = (w) => w.trade.split(',')[0].toLowerCase();
  const tradeName = trade ? d?.trades.find((t) => t.key === trade)?.name.toLowerCase() : null;

  return (
    <>
      <ErrorBox error={error} />
      {!d && !error && <Loading />}
      {d && (
        <>
          <div className="lead-bar">
            <div className="chips-row" role="group" aria-label="Trade">
              <button className="chip-toggle" aria-pressed={!trade} onClick={() => setTrade('')}>All trades<span className="c">{d.workers.length}</span></button>
              {d.trades.map((t) => <button key={t.key} className="chip-toggle" aria-pressed={trade === t.key} onClick={() => setTrade(t.key)}>{t.name}<span className="c">{t.count}</span></button>)}
            </div>
          </div>
          {rows.length > 0 && (
            <p className="trade-sum">
              <b>{rows.length} {tradeName ? `${tradeName}${rows.length > 1 ? 's' : ''}` : `skilled worker${rows.length > 1 ? 's' : ''}`}</b> want work in Pune
              {soon ? `, ${soon} can start this week` : ''}. Everyone here spoke to Kaamyab in the last 30 days.
            </p>
          )}
          {rows.length === 0 && <p className="card-sub">Nobody in this trade has checked in during the last 30 days.</p>}

          <div className="trade-list">
            {rows.map((w) => {
              const j = jobFor(w);
              return (
                <article key={w.id} className="trade-card card">
                  <div className="tc-main">
                    <div className="tc-who">
                      <span className="av av-navy">{initials(w.name)}</span>
                      <div>
                        <div className="tc-name">{w.name}{w.phoneChecked && <span className="check-badge" style={{ marginLeft: 10 }}><PhoneCall size={12} /> Phone checked</span>}</div>
                        <div className="sub">{[w.trade, w.experience ? `${w.experience} years` : null, LEVEL[w.level]].filter(Boolean).join(' · ')}</div>
                      </div>
                    </div>
                    {(w.skills || w.tools) && (
                      <div className="tc-skills">
                        {(w.skills || '').split(/,\s*|;\s*/).filter((s) => s && !/own tools/i.test(s)).map((s) => <span key={s} className="skill">{s.charAt(0).toUpperCase() + s.slice(1)}</span>)}
                        {w.tools && <span className="skill tools">Own tools</span>}
                      </div>
                    )}
                    <dl className="tc-facts">
                      <div><dt>Last worked</dt><dd>{w.lastPlace || 'Not said'}</dd></div>
                      <div><dt>Lives in</dt><dd>{w.area}{w.travelKm ? `, travels up to ${w.travelKm} km` : ''}</dd></div>
                      <div><dt>Can start</dt><dd>{[JOIN[w.joinKey], WORK[w.workType]].filter(Boolean).join(' · ') || 'Not said'}</dd></div>
                      <div><dt>Also</dt><dd>{[w.age ? `${w.age} years old` : null, w.aadhaar ? 'Has Aadhaar' : null, w.languages.map((l) => LANG[l]).join(', ')].filter(Boolean).join(' · ')}</dd></div>
                    </dl>
                  </div>
                  <div className="tc-side">
                    <div className="tc-pay mono">{w.expectedPay ? rupees(w.expectedPay) : '–'}</div>
                    <div className="sub">{w.expectedPay ? `expects ${UNIT[w.payUnit] || 'a month'}` : 'Pay not said'}</div>
                    <div className="sub" style={{ marginTop: 6 }}>Checked in {ago(w.lastActive)}</div>
                    <div style={{ marginTop: 'auto', paddingTop: 14 }}>
                      {w.asked ? <span className="card-sub">Kaamyab has called them for you</span>
                        : j ? <button className="btn btn-black" style={{ width: '100%' }} disabled={busy === w.id} onClick={() => ask(w)}>Call about job {j.number}</button>
                          : <Link className="btn btn-white" style={{ width: '100%' }} to="/admin/jobs/new">Add a {tradeWord(w)} job</Link>}
                    </div>
                  </div>
                  <div className="tc-lock"><Lock size={13} /> When they say yes to your job you get their full name, phone number and the call recording.</div>
                </article>
              );
            })}
          </div>

          <HowItWorks
            steps={['Find a worker you like.', 'Kaamyab calls them about your job and asks its questions. You need an open job for that trade; adding one takes two minutes.', 'If they say yes, you get their full name, number and the call, in that job\'s applications.']}
            rules={[
              'Phone checked: they called Kaamyab from their own number.',
              'Skills, past work and documents are what they told Kaamyab. Meet them, see their work and check their Aadhaar before they start.',
              'No answer, or not interested: nothing is used from your pack.',
            ]}
          />
        </>
      )}
    </>
  );
}
