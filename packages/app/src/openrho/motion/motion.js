// RHOBEAR motion: the 20 measured micro-interactions as plain Web Animations API functions. No dependency.
// The numbers come from the reference frames (MOTION.md, with the frame numbers they were measured on) and live in
// tokens.json; `motion` below is the same object (tests/motion.test.cjs keeps them equal).
//
// Every function follows three rules:
//   1. Reduced motion: when the person asks for less motion (or opts.reduced is true) it animates opacity only, in
//      motion.reduced.duration, or not at all.
//   2. Clean DOM: when it finishes or is cancelled, every node and inline style it added is gone. The end state comes
//      from the DOM and the stylesheet (text, hidden, data-* attributes), never from a filled animation.
//   3. One-shot functions return { finished, cancel }; hover and pointer ones return a detach function.

export const motion = {
  duration: { fill: 70, instant: 100, quick: 140, enter: 180, base: 240, pop: 400, sweep: 1200, glow: 1300, fall: 1600, hold: 2600, sway: 4000 },
  stagger: { digit: 40, item: 35, word: 30, line: 60 },
  blur: { s: 2, m: 4, l: 8, xl: 12 },
  distance: { nudge: 4, rise: 10, shake: 10 },
  scale: { press: 0.95, lift: 1.05 },
  ease: { out: [0.2, 0, 0, 1], in: [0.4, 0, 1, 1], inout: [0.4, 0, 0.2, 1], gravity: [0.333, 0, 0.667, 0.333] },
  spring: {
    bouncy: { stiffness: 330, damping: 18, mass: 1 },
    soft: { stiffness: 216, damping: 20.6, mass: 1 },
  },
  reduced: { duration: 100, properties: ['opacity'] },
};

const px = n => `${Math.round(n * 100) / 100}px`;
const blur = n => `blur(${n}px)`;

// The system's request and the app's own setting both count: { reduced: true } reduces where the browser has no
// preference, and nothing an app passes (not even { reduced: false }) brings motion back for a person who asked
// their system for less.
export function prefersReduced(opts) {
  const system = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  return system || Boolean(opts && opts.reduced === true);
}

export function ease(name) {
  return `cubic-bezier(${motion.ease[name].join(', ')})`;
}

// A spring's step response sampled every frame until it stays within 0.5% of rest: the points of a CSS linear()
// easing and the duration that goes with it. Native apps use the stiffness and damping directly.
export function springCurve({ stiffness, damping, mass = 1 }) {
  const w0 = Math.sqrt(stiffness / mass), zeta = damping / (2 * Math.sqrt(stiffness * mass));
  const x = t => {
    if (zeta < 1) {
      const wd = w0 * Math.sqrt(1 - zeta * zeta);
      return 1 - Math.exp(-zeta * w0 * t) * (Math.cos(wd * t) + (zeta * w0 / wd) * Math.sin(wd * t));
    }
    return 1 - Math.exp(-w0 * t) * (1 + w0 * t);
  };
  const step = 1 / 60, points = [];
  let t = 0, quiet = 0;
  while (t < 3 && quiet < 12) {
    const v = x(t);
    points.push(Math.round(v * 1000) / 1000);
    quiet = Math.abs(v - 1) < 0.005 ? quiet + 1 : 0;
    t += step;
  }
  points.splice(points.length - quiet + 1);
  points[points.length - 1] = 1;
  return { points, duration: Math.round((points.length - 1) * step * 1000) };
}

let linearOk;
export function spring(name) {
  const { points, duration } = springCurve(motion.spring[name]);
  if (linearOk === undefined) linearOk = typeof CSS !== 'undefined' && CSS.supports('animation-timing-function', 'linear(0, 1)');
  return { easing: linearOk ? `linear(${points.join(', ')})` : ease('out'), duration };
}

// ---- small helpers -------------------------------------------------------------------------------------------

function canAnimate(el) { return !!(el && typeof el.animate === 'function'); }

function result(anims, after) {
  const list = anims.filter(Boolean);
  let ran = false;
  const finish = () => { if (!ran) { ran = true; if (after) after(); } };
  const finished = Promise.all(list.map(a => a.finished)).then(finish, finish);
  return { finished, cancel() { list.forEach(a => a.cancel()); } };
}

// Run async steps; cancel() stops the step that is running, skips the rest, and the cleanup still runs.
function sequence(body) {
  let current = [], cancelled = false;
  const step = async (...anims) => {
    current = anims.filter(Boolean);
    if (cancelled) { current.forEach(a => a.cancel()); return false; }
    try { await Promise.all(current.map(a => a.finished)); } catch { return false; }
    return !cancelled;
  };
  const wait = ms => new Promise(r => { const id = setTimeout(r, ms); current = [{ cancel() { clearTimeout(id); r(); } }]; });
  const finished = Promise.resolve().then(() => body(step, wait, () => cancelled)).then(() => undefined);
  return { finished, cancel() { cancelled = true; current.forEach(a => a.cancel()); } };
}

function fadeIn(el, opts = {}) {
  return el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: motion.reduced.duration, delay: opts.delay || 0, easing: 'linear' });
}
function fadeOut(el) {
  return el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: motion.reduced.duration, easing: 'linear' });
}

