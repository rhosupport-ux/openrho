// The seven state symbols, drawn with one pen. The lines and every number of the motion stand in
// drawing.js, the pen in pen.js; iPhone and Android take the same ink from strokes.json. This file shows and moves it.
import strokes from './drawing.js';
import { inked, reveal as wide } from './pen.js';
import { ease, prefersReduced, spring } from '../../motion/motion.js';

const NS = 'http://www.w3.org/2000/svg';
let masks = 0;
const make = (name, attributes) => {
  const node = document.createElementNS(NS, name);
  for (const k in attributes) node.setAttribute(k, attributes[k]);
  return node;
};

// The element that is hovered and clicked: the row or button the symbol stands in, or the symbol alone. It is looked up
// when the pointer comes, as an app may put the symbol into its row, or the row somewhere else, at any time.
const BUTTON = 'button, a[href], [role="button"]';
const ROW = `${BUTTON}, li, tr, summary, [role="option"], [role="row"], [role="listitem"], [role="treeitem"], [role="menuitem"], [role="tab"], [data-rb-symbol-row]`;
const holder = el => el.closest(ROW) || el;

const shown = new Set();
const inside = (node, root) => node instanceof Node && root.contains(node);
function pointed(event) {
  if (event.pointerType === 'touch') return;
  for (const { el, play } of shown) {
    const root = holder(el);
    if (inside(event.target, root) && !inside(event.relatedTarget, root)) play();
  }
}
function clicked(event) {
  for (const { el, press } of shown) {
    const root = holder(el);
    if (!inside(event.target, root)) continue;
    // Another button in the same row does its own thing.
    const own = event.target.closest?.(BUTTON);
    if (!own || own === root || own.contains(root) || own.contains(el)) press();
  }
}
// Before the app hears them, so that a row that stops an event still moves its symbol.
const hear = on => {
  const change = on ? 'addEventListener' : 'removeEventListener';
  document[change]('pointerover', pointed, true); document[change]('click', clicked, true);
};

