import { Link, Navigate } from 'react-router-dom';
import { Briefcase, Building2, ChevronRight, LayoutDashboard, Store } from 'lucide-react';
import { useAuth } from '../auth.jsx';
import { Logo } from '../components.jsx';
import { LangSwitch, ListenButton } from '../worker.jsx';
import { tr } from '../i18n.js';

/**
 * The front door ("/"): choose "I'm looking for work" (worker login) or "Recruiter login".
 * A worker who is already logged in goes straight to their jobs.
 */
export default function Welcome() {
  const { user, admin, lang } = useAuth();
  const L = lang || 'hi';
  if (user === undefined || admin === undefined) return null;
  if (user) return <Navigate to="/jobs" replace />;

  return (
    <div className="phone-page">
      <div className="phone" lang={L}>
        <div className="apply-top">
          <Logo to="/" />
          <LangSwitch compact />
        </div>
        <div className="apply-hero">
          <h1>{tr('headline', L)}</h1>
          <p>{tr('loginSub', L)}</p>
        </div>
        <div className="w-pad" style={{ paddingTop: 22 }}>
          <ListenButton lang={L} text={`${tr('headline', L).replace('\n', ' ')} ${tr('welcomeWorker', L)}. ${tr('welcomeWorkerSub', L)}`} />
          <div className="lang-cards" style={{ marginTop: 16 }}>
            <Link to="/login" className="lang-card role-card primary">
              <span className="role-icon"><Briefcase size={26} /></span>
              <span style={{ flex: 1 }}><b>{tr('welcomeWorker', L)}</b><small>{tr('welcomeWorkerSub', L)}</small></span>
              <ChevronRight size={24} />
            </Link>
            {admin ? (
              <Link to="/admin" className="lang-card role-card">
                <span className="role-icon"><LayoutDashboard size={24} /></span>
                <span style={{ flex: 1 }}><b>{tr('openDashboard', L)}</b><small>{admin.email}</small></span>
                <ChevronRight size={22} />
              </Link>
            ) : (
              <Link to="/admin/login" className="lang-card role-card">
                <span className="role-icon"><Building2 size={24} /></span>
                <span style={{ flex: 1 }}><b>{tr('welcomeAdmin', L)}</b><small>{tr('welcomeAdminSub', L)}</small></span>
                <ChevronRight size={22} />
              </Link>
            )}
            <Link to="/shop/login" className="lang-card role-card">
              <span className="role-icon"><Store size={24} /></span>
              <span style={{ flex: 1 }}><b>{tr('welcomeShop', L)}</b><small>{tr('welcomeShopSub', L)}</small></span>
              <ChevronRight size={22} />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
