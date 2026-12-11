// Tiny fetch wrapper for the Kaamyab API.
import { callHeaders } from './callAuth.js';
import { adminLang } from './screens/agency/lang.jsx';

// When a logged-in request comes back 401 (session expired or logged out elsewhere), it fires a
// "kb-unauthorized" event so the app can send the person back to the right login screen.

async function request(method, path, body) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(path.startsWith('/sessions/') ? callHeaders() : {}), ...(path.startsWith('/admin') || path.startsWith('/shop') ? { 'X-Admin-Lang': adminLang() } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* empty body */
  }
  if (res.status === 401 && !path.startsWith('/auth/')) {
    window.dispatchEvent(new CustomEvent('kb-unauthorized', { detail: path.startsWith('/admin') ? 'admin' : path.startsWith('/shop') ? 'shop' : 'user' }));
  }
  if (!res.ok) throw Object.assign(new Error(data?.error || `Request failed (${res.status})`), { status: res.status, data });
  return data;
}

export const api = {
  get: (p) => request('GET', p),
  post: (p, b = {}) => request('POST', p, b),
  del: (p) => request('DELETE', p),
};
