import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { LockKeyhole } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Logo } from '../components.jsx';

/** Recruiter (admin) login: email + password. */
export default function AdminLogin() {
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
    <div className="admin-login">
      <form className="admin-card" onSubmit={submit}>
        <Logo to="/admin/login" />
        <div className="big-icon" style={{ marginTop: 18 }}><LockKeyhole size={26} /></div>
        <h1 className="title" style={{ fontSize: 32 }}>Recruiter login</h1>
        <p className="subtitle">Post jobs, see every screening call and book interviews.</p>
        {expired === 'admin' && <div className="banner" role="alert" style={{ marginTop: 14, marginBottom: 0 }}>Your session ended. Please log in again.</div>}
        <div className="field" style={{ marginTop: 22 }}>
          <label htmlFor="email">Email</label>
          <input id="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="password">Password</label>
          <input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn btn-black btn-lg btn-block" disabled={busy}>{busy ? 'Logging in…' : 'Log in'}</button>
        {adminHint && (
          <div className="demo-code" style={{ marginTop: 16 }}>
            Demo login: <b>{adminHint.email}</b> / <b>{adminHint.password}</b>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setEmail(adminHint.email); setPassword(adminHint.password); }}>Fill in</button>
            <div style={{ fontSize: 12, marginTop: 4 }}>Set ADMIN_EMAIL and ADMIN_PASSWORD in .env to change it.</div>
          </div>
        )}
        <Link to="/login" className="w-recruiter">Looking for work? Worker login</Link>
        <Link to="/" className="w-recruiter" style={{ marginTop: 8, color: 'var(--muted)' }}>Back to home</Link>
      </form>
    </div>
  );
}
