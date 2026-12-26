// Our orb at full size inside a drawing of your own: the first start's pool. You own the canvas and the clock.
import { OrbModel } from './orb-scene.js';
import { paint } from './paint.js';

/**
 * const orb = orbInPool({ ink, ball });                        // once
 * orb.draw(pen, { x, y, r, now, rings, finger, still });       // last thing in every picture of the pool
 * x, y, r = the orb's middle and radius; now = performance.now(); rings = [{ x, y, t }] where and when it was touched;
 * finger = { x, y } while it rests on the glass, or null. The balls travel to about 1.6 r: leave that much room.
 */
export function orbInPool({ ink = '#1d1d1f', ball = '#5b3cc4', state = 'thinking' } = {}) {
  const orb = new OrbModel({ state });
  let last = 0, touched = -Infinity, press = 0, resting = null;
  return {
    update(change) { orb.set(change); },
    draw(pen, { x, y, r, now, rings = [], finger = null, still = false }) {
      const s = r / .315, passed = Math.min(.1, Math.max(0, (now - (last || now)) / 1000));
      last = now;
      const newest = rings.at(-1)?.t ?? -Infinity;
      if (newest > touched) { touched = newest; orb.poke(); }
      press += ((finger ? 1 : 0) - press) * (1 - Math.exp(-passed * 12));
      if (finger) resting = finger;
      if (still) orb.rest(); else orb.step(passed);
      const waves = still ? [] : rings.map(g => [g.x - x, g.y - y, (now - g.t) / 1000]).filter(g => g[2] >= 0 && g[2] < 2.5);
      const at = press > .01 && resting ? [resting.x - x, resting.y - y] : null;
      const lift = waves.length || at ? (dx, dy) => {
        let up = at ? 1.1 * press * Math.exp(-((dx - at[0]) ** 2 + (dy - at[1]) ** 2) / 1300) : 0;
        for (const [gx, gy, age] of waves) {      // the pool's own rings: 300 points a second, fading
          const behind = 300 * age - Math.hypot(dx - gx, dy - gy);
          up += Math.exp(-age * 1.3) * (1.3 * Math.exp(-((behind / 24) ** 2)) - .8 * Math.exp(-(((behind - 38) / 26) ** 2)));
        }
        return up;
      } : null;
      pen.save();
      pen.translate(x - s / 2, y - s / 2);
      paint(pen, orb.scene(s, 2, lift), ink, ball);
      pen.restore();
    },
  };
}