function make(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

// Take off a class we added, and the class attribute too if nothing else is left in it.
function dropClass(el, cls) {
  el.classList.remove(cls);
  if (!el.classList.length) el.removeAttribute('class');
}

// Remember the inline values of the properties an effect sets (and whether there was a style attribute at all), so a
// detach puts back exactly what the page had and nothing else.
function styleKeeper(el, props) {
  const had = el.hasAttribute('style');
  const saved = props.map(p => [p, el.style.getPropertyValue(p), el.style.getPropertyPriority(p)]);
  return () => {
    for (const [p, v, priority] of saved) { if (v) el.style.setProperty(p, v, priority); else el.style.removeProperty(p); }
    if (!had && el.getAttribute('style') === '') el.removeAttribute('style');
  };
}

// One effect of a kind per element. Starting one stops the one still running there (its animations, its steps), and
// only the newest may write its end state: job.mine() is false once a newer one has started. job.before is what the
// stopped one was heading for (its job.state), so the new one starts from where the old one was going. Every effect
// cancels only the animations it made itself (job.own), never the page's own or another effect's.
const running = new WeakMap();
export function claim(el, kind) {
  let kinds = running.get(el);
  if (!kinds) running.set(el, kinds = new Map());
  const old = kinds.get(kind);
  const job = { before: old ? old.state : undefined, state: undefined, anims: [], stop: null };
  job.mine = () => kinds.get(kind) === job;
  job.own = a => { if (a) job.anims.push(a); return a; };
  job.end = () => { if (job.mine()) kinds.delete(kind); };
  job.cancelOwn = () => job.anims.forEach(a => a.cancel());
  kinds.set(kind, job);
  if (old) { if (old.stop) old.stop(); old.cancelOwn(); }
  return job;
}
// What the running effect of a kind on el is heading for, or undefined when none runs.
function heading(el, kind) { return running.get(el)?.get(kind)?.state; }

// ---- 1. 3D tilt with glare --------------------------------------------------------------------------------------
// Measured f1-f45: the card turns toward the pointer (about 8 degrees at the edge), grows about 3%, and a soft white
// glare sits under the pointer. It trails the pointer by about 100 ms (a per-frame lerp of 0.25).
export function tilt(el, opts = {}) {
  if (prefersReduced(opts) || !el) return () => {};
  const max = opts.max ?? 8, grow = opts.scale ?? 1.03, keep = styleKeeper(el, ['transform', '--rb-glare-x', '--rb-glare-y', '--rb-glare-o']);
  // the glare trails the pointer with the same lerp as the turn (gx, gy in % of the card)
  let target = { x: 0, y: 0, s: 1, g: 0, gx: 50, gy: 50 }, now = { ...target }, raf = 0, on = false;
  el.classList.add('rb-tilt');
  const frame = () => {
    for (const k of ['x', 'y', 's', 'g', 'gx', 'gy']) now[k] += (target[k] - now[k]) * 0.25;
    el.style.transform = `perspective(800px) rotateX(${now.x.toFixed(2)}deg) rotateY(${now.y.toFixed(2)}deg) scale(${now.s.toFixed(4)})`;
    el.style.setProperty('--rb-glare-x', `${now.gx.toFixed(1)}%`);
    el.style.setProperty('--rb-glare-y', `${now.gy.toFixed(1)}%`);
    el.style.setProperty('--rb-glare-o', now.g.toFixed(3));
    const settled = ['x', 'y', 's', 'g'].every(k => Math.abs(target[k] - now[k]) < 0.002);
    if (settled && !on) { clear(); return; }
    raf = requestAnimationFrame(frame);
  };
  const clear = () => { raf = 0; keep(); };
  const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };
  const move = e => {
    const r = el.getBoundingClientRect();
    const u = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), v = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    on = true;
    target = { x: (0.5 - v) * 2 * max, y: (u - 0.5) * 2 * max, s: grow, g: 1, gx: u * 100, gy: v * 100 };
    kick();
  };
  const leave = () => { on = false; target = { ...target, x: 0, y: 0, s: 1, g: 0 }; kick(); };
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerleave', leave);
  return () => {
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerleave', leave);
    if (raf) cancelAnimationFrame(raf);
    clear();
    dropClass(el, 'rb-tilt');
  };
}

// ---- 2. Number pop-in (staggered digits) ------------------------------------------------------------------------
// Measured f57-f75: only the digits that change move. Each old digit rises about 0.6 em and blurs out while the new
// one comes up from below, blurred, and lands without overshoot: about 140 ms per digit, 40 ms apart, left to right.
// A falling number runs the other way (new digits drop in from above).
// A new pop on the same element stops the one before and starts from the number it was heading for.
export function numberPop(el, value, opts = {}) {
  const job = claim(el, 'pop');
  const to = String(value), from = opts.from != null ? String(opts.from) : job.before ?? el.textContent;
  job.state = to;
  const commit = () => { if (!job.mine()) return; el.textContent = to; dropClass(el, 'rb-digits'); job.end(); };
  if (prefersReduced(opts) || !canAnimate(el) || from === to) {
    el.textContent = to;
    dropClass(el, 'rb-digits');
    return result([from === to || !canAnimate(el) ? null : job.own(fadeIn(el))], commit);
  }
  const dir = opts.direction || (parseFloat(to.replace(/[^\d.-]/g, '')) < parseFloat(from.replace(/[^\d.-]/g, '')) ? 'down' : 'up');
  const sign = dir === 'down' ? -1 : 1, width = Math.max(from.length, to.length);
  const a = from.padStart(width, ' '), b = to.padStart(width, ' ');
  el.textContent = '';
  el.classList.add('rb-digits');
  const anims = [];
  let k = 0;
  for (let i = 0; i < width; i++) {
    if (a[i] === b[i]) { el.append(b[i] === ' ' ? '' : b[i]); continue; }
    const col = make('span', 'rb-digit');
    el.append(col);
    const timing = { duration: motion.duration.quick, delay: k * motion.stagger.digit, easing: ease('out') };
    if (a[i] !== ' ') {
      const old = make('span', 'rb-digit-old', a[i]);
      col.append(old);
      anims.push(job.own(old.animate([
        { transform: 'translateY(0)', opacity: 1, filter: blur(0) },
        { transform: `translateY(${-0.6 * sign}em)`, opacity: 0, filter: blur(motion.blur.s) },
      ], { ...timing, fill: 'both' })));
    }
    if (b[i] !== ' ') {
      const neu = make('span', 'rb-digit-new', b[i]);
      col.append(neu);
      anims.push(job.own(neu.animate([
        { transform: `translateY(${0.6 * sign}em)`, opacity: 0, filter: blur(motion.blur.s) },
        { transform: 'translateY(0)', opacity: 1, filter: blur(0) },
      ], { ...timing, fill: 'backwards' })));
    }
    k++;
  }
  return result(anims, commit);
}

