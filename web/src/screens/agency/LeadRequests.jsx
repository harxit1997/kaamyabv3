import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../../api.js';
import ConfirmCall from './ConfirmCall.jsx';
import Shell, { ErrorBox, Loading, ago } from './Shell.jsx';
import { useT } from './lang.jsx';

const WHAT = {
  accepted: ['Said yes: wants this job', 'ok'],
  calling: ['Calling now', 'warn'],
  declined: ['Not interested in this job', ''],
  no_answer: ['No answer', ''],
  placed: ['Already working', ''],
};

// Why the phone call could not be placed (server/voice-line.js dialFailure).
const DIAL_FAIL = {
  key: 'Phone call not placed: Sarvam refused the API key. Check SARVAM_VA_API_KEY.',
  not_allowed: 'Phone call not placed: this number is not in OUTBOUND_ALLOW.',
  not_set_up: 'Phone call not placed: the phone line is not set up.',
  failed: 'Phone call not placed: the phone line gave an error.',
  no_answer: 'No answer. Call again later.',
};

export default function LeadRequests() {
  return <Shell><Inner /></Shell>;
}

function Inner() {
  const t = useT();
  const { id } = useParams();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const load = () => api.get(`/admin/jobs/${id}/lead-requests`).then(setD).catch((e) => setError(e.message));
  useEffect(() => {
    load();
    const timer = setInterval(load, 6000);
    return () => clearInterval(timer);
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [busy, setBusy] = useState('');
  const dial = async (lr) => {
    setBusy(lr.id);
    try { await api.post(`/admin/lead-requests/${lr.id}/dial`, {}); await load(); } catch (e) { setError(e.message); } finally { setBusy(''); }
  };

  // No phone call: run the short availability call here, answering as the worker would.
  const [running, setRunning] = useState(null);
  const play = async (lr) => {
    try {
      const r = await api.post(`/admin/lead-requests/${lr.id}/play`, {});
      setRunning({ ...r.call, name: lr.name });
    } catch (e) { setError(e.message); }
  };
  const list = d?.list || [];
  const count = (s) => list.filter((l) => (Array.isArray(s) ? s.includes(l.status) : l.status === s)).length;

  return (
    <>
      <ErrorBox error={error} />
      {!d && !error && <Loading />}
      {d && (
        <>
          <div className="ag-head">
            <div><div className="crumb"><span className="num-tag">{d.job.number}</span>{d.job.label}</div><h1>{t('Calls to past callers')}</h1></div>
            <div className="actions"><Link className="btn btn-white" to={`/admin/leads?job=${id}`}>{t('Request more leads')}</Link></div>
          </div>
          <div className="kpis">
            <div className="kpi"><div className="k">{t('Requested')}</div><div className="v">{list.length}</div><div className="s">{t('Leads for job {num}', { num: d.job.number })}</div></div>
            <div className="kpi"><div className="k">{t('Said yes')}</div><div className="v">{count('accepted')}</div><div className="s">{t('Numbers unlocked for you')}</div></div>
            <div className="kpi"><div className="k">{t('Still calling')}</div><div className="v">{count('calling')}</div><div className="s">{t('Up to 3 tries in 48 hours')}</div></div>
            <div className="kpi"><div className="k">{t('No charge')}</div><div className="v">{count(['declined', 'no_answer', 'placed'])}</div><div className="s">{t('No answer, not interested or in a job')}</div></div>
          </div>
          <section className="card">
            <table className="tbl">
              <thead><tr><th>{t('Worker')}</th><th>{t('What happened on the call')}</th><th>{t('Phone number')}</th><th className="r">{t('From your pack')}</th></tr></thead>
              <tbody>
                {list.map((l) => {
                  const [whatEn, tone] = WHAT[l.status] || [l.status, ''];
                  const what = WHAT[l.status] ? t(whatEn) : whatEn;
                  const sub = l.status === 'accepted' ? (l.intent == null ? t('Fit {fit}% · {ago}', { fit: l.fit ?? '–', ago: ago(l.at) }) : t('Fit {fit}% · intent {intent}% · {ago}', { fit: l.fit ?? '–', intent: l.intent, ago: ago(l.at) }))
                    : l.status === 'calling' && l.dial?.status === 'failed' ? t(DIAL_FAIL[l.dial.reason] || DIAL_FAIL.failed)
                    : l.status === 'calling' && ['dialing', 'retry'].includes(l.dial?.status) ? t('Ringing their phone · try {n} of 3', { n: Math.min(3, l.tries + 1) })
                    : l.status === 'calling' && l.dial?.status === 'connected' ? t('On the call now')
                    : l.status === 'calling' && d.phoneLine ? t('Not rung yet. Press Call now.')
                    : l.status === 'calling' ? t('Waiting: no phone line. Play the call here.')
                      : l.status === 'no_answer' ? (l.tries === 1 ? t('1 try in 48 hours') : t('{n} tries in 48 hours', { n: l.tries }))
                        : l.status === 'declined' && l.checked?.status === 'not_available' ? t('Not looking for work now · checked {when}', { when: ago(l.checked.at) })
                          : l.status === 'declined' ? t('Still open to other jobs') : '';
                  return (
                    <tr key={l.id}>
                      <td><div>{l.name}</div><div className="sub">{l.area}{l.km !== null ? ` · ${l.km} km` : ''}</div></td>
                      <td><div><span className={`dot ${tone}`} />{what}</div><div className="sub" style={{ marginLeft: 16 }}>{sub}</div></td>
                      <td>{l.phone ? <span className="mono">{l.phone.replace(/(\d{5})(\d{5})/, '$1 $2')}</span> : <span className="card-sub">{t('Locked')}</span>}
                        {l.status === 'calling' && d.phoneLine && (!l.dial || l.dial.status === 'failed') && <button className="link-accent" style={{ marginLeft: 14 }} disabled={busy === l.id} onClick={() => dial(l)}>{busy === l.id ? t('Calling…') : l.dial ? t('Call again') : t('Call now')}</button>}
                        {l.status === 'calling' && l.dial?.status !== 'connected' && <button className="link-accent" style={{ marginLeft: 14 }} onClick={() => play(l)}>{t('Play the call (demo)')}</button>}
                        {l.status === 'accepted' && l.candidateId && <Link className="link-accent" style={{ marginLeft: 14 }} to={`/admin/jobs/${id}/candidates/${l.candidateId}`}>{t('Scorecard')}</Link>}
                      </td>
                      <td className="r">{l.status === 'accepted' ? (l.charged ? t('2 candidates if shortlisted') : t('1 candidate if shortlisted')) : l.status === 'calling' ? '–' : t('Nothing')}</td>
                    </tr>
                  );
                })}
                {list.length === 0 && <tr><td colSpan={4} style={{ color: 'var(--muted)' }}>{t('No lead requests for this job yet.')}</td></tr>}
              </tbody>
            </table>
          </section>
          {running && <ConfirmCall lead call={running} onClose={() => { setRunning(null); load(); }} />}
          <div className="banner">
            <div>{t('Workers who said yes appear in the applications for job {num}, under Needs review, with their number', { num: d.job.number })}</div>
            <Link className="btn btn-white" to={`/admin/jobs/${id}/candidates`}>{t('Open candidates')}</Link>
          </div>
        </>
      )}
    </>
  );
}
