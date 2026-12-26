// The Rho orb, small, at work or in a call: beside "Working", in a list row, while something starts, as the call itself.
// A dotted orb with little balls travelling round it, in front and behind. What it does is told by movement; the word
// beside it says the same. The drawing is orb-scene.js; this file only puts it on a web page.
import { prefersReduced } from '../../motion/motion.js';
import { OrbModel } from './orb-scene.js';
import { paint } from './paint.js';

const WORDS = { thinking: 'Thinking', tool: 'Using a tool', searching: 'Searching', writing: 'Writing', waiting: 'Waiting for you', done: 'Done', failed: 'That did not work',
  listening: 'Listening', speaking: 'Speaking', interrupted: 'Interrupted', muted: 'Muted' };

export function mount(el, options = {}) {
  let o = { state: 'thinking', size: 20, tools: 0, label: true, muted: false, ...options };
  const root = document.createElement('span'), canvas = document.createElement('canvas'), word = document.createElement('span');
  root.className = 'rb-orb-work';
  canvas.setAttribute('aria-hidden', 'true');
  word.className = 'rb-orb-word';
  word.setAttribute('role', 'status');
  root.append(canvas, word);
  el.append(root);
  const pen = canvas.getContext('2d'), orb = new OrbModel(o);
  let timer = 0, seen = true, last = 0, ink = '', accent = '', looks = 0;
  const still = () => Boolean(o.still || prefersReduced(o));

  function draw() {
    const s = o.size, sharp = Math.min(3, devicePixelRatio || 1), side = Math.round(s * sharp);
    if (canvas.width !== side) { canvas.width = canvas.height = side; canvas.style.width = canvas.style.height = `${s}px`; canvas.toggleAttribute('data-plain', sharp < 2); }
    if (looks-- <= 0) { const style = getComputedStyle(canvas); ink = style.color; accent = style.outlineColor; looks = 10; }   // a new theme shows within a second
    pen.setTransform(side / s, 0, 0, side / s, 0, 0);
    pen.clearRect(0, 0, s, s);
    paint(pen, orb.scene(s, sharp), ink, accent);
  }

  function step() {
    const at = performance.now(), passed = Math.min(.1, (at - last) / 1000);
    last = at;
    orb.step(passed * (o.pace ?? 1));
    draw();
    if (orb.finished) run();
  }

  function run() {
    clearInterval(timer);
    timer = looks = 0;
    orb.still = false;
    if (still() || !seen || document.hidden || orb.finished) { if (still()) orb.rest(); return draw(); }
    last = performance.now();
    timer = setInterval(step, 1000 / orb.fps);
    step();
  }

  function say() {
    root.dataset.state = orb.state;
    const words = { ...WORDS, ...o.words };
    const text = (o.word ?? words[orb.state]) + (orb.muted && orb.state !== 'muted' ? `, ${words.muted.toLowerCase()}` : '');
    if (word.textContent !== text) word.textContent = text;
    word.toggleAttribute('data-quiet', !o.label);
  }

  const sight = new IntersectionObserver(([entry]) => { seen = entry.isIntersecting; run(); });
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  sight.observe(canvas);
  document.addEventListener('visibilitychange', run);
  reduced.addEventListener('change', run);
  say(); run();

  return {
    update(next) {
      const only = Object.keys(next);
      o = { ...o, ...next };
      orb.set({ state: o.state, tools: o.tools, muted: o.muted, level: o.level });
      if (only.length === 1 && (only[0] === 'level' || only[0] === 'pace')) return;   // come many times a second: the running clock takes them
      say(); run();
    },
    destroy() { clearInterval(timer); sight.disconnect(); document.removeEventListener('visibilitychange', run); reduced.removeEventListener('change', run); root.remove(); },
  };
}
