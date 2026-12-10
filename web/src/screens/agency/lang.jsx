// Agency (admin) screens in English, Hindi or Marathi. The recruiter picks one at the top of
// every screen; it is kept in the browser and sent with every /api/admin request (X-Admin-Lang),
// so names the server builds (roles, areas, shifts, interview slots) come back in it too.
//
// Usage: const t = useT(); t('Close job'); t('{n} openings', { n: 4 }).
// The English text is the key. Translations live in ./i18n/*.js as { 'English': { hi, mr } };
// a missing one falls back to English. server/tests/admin-i18n.test.js checks every t('...')
// in the agency screens has both.
import { createContext, useContext, useMemo, useState } from 'react';
import { Languages } from 'lucide-react';
import DICT from './i18n/index.js';

const KEY = 'kaamyab.adminLang';
export const ADMIN_LANGS = [['en', 'English'], ['hi', 'हिंदी'], ['mr', 'मराठी']];
const valid = (l) => (ADMIN_LANGS.some(([k]) => k === l) ? l : 'en');

let current = valid(typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : 'en');
/** The admin's language right now (for plain helpers such as ago() and the API client). */
export const adminLang = () => current;
/** Locale for dates and numbers; digits stay Latin in every language. */
export const adminLocale = (l = current) => ({ hi: 'hi-IN', mr: 'mr-IN-u-nu-latn', en: 'en-IN' }[l]);

export function translate(lang, en, vars = {}) {
  const tpl = lang === 'en' ? en : (DICT[en]?.[lang] ?? en);
  return String(tpl).replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));
}

const Ctx = createContext(null);

/** Wraps an admin screen. Changing the language re-mounts the screen, so it reloads its data in the new language. */
export function AdminLangProvider({ children }) {
  const [lang, setLangState] = useState(current);
  const value = useMemo(() => ({
    lang,
    setLang: (l) => { current = valid(l); localStorage.setItem(KEY, current); setLangState(current); },
  }), [lang]);
  return <Ctx.Provider value={value}><div key={lang} lang={lang} style={{ display: 'contents' }}>{children}</div></Ctx.Provider>;
}

export function useAdminLang() {
  return useContext(Ctx) || { lang: current, setLang: () => {} };
}

/** t(english, vars) in the admin's language. t.lang is the language code. */
export function useT() {
  const { lang } = useAdminLang();
  return useMemo(() => Object.assign((en, vars) => translate(lang, en, vars), { lang }), [lang]);
}

/** English · हिंदी · मराठी switch. */
export function LangSwitch() {
  const { lang, setLang } = useAdminLang();
  return (
    <div className="lang-switch" role="group" aria-label="Language / भाषा">
      <Languages size={16} aria-hidden="true" />
      {ADMIN_LANGS.map(([k, label]) => (
        <button key={k} type="button" lang={k} aria-pressed={lang === k} onClick={() => setLang(k)}>{label}</button>
      ))}
    </div>
  );
}
