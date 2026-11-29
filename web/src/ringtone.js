// A generated ringtone (no audio files): two soft tones, ring-ring, pause.

export function startRingtone() {
  let ctx;
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
  } catch {
    return () => {};
  }
  ctx.resume?.();
  const gain = ctx.createGain();
  gain.gain.value = 0;
  gain.connect(ctx.destination);
  for (const f of [440, 480]) {
    const o = ctx.createOscillator();
    o.frequency.value = f;
    o.connect(gain);
    o.start();
  }
  const schedule = (t0) => {
    for (const offset of [0, 0.6]) {
      gain.gain.setValueAtTime(0, t0 + offset);
      gain.gain.linearRampToValueAtTime(0.07, t0 + offset + 0.03);
      gain.gain.setValueAtTime(0.07, t0 + offset + 0.4);
      gain.gain.linearRampToValueAtTime(0, t0 + offset + 0.45);
    }
  };
  let next = ctx.currentTime + 0.1;
  schedule(next);
  const timer = setInterval(() => {
    next += 3;
    schedule(next);
  }, 3000);
  return () => {
    clearInterval(timer);
    gain.gain.cancelScheduledValues(ctx.currentTime);
    gain.gain.setValueAtTime(0, ctx.currentTime);
    setTimeout(() => ctx.close(), 100);
  };
}
