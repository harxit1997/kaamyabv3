// The agency screens' language (en, hi or mr) for the current admin request.
// The browser sends X-Admin-Lang on every /api/admin call; adminLangMiddleware keeps it for the
// rest of that request, so agency.js / network.js / billing.js can call reqLang() instead of
// threading a lang argument through every function. Outside a request (tests, seed) it is 'en'.
import { AsyncLocalStorage } from 'node:async_hooks';

const store = new AsyncLocalStorage();
const LANGS = ['en', 'hi', 'mr'];

export const reqLang = () => store.getStore() || 'en';
/** Run fn with the admin language set to lang (tests use this). */
export const withLang = (lang, fn) => store.run(LANGS.includes(lang) ? lang : 'en', fn);
export function adminLangMiddleware(req, res, next) {
  withLang(String(req.get('x-admin-lang') || 'en').toLowerCase(), next);
}
