import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Briefcase, LogOut, Phone } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Avatar, seedOf } from '../components.jsx';
import { LangSwitch, WorkerShell } from '../worker.jsx';
import { tr } from '../i18n.js';

const DATE_LOCALE = { hi: 'hi-IN', mr: 'mr-IN', en: 'en-IN' };

/** /account: the worker's profile, app language and log out. */
export default function Account() {
  const { user, lang } = useAuth();
  const L = lang || 'hi';
  const [info, setInfo] = useState(null);
  useEffect(() => { api.get('/me').then(setInfo).catch(() => {}); }, []);
  if (!user) return null;
  const initials = user.name.split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
  const since = info?.since ? new Date(info.since).toLocaleDateString(DATE_LOCALE[L], { day: 'numeric', month: 'long', year: 'numeric' }) : '';

  return (
    <WorkerShell>
      <div className="w-pad">
        <h1 className="w-title">{tr('navAccount', L)}</h1>
        <section className="account-card">
          <Avatar initials={initials} seed={seedOf(user.name)} className="avatar-lg" />
          <div>
            <h2>{user.name}</h2>
            <p><Phone size={14} style={{ verticalAlign: -2 }} /> +91 {user.phone.replace(/(\d{5})(\d{5})/, '$1 $2')}</p>
            {since && <p>{tr('memberSince', L, { date: since })}</p>}
          </div>
        </section>

        <section className="w-section">
          <h2>{tr('appLanguage', L)}</h2>
          <LangSwitch />
        </section>

        <Link to="/my" className="w-section account-link">
          <Briefcase size={20} />
          <span>{info ? tr('jobsPicked', L, { n: info.jobsPicked }) : tr('navMy', L)}</span>
        </Link>

        <Link to="/logout" className="btn btn-outline btn-lg btn-block logout-btn">
          <LogOut size={18} /> {tr('logout', L)}
        </Link>
      </div>
    </WorkerShell>
  );
}
