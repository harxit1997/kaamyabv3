import { Link } from 'react-router-dom';
import { Phone, Building2, ChevronRight, LayoutDashboard } from 'lucide-react';
import { useAuth } from '../auth.jsx';
import { Logo } from '../components.jsx';
import { LangSwitch, ListenButton } from '../worker.jsx';
import { tr } from '../i18n.js';

/**
 * The front door ("/"). Workers need no app or login: they call an agency's hiring line, or open a
 * job link it shared. The demo link opens QuickStaff's first open job. Agencies log in here.
 */
export default function Welcome() {
  const { admin, lang } = useAuth();
  const L = lang || 'hi';
  if (admin === undefined) return null;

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
            <Link to="/j/quickstaff/214" className="lang-card role-card primary">
              <span className="role-icon"><Phone size={26} /></span>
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
          </div>
        </div>
      </div>
    </div>
  );
}
