#!/usr/bin/env node
// motion spring tool. One spring, every platform's way of writing it.
// Usage:
//   node spring.js --duration 0.35 --bounce 0          (Apple style: perceptual duration s, bounce -1..1)
//   node spring.js --stiffness 380 --damping-ratio 0.8 (Material/Compose style, mass 1)
//   node spring.js --stiffness 330 --damping 18        (raw damping coefficient, mass 1)
// Prints: stiffness, damping, damping ratio, Apple duration/bounce, overshoot %, settle time (within 0.5%),
// and a CSS linear() easing with its duration, ready for a transition or WAAPI.
const a = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, arr) => (v.startsWith('--') ? acc.concat([[v.slice(2), Number(arr[i + 1])]]) : acc), []));
let k, c;
if (a.duration !== undefined) {               // Apple (WWDC23 "Animate with springs"), mass 1
  const d = a.duration, b = a.bounce || 0;
  k = Math.pow(2 * Math.PI / d, 2);
  c = b >= 0 ? 4 * Math.PI * (1 - b) / d : 4 * Math.PI / (d * (1 + b));
} else if (a.stiffness !== undefined) {
  k = a.stiffness;
  c = a.damping !== undefined ? a.damping : 2 * Math.sqrt(k) * (a['damping-ratio'] ?? 1);
} else { console.error('give --duration/--bounce or --stiffness with --damping-ratio or --damping'); process.exit(2); }

const zeta = c / (2 * Math.sqrt(k));
const appleDuration = 2 * Math.PI / Math.sqrt(k);
const appleBounce = zeta <= 1 ? 1 - zeta : 1 - 1 / zeta;   // inverse of the two branches above (approx for overdamped)

// Simulate from 0 to 1 at rest, 1 ms steps (semi-implicit Euler), to get the real curve.
let x = 0, v = 0, t = 0, peak = 0, settle = 0;
const samples = [];
const dt = 1 / 1000;
while (t < 5) {
  const acc = -k * (x - 1) - c * v;
  v += acc * dt; x += v * dt; t += dt;
  peak = Math.max(peak, x);
  if (Math.abs(x - 1) > 0.005 || Math.abs(v) > 0.05) settle = t;
  samples.push(x);
  if (t > settle + 0.2 && t > 0.05) break;
}
const total = Math.max(settle, 0.05);
// linear(): one point per ~16.7 ms frame up to the settle time, last point exactly 1.
const n = Math.max(8, Math.round(total * 60));
const pts = [];
for (let i = 0; i <= n; i++) { const idx = Math.min(samples.length - 1, Math.round((i / n) * total * 1000) - 1); pts.push(i === 0 ? 0 : i === n ? 1 : +samples[Math.max(0, idx)].toFixed(4)); }
const out = {
  stiffness: +k.toFixed(1), damping: +c.toFixed(2), dampingRatio: +zeta.toFixed(3),
  apple: { duration: +appleDuration.toFixed(3), bounce: +appleBounce.toFixed(3) },
  overshootPct: +(Math.max(0, peak - 1) * 100).toFixed(1),
  settleMs: Math.round(total * 1000),
  css: { duration: Math.round(total * 1000) + 'ms', easing: 'linear(' + pts.join(', ') + ')' },
  compose: `spring(dampingRatio = ${zeta.toFixed(3)}f, stiffness = ${k.toFixed(1)}f)`,
  swiftui: zeta <= 1 ? `.spring(duration: ${appleDuration.toFixed(3)}, bounce: ${appleBounce.toFixed(3)})` : `.interpolatingSpring(stiffness: ${k.toFixed(1)}, damping: ${c.toFixed(2)})`,
  reactNative: `withSpring(to, { stiffness: ${k.toFixed(1)}, damping: ${c.toFixed(2)}, mass: 1 })`,
};
console.log(JSON.stringify(out, null, 2));
