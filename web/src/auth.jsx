import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { api } from './api.js';

// Who is logged in (worker and/or admin), the worker app's language, and whether a session just
// expired (so the login screen can explain why the person was sent back).
const AuthContext = createContext(null);

function storedLang() {
  try {
    const l = localStorage.getItem('kb_lang');
    return ['hi', 'mr', 'en'].includes(l) ? l : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(undefined); // undefined = still loading
  const [admin, setAdmin] = useState(undefined);
  const [shop, setShop] = useState(undefined);
  const [adminHint, setAdminHint] = useState(null);
  const [lang, setLangState] = useState(storedLang());
  const [expired, setExpired] = useState(null); // 'user' | 'admin' | null

  const refresh = useCallback(async () => {
    const [u, a, s] = await Promise.all([
      api.get('/auth/user/me').catch(() => ({ user: null })),
      api.get('/auth/admin/me').catch(() => ({ admin: null })),
      api.get('/auth/shop/me').catch(() => ({ shop: null })),
    ]);
    setShop(s.shop);
    setUser(u.user);
    if (u.user?.lang) setLangState(u.user.lang);
    setAdmin(a.admin);
    setAdminHint(a.demoHint || null);
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  // A protected request failed with 401: the session is gone. Clear it; the route guard
  // then redirects to the matching login screen.
  const userRef = useRef(user);
  const adminRef = useRef(admin);
  const shopRef = useRef(shop);
  shopRef.current = shop;
  userRef.current = user;
  adminRef.current = admin;
  useEffect(() => {
    const onUnauthorized = (e) => {
      if (e.detail === 'shop') {
        if (shopRef.current) setExpired('shop');
        setShop(null);
      } else if (e.detail === 'admin') {
        if (adminRef.current) setExpired('admin');
        setAdmin(null);
      } else {
        if (userRef.current) setExpired('user');
        setUser(null);
      }
    };
    window.addEventListener('kb-unauthorized', onUnauthorized);
    return () => window.removeEventListener('kb-unauthorized', onUnauthorized);
  }, []);

  /** Changes the worker app language (saved on this phone, and on the account when logged in). */
  const setLang = useCallback(async (l) => {
    setLangState(l);
    try { localStorage.setItem('kb_lang', l); } catch { /* private mode */ }
    if (user) {
      const r = await api.post('/me/lang', { lang: l }).catch(() => null);
      if (r?.user) setUser(r.user);
    }
  }, [user]);

  const loginUser = (u) => { setUser(u); setExpired(null); };
  const loginAdmin = (a) => { setAdmin(a); setExpired(null); };
  const logoutUser = async () => {
    await api.post('/auth/user/logout').catch(() => {});
    setUser(null);
    setExpired(null);
  };
  const loginShop = (s) => { setShop(s); setExpired(null); };
  const logoutShop = async () => {
    await api.post('/auth/shop/logout').catch(() => {});
    setShop(null);
    setExpired(null);
  };
  const logoutAdmin = async () => {
    await api.post('/auth/admin/logout').catch(() => {});
    setAdmin(null);
    setExpired(null);
  };

  return (
    <AuthContext.Provider value={{
      user, admin, shop, adminHint, lang, setLang, refresh, expired,
      loginUser, loginAdmin, logoutUser, logoutAdmin, loginShop, logoutShop,
      // kept for screens that update the user record directly
      setUser, setAdmin,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);

function Loading() {
  return <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}><div className="spinner" /></div>;
}

/** Worker-only pages: send to the mobile-number login first, then come back. */
export function RequireUser({ children }) {
  const { user } = useAuth();
  const loc = useLocation();
  if (user === undefined) return <Loading />;
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  return children;
}

/** Recruiter-only pages. */
export function RequireAdmin({ children }) {
  const { admin } = useAuth();
  const loc = useLocation();
  if (admin === undefined) return <Loading />;
  if (!admin) return <Navigate to="/admin/login" replace state={{ from: loc.pathname }} />;
  return children;
}

/** Shop pages (small businesses): send to the shop login first. */
export function RequireShop({ children }) {
  const { shop } = useAuth();
  const loc = useLocation();
  if (shop === undefined) return <Loading />;
  if (!shop) return <Navigate to="/shop/login" replace state={{ from: loc.pathname }} />;
  return children;
}

/** Call screens: the worker who applied, or the admin watching. */
export function RequireAnyLogin({ children }) {
  const { user, admin } = useAuth();
  const loc = useLocation();
  if (user === undefined || admin === undefined) return <Loading />;
  if (!user && !admin) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  return children;
}

/** Login screens: already logged in? Go straight on. */
export function GuestOnly({ kind, to, children }) {
  const auth = useAuth();
  const who = kind === 'admin' ? auth.admin : kind === 'shop' ? auth.shop : auth.user;
  const loc = useLocation();
  if (who === undefined) return <Loading />;
  if (who) return <Navigate to={loc.state?.from || to} replace />;
  return children;
}
