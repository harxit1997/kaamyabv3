import { createContext, useContext, useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { Activity, Briefcase, Home, Network, PhoneCall, SquarePlus, Users, Wallet } from 'lucide-react';
import { FEATURES } from '../../features.js';
import { api } from '../../api.js';
import { AdminLangProvider, LangSwitch, adminLang, adminLocale, translate, useT } from './lang.jsx';

const AgencyCtx = createContext(null);
export const useAgency = () => useContext(AgencyCtx);

let cached = null;

/**
 * The agency console: sidebar with the hiring line, the language switch on top, then the page.
 * With `shop`, the shop console: only Kaamyab leads and Plans, and no hiring line.
 */
export default function Shell({ children, shop = false }) {
  return <AdminLangProvider>{shop ? <ShopShell>{children}</ShopShell> : <ShellInner>{children}</ShellInner>}</AdminLangProvider>;
}

function ShopShell({ children }) {
  const t = useT();
  const [me, setMe] = useState(null);
  useEffect(() => { api.get('/shop/me').then(setMe).catch(() => {}); }, []);
  const nav = [['/shop/leads', Network, t('Kaamyab leads')], ['/shop/calls', PhoneCall, t('Call results')], ['/shop/plan', Wallet, t('Plans')]];
  return (
    <AgencyCtx.Provider value={me ? { ...me, shop: true } : { shop: true }}>
      <div className="ag" lang={t.lang}>
        <aside className="ag-side">
          <div className="ag-logo">kaamyab</div>
          <nav className="ag-nav" aria-label={t('Main')}>
            {nav.map(([to, Icon, label]) => <NavLink key={to} to={to} end={to !== '/shop/calls'}><Icon size={19} strokeWidth={1.6} />{label}</NavLink>)}
          </nav>
          <div className="ag-foot">
            {me && <div>{me.name}<div className="sub">{me.mobile}</div></div>}
            <div style={{ marginTop: 12 }}><NavLink to="/shop/logout">{t('Log out')}</NavLink></div>
          </div>
        </aside>
        <main className="ag-main">
          <div className="ag-top"><LangSwitch /></div>
          {children}
        </main>
      </div>
    </AgencyCtx.Provider>
  );
}

function ShellInner({ children }) {
  const t = useT();
  const [agency, setAgency] = useState(cached);
  useEffect(() => {
    if (cached) return;
    api.get('/admin/agency').then((a) => { cached = a; setAgency(a); }).catch(() => {});
  }, []);
  const { pathname } = useLocation();
  const posting = pathname === '/admin/jobs/new';
  // [to, icon, label, active?]: Jobs stays lit on a job's pages, but not on Post a job.
  const nav = [
    ['/admin/today', Home, t('Today')],
    ['/admin/jobs/new', SquarePlus, t('Post a job'), posting],
    ['/admin/jobs', Briefcase, t('Jobs'), pathname.startsWith('/admin/jobs') && !posting],
    // Everyone who called the line; a caller with no job opens at /admin/candidates/:id, under Callers.
    ...(FEATURES.allCallers ? [['/admin/callers', Users, t('Callers'), pathname.startsWith('/admin/callers') || pathname.startsWith('/admin/candidates/')]] : []),
    ['/admin/leads', Network, t('Kaamyab leads')],
    ['/admin/live', Activity, t('Live engine')],
    ['/admin/plan', Wallet, t('Plan')],
  ];
  return (
    <AgencyCtx.Provider value={agency}>
      <div className="ag" lang={t.lang}>
        <aside className="ag-side">
          <div className="ag-logo">kaamyab</div>
          <nav className="ag-nav" aria-label={t('Main')}>
            {nav.map(([to, Icon, label, active]) => (
              <NavLink key={to} to={to} end className={({ isActive }) => ((active ?? isActive) ? 'active' : '')}><Icon size={19} strokeWidth={1.6} />{label}</NavLink>
            ))}
          </nav>
          {agency && pathname !== '/admin/today' && (
            <div className="ag-line">
              <div className="k">{t('Your hiring line')}</div>
              <div className="n">{agency.hiringNumber}</div>
              <div className="s"><span className={`dot ${agency.line?.ready ? 'ok' : 'warn'}`} />{agency.line?.ready ? t('Answering 24×7') : t('Not on a phone line yet')}</div>
              {!agency.line?.ready && <a className="link-accent" href={`/j/${agency.slug || 'quickstaff'}/${agency.tryJob || ''}`} target="_blank" rel="noreferrer" style={{ fontSize: 14, display: 'inline-block', marginTop: 8 }}>{t('Try a call as a worker')}</a>}
            </div>
          )}
          <div className="ag-foot">
            {agency && <div>{agency.name} · {agency.city}<div className="sub">{agency.recruiter}</div></div>}
            <div style={{ marginTop: 12 }}><NavLink to="/admin/logout">{t('Log out')}</NavLink></div>
          </div>
        </aside>
        <main className="ag-main">
          <div className="ag-top"><LangSwitch /></div>
          {children}
        </main>
      </div>
    </AgencyCtx.Provider>
  );
}

const tr = (en, vars) => translate(adminLang(), en, vars);

export const inr = (n) => (n === null || n === undefined ? '' : `₹${Number(n).toLocaleString('en-IN')}`);
export const ago = (ms, now = Date.now()) => {
  if (!ms) return '';
  const m = Math.max(1, Math.round((now - ms) / 60000));
  if (m < 60) return tr('{n} min ago', { n: m });
  const h = Math.round(m / 60);
  if (h < 24) return tr('{n} h ago', { n: h });
  const d = Math.round(h / 24);
  if (d < 7) return tr(d > 1 ? '{n} days ago' : '1 day ago', { n: d });
  const w = Math.round(d / 7);
  return tr(w > 1 ? '{n} weeks ago' : '1 week ago', { n: w });
};
export const clock = (ms) => (ms ? new Date(ms).toLocaleTimeString(adminLocale(), { hour: 'numeric', minute: '2-digit' }).toLowerCase() : '');
export const dayMonth = (ms) => (ms ? new Date(ms).toLocaleDateString(adminLocale(), { day: 'numeric', month: 'short' }) : '');

export function Loading() {
  return <div className="hint-line" style={{ padding: 40 }}><div className="spinner" /> {tr('Loading')}</div>;
}
/**
 * A red message that goes away after 5 seconds. Pass onClear (e.g. () => setError('')) so the
 * same message can show again next time; without it the box just hides until the error changes.
 */
export function ErrorBox({ error, onClear }) {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    setHidden(false);
    if (!error) return undefined;
    const timer = setTimeout(() => (onClear ? onClear() : setHidden(true)), 5000);
    return () => clearTimeout(timer);
  }, [error]); // eslint-disable-line react-hooks/exhaustive-deps
  return error && !hidden ? <div className="error-box" role="alert" style={{ marginBottom: 16 }}>{error}</div> : null;
}

/** Job picker used on a job's candidates and its "more candidates" page. */
export function JobSelect({ jobs, value, onChange, label }) {
  const t = useT();
  return (
    <div className="fld" style={{ minWidth: 300 }}>
      <label htmlFor="job-pick">{label || t('Matching for')}</label>
      <select id="job-pick" value={value || ''} onChange={(e) => onChange(e.target.value)}>
        {jobs.map((j) => <option key={j.id} value={j.id}>{t('Job ID: {num}', { num: j.number })} · {j.role} · {j.area}</option>)}
      </select>
    </div>
  );
}
