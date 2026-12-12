import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Lock, MessageCircle, Phone } from 'lucide-react';
import { api } from '../../api.js';
import { Avatar, seedOf } from '../../components.jsx';
import { fmtPhone } from './Candidates.jsx';
import ConfirmCall from './ConfirmCall.jsx';
import Shell, { ErrorBox, Loading, ago } from './Shell.jsx';
import { useT } from './lang.jsx';
import CallProgress, { canDial, canPlay } from './CallProgress.jsx';

// Each call's outcome: label and the pill colour used on the job's candidates.
const WHAT = {
  accepted: ['Said yes: wants this job', 'fit'],
  calling: ['Calling now', 'calling'],
  declined: ['Not interested in this job', 'not_fit'],
  no_answer: ['No answer', 'callback'],
  placed: ['Already working', 'rematched'],
};


export default function LeadRequests() {
  return <Shell><Inner /></Shell>;
}

function Inner() {
  const t = useT();
  const { id } = useParams();
  const navigate = useNavigate();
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
          <button type="button" className="back-pill" style={{ marginBottom: 16 }} onClick={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate(`/admin/jobs/${id}/candidates`))}><ChevronLeft size={18} /> {t('Back')}</button>
          <div className="ag-head">
            <div><div className="crumb"><span className="num-tag">{d.job.number}</span>{d.job.label}</div><h1>{t('Kaamyab calls for this job')}</h1></div>
          </div>
          <div className="kpis">
            <div className="kpi"><div className="k">{t('Requested')}</div><div className="v">{list.length}</div><div className="s">{t('Leads for job {num}', { num: d.job.number })}</div></div>
            <div className="kpi"><div className="k">{t('Said yes')}</div><div className="v">{count('accepted')}</div><div className="s">{t('Numbers unlocked for you')}</div></div>
            <div className="kpi"><div className="k">{t('Still calling')}</div><div className="v">{count('calling')}</div><div className="s">{t('Up to 3 tries in 48 hours')}</div></div>
            <div className="kpi"><div className="k">{t('No charge')}</div><div className="v">{count(['declined', 'no_answer', 'placed'])}</div><div className="s">{t('No answer, not interested or in a job')}</div></div>
          </div>
          <div className="table" role="list">
            <div className="crow chead" aria-hidden="true">
              <span>{t('Candidate')}</span><span>{t('Contact')}</span><span className="col-lang">{t('Language')}</span><span>{t('Status')}</span><span className="col-sum">{t('Summary')}</span><span className="col-score">{t('Fit')}</span>
            </div>
            {list.length === 0 && <div className="empty">{t('No lead requests for this job yet.')}</div>}
            {list.map((l) => {
              const [whatEn, cls] = WHAT[l.status] || [l.status, 'rematched'];
              const what = WHAT[l.status] ? t(whatEn) : whatEn;
              const sub = l.status === 'calling' ? <CallProgress dial={l.dial} tries={l.tries} phoneLine={d.phoneLine} />
                : l.status === 'no_answer' ? (l.tries === 1 ? t('1 try in 48 hours') : t('{n} tries in 48 hours', { n: l.tries }))
                  : l.status === 'declined' && l.checked?.status === 'not_available' ? t('Not looking for work now · checked {when}', { when: ago(l.checked.at) })
                  : [l.area && (l.km !== null ? `${l.area} · ${l.km} km` : l.area), ago(l.at)].filter(Boolean).join(' · ');
              const open = () => l.candidateId && navigate(`/admin/jobs/${id}/candidates/${l.candidateId}`);
              return (
                <div key={l.id} role="listitem" tabIndex={l.candidateId ? 0 : -1} className={`crow ${l.candidateId ? 'clickable' : ''}`}
                  onClick={open} onKeyDown={(e) => e.key === 'Enter' && open()}
                  aria-label={t('{name}, {status}. Open scorecard', { name: l.name, status: what })}>
                  <div className="row-person">
                    <Avatar initials={l.initials} seed={seedOf(l.name)} />
                    <div style={{ minWidth: 0 }}>
                      <div className="row-name">{l.name}</div>
                      <div className="row-note">{sub}</div>
                    </div>
                  </div>
                  <div className="contact-cell" onClick={(e) => e.stopPropagation()}>
                    {l.phone ? (
                      <>
                        <span className="phone-text">{fmtPhone(l.phone)}</span>
                        <span className="contact-btns">
                          <a href={`tel:+91${l.phone}`} aria-label={t('Call {name}', { name: l.name })} title={t('Call')}><Phone size={14} /></a>
                          <a href={`https://wa.me/91${l.phone}`} target="_blank" rel="noreferrer" aria-label={t('WhatsApp {name}', { name: l.name })} title="WhatsApp"><MessageCircle size={14} /></a>
                        </span>
                      </>
                    ) : l.status === 'calling' ? (
                      <span style={{ display: 'inline-flex', gap: 14, flexWrap: 'wrap' }}>
                        {canDial(d.phoneLine, l.dial) && <button className="link-accent" disabled={busy === l.id} onClick={() => dial(l)}>{busy === l.id ? t('Calling…') : l.dial ? t('Call again') : t('Call now')}</button>}
                        {canPlay(l.dial) && <button className="link-accent" onClick={() => play(l)}>{t('Play the call (demo)')}</button>}
                      </span>
                    ) : <span className="row-note" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Lock size={13} /> {t('After they say yes')}</span>}
                  </div>
                  <div className="row-cell col-lang">{l.language}</div>
                  <div><span className={`pill ${cls}`} style={{ whiteSpace: 'normal' }}>{what}</span></div>
                  <div className="row-summary col-sum">{l.summary}</div>
                  <div className={`row-score col-score ${l.fit === null || l.fit === undefined ? 'none' : ''}`}>
                    {l.fit !== null && l.fit !== undefined ? <>{l.total ? `${l.met}/${l.total}` : `${l.fit}%`}{l.candidateId && <ChevronRight size={16} />}</> : '–'}
                  </div>
                </div>
              );
            })}
          </div>
          <p className="footnote">{t('Fit = must-haves met, an estimate: from this call once it is done, until then from their last call. Click a row for the details. Name and number unlock when they say yes.')}</p>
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
