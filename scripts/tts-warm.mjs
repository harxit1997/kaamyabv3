// Caches Kaamyab's voice for every fixed template line (no {placeholders}) in Hindi, Marathi and
// English, so they play instantly and cost no credit during calls. One-off cost: about Rs 10.
//   npm run tts:warm
const providers = await import('../server/providers/index.js');
const { warmTts, staticLines } = await import('../server/tts-warm.js');
if (!providers.sarvamConfigured()) {
  console.log('SARVAM_API_KEY is not set in .env: nothing to warm.');
  process.exit(0);
}
const lines = staticLines();
const chars = lines.reduce((n, l) => n + l.text.length, 0);
console.log(`Warming ${lines.length} lines (${chars} characters; lines already cached cost nothing)...`);
const n = await warmTts(providers, { all: true, onLine: (l, ok) => console.log(`${ok ? 'ok  ' : 'FAIL'} ${l.lang} ${l.key}`) });
console.log(`Done: ${n} of ${lines.length} cached in data/tts-cache.`);
