// The wait while a picture is being made (25 Dec 2026): our pixel dots in the colour world of the page. When the
// picture is there they gather slowly into it, in its own colours. The world is the only setting; no made-up number.

/** rho-backdrop's every-day world. Any rho-backdrop recipe is a world: only its colours are read. */
export const EVERY_DAY = {
  sky: { colors: ['rgb(98.5% 97.5% 100%)', 'rgb(80% 86% 100%)', 'rgb(83% 74% 100%)', 'rgb(100% 74% 76%)'] },
  dots: { colors: ['rgb(42% 20% 88%)', 'rgb(93% 26% 48%)', 'rgb(100% 52% 22%)'] },
};
const GATHER = 1800, SPREAD = 0.45, STEPS = 12;
const hash = (i, j) => { const v = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return v - Math.floor(v); };
const smooth = v => { const u = Math.max(0, Math.min(1, v)); return u * u * (3 - 2 * u); };

/**
 * Fills `el` (the box the picture will have) with the waiting dots. Nothing is shown for the first `delay` ms.
 * Answers { update({ world, progress, label }), done(img) -> Promise, destroy() }. `progress` is 0 to 1 and only ever a
 * number somebody really measured; left alone, the dots only move.
 */
export function mount(el, { world = EVERY_DAY, delay = 300, still = false, label = 'Making your picture' } = {}) {
  const less = matchMedia('(prefers-reduced-motion: reduce)');
  const quiet = () => still || less.matches;
  let canvas = null, pen = null, mask = null, progress = null, picture = null, started = 0;
  let frame = 0, timer = 0, gone = false, over = () => {};

  function say() {
    el.setAttribute('role', 'progressbar');
    el.setAttribute('aria-label', label);
    if (progress === null) return el.removeAttribute('aria-valuenow');
    el.setAttribute('aria-valuenow', String(Math.round(progress * 100)));
  }

  // A night recipe lays its wash over the sky; the ground follows it.
  function ground(w, h) {
    const { wash, sky } = world, colors = wash && (wash.amount ?? 1) > 0.5 ? wash.colors : sky.colors;
    const fill = pen.createLinearGradient(0, 0, w * 0.4, h);
    colors.forEach((color, i) => fill.addColorStop(i / (colors.length - 1), color));
    pen.fillStyle = fill;
    pen.fillRect(0, 0, w, h);
  }

  function paint(now) {
    const w = el.clientWidth, h = el.clientHeight, ratio = devicePixelRatio || 1;
    if (!w || !h) return;
    for (const c of [canvas, mask]) {
      if (c.width === Math.round(w * ratio) && c.height === Math.round(h * ratio)) continue;
      c.width = Math.round(w * ratio);
      c.height = Math.round(h * ratio);
    }
    const t = quiet() ? 0 : now / 1000;
    const g = picture ? Math.min(1, (now - started) / GATHER) : 0;
    const cell = Math.max(5, Math.min(12, w / 44)), colors = world.dots.colors;
    const waiting = colors.map(() => []), taken = Array.from({ length: STEPS }, () => []);
    for (let j = 0; j * cell < h + cell; j++) {
      for (let i = 0; i * cell < w + cell; i++) {
        const own = hash(i, j), x = (i + 0.5) * cell, y = (j + 0.5) * cell;
        const far = Math.hypot(x - w / 2, y - h / 2) / Math.hypot(w / 2, h / 2);
        // Rings going out, as on water, over a slow drift.
        const ring = 0.5 + 0.5 * Math.sin(far * 13 - t * 1.6);
        const drift = 0.5 + 0.25 * Math.sin(x * 0.033 + t * 0.5) + 0.25 * Math.sin(y * 0.047 - t * 0.37);
        // Each dot joins the picture at its own moment, from the middle outwards.
        const u = smooth((g - SPREAD * (0.7 * far + 0.3 * own)) / (1 - SPREAD));
        const sway = quiet() ? 0 : cell * 0.22 * (1 - u);
        const dx = x + Math.sin(t * 1.1 + own * 6.28) * sway, dy = y + Math.cos(t * 0.9 + own * 9) * sway;
        const small = cell * (0.08 + 0.34 * ring * (0.4 + 0.6 * drift));
        const r = small + (cell * 0.75 - small) * u;
        // Where a real number is known, that share of the dots is awake and the rest wait.
        const size = progress !== null && own > progress ? r * (0.45 + 0.55 * u) : r;
        const mix = 0.5 + 0.5 * Math.sin(x * 0.017 - y * 0.013 + t * 0.3) + (own - 0.5) * 0.4;
        waiting[Math.max(0, Math.min(colors.length - 1, Math.floor(mix * colors.length)))].push([dx, dy, size]);
        if (u > 0) taken[Math.ceil(u * STEPS) - 1].push([dx, dy, r]);
      }
    }
    const dots = (to, list) => {
      to.beginPath();
      for (const [x, y, r] of list) { to.moveTo(x + r, y); to.arc(x, y, r, 0, Math.PI * 2); }
      to.fill();
    };
    pen.setTransform(ratio, 0, 0, ratio, 0, 0);
    ground(w, h);
    waiting.forEach((list, k) => { pen.fillStyle = colors[k]; dots(pen, list); });
    if (!picture) return;
    // The picture shows through the dots that have joined it; no pixel is read, so any address will do.
    const veil = mask.getContext('2d');
    veil.setTransform(ratio, 0, 0, ratio, 0, 0);
    veil.globalCompositeOperation = 'source-over';
    veil.clearRect(0, 0, w, h);
    veil.fillStyle = '#000';
    taken.forEach((list, k) => { veil.globalAlpha = (k + 1) / STEPS; dots(veil, list); });
    veil.globalAlpha = 1;
    veil.globalCompositeOperation = 'source-in';
    const scale = Math.max(w / picture.naturalWidth, h / picture.naturalHeight);
    const wide = picture.naturalWidth * scale, high = picture.naturalHeight * scale;
    veil.drawImage(picture, (w - wide) / 2, (h - high) / 2, wide, high);
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.drawImage(mask, 0, 0);
    if (g >= 1) over();
  }

  function loop(now) {
    if (gone) return;
    paint(now);
    if (!quiet()) frame = requestAnimationFrame(loop);
  }

  function show() {
    canvas = document.createElement('canvas');
    mask = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
    pen = canvas.getContext('2d');
    if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
    el.append(canvas);
    say();
    loop(performance.now());
  }

  // Less motion may be switched on or off while it waits.
  function turn() {
    if (!canvas || gone) return;
    cancelAnimationFrame(frame);
    if (!quiet()) return loop(performance.now());
    paint(performance.now());
    over();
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
    over();
  }

  if (delay > 0) timer = setTimeout(show, delay);
  else show();

  return {
    update(next = {}) {
      if (next.world) world = next.world;
      if (next.label) label = next.label;
      if ('progress' in next) progress = next.progress === null ? null : Math.max(0, Math.min(1, next.progress));
      if (!canvas || gone) return;
      say();
      if (quiet()) paint(performance.now());
    },
    // The finished picture takes the box. A picture that cannot be read ends the wait and rejects.
    async done(img) {
      if (gone) return;
      clearTimeout(timer); // it is here: dots that have not shown yet never do
      try { await img.decode(); } catch (error) { destroy(); throw error; }
      if (gone) return;
      // A folded box has nothing to gather into, and a window nobody sees draws no frames: it is handed over all the same.
      if (canvas && !quiet() && el.clientWidth && el.clientHeight) {
        picture = img;
        started = performance.now();
        await new Promise(resolve => { over = resolve; setTimeout(resolve, GATHER + 300); });
        if (gone) return;
      }
      img.style.cssText += ';display:block;width:100%;height:100%;object-fit:cover;opacity:1';
      if (!el.contains(img)) el.append(img);
      destroy();
    },
    destroy,
  };
}
