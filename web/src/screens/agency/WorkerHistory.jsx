import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ChevronLeft, Lock } from 'lucide-react';
import { api } from '../../api.js';
import Shell, { ErrorBox, Loading, ago, clock, dayMonth, inr } from './Shell.jsx';
import { fmtPhone } from './Candidates.jsx';
import { useT } from './lang.jsx';

// How a Kaamyab call for the agency went (lead_requests.status), with its dot colour.
export const CALL = {
  calling: ['Calling now', 'warn'],
  accepted: ['Said yes', 'ok'],
  declined: ['Said no to this job', ''],
  no_answer: ['No answer', ''],
  placed: ['Already working', ''],
};
// How a call the worker made to one of the agency's jobs went (candidates.status).
const APPLIED = {
  fit: ['Shortlisted', 'ok'], rematched: ['Shortlisted (other job)', 'ok'], review: ['Needs review', 'warn'],
  callback: ['Call back', 'warn'], calling: ['Calling', 'warn'], on_call: ['On the call', 'warn'], not_fit: ['Not fit', ''],
};
const WORKER = { available: 'Looking for work', interviewing: 'Interviewing', placed: 'In a job', not_looking: 'Not looking for work' };
const LANG = { hi: 'Hindi', mr: 'Marathi', en: 'English' };

/** One worker's history with this agency: every call either way, and jobs they joined. */
export default function WorkerHistory() {
  return <Shell><Inner /></Shell>;
}

function Inner() {
  const t = useT();
  const { id } = useParams();
  const navigate = useNavigate();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { setD(null); api.get(`/admin/workers/${id}/history`).then(setD).catch((e) => setError(e.message)); }, [id]);
  // Back to the screen they came from; opened from a link in a new tab, back to Kaamyab leads.
  const back = () => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/admin/leads'));
  const backBtn = <button type="button" className="back-pill" style={{ marginBottom: 16 }} onClick={back}><ChevronLeft size={18} /> {t('Back')}</button>;

  if (!d) return <>{backBtn}<ErrorBox error={error} />{!error && <Loading />}</>;
  const w = d.worker;
  const when = (ms) => (ms ? `${dayMonth(ms)}, ${clock(ms)}` : '–');

  return (
    <>
      {backBtn}
      <ErrorBox error={error} />
      <div className="ag-head">
        <div>
          <div className="crumb">{t('Worker history')}</div>
          <h1>{w.name}</h1>
          <div className="card-sub">{[w.roles.join(', '), w.experience ? t(w.experience === 1 ? '1 year' : '{n} years', { n: w.experience }) : null, w.area].filter(Boolean).join(' · ')}</div>
        </div>
        <span className={`src-tag ${w.source === 'network' ? 'net' : ''}`}>{w.source === 'network' ? t('Called another agency') : t('Called you before')}</span>
      </div>

      <div className="kpis">
        <div className="kpi"><div className="k">{t('Kaamyab called for you')}</div><div className="v">{d.counts.weCalled}</div><div className="s">{t('Calls you asked for')}</div></div>
        <div className="kpi"><div className="k">{t('Said yes')}</div><div className="v">{d.counts.saidYes}</div><div className="s">{t('To one of your jobs')}</div></div>
        <div className="kpi"><div className="k">{t('Called your jobs')}</div><div className="v">{d.counts.theyCalled}</div><div className="s">{t('Calls they made themselves')}</div></div>
        <div className="kpi"><div className="k">{t('Joined')}</div><div className="v">{d.counts.joined}</div><div className="s">{t('Your jobs only')}</div></div>
      </div>

      <div className="grid-2">
        <section className="card">
          <table className="tbl">
            <thead><tr><th>{t('When')}</th><th>{t('What happened')}</th><th>{t('Job')}</th><th>{t('Result')}</th></tr></thead>
            <tbody>
              {d.events.map((e) => {
                const [label, tone] = e.kind === 'we_called' ? CALL[e.status] || [e.status, '']
                  : e.kind === 'joined' ? (e.status === 'working' ? ['Working there now', 'ok'] : ['Left the job', ''])
                    : e.decision === 'joined' ? ['Joined', 'ok'] : APPLIED[e.status] || [e.status, ''];
                const known = e.kind === 'we_called' ? !!CALL[e.status] : e.kind === 'joined' || e.decision === 'joined' || !!APPLIED[e.status];
                const sub = e.kind === 'we_called'
                  ? (e.status === 'calling' ? t('Try {n} of 3', { n: Math.min(3, (e.tries || 0) + 1) }) : e.tries > 1 ? t('{n} tries', { n: e.tries }) : '')
                  : e.fit !== null ? t('Fit {fit}% · intent {intent}%', { fit: e.fit, intent: e.intent ?? '–' }) : '';
                return (
                  <tr key={`${e.kind}-${e.id}`}>
                    <td><div>{when(e.at)}</div>{e.updatedAt && e.updatedAt !== e.at && <div className="sub">{t('Updated {ago}', { ago: ago(e.updatedAt) })}</div>}</td>
                    <td>{e.kind === 'we_called' ? t('Kaamyab called them for you') : e.kind === 'joined' ? t('Joined your job') : t('They called about your job')}</td>
                    <td>{e.job ? <><div>{t('Job ID: {num}', { num: e.job.number })}</div><div className="sub">{e.job.role} · {e.job.area}</div></> : '–'}</td>
                    <td>
                      <div><span className={`dot ${tone}`} />{known ? t(label) : label}</div>
                      {sub && <div className="sub" style={{ marginLeft: 16 }}>{sub}</div>}
                      {e.candidateId && e.job && <Link className="link-accent" to={`/admin/jobs/${e.job.id}/candidates/${e.candidateId}`}>{t('Scorecard')}</Link>}
                    </td>
                  </tr>
                );
              })}
              {d.events.length === 0 && <tr><td colSpan={4} style={{ color: 'var(--muted)' }}>{t('No calls with your agency yet. Select them on Kaamyab leads to have Kaamyab call them.')}</td></tr>}
            </tbody>
          </table>
          <p className="tbl-foot">{t('Newest first. Only calls about your own jobs are shown.')}</p>
        </section>

        <section className="card card-pad lead-side">
          <h2 style={{ fontSize: 20 }}>{t('Profile')}</h2>
          <div className="kv">
            <div><span className="k">{t('Phone number')}</span><span className="v">{w.phone ? <span className="mono">{fmtPhone(w.phone)}</span> : <span className="hint-line" style={{ justifyContent: 'flex-end' }}><Lock size={14} /> {t('After they say yes')}</span>}</span></div>
            <div><span className="k">{t('Right now')}</span><span className="v">{WORKER[w.status] ? t(WORKER[w.status]) : w.status}</span></div>
            <div><span className="k">{t('Lives in')}</span><span className="v">{w.area || t('Not said')}</span></div>
            <div><span className="k">{t('Languages')}</span><span className="v">{w.languages.map((l) => t(LANG[l])).join(', ') || '–'}</span></div>
            <div><span className="k">{t('Expected pay')}</span><span className="v">{w.expectedPay ? inr(w.expectedPay) : t('Not said')}</span></div>
            <div><span className="k">{t('Calls about other jobs')}</span><span className="v">{w.consent === true ? t('Agreed') : w.consent === false ? t('Said no') : t('Not asked')}</span></div>
            <div><span className="k">{t('First called Kaamyab')}</span><span className="v">{dayMonth(w.firstSeen)}</span></div>
            <div><span className="k">{t('Last checked in')}</span><span className="v">{ago(w.lastActive)}</span></div>
          </div>
        </section>
      </div>
    </>
  );
}
