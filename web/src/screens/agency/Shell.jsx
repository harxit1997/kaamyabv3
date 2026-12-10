import { createContext, useContext, useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { Briefcase, Home, Network, SquarePlus, Wallet } from 'lucide-react';
import { api } from '../../api.js';

const AgencyCtx = createContext(null);
export const useAgency = () => useContext(AgencyCtx);

let cached = null;

/** The agency console: sidebar with the hiring line, then the page. */
export default function Shell({ children }) {
  const [agency, setAgency] = useState(cached);
  useEffect(() => {
    if (cached) return;
    api.get('/admin/agency').then((a) => { cached = a; setAgency(a); }).catch(() => {});
  }, []);
  const { pathname } = useLocation();
  const posting = pathname === '/admin/jobs/new';
  // [to, icon, label, active?]: Jobs stays lit on a job's pages, but not on Post a job.
  const nav = [
    ['/admin/today', Home, 'Today'],
    ['/admin/jobs', Briefcase, 'Jobs', pathname.startsWith('/admin/jobs') && !posting],
    ['/admin/jobs/new', SquarePlus, 'Post a job', posting],
    ['/admin/leads', Network, 'Kaamyab leads'],
    // All callers is hidden for now; the route /admin/callers still works. Put this line back to show it:
    // ['/admin/callers', Users, 'All callers'],
    ['/admin/plan', Wallet, 'Plan'],
  ];
  return (
    <AgencyCtx.Provider value={agency}>
      <div className="ag" lang="en">
        <aside className="ag-side">
          <div className="ag-logo">kaamyab</div>
          <nav className="ag-nav" aria-label="Main">
            {nav.map(([to, Icon, label, active]) => (
              <NavLink key={to} to={to} end className={({ isActive }) => ((active ?? isActive) ? 'active' : '')}><Icon size={19} strokeWidth={1.6} />{label}</NavLink>
            ))}
          </nav>
          {agency && (
            <div className="ag-line">
              <div className="k">Your hiring line</div>
              <div className="n">{agency.hiringNumber}</div>
              <div className="s"><span className={`dot ${agency.line?.ready ? 'ok' : 'warn'}`} />{agency.line?.ready ? 'Answering 24×7' : 'Not on a phone line yet'}</div>
              {!agency.line?.ready && <a className="link-accent" href={`/j/${agency.slug || 'quickstaff'}/${agency.tryJob || ''}`} target="_blank" rel="noreferrer" style={{ fontSize: 14, display: 'inline-block', marginTop: 8 }}>Try a call as a worker</a>}
            </div>
          )}
          <div className="ag-foot">
            {agency && <div>{agency.name} · {agency.city}<div className="sub">{agency.recruiter}</div></div>}
            <div style={{ marginTop: 12 }}><NavLink to="/admin/logout">Log out</NavLink></div>
          </div>
        </aside>
        <main className="ag-main">{children}</main>
      </div>
    </AgencyCtx.Provider>
  );
}

export const inr = (n) => (n === null || n === undefined ? '' : `₹${Number(n).toLocaleString('en-IN')}`);
export const ago = (ms, now = Date.now()) => {
  if (!ms) return '';
  const m = Math.max(1, Math.round((now - ms) / 60000));
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d} day${d > 1 ? 's' : ''} ago`;
  const w = Math.round(d / 7);
  return `${w} week${w > 1 ? 's' : ''} ago`;
};
export const clock = (ms) => (ms ? new Date(ms).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }).toLowerCase() : '');
export const dayMonth = (ms) => (ms ? new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '');

export function Loading() {
  return <div className="hint-line" style={{ padding: 40 }}><div className="spinner" /> Loading</div>;
}
export function ErrorBox({ error }) {
  return error ? <div className="error-box" role="alert" style={{ marginBottom: 16 }}>{error}</div> : null;
}

/** Job picker used on a job's candidates and its "more candidates" page. */
export function JobSelect({ jobs, value, onChange, label = 'Matching for' }) {
  return (
    <div className="fld" style={{ minWidth: 300 }}>
      <label htmlFor="job-pick">{label}</label>
      <select id="job-pick" value={value || ''} onChange={(e) => onChange(e.target.value)}>
        {jobs.map((j) => <option key={j.id} value={j.id}>{j.number} · {j.roleEn} · {j.areaEn}</option>)}
      </select>
    </div>
  );
}
