import { freq } from './core.js';
let ctx, out;
export function wake() {
  if (!ctx) {
    // Play even when the iPhone's silent switch is on.
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    out = ctx.createDynamicsCompressor(); out.connect(ctx.destination);
  }
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
}
// A struck metal tube: a few inharmonic partials, the high ones dying first.
const PARTIALS = [[1, 0.3, 2.6], [2.756, 0.11, 1.1], [5.404, 0.05, 0.45]];
export function strike(chimes) {
  wake();
  const t = ctx.currentTime + 0.005;
  chimes.forEach((n, k) => {
    for (const [ratio, amp, len] of PARTIALS) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = freq(n) * ratio;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(amp * (k ? 0.55 : 1), t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      o.connect(g).connect(out); o.start(t); o.stop(t + len + 0.05);
    }
  });
}
