// Protects the Sarvam credit on a public link. Each screening call is checked once, when the worker
// answers it:
//   - at most CALLS_PER_IP_PER_DAY live calls per IP address per day (default 20),
//   - at most DAILY_SESSION_CAP live calls per day in total (default 200),
//   - none while Sarvam reports the credit is used up (HTTP 402).
// A call over a limit is not refused: it runs in Demo mode (browser speech, rules, no Sarvam calls)
// and shows the "Demo mode" badge. Days follow India time. Counts are kept in memory, so they reset
// when the server restarts. A value of 0 means "no limit".

const IST_OFFSET_MS = 5.5 * 3600 * 1000;
const CREDIT_PAUSE_MS = 30 * 60 * 1000; // after a 402, try Sarvam again after 30 minutes

const intEnv = (name, fallback) => {
  const v = Number.parseInt(process.env[name] ?? '', 10);
  return Number.isFinite(v) && v >= 0 ? v : fallback;
};

export function limitsConfig() {
  return { perIp: intEnv('CALLS_PER_IP_PER_DAY', 20), daily: intEnv('DAILY_SESSION_CAP', 200) };
}

/** A limiter with its own counters (one per server; tests make their own). */
export function createLimiter({ config = limitsConfig, now = Date.now } = {}) {
  let day = '';
  let total = 0;
  const byIp = new Map();
  const roll = () => {
    const d = new Date(now() + IST_OFFSET_MS).toISOString().slice(0, 10);
    if (d !== day) {
      day = d;
      total = 0;
      byIp.clear();
    }
  };
  return {
    /**
     * Counts one live call for this IP if the limits allow it.
     * @returns {null | 'ip_limit' | 'daily_limit'} null = live call allowed
     */
    take(ip) {
      roll();
      const { perIp, daily } = config();
      const used = byIp.get(ip) || 0;
      if (daily > 0 && total >= daily) return 'daily_limit';
      if (perIp > 0 && used >= perIp) return 'ip_limit';
      total += 1;
      byIp.set(ip, used + 1);
      return null;
    },
    usage(ip) {
      roll();
      return { day, total, ip: byIp.get(ip) || 0, ...config() };
    },
  };
}

// ------------------------------------------------------------------ credit used up (HTTP 402)

let pausedUntil = 0;

/** Called when any Sarvam API answers 402: no live calls for a while. */
export function markCreditsExhausted(now = Date.now()) {
  if (pausedUntil < now) console.warn('Sarvam credit used up (402): new calls run in Demo mode for 30 minutes.');
  pausedUntil = now + CREDIT_PAUSE_MS;
}

export function creditsAvailable(now = Date.now()) {
  return now >= pausedUntil;
}

/** For tests. */
export function resetCredits() {
  pausedUntil = 0;
}