// The player for one drawing: the state symbols here, the step signs in ../step-signs.
export function player(strokes) {
  const states = Object.keys(strokes.symbols);

  const cut = size => size >= strokes.sizes.big ? 'big' : size >= strokes.sizes.middle ? 'middle' : 'small';
  const drawn = new Map();
  const drawing = (state, size) => {
    const key = state + cut(size);
    if (!drawn.has(key)) drawn.set(key, Object.hasOwn(strokes.symbols, state) ? inked(strokes, state, cut(size)) : undefined);
    return drawn.get(key);
  };

  // `el` is where it goes; the answer changes it, draws it again and takes it away.
  function mount(el, options = {}) {
    let now = { state: 'unknown', size: 16, still: false, reduced: false, ...options };
    let svg = null, parts = [], moving = [], always = [], pressing = [];

    const quiet = () => now.still || prefersReduced(now);
    const stop = list => { list.forEach(a => a.cancel()); list.length = 0; };

    function draw() {
      stop(moving); stop(always); stop(pressing);
      const shape = drawing(now.state, now.size);
      parts = [];
      if (!shape) { svg?.remove(); svg = null; return; }
      const next = make('svg', { viewBox: `0 0 ${strokes.box} ${strokes.box}`, width: now.size, height: now.size,
        class: 'rb-state-symbol', 'data-state': now.state, 'aria-hidden': 'true', focusable: 'false' });
      if (strokes.colour[now.state]) next.style.color = `var(${strokes.colour[now.state]}, currentColor)`;
      for (const { ink, d, ms } of shape.strokes) {
        const group = make('g'), line = make('path', { d: ink });
        group.append(line); next.append(group);
        parts.push({ group, line, d, ms });
      }
      if (svg) svg.replaceWith(next); else el.append(next);
      svg = next;
      if (!quiet()) goOn(shape);
    }

    // A sign for a step (parts/step-signs) says `running`: only then it keeps moving. A state symbol never says it.
    const goOn = shape => { if (now.running === false) return; for (const move of shape.always || []) always.push(...animate(move, 0)); };

    // While the pen draws, the ink shows only where the drawn line has been: a mask that is there for that time. The first
    // drawing covers the line, a redraw its group, so that both can wait for their turn.
    function reveal(part, holder, frames, timing) {
      const id = `rb-ink-${++masks}`, box = { x: -8, y: -8, width: 40, height: 40 };
      const mask = make('mask', { id, maskUnits: 'userSpaceOnUse', ...box });
      const pen = make('path', { d: part.d, pathLength: 1, fill: 'none', stroke: '#fff', 'stroke-width': wide[cut(now.size)], 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
      mask.append(pen); svg.append(mask); holder.setAttribute('mask', `url(#${id})`);
      const move = pen.animate(frames.map(([offset, drawn, opacity, easing = 'linear']) => ({ offset, opacity, easing, strokeDasharray: '1 2', strokeDashoffset: 1 - drawn })), { fill: 'backwards', ...timing });
      const gone = () => { mask.remove(); if (holder.getAttribute('mask') === `url(#${id})`) holder.removeAttribute('mask'); };
      move.finished.then(gone, gone);
      return move;
    }

    // One line of the table in drawing.js, on each stroke it names.
    function animate(move, delay) {
      const times = move.times === 'forever' ? Infinity : move.times;
      return move.strokes.map(i => {
        const { group } = parts[i], timing = { duration: move.ms, delay: delay + (move.after || 0), iterations: times };
        if (move.kind === 'redraw') return reveal(parts[i], group, [[0, 0, 1, ease('inout')], [0.7, 1, 1], [0.92, 1, 1], [1, 1, times === Infinity ? 0 : 1]], { ...timing, fill: 'none' });
        if (move.about) group.style.transformOrigin = `${move.about[0]}px ${move.about[1]}px`;
        return group.animate(strokes.kinds[move.kind].map(([offset, x, y, turn, opacity]) => ({
          offset, opacity, easing: ease('inout'),
          transform: `translate(${x * (move.x || 0)}px, ${y * (move.y || 0)}px) rotate(${turn * (move.turn || 0)}deg)`,
        })), timing);
      });
    }

    // The pen draws the symbol once, stroke after stroke; then it makes its own small movement.
    function play() {
      if (!svg || quiet() || moving.some(a => a.playState === 'running')) return;
      stop(moving); stop(always);
      const shape = drawing(now.state, now.size);
      let at = 0;
      for (const part of parts) {
        moving.push(reveal(part, part.line, [[0, 0, 0, 'steps(1, start)'], [0.001, 0, 1, ease(strokes.draw.ease)], [1, 1, 1]], { duration: part.ms, delay: at }));
        at += part.ms + strokes.draw.gap;
      }
      for (const move of shape.hover) moving.push(...animate(move, at));
      const mine = [...moving];
      Promise.all(mine.map(a => a.finished)).then(() => {
        if (moving[0] === mine[0] && !quiet()) goOn(shape);
      }, () => {});
    }

    function press() {
      if (!svg || quiet()) return;
      stop(pressing);
      const { easing, duration } = spring(strokes.press.spring), { scale, ms } = strokes.press;
      pressing.push(svg.animate([{ transform: 'scale(1)' }, { transform: `scale(${scale})` }], { duration: ms, easing: ease('out') }),
        svg.animate([{ transform: `scale(${scale})` }, { transform: 'scale(1)' }], { duration, delay: ms, easing }));
    }

    let gone = false;
    const mine = { el, play, press };
    if (shown.size === 0) hear(true);
    shown.add(mine);
    const less = matchMedia('(prefers-reduced-motion: reduce)');
    less.addEventListener('change', draw);
    draw();

    return {
      update(next) {
        if (gone) return;
        const before = now;
        now = { ...now, ...next };
        if (['state', 'size', 'still', 'reduced', 'running'].every(k => before[k] === now[k])) return;
        draw();
        if (before.state !== now.state) play();
      },
      play,
      destroy() {
        stop(moving); stop(always); stop(pressing);
        if (gone) return;
        gone = true;
        shown.delete(mine);
        if (shown.size === 0) hear(false);
        less.removeEventListener('change', draw);
        svg?.remove(); svg = null;
      },
    };
  }

  return { states, mount };
}

export const { states, mount } = player(strokes);
