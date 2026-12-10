// Real phone calls through Sarvam Voice Agents (https://docs.sarvam.ai/voice-agents/api/introduction).
//
// Off unless every SARVAM_VA_* setting below is present. Voice Agents is a separate Sarvam product
// with its own workspace API key; the agent itself (voice, prompt, telephony number) is built in
// the Sarvam platform. See docs/sarvam-voice-agent.md for the agent prompt and variables.
//
//   POST https://apps.sarvam.ai/api/outbounds/v1/orgs/{org}/workspaces/{ws}/outbounds   (X-API-Key)
//   -> { attempt_id }; when the call ends Sarvam POSTs the transcript and the agent's variables
//   to our webhook (/api/webhooks/sarvam-voice/:id).

import { createHmac, timingSafeEqual } from 'node:crypto';

const BASE = 'https://apps.sarvam.ai/api/outbounds/v1';
// A value pasted as the whole line ("SARVAM_VA_WORKSPACE_ID=0123...") still works: drop the "NAME=".
const env = (k) => (process.env[k]?.trim() || '').replace(new RegExp(`^${k}\\s*=\\s*`), '').replace(/^(["'])(.*)\1$/, '$2').trim();

export function config() {
  return {
    apiKey: env('SARVAM_VA_API_KEY'),
    orgId: env('SARVAM_VA_ORG_ID'),
    workspaceId: env('SARVAM_VA_WORKSPACE_ID'),
    appId: env('SARVAM_VA_APP_ID'),
    appVersion: Number(env('SARVAM_VA_APP_VERSION') || 1),
    connectionId: env('SARVAM_VA_CONNECTION_ID'),
    agentNumber: env('SARVAM_VA_AGENT_NUMBER'),
    publicUrl: env('PUBLIC_URL').replace(/\/+$/, ''),
  };
}

/** What kind of key this is, without any of its secret part. */
export function keyShape(k = '') {
  const kind = /^sk_samvaad_/.test(k) ? 'a Voice Agents key (sk_samvaad_)' : /^sk_/.test(k) ? 'a Sarvam model API key (sk_), not a Voice Agents key' : 'not a Sarvam key';
  return `${kind}, ${k.length} characters${/^["']|["']$/.test(k) ? ', wrapped in quotes' : ''}`;
}

/** The settings still missing (empty when phone calls are ready). */
export function missing() {
  const c = config();
  const need = { SARVAM_VA_API_KEY: c.apiKey, SARVAM_VA_ORG_ID: c.orgId, SARVAM_VA_WORKSPACE_ID: c.workspaceId, SARVAM_VA_APP_ID: c.appId, SARVAM_VA_CONNECTION_ID: c.connectionId, SARVAM_VA_AGENT_NUMBER: c.agentNumber, PUBLIC_URL: c.publicUrl };
  return Object.entries(need).filter(([, v]) => !v).map(([k]) => k);
}

export const configured = () => missing().length === 0;

// The webhook URL carries an HMAC of the application id, so only Sarvam (which we gave the URL to)
// can post results for that call.
const secret = () => env('SARVAM_VA_WEBHOOK_SECRET') || env('SARVAM_VA_API_KEY');
export const webhookToken = (id) => createHmac('sha256', secret()).update(`kaamyab-call:${id}`).digest('hex').slice(0, 32);
export function verifyWebhookToken(id, token) {
  if (!secret() || typeof token !== 'string' || token.length !== 32) return false;
  return timingSafeEqual(Buffer.from(webhookToken(id)), Buffer.from(token));
}

/** +91 E.164 form of a 10-digit Indian mobile number. */
export const e164 = (phone) => `+91${String(phone).replace(/\D/g, '').slice(-10)}`;

/**
 * Which numbers may get a real outbound call. OUTBOUND_ALLOW is a comma-separated list of 10-digit
 * numbers, or "*" for any number. Empty (the default) means none: every call then runs in the
 * browser instead. This keeps a test deployment from ringing the made-up numbers of seeded demo
 * workers (they may belong to real people) and stops anyone with the public job link from making
 * the agency's number call strangers on the agency's credit.
 */
export function outboundAllowed(phone) {
  const list = env('OUTBOUND_ALLOW');
  if (!list) return false;
  if (list === '*') return true;
  const d = String(phone || '').replace(/\D/g, '').slice(-10);
  return d.length === 10 && list.split(',').some((n) => n.replace(/\D/g, '').slice(-10) === d);
}

/**
 * Places one outbound call.
 * @returns {Promise<string>} the Sarvam attempt id
 */
export async function placeCall({ id, phone, variables, webhookUrl = null }) {
  if (!configured()) throw Object.assign(new Error(`Phone calls are not set up (missing ${missing().join(', ')})`), { status: 503 });
  if (!outboundAllowed(phone)) throw Object.assign(new Error('This number is not in OUTBOUND_ALLOW, so no real call is placed'), { status: 403 });
  const c = config();
  const body = {
    app_config: {
      app_id: c.appId,
      app_version: c.appVersion,
      app_type: 'agent',
      connection_config: { connection_id: c.connectionId, agent_phone_number: c.agentNumber },
      agent_variables: variables,
    },
    user_config: { user_phone_number: e164(phone) },
    webhook_config: { url: webhookUrl || `${c.publicUrl}/api/webhooks/sarvam-voice/${id}?token=${webhookToken(id)}`, metadata: { application_id: id } },
  };
  const res = await fetch(`${BASE}/orgs/${encodeURIComponent(c.orgId)}/workspaces/${encodeURIComponent(c.workspaceId)}/outbounds`, {
    method: 'POST',
    headers: { 'X-API-Key': c.apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.attempt_id) {
    const detail = json?.detail || json?.error?.message || json?.message || '';
    // On a refused key, say what kind of key was sent (never the key): a Voice Agents key starts sk_samvaad_.
    if (res.status === 401 || res.status === 403) console.error(`Sarvam refused SARVAM_VA_API_KEY: ${keyShape(c.apiKey)}; org ${c.orgId}, workspace ${c.workspaceId}, app ${c.appId} v${c.appVersion}`);
    throw Object.assign(new Error(`Sarvam outbound call failed (${res.status})${detail ? `: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`), { status: 502 });
  }
  return json.attempt_id;
}
