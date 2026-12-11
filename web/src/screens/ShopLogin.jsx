import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Store } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Logo } from '../components.jsx';
import { AdminLangProvider, LangSwitch, useT } from './agency/lang.jsx';

/**
 * Shop or small business login: mobile number -> 4-digit code, plus the shop's name and area the
 * first time. No SMS provider yet, so the code is shown on screen (demo code).
 */
export default function ShopLogin() {
  return <AdminLangProvider><ShopLoginInner /></AdminLangProvider>;
}

const ERRORS = {
  bad_phone: 'Enter a 10-digit mobile number.',
  wrong_code: 'That code is not right. Try again.',
  code_expired: 'That code has expired. Ask for a new one.',
  too_many_tries: 'That code has expired. Ask for a new one.',
  shop_details_required: 'Add your shop name and area.',
  shop_name_required: 'Add your shop name and area.',
  area_required: 'Add your shop name and area.',
};

function ShopLoginInner() {
  const t = useT();
  const { loginShop, expired } = useAuth();
  const navigate = useNavigate();
  const loc = useLocation();
  const [step, setStep] = useState('phone');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [owner, setOwner] = useState('');
  const [areaKey, setAreaKey] = useState('');
  const [areas, setAreas] = useState([]);
  const [isNew, setIsNew] = useState(false);
  const [demoCode, setDemoCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const dest = loc.state?.from?.startsWith('/shop') && loc.state.from !== '/shop/login' ? loc.state.from : '/shop/leads';
  useEffect(() => { api.get('/areas').then(setAreas).catch(() => {}); }, []);
  const areaLabel = (a) => (t.lang === 'hi' ? a.hi : t.lang === 'mr' ? a.mr : a.en);

  const fail = (e) => setError(e.message === 'wait' ? t('Wait {n} seconds before asking for a new code.', { n: e.data?.retryIn || 30 }) : t(ERRORS[e.message] || 'Something went wrong. Try again.'));
  const sendCode = async (e) => {
    e?.preventDefault();
    setError(''); setBusy(true);
    try {
      const r = await api.post('/auth/shop/start', { phone });
      setIsNew(r.isNew); setDemoCode(r.demoCode); setStep('code');
    } catch (err) { fail(err); } finally { setBusy(false); }
  };
  const verify = async (e) => {
    e.preventDefault();
    setError(''); setBusy(true);
    try {
      const r = await api.post('/auth/shop/verify', { phone, code, name, owner, areaKey });
      loginShop(r.shop);
      navigate(dest, { replace: true });
    } catch (err) { fail(err); } finally { setBusy(false); }
  };

  return (
    <div className="admin-login">
      <form className="admin-card" onSubmit={step === 'phone' ? sendCode : verify}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <Logo to="/shop/login" />
          <LangSwitch />
        </div>
        <div className="big-icon" style={{ marginTop: 18 }}><Store size={26} /></div>
        <h1 className="title" style={{ fontSize: 32 }}>{t('Shop or small business')}</h1>
        <p className="subtitle">{t('Need people fast for your shop, cafe or business? See workers who want work, and Kaamyab calls the ones you pick.')}</p>
        {expired === 'shop' && <div className="banner" role="alert" style={{ marginTop: 14, marginBottom: 0 }}>{t('Your session ended. Please log in again.')}</div>}
        {step === 'phone' ? (
          <div className="field" style={{ marginTop: 22 }}>
            <label htmlFor="phone">{t('Your mobile number')}</label>
            <input id="phone" type="tel" inputMode="numeric" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98xxxxxxxx" required />
          </div>
        ) : (
          <>
            <p className="card-sub" style={{ marginTop: 18 }}>{t('We sent a 4-digit code to {phone}.', { phone })} <button type="button" className="link-accent" onClick={() => { setStep('phone'); setCode(''); setError(''); }}>{t('Change number')}</button></p>
            <div className="field">
              <label htmlFor="code">{t('Code')}</label>
              <input id="code" inputMode="numeric" autoComplete="one-time-code" maxLength={4} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} required />
            </div>
            {demoCode && <div className="demo-code">{t('Demo code:')} <b className="mono">{demoCode}</b> <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCode(demoCode)}>{t('Fill in')}</button></div>}
            {isNew && (
              <>
                <p className="card-sub" style={{ marginTop: 18 }}>{t('First time here: tell us about your shop.')}</p>
                <div className="field">
                  <label htmlFor="shop-name">{t('Shop or business name')}</label>
                  <input id="shop-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={t('For example, Chai Point Cafe')} required />
                </div>
                <div className="field">
                  <label htmlFor="shop-area">{t('Area')}</label>
                  <select id="shop-area" value={areaKey} onChange={(e) => setAreaKey(e.target.value)} required>
                    <option value="">{t('Pick your area')}</option>
                    {areas.map((a) => <option key={a.key} value={a.key}>{areaLabel(a)}</option>)}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="owner">{t('Your name (optional)')}</label>
                  <input id="owner" value={owner} onChange={(e) => setOwner(e.target.value)} />
                </div>
              </>
            )}
          </>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn btn-black btn-lg btn-block" disabled={busy}>{step === 'phone' ? t('Get code') : busy ? t('Logging in…') : t('Log in')}</button>
        <Link to="/admin/login" className="w-recruiter">{t('Staffing agency? Log in here')}</Link>
      </form>
    </div>
  );
}

/** /shop/logout: ends the shop session and goes back to the shop login. */
export function ShopLogout() {
  const { logoutShop } = useAuth();
  const navigate = useNavigate();
  useEffect(() => { logoutShop().then(() => navigate('/shop/login', { replace: true })); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