// ---- 3. Text state swap -----------------------------------------------------------------------------------------
// Measured f129-f143: the old words blur (about 4 px), lift 3 px and fade in about 130 ms; the new words come in
// from 3 px below, from the same blur, in about 100 ms.
// A new swap on the same element stops the one before; only the newest words are left.
export function textSwap(el, text, opts = {}) {
  const job = claim(el, 'swap');
  job.state = text;
  if (prefersReduced(opts) || !canAnimate(el)) {
    el.textContent = text;
    return result([canAnimate(el) ? job.own(fadeIn(el)) : null], job.end);
  }
  const play = sequence(async step => {
    try {
      const ok = await step(job.own(el.animate([
        { opacity: 1, filter: blur(0), transform: 'translateY(0)' },
        { opacity: 0, filter: blur(motion.blur.m), transform: 'translateY(-3px)' },
      ], { duration: motion.duration.quick, easing: ease('in'), fill: 'forwards' })));
      if (!job.mine()) return;
      el.textContent = text;
      if (!ok) return;
      await step(job.own(el.animate([
        { opacity: 0, filter: blur(motion.blur.m), transform: 'translateY(3px)' },
        { opacity: 1, filter: blur(0), transform: 'translateY(0)' },
      ], { duration: motion.duration.instant, easing: ease('out') })));
    } finally {
      if (job.mine()) el.textContent = text;
      job.cancelOwn();
      job.end();
    }
  });
  job.stop = play.cancel;
  return play;
}

// ---- 4. Confetti that lands on the button ----------------------------------------------------------------------
// Measured f209-f279: nothing bursts out of the button. The first pieces show at the top edge about 230 ms after the
// click (f223) already falling; the leading edge crosses the box in about 330 ms (f223-f243), speeding up a little;
// new pieces keep coming for about 530 ms (to f255). Pieces that meet the button rest on its top edge (from f247);
// the rest fall past. Modelled as a fall from rest one area-height above the top: `fall` (1600 ms) is that whole
// two-height drop, so a piece crosses the visible area in about 470 ms; negative delays put it mid-fall at the click.
// It falls through the window, or through opts.within; opts.random replaces Math.random (tests pass a seeded one).
// Use it for a first purchase, and with opts.size for a proven first connection (MOTION.md, "Success moment"):
//   'big'   70 pieces over the whole window, each seen for its whole fall; it outlives the dialog it came from.
//   'small' 18 pieces out of the anchor's middle, gone in 700 ms.
export function confetti(anchor, opts = {}) {
  if (prefersReduced(opts) || !canAnimate(anchor)) return result([]);
  if (opts.size) return celebrate(anchor, opts);
  const count = opts.count ?? 70, r = anchor.getBoundingClientRect(), rand = opts.random || Math.random;
  const area = opts.within ? opts.within.getBoundingClientRect()
    : { left: 0, top: 0, right: document.documentElement.clientWidth, bottom: document.documentElement.clientHeight };
  const layer = make('div', 'rb-confetti');
  layer.setAttribute('aria-hidden', 'true');
  if (opts.within) Object.assign(layer.style, { left: px(area.left), top: px(area.top), width: px(area.right - area.left), height: px(area.bottom - area.top) });
  document.body.append(layer);
  const h = area.bottom - area.top, y0 = area.top - h, fall = motion.duration.fall;
  const at = d => fall * Math.sqrt(Math.max(0, d) / (2 * h));   // time to fall d from rest
  const span = opts.within ? area.right - area.left : Math.max(r.width * 3, 320);
  const left = opts.within ? area.left : Math.max(area.left, r.left + r.width / 2 - span / 2);
  const right = Math.min(area.right, left + span), anims = [];
  // a piece that cannot start takes the whole burst with it: nothing half-made stays on the page
  try {
    for (let i = 0; i < count; i++) {
      const bit = make('span', 'rb-confetti-bit');
      layer.append(bit);
      const x = left + rand() * (right - left), endX = x + (rand() - 0.5) * 40, inset = r.height / 2;
      const lands = endX > r.left + inset * 0.6 && endX < r.right - inset * 0.6;
      const y1 = lands ? r.top - 3 - rand() * 3 : area.bottom + 20, t = at(y1 - y0);
      const delay = 230 + rand() * 530 - at(h);
      const spin = (rand() - 0.5) * 720, rest = lands ? (rand() < 0.5 ? 0 : 180) + (rand() - 0.5) * 30 : spin;
      anims.push(bit.animate([
        { transform: `translate(${px(x - area.left)}, ${px(y0 - area.top)}) rotate(0deg)`, easing: ease('gravity') },
        { transform: `translate(${px(endX - area.left)}, ${px(y1 - area.top)}) rotate(${rest}deg)` },
      ], { duration: t, delay, fill: 'both' }));
      if (lands) {
        anims.push(bit.animate([{ opacity: 1 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }],
          { duration: 1500, delay: delay + t, fill: 'forwards' }));
      }
    }
  } catch {
    anims.forEach(a => a.cancel()); layer.remove();
    return result([]);
  }
  return result(anims, () => layer.remove());
}

function celebrate(anchor, opts) {
  const big = opts.size === 'big', count = opts.count ?? (big ? 70 : 18), rand = opts.random || Math.random;
  const r = anchor.getBoundingClientRect(), w = document.documentElement.clientWidth, h = window.innerHeight, anims = [];
  const layer = make('div', 'rb-confetti rb-confetti-top');
  layer.setAttribute('aria-hidden', 'true');
  // the layer hangs on the body, so the app's own colours come along by hand
  const look = getComputedStyle(anchor);
  for (let i = 1; i <= 5; i++) { const c = look.getPropertyValue(`--rb-confetti-${i}`).trim(); if (c) layer.style.setProperty(`--rb-confetti-${i}`, c); }
  document.body.append(layer);
  // over an open modal dialog too: the top layer, where the browser has it
  if (typeof layer.showPopover === 'function') { layer.setAttribute('popover', 'manual'); try { layer.showPopover(); } catch { layer.removeAttribute('popover'); } }
  const at = (x, y, turn) => `translate(${px(x)}, ${px(y)}) rotate(${Math.round(turn)}deg)`;
  try {
    for (let i = 0; i < count; i++) {
      const bit = make('span', 'rb-confetti-bit'), turn = rand() * 360, spin = (rand() - 0.5) * 900;
      layer.append(bit);
      if (big) {   // started mid-fall, so the first pieces are there as the circle closes
        const x = (i + rand()) / count * w, drift = (rand() - 0.5) * 120, up = 20 + rand() * h * 0.03;
        anims.push(bit.animate([{ transform: at(x, -up, turn), easing: ease('gravity') }, { transform: at(x + drift, h + 20, turn + spin) }],
          { duration: motion.duration.fall, delay: rand() * motion.duration.pop - 250, fill: 'both' }));
      } else {
        const way = (i + rand() * 0.8) / count * Math.PI * 2, far = r.width * (0.7 + rand() * 0.45), x = r.left + r.width / 2, y = r.top + r.height / 2;
        const tx = x + Math.cos(way) * far, ty = y + Math.sin(way) * far;
        anims.push(bit.animate([{ transform: at(x, y, turn), opacity: 1, easing: ease('out') }, { transform: at(tx, ty, turn + spin * 0.7), opacity: 1, offset: 0.6, easing: ease('in') },
          { transform: at(tx, ty + 24, turn + spin), opacity: 0 }], { duration: 700, fill: 'both' }));
      }
    }
  } catch {
    anims.forEach(a => a.cancel()); layer.remove();
    return result([]);
  }
  return result(anims, () => layer.remove());
}

