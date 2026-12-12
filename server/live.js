// Live engine log: what the engine does on every call, as it happens (for the agency's "Live engine"
// page). In memory only: the last events per agency, and a feed for open pages (server-sent events).
// Nothing here decides anything; it only reports what the engine already did.

import { EventEmitter } from 'node:events';

const KEEP = 400;
// Seed data replays calls with old times; those are history, not live, and stay out of the log.
const STALE_MS = 10 * 60 * 1000;
const bus = new EventEmitter();
bus.setMaxListeners(100);
const recentBy = new Map(); // agencyId -> events, oldest first
let seq = 0;

/** Masks a phone number to its last 3 digits ("•••••••123"). */
export function maskPhone(phone) {
  const d = String(phone || '').replace(/\D/g, '');
  return d ? `${'•'.repeat(Math.max(0, Math.min(d.length, 10) - 3))}${d.slice(-3)}` : '';
}

/**
 * Records one event. `call` is { id, kind: 'line' | 'app' | 'lead', name?, phone? } (the phone is masked here).
 * Never throws: the log must not break a call.
 */
export function emit(agencyId, call, type, data = {}, at = Date.now()) {
  if (at < Date.now() - STALE_MS) return null;
  try {
    const ev = { seq: ++seq, at, agency: agencyId || 'quickstaff', call: { id: call.id, kind: call.kind || 'line', name: call.name || '', phone: call.phone ? maskPhone(call.phone) : '' }, type, data };
    const list = recentBy.get(ev.agency) || [];
    list.push(ev);
    if (list.length > KEEP) list.splice(0, list.length - KEEP);
    recentBy.set(ev.agency, list);
    bus.emit('event', ev);
    return ev;
  } catch {
    return null;
  }
}

/** Emits several events from the engine diff (see engine/trace.js), in order. */
export function emitAll(agencyId, call, events, at = Date.now()) {
  for (const e of events || []) emit(agencyId, call, e.type, e.data, at);
}

export function recent(agencyId) {
  return [...(recentBy.get(agencyId) || [])];
}

/** Calls fn(event) for every new event; returns the unsubscribe function. */
export function subscribe(fn) {
  bus.on('event', fn);
  return () => bus.off('event', fn);
}

/** Test helper. */
export function clear() {
  recentBy.clear();
}

/**
 * Express handler for the page's feed: the recent events, then each new one, with a heartbeat so
 * proxies (Render) keep the connection open.
 */
export function sseHandler(agencyOf) {
  return (req, res) => {
    const agency = agencyOf(req);
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.flushHeaders?.();
    const send = (ev) => res.write(`id: ${ev.seq}\ndata: ${JSON.stringify(ev)}\n\n`);
    const after = Number(req.get('Last-Event-ID') || req.query.after || 0);
    for (const ev of recent(agency)) if (ev.seq > after) send(ev);
    const off = subscribe((ev) => { if (ev.agency === agency) send(ev); });
    const beat = setInterval(() => res.write(': beat\n\n'), 20000);
    req.on('close', () => { clearInterval(beat); off(); });
  };
}
