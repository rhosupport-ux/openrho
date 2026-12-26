// The light on the metal: when the pointer comes near a primary button, a soft light lies on it and follows.
// One listener for the whole page, one frame at a time. The colour is --rb-gleam, so a palette without metal shows
// nothing. Nothing moves for a person who asked for less motion, and a finger has no light to follow.
//   const stop = gleam();   // stop() takes the listener and every light away
export const PICK = '.rb-btn.rb-primary, .rb-metal';
export const REACH = 90;   // px: how near the pointer has to be, and how wide the light is

// `reduced`: the app's own setting, asked at each move; the system's request always counts
export function gleam({ root = document, pick = PICK, reduced = () => false } = {}) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  if (!CSS.supports('color', 'color-mix(in srgb, red 50%, blue)')) return () => {};   // an older browser keeps the plain metal
  const lit = new Set();
  let x = -REACH * 9, y = x, frame = 0;
  const off = el => { el.style.removeProperty('--rb-light'); lit.delete(el); };
  const draw = () => {
    frame = 0;
    for (const el of lit) if (!el.isConnected) lit.delete(el);
    for (const el of root.querySelectorAll(pick)) {
      const r = el.getBoundingClientRect();
      const d = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
      if (d >= REACH || calm.matches || reduced()) { if (lit.has(el)) off(el); continue; }
      const at = `${(x - r.left).toFixed(1)}px ${(y - r.top).toFixed(1)}px`, strength = ((1 - d / REACH) * 100).toFixed(0);
      el.style.setProperty('--rb-light', `radial-gradient(${REACH}px circle at ${at}, color-mix(in srgb, var(--rb-gleam) ${strength}%, transparent), transparent)`);
      lit.add(el);
    }
  };
  const ask = () => { if (!frame) frame = requestAnimationFrame(draw); };
  const move = e => { if (e.pointerType === 'touch') return; x = e.clientX; y = e.clientY; ask(); };
  const leave = () => { x = y = -REACH * 9; ask(); };
  addEventListener('pointermove', move, { passive: true });
  document.documentElement.addEventListener('pointerleave', leave);
  return () => {
    cancelAnimationFrame(frame);
    removeEventListener('pointermove', move);
    document.documentElement.removeEventListener('pointerleave', leave);
    for (const el of [...lit]) off(el);
  };
}