// ---- 5. Gooey plus reveal ---------------------------------------------------------------------------------------
// Measured f305-f333: the actions leave the plus as one liquid blob that pulls apart (an SVG goo filter), travel to
// their places on a soft spring (about 4% overshoot, settled near 430 ms), the plus turns into a close mark, and the
// icons blur in once the circles are apart.
let gooUsers = 0;
function gooFilter(add) {
  const id = 'rb-goo-filter';
  if (add) {
    if (gooUsers++ === 0 && !document.getElementById(id)) {
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('id', id);
      svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('width', '0');
      svg.setAttribute('height', '0');
      svg.classList.add('rb-goo-defs');
      const f = document.createElementNS(ns, 'filter');
      f.setAttribute('id', 'rb-goo');
      const b = document.createElementNS(ns, 'feGaussianBlur');
      b.setAttribute('in', 'SourceGraphic'); b.setAttribute('stdDeviation', '6'); b.setAttribute('result', 'b');
      const m = document.createElementNS(ns, 'feColorMatrix');
      m.setAttribute('in', 'b'); m.setAttribute('mode', 'matrix');
      m.setAttribute('values', '1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 20 -8'); m.setAttribute('result', 'goo');
      const c = document.createElementNS(ns, 'feComposite');
      c.setAttribute('in', 'SourceGraphic'); c.setAttribute('in2', 'goo'); c.setAttribute('operator', 'atop');
      f.append(b, m, c); svg.append(f); document.body.append(svg);
    }
  } else if (--gooUsers === 0) {
    document.getElementById(id)?.remove();
  }
}

// open is what the latest call wants: a call during a run turns it around from where the actions are now.
export function gooey(root, open, opts = {}) {
  const toggle = root.querySelector('.rb-goo-toggle'), icon = root.querySelector('.rb-goo-toggle-icon');
  const items = [...root.querySelectorAll('.rb-goo-item')];
  const flying = heading(root, 'goo');
  const was = flying ?? root.dataset.open === 'true';
  // the same wish again changes nothing, unless it now asks for less motion while a full run is still going
  if (was === open && !(flying !== undefined && prefersReduced(opts))) return result([]);
  const now = flying === undefined ? null : items.map(i => getComputedStyle(i).transform);
  const turned = flying === undefined || !icon ? null : getComputedStyle(icon).rotate;
  const job = claim(root, 'goo');
  job.state = open;
  if (prefersReduced(opts) || !canAnimate(root)) {
    root.dataset.open = String(open);
    dropClass(root, 'rb-goo-melting');
    return result(open && canAnimate(root) ? items.map(i => job.own(fadeIn(i))) : [], job.end);
  }
  if (open) root.dataset.open = 'true';
  const t = toggle.getBoundingClientRect(), cx = t.left + t.width / 2, cy = t.top + t.height / 2;
  const s = spring('soft');
  gooFilter(true);
  root.classList.add('rb-goo-melting');
  const anims = [];
  items.forEach(item => {
    const r = item.getBoundingClientRect(), dx = cx - (r.left + r.width / 2), dy = cy - (r.top + r.height / 2);
    const home = { transform: 'translate(0, 0) scale(1)' }, away = { transform: `translate(${px(dx)}, ${px(dy)}) scale(.6)` };
    const start = now ? { transform: now[items.indexOf(item)] === 'none' ? home.transform : now[items.indexOf(item)] } : open ? away : home;
    anims.push(job.own(item.animate([start, open ? home : away],
      open ? { duration: s.duration, easing: s.easing } : { duration: motion.duration.base, easing: ease('in'), fill: 'forwards' })));
    const glyph = item.firstElementChild;
    if (glyph && open) {
      anims.push(job.own(glyph.animate([{ opacity: 0, filter: blur(motion.blur.m) }, { opacity: 1, filter: blur(0) }],
        { duration: motion.duration.quick, delay: 160, easing: ease('out'), fill: 'backwards' })));
    }
  });
  if (icon) {
    const from = turned && turned !== 'none' ? turned : open ? '0deg' : '45deg';
    anims.push(job.own(icon.animate([{ rotate: from }, { rotate: open ? '45deg' : '0deg' }],
      { duration: s.duration, easing: s.easing })));
  }
  return result(anims, () => {
    gooFilter(false);
    job.cancelOwn();
    if (!job.mine()) return;
    dropClass(root, 'rb-goo-melting');
    if (!open) root.dataset.open = 'false';
    job.end();
  });
}

// ---- 6. Icon swap -----------------------------------------------------------------------------------------------
// Measured f405-f417: the old glyph shrinks (to about 0.6), blurs (2 px) and fades in about 100 ms; the new one grows
// from the same state in about 100 ms. No overshoot.
export function iconSwap(holder, next, opts = {}) {
  const job = claim(holder, 'icon');
  const old = holder.firstElementChild;
  if (prefersReduced(opts) || !canAnimate(holder) || !old) {
    holder.replaceChildren(next);
    return result([canAnimate(next) ? job.own(fadeIn(next)) : null], job.end);
  }
  const small = { transform: 'scale(.6)', opacity: 0, filter: blur(motion.blur.s) }, full = { transform: 'scale(1)', opacity: 1, filter: blur(0) };
  const play = sequence(async step => {
    try {
      const ok = await step(job.own(old.animate([full, small], { duration: motion.duration.instant, easing: ease('in'), fill: 'forwards' })));
      if (!job.mine()) return;
      holder.replaceChildren(next);
      if (ok) await step(job.own(next.animate([small, full], { duration: motion.duration.instant, easing: ease('out') })));
    } finally {
      if (job.mine() && next.parentNode !== holder) holder.replaceChildren(next);
      job.cancelOwn();
      job.end();
    }
  });
  job.stop = play.cancel;
  return play;
}

