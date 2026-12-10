import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CheckCircle2, ChevronRight, Users } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { JobFacts, ListenButton, WorkerShell, jobSpeech, statusText } from '../worker.jsx';
import { tr } from '../i18n.js';

/** All open jobs, in the worker's language. Tap one to see details and opt in. */
export default function JobList() {
  const { user, lang } = useAuth();
  const L = lang || 'hi';
  const [jobs, setJobs] = useState(null);
  const [error, setError] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    setJobs(null);
    api.get(`/w/jobs?lang=${L}`).then(setJobs).catch((e) => setError(e.message));
  }, [L]);

  return (
    <WorkerShell>
      <div className="w-pad">
        <div className="kicker">{tr('hello', L, { name: user?.name?.split(' ')[0] || '' })}</div>
        <h1 className="w-title">{tr('jobsTitle', L)}</h1>
        <p className="w-sub">{tr('jobsSub', L)}</p>
      </div>
      <div className="w-list">
        {error && <div className="error-box">{error}</div>}
        {!jobs && !error && [0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 210, borderRadius: 22 }} />)}
        {jobs && jobs.length === 0 && <p className="w-sub" style={{ textAlign: 'center' }}>{tr('noJobs', L)}</p>}
        {jobs?.map((j) => (
          <article key={j.id} className="w-job" onClick={() => navigate(`/jobs/${j.id}`)}>
            <div className="w-job-head">
              <div>
                <h2>{j.role}</h2>
                <p>{j.area}</p>
              </div>
              {j.openings && <span className="km-badge"><Users size={12} style={{ verticalAlign: -1 }} /> {tr('openings', L, { n: j.openings })}</span>}
            </div>
            <div className="w-job-body">
              <p className="w-desc">{j.description}</p>
              <JobFacts job={j} L={L} />
              {j.perks.length > 0 && (
                <div className="chips" style={{ marginTop: 12 }}>
                  {j.perks.slice(0, 2).map((p) => <span key={p} className="chip perk-chip">{p}</span>)}
                  {j.perks.length > 2 && <span className="chip perk-chip">+{j.perks.length - 2}</span>}
                </div>
              )}
              {j.application && (
                <div className="applied-line"><CheckCircle2 size={16} /> {statusText(j.application, L)}</div>
              )}
              <div className="w-job-foot">
                <ListenButton lang={L} text={jobSpeech(j, L)} />
                <Link className="w-more" to={`/jobs/${j.id}`} onClick={(e) => e.stopPropagation()}>{tr('view', L)} <ChevronRight size={18} /></Link>
              </div>
            </div>
          </article>
        ))}
      </div>
    </WorkerShell>
  );
}
