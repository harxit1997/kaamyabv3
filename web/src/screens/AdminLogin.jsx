import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { LockKeyhole } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Logo } from '../components.jsx';
import { AdminLangProvider, LangSwitch, useT } from './agency/lang.jsx';
import BrandMark, { BrandGrid } from './BrandMark.jsx';

/** Recruiter (admin) login: email + password, with the language switch on top. */
export default function AdminLogin() {
  return <AdminLangProvider><AdminLoginInner /></AdminLangProvider>;
}

function AdminLoginInner() {
  const t = useT();
  const { loginAdmin, adminHint, expired } = useAuth();
  const navigate = useNavigate();
  const loc = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const dest = loc.state?.from?.startsWith('/admin') && loc.state.from !== '/admin/login' ? loc.state.from : '/admin';

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const r = await api.post('/auth/admin/login', { email, password });
      loginAdmin(r.admin);
      navigate(dest, { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="admin-login split">
      <section className="login-pitch" aria-label={t('What Kaamyab does')}>
        <BrandGrid />
        <div className="lp-brand"><BrandMark /></div>
        <div className="lp-body">
          <h2>{t('A hiring line that never sleeps, with your next hire already waiting.')}</h2>
          <p>{t('Screens job seekers 24x7 in their language, and the Kaamyab network fills your urgent jobs fast.')}</p>
        </div>
        <div className="lp-foot">{t('For staffing agencies and shops in Pune')}</div>
      </section>
      <div className="login-side">
      <form className="admin-card" onSubmit={submit}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <Logo to="/admin/login" />
          <LangSwitch />
        </div>
        <div className="big-icon" style={{ marginTop: 18 }}><LockKeyhole size={26} /></div>
        <h1 className="title" style={{ fontSize: 32 }}>{t('Recruiter login')}</h1>
        <p className="subtitle">{t('Post jobs, see every screening call and book interviews.')}</p>
        {expired === 'admin' && <div className="banner" role="alert" style={{ marginTop: 14, marginBottom: 0 }}>{t('Your session ended. Please log in again.')}</div>}
        <div className="field" style={{ marginTop: 22 }}>
          <label htmlFor="email">{t('Email')}</label>
          <input id="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="password">{t('Password')}</label>
          <input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn btn-black btn-lg btn-block" disabled={busy}>{busy ? t('Logging in…') : t('Log in')}</button>
        {adminHint && (
          <div className="demo-code" style={{ marginTop: 16 }}>
            {t('Demo login:')} <b>{adminHint.email}</b> / <b>{adminHint.password}</b>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setEmail(adminHint.email); setPassword(adminHint.password); }}>{t('Fill in')}</button>
            <div style={{ fontSize: 12, marginTop: 4 }}>{t('Set ADMIN_EMAIL and ADMIN_PASSWORD in .env to change it.')}</div>
          </div>
        )}
        <Link to="/shop/login" className="w-recruiter">{t('Shop or small business? Log in here')}</Link>
        <Link to="/" className="w-recruiter">{t('Looking for work? Call a hiring line')}</Link>
      </form>
      </div>
    </div>
  );
}