// ---- 7. Success check -------------------------------------------------------------------------------------------
// Measured f430-f446: the green disc arrives out of a heavy blur (about 12 px) over about 240 ms, and the tick
// draws itself in about 100 ms, starting about 120 ms in. markup: successMark().
export function successMark(label = 'Done') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'rb-success');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label);
  const c = document.createElementNS(ns, 'circle');
  c.setAttribute('cx', '12'); c.setAttribute('cy', '12'); c.setAttribute('r', '12');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', 'M7 12.4l3.3 3.3L17.2 8.8');
  p.setAttribute('pathLength', '1');
  p.setAttribute('class', 'rb-success-tick');
  svg.append(c, p);
  return svg;
}

export function successCheck(mark, opts = {}) {
  if (prefersReduced(opts) || !canAnimate(mark)) return result([canAnimate(mark) ? fadeIn(mark) : null]);
  const tick = mark.querySelector('.rb-success-tick');
  return result([
    mark.animate([{ opacity: 0, filter: blur(motion.blur.xl) }, { opacity: 1, filter: blur(0) }],
      { duration: motion.duration.base, easing: ease('out') }),
    tick && tick.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }],
      { duration: motion.duration.instant, delay: 120, easing: ease('out'), fill: 'backwards' }),
  ]);
}

// ---- 8. Avatar group hover --------------------------------------------------------------------------------------
// Measured f490-f580: the avatar under the pointer lifts (about 0.3 of its height here), its neighbours lift too,
// about 0.55 and 0.3 as much, with no overshoot: up in about 200 ms, down more slowly (about 320 ms). The lift is a
// CSS transition on `translate` (motion.css); this sets the amount.
export function avatarGroup(group, opts = {}) {
  if (prefersReduced(opts) || !group) return () => {};
  const faces = () => [...group.children];
  const keepers = new Map();
  const fall = [1, 0.55, 0.3];
  group.classList.add('rb-avatar-lift');
  const move = e => {
    const list = faces();
    // a face that left the group goes back to its own inline value now, and is let go
    keepers.forEach((put, f) => { if (f.parentNode !== group) { put(); keepers.delete(f); } });
    let near = 0, best = Infinity;
    list.forEach((f, i) => {
      const r = f.getBoundingClientRect(), d = Math.abs(e.clientX - (r.left + r.width / 2));
      if (d < best) { best = d; near = i; }
    });
    list.forEach((f, i) => {
      if (!keepers.has(f)) keepers.set(f, styleKeeper(f, ['translate']));
      const k = fall[Math.abs(i - near)] || 0, lift = f.getBoundingClientRect().height * 0.3 * k;
      if (k) f.style.translate = `0 ${px(-lift)}`; else f.style.removeProperty('translate');
    });
  };
  // Only the faces it moved, also ones removed since, each back to its own inline value; the next hover takes fresh
  // values, so a change the page makes between hovers is kept.
  const reset = () => { keepers.forEach(put => put()); keepers.clear(); };
  group.addEventListener('pointermove', move);
  group.addEventListener('pointerleave', reset);
  return () => {
    group.removeEventListener('pointermove', move);
    group.removeEventListener('pointerleave', reset);
    reset();
    dropClass(group, 'rb-avatar-lift');
  };
}

// ---- 9. Card stack hover ----------------------------------------------------------------------------------------
// Measured f592-f620: on hover the two back cards fan out to about 60% of a card's width each side on a bouncy spring:
// at the far point at about 200 ms with about 16% overshoot, settled by about 430 ms. Leaving runs the same spring
// back. The fanned and resting positions are CSS ([data-fanned]); this only animates between them.
export function cardStack(stack, opts = {}) {
  if (prefersReduced(opts) || !canAnimate(stack)) return () => {};
  const cards = () => [...stack.querySelectorAll('.rb-stack-card')].slice(0, 2);
  let mine = [];
  const go = fan => {
    const s = spring('bouncy');
    const from = cards().map(c => getComputedStyle(c).transform);
    mine.forEach(a => a.cancel());
    if (fan) stack.dataset.fanned = ''; else delete stack.dataset.fanned;
    mine = cards().map((c, i) => {
      const to = getComputedStyle(c).transform;
      return c.animate([{ transform: from[i] }, { transform: to }], { duration: s.duration, easing: s.easing });
    });
  };
  const enter = () => go(true), leave = () => go(false);
  stack.addEventListener('pointerenter', enter);
  stack.addEventListener('pointerleave', leave);
  return () => {
    stack.removeEventListener('pointerenter', enter);
    stack.removeEventListener('pointerleave', leave);
    mine.forEach(a => a.cancel());
    delete stack.dataset.fanned;
  };
}

// ---- 10. Error state shake --------------------------------------------------------------------------------------
// Measured f664-f686: the field shakes sideways three times, each swing smaller than the last (about 4% of the
// field's width at first), in about 280 ms; the red border and the message fade in out of a blur in about 140 ms.
// The message element is shown (hidden = false) and stays.
export function errorShake(field, opts = {}) {
  const msg = opts.message;
  if (msg) msg.hidden = false;
  if (prefersReduced(opts) || !canAnimate(field)) return result([msg && canAnimate(msg) ? fadeIn(msg) : null]);
  const a = Math.min(motion.distance.shake, field.getBoundingClientRect().width * 0.04);
  const x = f => ({ transform: `translateX(${px(a * f)})` });
  return result([
    field.animate([x(0), x(1), x(-0.7), x(0.45), x(-0.2), x(0)], { duration: 280, easing: ease('inout') }),
    msg && msg.animate([
      { opacity: 0, filter: blur(motion.blur.m), transform: 'translateY(-4px)' },
      { opacity: 1, filter: blur(0), transform: 'translateY(0)' },
    ], { duration: motion.duration.quick, easing: ease('out') }),
  ]);
}

