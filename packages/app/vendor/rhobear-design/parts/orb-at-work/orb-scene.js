// The recipe of the small orb: state and time in, circles and lines out. No screen in here. The iPhone's and Android's
// copies (swift/, kotlin/) do the same sums and are held to the same numbers (golden.json): change all three together.
import { orbSmall } from './orb-small.js';

const TURN = Math.PI * 2, TILT = -.38;
// Drawn for its size, never shrunk: up to this size, dots across the orb, and how many balls there is room for.
const DOTS = [[22, 0, 2], [48, 0, 3], [64, 13, 3], [110, 17, 3], [160, 23, 3], [Infinity, 31, 3]];
// fps = pictures a second, no more than the movement needs; turn and ball speed in rounds a second; orbit 1 = the full
// way out; breath = how much the orb swells; scan = the line; wave = a ripple through the dots, in (-1) or out (1).
export const MOVES = {
  thinking: { fps: 15, turn: .16, speed: .22, orbit: 1, breath: 0, scan: 0, ink: 1, wave: 0 },
  tool: { fps: 17, turn: .16, speed: .8, orbit: .93, breath: 0, scan: 0, ink: 1, wave: 0 },
  searching: { fps: 17, turn: 0, speed: 0, orbit: 1, breath: 0, scan: 1, ink: 1, wave: 0 },
  writing: { fps: 15, turn: .05, speed: .1, orbit: .84, breath: 1, scan: 0, ink: 1, wave: 0 },
  waiting: { fps: 12, turn: 0, speed: 0, orbit: .93, breath: 0, scan: 0, ink: .75, wave: 0 },
  done: { fps: 24, turn: 0, speed: 1.4, orbit: 1, breath: 0, scan: 0, ink: 1, wave: 0 },
  failed: { fps: 24, turn: 0, speed: 0, orbit: 1, breath: 0, scan: 0, ink: .5, wave: 0 },
  // A call: what the person says runs into the orb, what the agent says runs out of it.
  listening: { fps: 20, turn: 0, speed: .06, orbit: 1, breath: 0, scan: 0, ink: 1, wave: -1 },
  speaking: { fps: 20, turn: 0, speed: .16, orbit: .88, breath: 0, scan: 0, ink: 1, wave: 1 },
  interrupted: { fps: 24, turn: 0, speed: 0, orbit: .76, breath: 0, scan: 0, ink: .8, wave: 0 },
  muted: { fps: 20, turn: 0, speed: 0, orbit: .76, breath: 0, scan: 0, ink: .5, wave: 0 },
};
const LASTS = { done: 1, failed: 1.3, interrupted: .8, muted: .7 };   // seconds until nothing moves any more
const ease = x => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };

const lights = orbSmall.frames.map(f => Uint8Array.from(f, c => parseInt(c, 16)));
function light(time, x, y) {                    // the real orb's brightness at a place (0 to 1), between two frames
  const { side } = orbSmall, at = Math.min(side - 1, Math.floor(y * side)) * side + Math.min(side - 1, Math.floor(x * side));
  const f = time * orbSmall.fps, a = Math.floor(f) % lights.length, part = f % 1;
  return (lights[a][at] * (1 - part) + lights[(a + 1) % lights.length][at] * part) / 15;
}

export class OrbModel {
  constructor({ state = 'thinking', tools = 0, muted = false, level } = {}) {
    this.asked = state; this.tools = tools; this.muted = muted; this.level = level;
    this.state = this.pick();
    this.now = { ...MOVES[this.state] };
    this.time = 0; this.since = 0; this.turned = 0; this.round = .6; this.lit = tools ? 1 : 0;
    this.rippled = 0; this.loud = level ?? .5; this.slash = muted || this.state === 'muted' ? 1 : 0; this.pushed = 0; this.still = false;
  }
  // Muted while it listens is a state of its own; muted while the agent speaks or thinks is that movement, struck through.
  pick() { return this.muted && this.asked === 'listening' ? 'muted' : this.asked; }
  set({ state = this.asked, tools = this.tools, muted = this.muted, level = this.level }) {
    if (tools !== this.tools) this.lit = 1;
    this.asked = state; this.tools = tools; this.muted = muted; this.level = level;
    const was = this.state;
    this.state = this.pick();
    if (this.state !== was) this.since = 0;
  }
  /** A finger touched it: the balls run faster for a moment. */
  poke() { this.pushed = 1; }
  get fps() { return MOVES[this.state].fps; }
  /** Nothing moves any more: the clock can stop. */
  get finished() { return this.since > LASTS[this.state]; }
  get struck() { return this.muted || this.state === 'muted'; }

