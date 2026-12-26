// The success moment: a circle that grows with every REAL step, closes into a check when the
// connection is proven, and stays long enough to be seen. The web version; the phones build the same numbers natively
// (README.md). Movement comes from motion/motion.js only.
//
//   const m = mount(el, { name: 'GitHub', steps: 3, onDone: next });
//   m.start();                                      // the person clicked
//   m.step(1); m.step(2);                           // each one after it really happened
//   m.succeed({ size: 'big', proof: '14 tools ready' });   // or m.fail('The key was refused.')
//
// Save the connection at once: only the next screen waits for onDone('shown' | 'skipped').
import { motion, ease, spring, prefersReduced, confetti, numberPop } from '../../motion/motion.js';

const WHOLE = 2500, CHECK = 1500, GROW = 250, ROLL = 190;   // ms: click to end, check to end, one step of the circle, one turn of the number
const FIRST = 0.06, NEARLY = 0.92;                   // the circle at the click, and with every step done but no proof
const WORDS = { forming: 'Connecting to {name}', done: 'Connected to {name}', failed: '{name} did not connect' };
const NS = 'http://www.w3.org/2000/svg';

export function mount(el, options = {}) {
  let o = { steps: 1, ...options }, state = 'idle', at = 0, began = 0, run = 0, fall = null, leave = [], anims = [];
  const box = document.createElement('div');
  box.className = 'rb-success-moment';
  box.setAttribute('role', 'group');
  box.innerHTML = `<svg class="rb-success-moment-mark" viewBox="0 0 48 48" aria-hidden="true"><circle class="rb-success-moment-disc" cx="24" cy="24" r="22"/><circle class="rb-success-moment-track" cx="24" cy="24" r="22"/><circle class="rb-success-moment-line" cx="24" cy="24" r="22" pathLength="1"/><path class="rb-success-moment-tick" d="M14.5 24.8l6.4 6.4 12.8-13.4" pathLength="1"/></svg><p class="rb-success-moment-title" aria-hidden="true"></p><p class="rb-success-moment-note" aria-hidden="true"></p><p class="rb-success-moment-why" role="alert"></p><span class="rb-success-moment-said" role="status"></span>`;
  const [mark, title, note, why, said] = box.children, line = mark.querySelector('.rb-success-moment-line'), tick = mark.querySelector('.rb-success-moment-tick');
  el.append(box);

  const count = () => Array.isArray(o.steps) ? o.steps.length : o.steps;
  const still = () => prefersReduced(o);
  const words = k => ({ ...WORDS, ...o.words })[k].replace('{name}', o.name || '');
  const show = s => { state = s; box.dataset.state = s; title.textContent = words(s === 'idle' ? 'forming' : s); box.setAttribute('aria-label', title.textContent); };
  const arc = v => {
    const from = parseFloat(getComputedStyle(line).strokeDashoffset), to = 1 - v;
    box.dataset.arc = v; line.style.strokeDashoffset = to;
    if (!still()) play(line, [{ strokeDashoffset: state === 'idle' ? 1 : from }, { strokeDashoffset: to }], { duration: GROW, easing: ease('out') });
  };
  const play = (node, frames, timing) => { const a = node.animate(frames, timing); anims.push(a); return a; };
  const now = n => { note.textContent = Array.isArray(o.steps) && o.steps[n] || ''; };
  const wait = ms => new Promise(r => { const id = setTimeout(r, ms); leave.push(() => clearTimeout(id)); });
  const on = (target, type, fn) => { target.addEventListener(type, fn, true); leave.push(() => target.removeEventListener(type, fn, true)); };
  const clear = () => { run++; leave.forEach(f => f()); leave = []; anims.forEach(a => a.cancel()); anims = []; };
  // The number a proof begins with ("14 tools ready") rolls up from nothing: it is what was found just now.
  async function roll(proof, gone) {
    const n = Number(/^\d+(?= )/.exec(proof)?.[0] ?? 0), turn = part => proof.replace(/^\d+/, Math.round(n * part));
    if (!n || still()) { note.textContent = proof; return; }
    note.textContent = turn(0);
    for (const part of [1 / 3, 2 / 3, 1]) {
      const pop = numberPop(note, turn(part), o);
      leave.push(() => pop.cancel());
      await wait(ROLL);
      if (gone()) return;
    }
    note.textContent = proof;
  }
  // A person who is still in the browser sees nothing here: the moment waits for them.
  const inFront = () => new Promise(r => {
    const ok = () => !document.hidden && document.hasFocus();
    if (ok()) return r(false);
    const look = () => { if (ok()) r(true); };
    on(window, 'focus', look); on(document, 'visibilitychange', look);
  });

  async function finish({ size, proof } = {}) {
    const mine = ++run, gone = () => mine !== run;
    if (at < count()) { at = count(); arc(NEARLY); now(at); }
    if (await inFront()) began = performance.now();
    if (gone()) return;
    arc(1); await wait(GROW);
    if (gone()) return;
    const checked = performance.now();
    show('done'); roll(proof || '', gone); said.textContent = [title.textContent, proof].filter(Boolean).join('. ');
    if (still()) play(tick, [{ opacity: 0 }, { opacity: 1 }], { duration: motion.reduced.duration });
    else {
      play(tick, [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: motion.duration.base, easing: ease('out') });
      const { duration, easing } = spring('bouncy');
      play(mark, [{ transform: 'scale(1)' }, { transform: 'scale(1.06)' }], { duration: motion.duration.quick, easing: ease('out') });
      play(mark, [{ transform: 'scale(1.06)' }, { transform: 'scale(1)' }], { duration, easing, delay: motion.duration.quick });
      if (size) fall = confetti(mark, { ...o, size });
    }
    const end = how => { if (gone()) return; run++; leave.forEach(f => f()); leave = []; o.onDone?.(how); };
    on(document, 'click', () => end('skipped'));
    on(document, 'keydown', e => { if (!e.repeat && (e.key === 'Enter' || e.key === 'Escape')) end('skipped'); });
    await wait(Math.max(began + WHOLE, checked + CHECK) - performance.now());
    end('shown');
  }

  const api = {
    start() {
      clear(); at = 0; began = performance.now();
      why.textContent = said.textContent = '';
      box.dataset.arc = 0; line.style.strokeDashoffset = 1; show('forming'); arc(FIRST); now(0);
    },
    // n steps are done. The same step twice is one step, and it never goes back.
    step(n) {
      if (state !== 'forming' || n <= at) return;
      at = Math.min(n, count()); arc(FIRST + (NEARLY - FIRST) * at / count()); now(at);
    },
    succeed(what) { if (state === 'forming') finish(what); },   // returns nothing: onDone is the one signal
    // The circle stops where it is. One sentence that says why; start() tries again.
    fail(reason) {
      if (state !== 'forming') return;
      run++; leave.forEach(f => f()); leave = [];
      show('failed'); note.textContent = ''; why.textContent = reason || '';
    },
    update(more) { o = { ...o, ...more }; show(state); },
    destroy() { clear(); fall?.cancel(); box.remove(); },
  };
  show('idle'); line.style.strokeDashoffset = 1; box.dataset.arc = 0;
  return api;
}