// ---- 11. Input clear with dissolve ------------------------------------------------------------------------------
// Measured f788-f810: on clear, each word drops a few px, blurs and fades, one after another (about 30 ms apart,
// about 140 ms each), while the placeholder drops in from above out of the same blur in about 100 ms.
// A new clear on the same input removes the old one's words at once; only the newest shows the field again.
export function inputClear(input, opts = {}) {
  const job = claim(input, 'clear');
  const text = input.value;
  const clear = () => { input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true })); };
  if (prefersReduced(opts) || !canAnimate(input) || !text) { dropClass(input, 'rb-clear-hiding'); job.end(); clear(); return result([]); }
  const cs = getComputedStyle(input), r = input.getBoundingClientRect();
  const ph = getComputedStyle(input, '::placeholder');
  const ghost = make('div', 'rb-clear-ghost');
  ghost.setAttribute('aria-hidden', 'true');
  const box = {
    left: px(r.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft)),
    top: px(r.top + parseFloat(cs.borderTopWidth)),
    width: px(r.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth)),
    height: px(r.height - parseFloat(cs.borderTopWidth) - parseFloat(cs.borderBottomWidth)),
    font: cs.font, letterSpacing: cs.letterSpacing,
  };
  Object.assign(ghost.style, box);
  const words = make('span', 'rb-clear-words');
  words.style.color = cs.color;
  text.split(/(\s+)/).forEach(w => words.append(/^\s+$/.test(w) ? w : make('span', 'rb-clear-word', w)));
  ghost.append(words);
  let place = null;
  if (input.placeholder) {
    place = make('span', 'rb-clear-words', input.placeholder);
    place.style.color = ph.color;
    ghost.append(place);
  }
  document.body.append(ghost);
  job.stop = () => ghost.remove();
  input.classList.add('rb-clear-hiding');
  clear();
  const anims = [...words.querySelectorAll('.rb-clear-word')].map((w, i) => job.own(w.animate([
    { opacity: 1, filter: blur(0), transform: 'translateY(0)' },
    { opacity: 0, filter: blur(motion.blur.m), transform: 'translateY(6px)' },
  ], { duration: motion.duration.quick, delay: i * motion.stagger.word, easing: ease('in'), fill: 'forwards' })));
  if (place) {
    anims.push(job.own(place.animate([
      { opacity: 0, filter: blur(motion.blur.m), transform: 'translateY(-6px)' },
      { opacity: 1, filter: blur(0), transform: 'translateY(0)' },
    ], { duration: motion.duration.instant, delay: 30, easing: ease('out'), fill: 'both' })));
  }
  return result(anims, () => {
    ghost.remove();
    if (job.mine()) { dropClass(input, 'rb-clear-hiding'); job.end(); }
  });
}

// ---- 12. Skeleton loader and reveal -----------------------------------------------------------------------------
// Measured f839-f895: the skeleton is still (no sweep), it only fades in. On reveal the skeleton blurs away while the
// real row comes in out of a blur (about 6 px) over about 240 ms; the picture leads the text by about 35 ms.
// skeleton and content sit in the same grid cell (.rb-reveal); content starts hidden.
// A new reveal of the same content stops the old one, and only the newest hides the skeleton. A page that starts a
// new load before a reveal is done cancels the reveal and awaits its finished first.
export function skeletonReveal(skeleton, content, opts = {}) {
  const job = claim(content, 'reveal');
  content.hidden = false;
  const done = () => { job.cancelOwn(); if (job.mine()) { skeleton.hidden = true; job.end(); } };
  if (prefersReduced(opts) || !canAnimate(content)) {
    return result([canAnimate(content) ? job.own(fadeIn(content)) : null, canAnimate(skeleton) ? job.own(fadeOut(skeleton)) : null], done);
  }
  const anims = [job.own(skeleton.animate([{ opacity: 1, filter: blur(0) }, { opacity: 0, filter: blur(6) }],
    { duration: motion.duration.base, easing: ease('out'), fill: 'forwards' }))];
  [...content.children].forEach((c, i) => anims.push(job.own(c.animate([
    { opacity: 0, filter: blur(6) }, { opacity: 1, filter: blur(0) },
  ], { duration: motion.duration.base, delay: Math.min(i, 2) * motion.stagger.item, easing: ease('out'), fill: 'backwards' }))));
  return result(anims, done);
}

// ---- 13. Text reveal --------------------------------------------------------------------------------------------
// Measured f949-f969: each line rises about 10 px out of a heavy blur (about 8 px) in about 240 ms; the second line
// trails the first by about 60 ms.
export function textReveal(lines, opts = {}) {
  const list = lines instanceof Element ? [lines] : [...lines];
  if (prefersReduced(opts)) return result(list.filter(canAnimate).map((l, i) => fadeIn(l)));
  return result(list.filter(canAnimate).map((l, i) => l.animate([
    { opacity: 0, filter: blur(motion.blur.l), transform: `translateY(${motion.distance.rise}px)` },
    { opacity: 1, filter: blur(0), transform: 'translateY(0)' },
  ], { duration: motion.duration.base, delay: i * motion.stagger.line, easing: ease('out'), fill: 'backwards' })));
}

// ---- 14. Shimmer text and 15. organic shimmer -------------------------------------------------------------------
// Both are CSS loops (motion.css: .rb-shimmer, .rb-glow); these only switch them on and off. Under reduced motion the
// stylesheet stops the loop and leaves the plain text or tile; an app's own reduced setting (opts.reduced) never
// switches it on.
// 14, measured f1010-f1078: a darker band about two words wide crosses grey text left to right in about 1 s.
// 15, measured f1094-f1172: a soft blue, green, peach, pink and violet glow enters at one corner, hugs the edges
// and leaves at the opposite corner in about 1.3 s.
export function shimmerText(el, opts = {}) {
  if (prefersReduced(opts)) return () => {};
  el.classList.add('rb-shimmer');
  return () => dropClass(el, 'rb-shimmer');
}
export function organicShimmer(el, opts = {}) {
  if (prefersReduced(opts)) return () => {};
  el.classList.add('rb-glow');
  return () => dropClass(el, 'rb-glow');
}

