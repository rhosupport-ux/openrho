// The pen: from a drawn line (an SVG path of M, C and L) the shape its ink leaves on stencil paper, as one filled path.
// The line swells and thins with a slanted nib, runs out at the end, shoots a little past its corners, and no two strokes
// are alike; the specks where the paper shows through are holes in the same path. The same seed gives the same ink.
export const cuts = {
  small: { pen: 2.05, nib: 0.12, swell: 0.05, out: 0.8, wobble: 0, edge: 0, past: 0.15, specks: 0 },
  middle: { pen: 1.75, nib: 0.34, swell: 0.12, out: 0.5, wobble: 0.07, edge: 0.05, past: 0.45, specks: 1, speck: [0.09, 0.2] },
  big: { pen: 1.4, nib: 0.42, swell: 0.16, out: 0.36, wobble: 0.1, edge: 0.06, past: 0.6, specks: 2, speck: [0.05, 0.14] },
};
const STEP = 0.5;

function dice(seed) {
  let h = 1779033703;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 3432918353), h = h << 13 | h >>> 19;
  return () => { h = h + 0x6D2B79F5 | 0; let t = Math.imul(h ^ h >>> 15, 1 | h); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
// a slow, smooth unevenness between -1 and 1
function unevenness(roll, wave) {
  const at = Array.from({ length: 64 }, () => roll() * 2 - 1);
  return s => { const x = Math.max(0, s / wave), i = Math.floor(x), f = x - i, k = f * f * (3 - 2 * f); return at[i % 64] * (1 - k) + at[(i + 1) % 64] * k; };
}
const angle = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
const apart = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

// the line as points, cut where it turns a corner
function pieces(d) {
  const parts = d.match(/[MCL][^MCL]*/g).map(p => [p[0], p.slice(1).match(/-?[\d.]+/g).map(Number)]);
  const out = []; let at = null, now = [], last = null;
  const add = (points, from, to) => {
    if (last !== null) { let turn = Math.abs(from - last) % (2 * Math.PI); if (turn > Math.PI) turn = 2 * Math.PI - turn; if (turn > 0.75) { out.push(now); now = [at]; } }
    now.push(...points); at = points.at(-1); last = to;
  };
  for (const [kind, n] of parts) {
    if (kind === 'M') { if (now.length) out.push(now); at = [n[0], n[1]]; now = [at]; last = null; }
    else if (kind === 'L') for (let i = 0; i < n.length; i += 2) { const b = [n[i], n[i + 1]], a = at; add(Array.from({ length: 12 }, (_, k) => [a[0] + (b[0] - a[0]) * (k + 1) / 12, a[1] + (b[1] - a[1]) * (k + 1) / 12]), angle(a, b), angle(a, b)); }
    else for (let i = 0; i < n.length; i += 6) {
      const a = at, b = [n[i], n[i + 1]], c = [n[i + 2], n[i + 3]], e = [n[i + 4], n[i + 5]];
      add(Array.from({ length: 24 }, (_, k) => { const t = (k + 1) / 24, u = 1 - t; return [0, 1].map(j => u * u * u * a[j] + 3 * u * u * t * b[j] + 3 * u * t * t * c[j] + t * t * t * e[j]); }), angle(a, b), angle(c, e));
    }
  }
  return [...out, now].filter(piece => piece.length > 1);
}
function even(points) {
  let total = 0; const at = points.map((p, i) => total += i ? apart(points[i - 1], p) : 0);
  const n = Math.max(3, Math.round(total / STEP)), out = []; let j = 1;
  for (let i = 0; i <= n; i++) { const s = total * i / n; while (j < at.length - 1 && at[j] < s) j++; const f = (s - at[j - 1]) / (at[j] - at[j - 1] || 1); out.push([0, 1].map(k => points[j - 1][k] + (points[j][k] - points[j - 1][k]) * f)); }
  return { points: out, total };
}
const num = n => String(Math.round(n * 100) / 100);
const outline = p => 'M' + p.map(c => c.map(num).join(' ')).join('L') + 'Z';

export function ink(d, cut, seed) {
  const how = cuts[cut], roll = dice(seed), all = pieces(d); let path = '';
  all.forEach((piece, nr) => {
    const first = nr === 0, end = nr === all.length - 1;
    const push = (from, to, far) => { const a = angle(from, to); return [to[0] + Math.cos(a) * far, to[1] + Math.sin(a) * far]; };
    const line = [...piece];
    if (!end) line.push(push(line.at(-3) || line[0], line.at(-1), how.past * (0.5 + roll())));
    if (!first) line.unshift(push(line[2] || line.at(-1), line[0], how.past * (0.2 + 0.6 * roll())));
    const { points, total } = even(line), swell = unevenness(roll, 3.2), drift = unevenness(roll, 5), left = unevenness(roll, 0.55), right = unevenness(roll, 0.55);
    const long = Math.min(total * 0.45, 5 + 3 * roll()), start = Math.min(total * 0.3, 1.4), begin = first ? 0.72 + 0.2 * roll() : 0.8, stop = end ? how.out * (0.85 + 0.4 * roll()) : Math.max(how.out, 0.6);
    const row = points.map((p, i) => {
      const s = total * i / (points.length - 1), a = angle(points[Math.max(0, i - 1)], points[Math.min(points.length - 1, i + 1)]);
      let w = how.pen * (1 - how.nib / 2 + how.nib * Math.abs(Math.sin(a + 0.7))) * (1 + how.swell * swell(s));
      if (s < start) w *= begin + (1 - begin) * s / start;
      if (total - s < long) { const f = Math.max(0, total - s) / long; w *= stop + (1 - stop) * Math.sqrt(f); }
      const n = [-Math.sin(a), Math.cos(a)], off = how.wobble * drift(s);
      return { p: [p[0] + n[0] * off, p[1] + n[1] * off], n, a, l: w / 2 + how.edge * left(s), r: w / 2 + how.edge * right(s) };
    });
    const side = (k, x) => [k.p[0] + k.n[0] * x, k.p[1] + k.n[1] * x], cap = (k, sign) => [0.5, 0, -0.5].map(t => { const a = k.a + (sign > 0 ? 0 : Math.PI) + t * Math.PI * 0.75, r = (k.l + k.r) / 2; return [k.p[0] + Math.cos(a) * r, k.p[1] + Math.sin(a) * r]; });
    path += outline([...row.map(k => side(k, k.l)), ...cap(row.at(-1), 1), ...[...row].reverse().map(k => side(k, -k.r)), ...cap(row[0], -1)]);
    // the paper: turned the other way round, so a filled path leaves them open
    for (let i = Math.floor(total * how.specks * (0.8 + 0.4 * roll())); i > 0; i--) {
      const far = Math.pow(roll(), 0.7), k = row[Math.min(row.length - 1, Math.floor(far * row.length))], [lo, hi] = how.speck, r = lo + (hi - lo) * roll() * roll() * 1.6;
      const c = side(k, (roll() * 2 - 1) * Math.max(0, k.l - r * 0.4)), turn = roll() * 6.28, long = 1 + roll() * 1.4;
      path += 'M' + [0, 1, 2, 3, 4].map(j => { const a = turn + j * 1.2566, q = r * (0.7 + 0.6 * roll()), x = Math.cos(a) * q * long, y = Math.sin(a) * q; return [c[0] + x * Math.cos(k.a) - y * Math.sin(k.a), c[1] + x * Math.sin(k.a) + y * Math.cos(k.a)].map(num).join(' '); }).join('L') + 'Z';
    }
  });
  return path;
}

// Everything a symbol needs at a size: its strokes with their ink, and its movements.
export function inked(drawing, state, cut) {
  const symbol = drawing.symbols[state], shape = symbol && ((cut === 'small' && symbol.small) || symbol.big);
  return shape && { ...shape, strokes: shape.strokes.map(({ d, ms }, i) => ({ d, ms, ink: ink(d, cut, state + cut + i) })) };
}
// The width of the line that uncovers the ink while the pen draws.
export const reveal = Object.fromEntries(Object.entries(cuts).map(([cut, how]) => [cut, Math.round(how.pen * 23) / 10]));
