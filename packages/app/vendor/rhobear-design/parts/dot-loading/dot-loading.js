// The loading screen (25 Dec 2026): the thing that is coming stands in our dots, a dotted wave moves calmly behind
// it, the dots fill as it loads, and at the end they give way to the real thing. A short wait shows nothing at all.
// The drawings are the place signs', so it is one set with the side bar.
import drawing from '../place-signs/drawing.js';

const THINGS = { file: 'page', page: 'window', folder: 'folder', picture: 'imagine', part: 'shape', phone: 'phone' };
export const things = Object.keys(THINGS);
const APART = 1.5, TURN = 3200, GIVE = 600, NS = 'http://www.w3.org/2000/svg';

// Points at even steps along the drawn lines, in the box of 24.
function dots(lines) {
  const path = document.createElementNS(NS, 'path'), out = [];
  for (const d of lines) {
    path.setAttribute('d', d);
    const length = path.getTotalLength(), n = Math.max(1, Math.round(length / APART));
    for (let i = 0; i <= n; i++) {
      const { x, y } = path.getPointAtLength(length * i / n);
      if (out.every(at => Math.hypot(at.x - x, at.y - y) > APART * 0.6)) out.push({ x, y });
    }
  }
  return out;
}

/**
 * `thing`: one of `things`, or { d: ['M..', ...] } in a box of 24 for a figure of your own. `progress`: 0 to 1, or null
 * where it is not known (then only the wave moves). Nothing is shown for the first `delay` ms.
 * Answers { update({ progress, label }), done(realElement) -> Promise, destroy() }.
 */
export function mount(el, { thing = 'file', progress = null, label = 'Loading', delay = 300, still = false } = {}) {
  const less = matchMedia('(prefers-reduced-motion: reduce)');
  const lines = thing.d || drawing.symbols[THINGS[thing] || 'page'].big.strokes.map(stroke => stroke.d);
  let canvas = null, pen = null, points = [], frame = 0, timer = 0, giving = 0, gone = false;
  const quiet = () => still || less.matches;

  function say() {
    el.setAttribute('role', 'progressbar');
    el.setAttribute('aria-label', label);
    if (progress === null) return el.removeAttribute('aria-valuenow');
    el.setAttribute('aria-valuenow', String(Math.round(progress * 100)));
  }

  function paint(now) {
    const { clientWidth: w, clientHeight: h } = el, ratio = devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
    }
    pen.setTransform(ratio, 0, 0, ratio, 0, 0);
    pen.clearRect(0, 0, w, h);
    pen.fillStyle = getComputedStyle(el).color;
    const t = quiet() ? 0 : now / TURN * Math.PI * 2;
    // How far the real thing has taken over, 0 to 1.
    const g = giving ? Math.min(1, (now - giving) / GIVE) : 0, ease = g * g * (3 - 2 * g);
    const size = Math.min(w, h) * 0.86, k = size / 24, left = (w - size) / 2, top = (h - size) / 2, r = Math.max(1, k * 0.42);

    // The wave behind: rows of small dots, each row a little after the one above.
    const gap = Math.max(7, w / 34);
    for (let row = 0; row < 4; row++) {
      for (let x = gap / 2; x < w; x += gap) {
        const y = h * 0.56 + row * gap + Math.sin(x / w * Math.PI * 3 + t + row * 0.6) * h * 0.07;
        const edge = Math.min(1, Math.min(x, w - x) / (w * 0.22));
        pen.globalAlpha = 0.34 * edge * (1 - row * 0.18) * (1 - ease);
        dot(x, y, r * 0.55);
      }
    }
    // The thing: filled from the bottom as far as it has loaded.
    for (const { x, y } of points) {
      const filled = progress === null ? null : 1 - y / 24 <= progress + 1e-6 && progress > 0;
      const alpha = filled === null ? 0.6 : filled ? 1 : 0.18;
      const px = left + x * k, py = top + y * k;
      // At the end the dots go out to the edges of the real thing and fade as it comes.
      const tx = w / 2 + (x - 12) / 12 * w / 2, ty = h / 2 + (y - 12) / 12 * h / 2;
      pen.globalAlpha = alpha * (1 - ease);
      dot(px + (tx - px) * ease, py + (ty - py) * ease, r * (1 + ease * 0.6));
    }
    pen.globalAlpha = 1;
  }
  const dot = (x, y, r) => { pen.beginPath(); pen.arc(x, y, r, 0, Math.PI * 2); pen.fill(); };

  function loop(now) {
    if (gone) return;
    paint(now);
    if (!quiet() || giving) frame = requestAnimationFrame(loop);
  }

  function show() {
    canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'display:block;width:100%;height:100%';
    pen = canvas.getContext('2d');
    points = dots(lines);
    el.append(canvas);
    say();
    paint(performance.now());
    frame = requestAnimationFrame(loop);
  }

  // Less motion may be switched on or off while it waits; one new frame sets the loop right.
  function turn() {
    if (!canvas || gone) return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(loop);
  }
  less.addEventListener('change', turn);

  function destroy() {
    if (gone) return;
    gone = true;
    less.removeEventListener('change', turn);
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    canvas?.remove();
    for (const name of ['role', 'aria-label', 'aria-valuenow']) el.removeAttribute(name);
  }

  if (delay > 0) timer = setTimeout(show, delay);
  else show();

  return {
    update(next = {}) {
      if ('progress' in next) progress = next.progress === null ? null : Math.max(0, Math.min(1, next.progress));
      if (next.label) label = next.label;
      if (!canvas) return;
      say();
      if (quiet()) paint(performance.now());
    },
    // The real element takes the place of the dots. It may be hidden with opacity 0 until now.
    async done(real) {
      if (gone) return;
      const shown = canvas && !quiet();
      if (real) real.style.opacity = '1';
      if (shown) {
        cancelAnimationFrame(frame);
        giving = performance.now();
        frame = requestAnimationFrame(loop);
        const coming = real?.animate([{ opacity: 0, transform: 'scale(0.96)' }, { opacity: 1, transform: 'none' }], { duration: GIVE, easing: 'ease-out' });
        // A real thing taken away while it fades in ends the wait all the same.
        await (coming ? coming.finished.catch(() => {}) : new Promise(over => setTimeout(over, GIVE)));
      }
      destroy();
    },
    destroy,
  };
}