// ---- 16. Dropdown menu morph ------------------------------------------------------------------------------------
// Measured f1208-f1226: the menu grows out of the button (anchored at the button's corner), out of a pill and a
// light blur, to full size in about 240 ms without overshoot; its rows blur in one after another, about 35 ms apart,
// from about 90 ms. Closing runs back faster.
// open is what the latest call wants: a call during a run turns it around from where the menu is now, and only the
// latest call may hide it.
export function menuMorph(trigger, menu, open, opts = {}) {
  const flying = heading(menu, 'menu') !== undefined;
  const now = flying ? getComputedStyle(menu) : null;
  const at = now && { transform: now.transform, opacity: now.opacity, filter: now.filter, borderRadius: now.borderRadius };
  const job = claim(menu, 'menu');
  job.state = open;
  if (open) menu.hidden = false;
  const close = () => {
    job.cancelOwn();
    if (!job.mine()) return;
    if (!open) menu.hidden = true;
    job.end();
  };
  if (prefersReduced(opts) || !canAnimate(menu)) {
    return result([canAnimate(menu) ? job.own(open ? fadeIn(menu) : fadeOut(menu)) : null], close);
  }
  const t = trigger.getBoundingClientRect(), m = menu.getBoundingClientRect();
  const right = t.left + t.width / 2 > m.left + m.width / 2, below = t.top + t.height / 2 > m.top + m.height / 2;
  const ox = right ? m.width : 0, oy = below ? m.height : 0;
  const sx = t.width / m.width, sy = t.height / m.height;
  const tx = (right ? t.right - m.right : t.left - m.left), ty = (below ? t.bottom - m.bottom : t.top - m.top);
  const small = { transform: `translate(${px(tx)}, ${px(ty)}) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`, opacity: 0.4, filter: blur(motion.blur.m) };
  const full = { transform: 'translate(0, 0) scale(1, 1)', opacity: 1, filter: blur(0) };
  const origin = `${px(ox)} ${px(oy)}`;
  small.transformOrigin = full.transformOrigin = origin;
  // it grows out of the round button: the corners start as an ellipse that, scaled, matches the button (f1210-f1212)
  small.borderRadius = '50%';
  full.borderRadius = getComputedStyle(menu).borderRadius;
  const rows = [...menu.querySelectorAll('[role="menuitem"], .rb-menu-row')];
  if (at) at.transformOrigin = origin;
  const anims = [job.own(menu.animate(open ? [at || small, full] : [at || full, small], open
    ? { duration: motion.duration.base, easing: ease('out') }
    : { duration: motion.duration.quick, easing: ease('in'), fill: 'forwards' }))];
  if (open && !flying) {
    rows.forEach((r, i) => anims.push(job.own(r.animate([
      { opacity: 0, filter: blur(3), transform: 'translateY(4px)' }, { opacity: 1, filter: blur(0), transform: 'translateY(0)' },
    ], { duration: motion.duration.quick, delay: 90 + i * motion.stagger.item, easing: ease('out'), fill: 'backwards' }))));
  }
  return result(anims, close);
}

// ---- 17. Toast open and close -----------------------------------------------------------------------------------
// Measured f1259-f1336: it comes up out of a blur and a slight scale in about 180 ms, and leaves faster than it
// arrived (about 100 ms), dropping back down. The demo holds it about 1 s; we hold motion.duration.hold so it can be
// read. dismiss() closes it early.
export function toast(el, opts = {}) {
  const hold = opts.hold ?? motion.duration.hold;
  const job = claim(el, 'toast');
  el.hidden = false;
  let dismiss;
  const early = new Promise(r => { dismiss = r; });
  const reduced = prefersReduced(opts) || !canAnimate(el);
  const play = sequence(async (step, wait, cancelled) => {
    try {
      const enter = job.own(reduced ? fadeIn(el) : el.animate([
        { opacity: 0, filter: blur(6), transform: 'translateY(12px) scale(.94)' },
        { opacity: 1, filter: blur(0), transform: 'translateY(0) scale(1)' },
      ], { duration: motion.duration.enter, easing: ease('out') }));
      if (!(await step(enter))) return;
      await Promise.race([wait(hold), early]);
      if (cancelled()) return;
      await step(job.own(reduced ? fadeOut(el) : el.animate([
        { opacity: 1, filter: blur(0), transform: 'translateY(0) scale(1)' },
        { opacity: 0, filter: blur(6), transform: 'translateY(8px) scale(.96)' },
      ], { duration: motion.duration.instant, easing: ease('in'), fill: 'forwards' })));
    } finally {
      if (job.mine()) el.hidden = true;
      job.cancelOwn();
      job.end();
    }
  });
  job.stop = play.cancel;
  return { finished: play.finished, cancel: play.cancel, dismiss: () => dismiss() };
}

// ---- 18. Like button --------------------------------------------------------------------------------------------
// Measured f1384-f1410: the heart dips to about 0.8 on the press, swells to about 1.08 at about 200 ms and is back at
// 1 by about 400 ms with no second bounce (a keyframed pop, not a spring: no single spring fits both the 8% peak and
// the quick settle); about eight dots fly out about a heart's width and fade in about 380 ms.
// The filled colour is the app's (aria-pressed in CSS); in the house look it is the accent, not red.
export function likeBurst(heart, opts = {}) {
  if (prefersReduced(opts) || !canAnimate(heart)) return result([]);
  const job = claim(heart, 'like');
  const dip = job.own(heart.animate([{ transform: 'scale(1)' }, { transform: 'scale(.8)' }], { duration: 40, easing: ease('in'), fill: 'forwards' }));
  const r = heart.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  const layer = make('div', 'rb-like-burst');
  layer.setAttribute('aria-hidden', 'true');
  layer.style.left = px(cx);
  layer.style.top = px(cy);
  document.body.append(layer);
  const play = sequence(async step => {
    try {
      if (!(await step(dip))) return;
      const pop = job.own(heart.animate([
        { transform: 'scale(.8)', easing: ease('out') }, { transform: 'scale(1.08)', offset: 0.5, easing: ease('inout') }, { transform: 'scale(1)' },
      ], { duration: motion.duration.pop }));
      dip.cancel();
      const dots = [];
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.3, d = r.width * (0.9 + (i % 2) * 0.35);
        const dot = make('span', 'rb-like-dot');
        layer.append(dot);
        dots.push(dot.animate([
          { transform: 'translate(-50%, -50%) scale(1)', opacity: 1 },
          { transform: `translate(calc(-50% + ${px(Math.cos(a) * d)}), calc(-50% + ${px(Math.sin(a) * d)})) scale(.4)`, opacity: 0 },
        ], { duration: 380, delay: 150, easing: ease('out'), fill: 'both' }));
      }
      await step(pop, ...dots);
    } finally {
      layer.remove();
      job.cancelOwn();
      job.end();
    }
  });
  job.stop = play.cancel;
  return play;
}

