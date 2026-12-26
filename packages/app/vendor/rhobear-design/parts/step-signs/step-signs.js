// What the agent is doing in this moment, as one hand-drawn sign beside the words. The lines stand in
// drawing.js; the pen and the player are the state symbols' own.
import drawing, { steps } from './drawing.js';
import { player } from '../state-symbols/state-symbols.js';

const made = player(drawing);
const sign = step => Object.hasOwn(steps, step) ? steps[step] : 'unknown';
export { steps };
export const signs = made.states;

/** `step` is a kind of step ('read', 'web', 'test'). It moves only while `running`. */
export function mount(el, { step, running = false, ...options } = {}) {
  const symbol = made.mount(el, { ...options, running, state: sign(step) });
  return {
    update: ({ step, ...next }) => symbol.update(step === undefined ? next : { ...next, state: sign(step) }),
    play: symbol.play,
    destroy: symbol.destroy,
  };
}
