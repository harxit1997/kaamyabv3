// A hiring-line call taken from a job link has no login. The server hands back a token for that one
// call; it is kept for this tab only and sent with every request about the call.

const KEY = 'kb-call';

export function setCallAuth(id, token) {
  try { sessionStorage.setItem(KEY, JSON.stringify({ id, token })); } catch { /* private mode */ }
}

export function getCallAuth() {
  try { return JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch { return null; }
}

/** Headers for a request about the current line call (empty when there is none). */
export function callHeaders() {
  const a = getCallAuth();
  return a?.token ? { 'X-Call-Id': a.id, 'X-Call-Token': a.token } : {};
}

/** Query string for URLs that can't carry headers (audio elements, WebSockets). */
export function callQuery() {
  const a = getCallAuth();
  return a?.token ? `cid=${encodeURIComponent(a.id)}&t=${a.token}` : '';
}