// ---- 19. Learn more hover and 20. checkbox check ----------------------------------------------------------------
// CSS only (motion.css: .rb-more, .rb-checkbox). No JS: they follow :hover, :focus-visible and :checked, so they work
// with a keyboard and before any script loads.
// 19, measured f1440-f1450: the chevron moves right about 4 px and its arms open taller, in about 100 ms.
// 20, measured f1538-f1548: the box fills in about 70 ms while the tick draws itself in about 100 ms.

// ---- selected ---------------------------------------------------------------------------------------------------
// The house set (2026-12-22): what is selected is one soft fill (components.css draws it as the item's ::before), and
// it slides to the next item instead of jumping. One observer for the whole page or app: call it once, with the root.
// It works however the page changes what is selected (a class, an aria attribute, a set drawn again from a string),
// starts from where the fill is on the screen when it is still on its way, and leaves nothing in the DOM.
const PICKED = '.rb-on, [aria-selected="true"], [aria-pressed="true"], [aria-current]:not([aria-current="false"])';
const ITEM = ':is(.rb-seg, .rb-tabs, .rb-chips, [data-rb-slide]) > *, .rb-nv';
export function slideSelected(root = document, opts = {}) {
  if (typeof MutationObserver !== 'function' || !root) return () => {};
  const bySet = new WeakMap(), byName = new Map(), moving = new Set();
  const box = n => ({ x: n.offsetLeft, y: n.offsetTop, w: n.offsetWidth, h: n.offsetHeight });
  const look = set => {
    const items = [...set.children].filter(n => n.matches(ITEM)), on = items.filter(n => n.matches(PICKED));
    const name = [set.getAttribute('aria-label'), ...items.map(n => n.textContent.trim() || n.getAttribute('aria-label'))].join('|');
    const was = bySet.get(set) || byName.get(name);
    if (on.length !== 1 || !on[0].offsetWidth) { bySet.delete(set); byName.delete(name); return; }   // none, several or hidden: no one place to come from
    const [item] = on, to = box(item), index = items.indexOf(item), now = { index, box: to, from: null, anim: null };
    bySet.set(set, now); byName.set(name, now);
    if (!was || prefersReduced(opts) || !canAnimate(item)) return;
    if (was.index === index) { now.from = was.from; now.anim = was.anim; return; }
    // its last item where that is now, or the part of the way it had come
    const last = items[was.index]?.offsetWidth ? box(items[was.index]) : was.box;
    const part = was.anim?.effect?.getComputedTiming().progress;
    const from = part == null ? last : Object.fromEntries(Object.keys(last).map(k => [k, was.from[k] + (last[k] - was.from[k]) * part]));
    was.anim?.cancel();
    const inset = [from.y - to.y, to.x + to.w - from.x - from.w, to.y + to.h - from.y - from.h, from.x - to.x].map(px).join(' ');
    now.from = from;
    now.anim = item.animate([{ inset }, { inset: '0px' }], { duration: motion.duration.base, easing: ease('out'), pseudoElement: '::before' });
    moving.add(now.anim);
    const done = () => moving.delete(now.anim);
    now.anim.finished.then(done, done);
  };
  const sets = (node, found = new Set()) => {
    if (node.nodeType !== 1 && node.nodeType !== 9) return found;
    if (node.matches?.(ITEM)) found.add(node.parentElement);
    node.querySelectorAll(ITEM).forEach(n => found.add(n.parentElement));
    return found;
  };
  const watch = new MutationObserver(changes => {
    const found = new Set();
    for (const c of changes) {
      if (c.type === 'attributes') { if (c.target.matches(ITEM)) found.add(c.target.parentElement); } else c.addedNodes.forEach(n => sets(n, found));
    }
    found.forEach(set => { if (set?.isConnected) look(set); });
  });
  sets(root).forEach(look);
  watch.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'aria-selected', 'aria-pressed', 'aria-current'] });
  const touch = () => {};   // Safari shows :active, the house's press, only on a page that listens for touches
  document.addEventListener('touchstart', touch, { passive: true });
  return () => { watch.disconnect(); document.removeEventListener('touchstart', touch); moving.forEach(a => a.cancel()); };
}

// The registry: what each of the 20 is and how it runs. The demo page and the tests walk it.
export const components = [
  { n: 1, name: 'tilt', kind: 'attach', run: tilt },
  { n: 2, name: 'numberPop', kind: 'once', run: numberPop },
  { n: 3, name: 'textSwap', kind: 'once', run: textSwap },
  { n: 4, name: 'confetti', kind: 'once', run: confetti },
  { n: 5, name: 'gooey', kind: 'once', run: gooey },
  { n: 6, name: 'iconSwap', kind: 'once', run: iconSwap },
  { n: 7, name: 'successCheck', kind: 'once', run: successCheck },
  { n: 8, name: 'avatarGroup', kind: 'attach', run: avatarGroup },
  { n: 9, name: 'cardStack', kind: 'attach', run: cardStack },
  { n: 10, name: 'errorShake', kind: 'once', run: errorShake },
  { n: 11, name: 'inputClear', kind: 'once', run: inputClear },
  { n: 12, name: 'skeletonReveal', kind: 'once', run: skeletonReveal },
  { n: 13, name: 'textReveal', kind: 'once', run: textReveal },
  { n: 14, name: 'shimmerText', kind: 'loop', run: shimmerText },
  { n: 15, name: 'organicShimmer', kind: 'loop', run: organicShimmer },
  { n: 16, name: 'menuMorph', kind: 'once', run: menuMorph },
  { n: 17, name: 'toast', kind: 'once', run: toast },
  { n: 18, name: 'likeBurst', kind: 'once', run: likeBurst },
  { n: 19, name: 'learnMore', kind: 'css', css: '.rb-more' },
  { n: 20, name: 'checkbox', kind: 'css', css: '.rb-checkbox' },
];