  step(passed) {
    const to = MOVES[this.state], now = this.now, near = 1 - Math.exp(-passed * 7);
    this.time += passed; this.since += passed; this.lit = Math.max(0, this.lit - passed * 1.6);
    for (const key of ['turn', 'speed', 'orbit', 'breath', 'scan', 'ink', 'wave']) now[key] += (to[key] - now[key]) * near;
    this.turned += now.turn * passed;
    this.pushed *= Math.exp(-passed * 1.4);
    this.round += (now.speed + this.pushed * .9) * passed;
    if (!to.speed) this.round += (Math.ceil(this.round - .02) - this.round) * near * .6;   // where the balls come to rest
    this.rippled += now.wave * passed * 1.1;
    this.loud += (Math.min(1, Math.max(0, this.level ?? .5)) - this.loud) * (1 - Math.exp(-passed * 14));
    this.slash += ((this.struck ? 1 : 0) - this.slash) * (1 - Math.exp(-passed * 12));
  }
  /** Reduced motion: the picture that says this state while nothing moves. */
  rest() { Object.assign(this.now, MOVES[this.state]); this.round = 0; this.still = true; this.loud = .5; this.slash = this.struck ? 1 : 0; }

  /**
   * What to draw at size s, in points from the top left: ['dot', x, y, radius, tone, alpha] and
   * ['line', [x, y, ...], width, tone, alpha]. Tones: ink, ball, and cut (takes away what is under it).
   * lift(x, y) = how much a finger or a wave swells the dots at a place, in points from the middle (0 = not at all).
   * sharp = pixels to a point; under 2 the orb's own dots come as ['pixel', x, y, side, 'ink', alpha] in whole pixels.
   */
  scene(s, sharp = 2, lift = null) {
    const { state, still, now, time } = this, out = [], side = Math.round(s * sharp);
    // An ordinary screen (under 2 pixels to a point) has its own drawing: fewer dots, each on whole pixels with a clear
    // pixel between them, their light told by ink and not by size, and larger balls. Thinner dots blur into a smudge.
    const plain = sharp < 2, grid = side <= 26 ? 3 : side <= 40 ? 4 : 5;
    const [, fine, some] = DOTS.find(d => s <= d[0]), count = plain ? (side < 30 ? 2 : 3) : some;
    // Beside a line of words there is room for few dots, so there they are small and many, and light and shadow are laid
    // on thicker than on the big orb: that is what makes a ball of it and not a patch.
    const small = !plain && !fine, big = small ? .335 : .315;
    const across = plain ? Math.max(4, Math.round(side * .62 / grid)) : small ? Math.max(7, Math.round(side * big * 2 / 5)) : fine, middle = s / 2, over = still ? 9 : this.since;
    const ball = plain ? (side * .075 + (side < 37 ? 1.15 : .8)) / sharp : small ? s * .085 : s * .062 + .45;
    const out1 = Math.max(0, now.wave) * (still ? 0 : this.loud), in1 = Math.max(0, -now.wave) * (still ? 0 : this.loud);
    const shrinks = state === 'interrupted' && over < .4 ? Math.sin(over / .4 * Math.PI) : 0;
    const breath = (still ? 0 : now.breath * Math.sin(time * TURN * .8)) + .8 * out1 - 1.3 * shrinks;
    const radius = plain ? across * grid / 2 / sharp : s * big * (1 + .13 * breath), pitch = radius * 2 / across;
    const falls = state === 'done' ? ease(over / .5) : 0, gone = state === 'done' ? ease((over - .3) / .3) : 0;
    const orbit = now.orbit + .12 * out1, wide = (middle - ball * 1.35) * orbit * (1 - falls), deep = s * .17 * orbit * (1 - falls);
    const dot = (x, y, r, tone, alpha) => { if (r > 0) out.push(['dot', x, y, r, tone, alpha]); };

    const balls = Array.from({ length: count }, (_, i) => {
      const angle = this.round * TURN + i * TURN / count, x = Math.cos(angle) * wide, y = Math.sin(angle) * deep;
      return { i, front: Math.sin(angle) >= 0, x: middle + x * Math.cos(TILT) - y * Math.sin(TILT), y: middle + x * Math.sin(TILT) + y * Math.cos(TILT), depth: Math.sin(angle) };
    });
    const glows = state === 'waiting' ? 0 : state === 'tool' && this.tools ? this.tools % count : -1;
    const quiet = state === 'failed' || state === 'muted';
    const paint = b => {
      if (state === 'failed' && b.i === 0) return;
      let r = ball * (1 + .14 * b.depth) * (1 - gone) * (1 - .5 * now.scan) * (1 + .3 * in1);   // while it searches, the line leads
      if (b.i === glows) {
        const beat = state === 'waiting' ? (still ? 1 : .5 - .5 * Math.cos(time * TURN * .3)) : Math.max(.35, this.lit);
        dot(b.x, b.y, r * (1.2 + .75 * beat), 'ball', .3);
        r *= 1 + .22 * beat;
      } else if (b.front) dot(b.x, b.y, r + Math.max(plain ? 1 / sharp : .7, s * .025), 'cut', 1);
      dot(b.x, b.y, r, quiet ? 'ink' : 'ball', quiet ? .5 : (b.i === glows || glows < 0 ? 1 : .55) * (1 - .5 * now.scan));
    };

    balls.filter(b => !b.front).forEach(paint);
    if (gone < 1) {
      if (state !== 'waiting' && state !== 'failed') dot(middle, middle, radius * (1 - gone), 'cut', 1);
      // The line goes down and up again, and lights the row it is on.
      let line = still ? 0 : Math.cos(time * TURN * .55) * -1;
      if (plain) line = (Math.round((middle + line * radius) * sharp) / sharp - middle) / radius;
      const shades = [[], [], [], []], waves = Math.abs(now.wave) * (still ? .6 : .35 + .65 * this.loud);
      for (let row = 0; row < across; row++) for (let column = 0; column < across; column++) {
        const x = (column + .5) / across * 2 - 1, y = (row + .5) / across * 2 - 1, far = x * x + y * y;
        if (far > (plain ? 1.1 : 1.02)) continue;
        const deepness = Math.sqrt(Math.max(0, 1 - far)), sun = Math.max(0, -.5 * x - .6 * y + .62 * deepness);
        const around = Math.atan2(x, deepness + .15), band = .5 + .5 * Math.cos(around * 2 - this.turned * TURN);
        const real = light(time, (x + 1) / 2, (y + 1) / 2);
        let size = small ? .14 + .31 * Math.min(1, sun) ** .8 + (.1 * band + .14 * real) * (.3 + sun) : .25 + .13 * sun + .13 * band + .2 * real;
        if (now.scan > .01) size = size * (1 - .35 * now.scan) + .3 * now.scan * Math.max(0, 1 - Math.abs(y - line) * 2.6);
        if (waves > .01) size = size * (1 - .45 * waves) + .34 * waves * (.5 + .5 * Math.cos(TURN * (Math.sqrt(far) * 1.15 - this.rippled)));
        if (lift) size = Math.max(.08, size + .3 * lift(x * radius, y * radius));
        if (plain) {
          const px = Math.round((side - across * grid + 1) / 2);
          out.push(['pixel', px + column * grid, px + row * grid, grid - 1, 'ink', Math.min(1, (size * 1.8 + .12) * (1 + .35 * breath)) * now.ink * (1 - gone)]);
        } else shades[Math.min(3, Math.floor(sun * 4))].push([middle + x * radius, middle + y * radius, Math.min(.5, size) * pitch * (1 - gone)]);
      }
      shades.forEach((dots, i) => dots.forEach(d => dot(...d, 'ink', now.ink * (small ? .45 + .55 * i / 3 : .72 + .28 * i / 3))));
      if (now.scan > .01) {
        const reach = radius * 1.28;
        out.push(['line', [middle - reach, middle + line * radius, middle + reach, middle + line * radius], plain ? Math.max(2, Math.round(side * .05)) / sharp : Math.max(1.2, s * .05), 'ball', now.scan]);
      }
    }
    balls.filter(b => b.front).forEach(paint);

    if (state === 'failed') {                   // one ball falls, bounces once and stays down
      const from = balls[0], floor = s - ball * 1.2 - .3, t = over, drop = Math.min(1, t / .42), up = t > .42 && t < .82 ? Math.sin((t - .42) / .4 * Math.PI) * s * .13 : 0;
      dot(from.x, from.y + (floor - from.y) * drop * drop - up, ball * 1.15, 'ball', 1);
    }
    if (state === 'done' && over > .55) {
      const [a, b, c] = [[-.24, .02], [-.07, .19], [.27, -.19]].map(([x, y]) => [middle + x * s, middle + y * s]), way = ease((over - .55) / .22) * 1.55;
      const one = Math.min(1, way / .55), two = Math.max(0, way - .55), points = [...a, a[0] + (b[0] - a[0]) * one, a[1] + (b[1] - a[1]) * one];
      if (two > 0) points.push(b[0] + (c[0] - b[0]) * two, b[1] + (c[1] - b[1]) * two);
      out.push(['line', points, Math.max(1.8, s * .095), 'ball', 1]);
    }
    if (this.slash > .02) {                     // the microphone is off
      const to = -.33 + .66 * this.slash, width = Math.max(plain ? 2 / sharp : 1.5, Math.min(s * .06, 2 + s * .025)), points = [middle - .33 * s, middle - .33 * s, middle + to * s, middle + to * s];
      out.push(['line', points, width * 2.4, 'cut', 1], ['line', points, width, 'ink', 1]);
    }
    return out;
  }
}
