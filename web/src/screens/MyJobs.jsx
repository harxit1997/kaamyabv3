import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarCheck, Clock, Phone, PhoneMissed, UserRound, XCircle } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { WorkerShell, statusText } from '../worker.jsx';
import { tr } from '../i18n.js';

const ICON = { fit: CalendarCheck, rematched: CalendarCheck, review: UserRound, calling: Phone, on_call: Phone, callback: PhoneMissed, not_fit: XCircle };

/** Every job this worker picked, with what happens next. */
export default function MyJobs() {
  const { lang } = useAuth();
  const L = lang || 'hi';
  const [apps, setApps] = useState(null);

  useEffect(() => {
    api.get(`/w/applications?lang=${L}`).then(setApps).catch(() => setApps([]));
  }, [L]);

  return (
    <WorkerShell>
      <div className="w-pad">
        <h1 className="w-title">{tr('myTitle', L)}</h1>
      </div>
      <div className="w-list">
        {!apps && <div className="skeleton" style={{ height: 120, borderRadius: 22 }} />}
        {apps?.length === 0 && (
          <div className="center-msg" style={{ padding: 20 }}>
            <p className="w-sub">{tr('myEmpty', L)}</p>
            <Link className="btn btn-primary btn-lg" to="/jobs">{tr('allJobs', L)}</Link>
          </div>
        )}
        {apps?.map((a) => {
          const Icon = ICON[a.status] || Clock;
          return (
            <div key={a.id} className={`my-app st-${a.status}`}>
              <span className="my-icon"><Icon size={22} /></span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <h3>{a.job.role} · {a.job.area}</h3>
                <p>{statusText(a, L)}</p>
              </div>
              {a.status === 'calling' && <Link className="btn btn-primary btn-sm" to={`/call/${a.id}/ringing`}>{tr('takeCall', L)}</Link>}
              {a.status === 'on_call' && <Link className="btn btn-primary btn-sm" to={`/call/${a.id}`}>{tr('takeCall', L)}</Link>}
              {['fit', 'rematched', 'review', 'not_fit'].includes(a.status) && <Link className="btn btn-soft btn-sm" to={`/call/${a.id}/done`}>{tr('view', L)}</Link>}
              {a.status === 'callback' && <Link className="btn btn-soft btn-sm" to={`/jobs/${a.job.id}`}>{tr('view', L)}</Link>}
            </div>
          );
        })}
      </div>
    </WorkerShell>
  );
}
