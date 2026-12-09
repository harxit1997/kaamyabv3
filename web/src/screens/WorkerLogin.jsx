import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, KeyRound, Phone, User } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Logo } from '../components.jsx';
import { LangSwitch, ListenButton } from '../worker.jsx';
import { tr } from '../i18n.js';

const LANG_CARDS = [
  { key: 'hi', big: 'हिंदी', line: 'हिंदी में काम देखें' },
  { key: 'mr', big: 'मराठी', line: 'मराठीत काम पहा' },
  { key: 'en', big: 'English', line: 'See jobs in English' },
];

const ERRORS = { bad_phone: 'phoneError', wrong_code: 'wrongCode', code_expired: 'codeExpired', too_many_tries: 'codeExpired', name_required: 'nameError' };

/**
 * Worker login and registration in one flow:
 * choose language -> mobile number -> 4-digit code (+ name the first time).
 */
export default function WorkerLogin() {
  const { lang, setLang, loginUser, expired } = useAuth();
  const navigate = useNavigate();
  const loc = useLocation();
  const [step, setStep] = useState(lang ? 'phone' : 'lang');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [isNew, setIsNew] = useState(false);
  const [demoCode, setDemoCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [resendIn, setResendIn] = useState(0);
  const L = lang || 'hi';
  const dest = loc.state?.from && !loc.state.from.startsWith('/login') ? loc.state.from : '/jobs';

  // Countdown before a new code may be requested.
  useEffect(() => {
    if (resendIn <= 0) return undefined;
    const t = setTimeout(() => setResendIn((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  const fail = (e) => {
    if (e.message === 'wait') {
      setResendIn(e.data?.retryIn || 30);
      return setError(tr('resendIn', L, { n: e.data?.retryIn || 30 }));
    }
    setError(tr(ERRORS[e.message] || 'networkIssue', L));
  };

  const sendCode = async (e) => {
    e?.preventDefault();
    setError('');
    setBusy(true);
    try {
      const r = await api.post('/auth/user/start', { phone });
      setIsNew(r.isNew);
      setDemoCode(r.demoCode);
      setCode(r.demoCode); // demo: filled in for you, since SMS is not connected
      setResendIn(r.resendIn || 30);
      setStep('code');
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const verify = async (e) => {
    e.preventDefault();
    setError('');
    if (isNew && !name.trim()) return setError(tr('nameError', L));
    setBusy(true);
    try {
      const r = await api.post('/auth/user/verify', { phone, code, name: name.trim(), lang: L });
      loginUser(r.user);
      navigate(dest, { replace: true });
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="phone-page">
      <div className="phone" lang={L}>
        <div className="apply-top">
          <Logo to="/" />
          {step !== 'lang' && <LangSwitch compact />}
        </div>
        {step !== 'lang' && (
          <div className="w-pad" style={{ paddingBottom: 0 }}>
            <button type="button" className="back-pill" onClick={() => (step === 'code' ? setStep('phone') : navigate('/'))}>
              <ChevronLeft size={18} /> {tr('back', L)}
            </button>
          </div>
        )}
        {expired === 'user' && step !== 'lang' && <div className="w-pad" style={{ paddingBottom: 0 }}><div className="banner" role="alert">{tr('sessionExpired', L)}</div></div>}

        {step === 'lang' && (
          <div className="w-pad">
            <h1 className="w-title">भाषा चुनें<br />भाषा निवडा<br /><span lang="en">Choose language</span></h1>
            <div className="lang-cards">
              {LANG_CARDS.map((c) => (
                <button key={c.key} className="lang-card" lang={c.key} onClick={() => { setLang(c.key); setStep('phone'); }}>
                  <span><b>{c.big}</b><small>{c.line}</small></span>
                  <ChevronRight size={22} />
                </button>
              ))}
            </div>
          </div>
        )}

        {step === 'phone' && (
          <form className="w-pad" onSubmit={sendCode} noValidate>
            <div className="big-icon"><Phone size={30} /></div>
            <h1 className="w-title">{tr('loginTitle', L)}</h1>
            <p className="w-sub">{tr('loginSub', L)}</p>
            <ListenButton lang={L} text={`${tr('loginTitle', L)}. ${tr('loginSub', L)}`} />
            <div className="field" style={{ marginTop: 20 }}>
              <label htmlFor="phone">{tr('mobile', L)}</label>
              <div className="phone-input">
                <span>+91</span>
                <input id="phone" type="tel" inputMode="numeric" autoComplete="tel-national" autoFocus placeholder="98765 43210"
                  value={phone} onChange={(e) => setPhone(e.target.value.replace(/[^\d ]/g, '').slice(0, 11))} aria-invalid={!!error} />
              </div>
            </div>
            {error && <div className="form-error" role="alert">{error}</div>}
            <button className="btn btn-primary btn-lg btn-block" disabled={busy || phone.replace(/\D/g, '').length < 10}>{tr('continue', L)}</button>
            <p className="w-demo" lang="en">Demo: any 10-digit mobile works. Seeded worker: 98765 00001 (Ravi Kumar).</p>
            <Link className="w-recruiter" to="/admin/login">{tr('recruiter', L)}</Link>
          </form>
        )}

        {step === 'code' && (
          <form className="w-pad" onSubmit={verify} noValidate>
            <div className="big-icon"><KeyRound size={30} /></div>
            <h1 className="w-title">{tr('codeTitle', L)}</h1>
            <p className="w-sub">{tr('codeSub', L, { phone: `+91 ${phone}` })}</p>
            <div className="demo-code" role="note">{tr('demoCode', L, { code: demoCode })}</div>
            <div className="field">
              <label htmlFor="code">{tr('codeTitle', L)}</label>
              <input id="code" className="code-input" inputMode="numeric" autoComplete="one-time-code" maxLength={4}
                value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 4))} />
            </div>
            {isNew && (
              <div className="field">
                <label htmlFor="name"><User size={14} style={{ verticalAlign: -2 }} /> {tr('newHere', L)}</label>
                <input id="name" autoComplete="name" autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
              </div>
            )}
            {error && <div className="form-error" role="alert">{error}</div>}
            <button className="btn btn-primary btn-lg btn-block" disabled={busy || code.length !== 4}>{tr('continue', L)}</button>
            <div className="code-actions">
              <button type="button" className="btn btn-ghost" onClick={() => { setStep('phone'); setError(''); }}>{tr('changeNumber', L)}</button>
              <button type="button" className="btn btn-ghost" disabled={resendIn > 0 || busy} onClick={sendCode}>
                {resendIn > 0 ? tr('resendIn', L, { n: resendIn }) : tr('resend', L)}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
