import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { CheckCircle2, ChevronLeft, Info, Languages, Phone, ShieldCheck, Users } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { JobFacts, ListenButton, WorkerShell, jobSpeech, statusText } from '../worker.jsx';
import { LANG_LABEL, tr } from '../i18n.js';

const COUNTDOWN = 5;

export default function JobDetail() {
  const { id } = useParams();
  const { lang } = useAuth();
  const L = lang || 'hi';
  const navigate = useNavigate();
  const [job, setJob] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [calling, setCalling] = useState(null); // { sessionId, left }

  useEffect(() => {
    api.get(`/w/jobs/${id}?lang=${L}`).then(setJob).catch((e) => setError(e.status === 404 ? tr('jobMissing', L) : e.message));
  }, [id, L]);

  // After opting in: a short countdown, then the platform "calls" the worker.
  useEffect(() => {
    if (!calling) return undefined;
    if (calling.left <= 0) {
      navigate(`/call/${calling.sessionId}/ringing`);
      return undefined;
    }
    const t = setTimeout(() => setCalling((c) => ({ ...c, left: c.left - 1 })), 1000);
    return () => clearTimeout(t);
  }, [calling, navigate]);

  const apply = async () => {
    setBusy(true);
    setError('');
    try {
      const { sessionId } = await api.post(`/w/jobs/${id}/apply`, { lang: L });
      setCalling({ sessionId, left: COUNTDOWN });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  if (calling) {
    return (
      <WorkerShell tabs={false}>
        <div className="calling-wait">
          <div className="orb-wrap" aria-hidden="true"><span /><span /><span /><div className="orb"><Phone size={40} color="#fff" /></div></div>
          <h1 className="w-title">{tr('callingSoon', L)}</h1>
          <p className="w-sub" aria-live="polite">{tr('callIn', L, { n: calling.left })}</p>
          <p className="w-sub">{tr('keepOpen', L)}</p>
        </div>
      </WorkerShell>
    );
  }

  const app = job?.application;
  const activeApp = app && !['callback', 'not_fit'].includes(app.status);
  const callLang = job ? LANG_LABEL[job.callLanguage] : '';

  return (
    <WorkerShell>
      <div className="w-pad" style={{ paddingBottom: 0 }}>
        <Link to="/jobs" className="back-pill"><ChevronLeft size={18} /> {tr('allJobs', L)}</Link>
      </div>
      {error && <div className="w-pad"><div className="error-box">{error}</div></div>}
      {!job && !error && <div className="w-pad"><div className="skeleton" style={{ height: 320, borderRadius: 22 }} /></div>}
      {job && (
        <div className="w-pad">
          <section className="w-hero">
            <h1>{job.role}</h1>
            <p>{job.area} · {job.address}</p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
              {job.openings && <span className="km-badge"><Users size={12} style={{ verticalAlign: -1 }} /> {tr('openings', L, { n: job.openings })}</span>}
              <span className="km-badge"><Languages size={12} style={{ verticalAlign: -1 }} /> {tr('callLanguage', L, { lang: callLang })}</span>
            </div>
          </section>

          <ListenButton big lang={L} text={jobSpeech(job, L)} />

          <section className="w-section">
            <h2>{tr('whatYouDo', L)}</h2>
            <p>{job.description}</p>
          </section>

          <section className="w-section">
            <JobFacts job={job} L={L} full />
          </section>

          {(job.pf || job.perks.length > 0 || job.notes) && (
            <section className="w-section">
              <h2>{tr('goodToKnow', L)}</h2>
              <ul className="perk-list">
                {job.pf && <li><ShieldCheck size={18} /> {tr('pf', L)}</li>}
                {job.perks.map((p) => <li key={p}><CheckCircle2 size={18} /> {p}</li>)}
                {job.notes && <li lang={job.notesLang}><Info size={18} /> {job.notes}</li>}
              </ul>
            </section>
          )}

          {job.status !== 'open' && <div className="banner">{tr('jobClosed', L)}</div>}

          {activeApp ? (
            <div className="applied-box">
              <div className="applied-line"><CheckCircle2 size={18} /> {tr('youPicked', L)}</div>
              <p>{statusText(app, L)}</p>
              {app.status === 'calling' && <Link className="btn btn-primary btn-lg btn-block" to={`/call/${app.id}/ringing`}><Phone size={18} /> {tr('takeCall', L)}</Link>}
              {app.status === 'on_call' && <Link className="btn btn-primary btn-lg btn-block" to={`/call/${app.id}`}><Phone size={18} /> {tr('takeCall', L)}</Link>}
              {['fit', 'rematched', 'review'].includes(app.status) && <Link className="btn btn-primary btn-lg btn-block" to={`/call/${app.id}/done`}>{tr('viewPass', L)}</Link>}
            </div>
          ) : job.status === 'open' && (
            <div className="sticky-cta">
              <button className="btn btn-primary btn-lg btn-block" onClick={apply} disabled={busy}>
                {app ? tr('tryAgain', L) : tr('iWant', L)}
              </button>
              <p className="sheet-note">{tr('applyNote', L, { lang: callLang })}</p>
            </div>
          )}
        </div>
      )}
    </WorkerShell>
  );
}
