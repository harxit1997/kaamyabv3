// Realtime voice for the in-app call: a WebSocket per call at /api/sessions/:id/live.
//
//   browser mic --(16 kHz PCM frames)--> this server --(audio_input)--> Sarvam Saaras realtime STT
//   browser <--(speech_start / partial / final)-- this server <--(VAD + transcripts)-- Sarvam
//
// The Sarvam key stays on the server. The socket is only opened for a logged-in worker on their
// own call (or an admin), from this site's own pages.

import { WebSocketServer } from 'ws';

const MAX_SESSION_MS = 15 * 60 * 1000;

export function attachRealtime(server, { auth, svc, store, providers }) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

  server.on('upgrade', (req, socket, head) => {
    const m = /^\/api\/sessions\/([\w-]{1,64})\/live(?:\?.*)?$/.exec(req.url || '');
    const refuse = (code, text) => {
      socket.write(`HTTP/1.1 ${code} ${text}\r\nConnection: close\r\n\r\n`);
      socket.destroy();
    };
    if (!m) return refuse(404, 'Not Found');
    // Same-origin only (the Vite dev server on :5173 proxies to us during development).
    const origin = req.headers.origin;
    if (origin) {
      let host = '';
      try { host = new URL(origin).host; } catch { /* bad origin */ }
      if (host !== req.headers.host && !/^localhost:5173$/.test(host)) return refuse(403, 'Forbidden');
    }
    auth.loadAuth(req, null, () => {});
    if (!svc.canAccessCall(m[1], req)) return refuse(401, 'Unauthorized');
    if (!providers.liveAvailable()) return refuse(503, 'Service Unavailable');
    const cand = store.getCandidate(m[1]);
    // A Demo-mode call (over a limit, or the credit ran out) uses browser speech, not Sarvam.
    if (cand?.state?.demo) return refuse(503, 'Service Unavailable');
    wss.handleUpgrade(req, socket, head, (ws) => bridge(ws, cand.lang, providers));
  });
}

function bridge(ws, lang, providers) {
  const send = (msg) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
  };
  const stt = providers.openRealtimeStt(lang, (ev) => {
    if (ev.type === 'closed') {
      send({ type: 'closed' });
      ws.close(1011, 'stt closed');
      return;
    }
    send(ev);
  });
  const limit = setTimeout(() => ws.close(1000, 'call too long'), MAX_SESSION_MS);
  ws.on('message', (data, isBinary) => {
    if (isBinary) stt.send(Buffer.from(data));
  });
  ws.on('close', () => {
    clearTimeout(limit);
    stt.close();
  });
  ws.on('error', () => ws.close());
}
