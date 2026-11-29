import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CheckCircle2, LogOut } from 'lucide-react';
import { useAuth } from '../auth.jsx';
import { Logo } from '../components.jsx';
import { ListenButton } from '../worker.jsx';
import { tr } from '../i18n.js';

/**
 * /logout (worker): asks first, because a mistaken tap is costly for someone who finds logging
 * in hard. Then shows "You're logged out" with a big "Log in again".
 */
export function WorkerLogout() {
  const { user, logoutUser, lang } = useAuth();
  const L = lang || 'hi';
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const confirm = async () => {
    setBusy(true);
    await logoutUser();
    setDone(true);
  };

  const showDone = done || user === null;
  return (
    <div className="phone-page">
      <div className="phone" lang={L}>
        <div className="apply-top"><Logo to="/" /></div>
        {user === undefined ? null : showDone ? (
          <div className="center-msg">
            <div className="big-icon done-icon"><CheckCircle2 size={32} /></div>
            <h1 className="w-title">{tr('loggedOut', L)}</h1>
            <p className="w-sub">{tr('loggedOutSub', L)}</p>
            <Link to="/login" className="btn btn-primary btn-lg btn-block">{tr('loginAgain', L)}</Link>
            <Link to="/" className="btn btn-ghost btn-block">{tr('home', L)}</Link>
          </div>
        ) : (
          <div className="center-msg">
            <div className="big-icon"><LogOut size={30} /></div>
            <h1 className="w-title">{tr('logoutQ', L)}</h1>
            <p className="w-sub">{tr('logoutQSub', L)}</p>
            <ListenButton lang={L} text={`${tr('logoutQ', L)} ${tr('logoutQSub', L)}`} />
            <button className="btn btn-black btn-lg btn-block" onClick={confirm} disabled={busy} style={{ marginTop: 10 }}>{tr('logoutYes', L)}</button>
            <button className="btn btn-outline btn-lg btn-block" onClick={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/jobs'))} disabled={busy}>{tr('logoutNo', L)}</button>
          </div>
        )}
      </div>
    </div>
  );
}

/** /admin/logout: signs the recruiter out straight away and confirms it. */
export function AdminLogout() {
  const { admin, logoutAdmin } = useAuth();
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (admin === undefined) return;
    if (admin) logoutAdmin().then(() => setDone(true));
    else setDone(true);
  }, [admin]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="admin-login">
      <div className="admin-card" style={{ textAlign: 'center' }}>
        <Logo to="/" />
        {!done ? (
          <div style={{ padding: 40, display: 'grid', placeItems: 'center' }}><div className="spinner" /></div>
        ) : (
          <>
            <div className="big-icon done-icon" style={{ margin: '22px auto 12px' }}><CheckCircle2 size={30} /></div>
            <h1 className="title" style={{ fontSize: 30 }}>You're signed out</h1>
            <p className="subtitle">Your session on this device has ended.</p>
            <div style={{ display: 'grid', gap: 10, marginTop: 22 }}>
              <Link to="/admin/login" className="btn btn-black btn-lg btn-block">Log in again</Link>
              <Link to="/" className="btn btn-ghost btn-block">Go to home</Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
