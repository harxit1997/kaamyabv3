import { useEffect, useState } from 'react';
import { NavLink, Link } from 'react-router-dom';
import { Briefcase, LogOut, Phone, Plus } from 'lucide-react';
import { useAuth } from './auth.jsx';
import { api } from './api.js';
import { useStatus } from './status.jsx';

export function Logo({ to = '/' }) {
  return (
    <Link to={to} className="logo" aria-label="Kaamyab home">
      <span className="logo-mark" aria-hidden="true"><Phone size={18} strokeWidth={2.4} /></span>
      kaamyab
    </Link>
  );
}

/** "Live voice" or "Demo mode". `demo` forces Demo mode (a call over the usage limits). */
export function ModeBadge({ demo = false }) {
  const s = useStatus();
  const live = s.mode === 'live' && !demo;
  return (
    <span className={`mode-badge ${live ? 'live' : ''}`} title={live ? 'Sarvam speech is configured' : demo ? 'Usage limit reached: this call uses browser speech' : 'No keys set: browser speech is used'}>
      <span className="dot" aria-hidden="true" />
      {live ? 'Live voice' : 'Demo mode'}
    </span>
  );
}

export function Avatar({ initials, seed = 0, className = '' }) {
  return <span className={`avatar c${seed % 5} ${className}`} aria-hidden="true">{initials}</span>;
}

export function StatusPill({ status, label }) {
  return <span className={`pill ${status}`}>{label}</span>;
}

/** Animated bars; `level` (0-1) drives the height when live audio levels are available. */
export function Waveform({ active, level = null, bars = 9, color }) {
  return (
    <span className={`wave ${active ? (level === null ? 'active' : '') : 'idle'}`} aria-hidden="true">
      {Array.from({ length: bars }, (_, i) => {
        const shape = [0.45, 0.75, 1, 0.6, 0.9, 0.55, 0.8, 0.5, 0.7][i % 9];
        const h = level === null ? undefined : `${Math.max(14, Math.min(100, level * 100 * shape + 14))}%`;
        return <i key={i} style={{ height: h, background: color }} />;
      })}
    </span>
  );
}

/** Stable colour per name for avatars. */
export function seedOf(text = '') {
  let n = 0;
  for (const ch of text) n = (n * 31 + ch.charCodeAt(0)) % 997;
  return n;
}

/** The recruiter's laptop layout: left sidebar + main column. */
export function RecruiterLayout({ children }) {
  const [jobs, setJobs] = useState([]);
  const [agency, setAgency] = useState(null);
  const { admin } = useAuth();
  useEffect(() => {
    api.get('/admin/jobs').then(setJobs).catch(() => {});
    api.get('/agency').then(setAgency).catch(() => {});
  }, []);
  return (
    <div className="app">
      <aside className="sidebar">
        <Logo to="/admin" />
        <nav className="nav" aria-label="Main">
          <NavLink to="/admin/jobs" end><Briefcase size={17} /> Jobs</NavLink>
          <NavLink to="/admin/jobs/new"><Plus size={17} /> Post a job</NavLink>
        </nav>
        <div className="side-label">Open jobs</div>
        <div className="side-jobs">
          {jobs.filter((j) => j.status === 'open').map((j) => (
            <Link key={j.id} to={`/admin/jobs/${j.id}`}>
              {j.roleEn} · {j.areaEn}{j.needsReview ? <span className="count" style={{ marginLeft: 6 }} title="Needs review">{j.needsReview}</span> : null}
            </Link>
          ))}
        </div>
        <div className="agency-card">
          <b>{agency ? `${agency.name} · ${agency.city}` : 'QuickStaff · Pune'}</b>
          <span>{agency?.recruiter || 'Priya S'}, Recruiter</span>
          {admin && <span style={{ display: 'block', fontSize: 12, marginTop: 2 }}>{admin.email}</span>}
          <Link className="btn btn-ghost btn-sm" style={{ padding: 0, marginTop: 6 }} to="/admin/logout"><LogOut size={14} /> Log out</Link>
        </div>
      </aside>
      <main className="main">
        <div className="topline"><ModeBadge /></div>
        {children}
      </main>
    </div>
  );
}

export function fmtDuration(sec) {
  if (sec === null || sec === undefined) return '';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m ? `${m} min ${s} s` : `${s} s`;
}

export function fmtClock(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const rupees = (n) => (n || n === 0 ? `₹${Number(n).toLocaleString('en-IN')}` : '');
