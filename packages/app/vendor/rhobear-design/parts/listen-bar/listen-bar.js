// Listen, at the end of an answer. One button; pressed, it opens in place: pause, back 15, forward 15, speed, how far
// it is, stop. One answer plays at a time. The app gives open(), which starts its voice and hands over a player
// (audio-player.js, or anything that answers the same calls).
import { motion, ease, iconSwap, prefersReduced, shimmerText } from '../../motion/motion.js';

const WORDS = {
  listen: 'Listen', play: 'Play', pause: 'Pause', again: 'Try again', stop: 'Stop listening',
  back: 'Back 15 seconds', forward: 'Forward 15 seconds', speed: x => `Speed ${x}`,
  making: 'Making the voice…', notYet: 'Not made yet…', starting: 'Starting…', failed: 'This could not be read out.',
};
const SPEEDS = [1, 1.25, 1.5, 2];
const KEPT = 'rb-listen-speed';
const LATE = 300;   // once it has spoken, a wait shorter than this is not worth a word

let open = null;    // the bar that is open on this page: close() it before another opens

const icon = (body, size = 20) => {
  const t = document.createElement('template');
  t.innerHTML = `<svg class="rb-g" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  return t.content.firstChild;
};
const DIGITS = '<path d="M8.9 10.6l1.4-1v5.4M15.3 9.6h-2.6l-.3 2.4c1.6-.7 3.1.1 3.1 1.5 0 1.5-1.8 2.1-3.3 1.1" stroke-width="1.3"/>';
const ICONS = {
  play: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>',
  pause: '<path d="M8.5 6v12M15.5 6v12" stroke-width="3"/>',
  back: `<path d="M5.2 6.6a8.6 8.6 0 1 1-1.7 4.2"/><path d="M4.6 2.6v4.6h4.6" stroke-width="1.9"/>${DIGITS}`,
  forward: `<path d="M18.8 6.6a8.6 8.6 0 1 0 1.7 4.2"/><path d="M19.4 2.6v4.6h-4.6" stroke-width="1.9"/>${DIGITS}`,
  stop: '<path d="M7 7l10 10M17 7L7 17"/>',
};

export const clock = seconds => {
  const s = Math.floor(seconds), h = Math.floor(s / 3600), two = n => String(n).padStart(2, '0');
  return h ? `${h}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
};

let kept = 1;       // where the browser keeps nothing (a private window), it holds until the page closes
function keptSpeed() {
  try { kept = Number(localStorage.getItem(KEPT) ?? kept); } catch { /* as above */ }
  return SPEEDS.includes(kept) ? kept : 1;
}

export function mount(el, options = {}) {
  let o = options, player = null, off = () => {}, late = 0, glyph = '', speed = 1;
  const word = (name, ...rest) => { const w = o.words?.[name] ?? WORDS[name]; return typeof w === 'function' ? w(...rest) : w; };
  const make = (cls, press) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.addEventListener('click', press);
    return b;
  };
  const root = document.createElement('div');
  root.className = 'rb-listen-bar';
  const main = make('rb-iconbtn rb-clear rb-listen-main', press);
  const more = document.createElement('div');
  more.className = 'rb-listen-more';
  const back = make('rb-iconbtn rb-clear', () => player.seek(-15)), forward = make('rb-iconbtn rb-clear', () => player.seek(15));
  const rate = make('rb-chip rb-listen-speed', nextSpeed), stop = make('rb-iconbtn rb-clear', close);
  back.append(icon(ICONS.back, 24)); forward.append(icon(ICONS.forward, 24)); stop.append(icon(ICONS.stop));
  const time = document.createElement('span'), said = document.createElement('span');
  time.className = 'rb-listen-time';
  said.className = 'rb-listen-said';
  said.setAttribute('role', 'status');
  more.append(back, forward, rate, time, said, stop);
  root.append(main, more);

  function press() {
    const state = player?.state().status;
    if (!player || state === 'error') start();
    else if (state === 'paused' || state === 'ended') player.play();
    else player.pause();
  }

  function start() {
    const next = o.open?.();
    if (!next) return;
    open?.();
    const closedEdge = parseFloat(getComputedStyle(root).marginInlineStart) || 0;
    player = next;
    open = close;
    const unhear = player.on(render);
    if (!player) { unhear(); return; }   // it said at once that it is closed
    off = unhear;
    speed = keptSpeed();
    player.rate(speed);
    render(player.state());
    if (!player) return;
    if (!prefersReduced(o)) root.animate([{ transform: `translateX(${closedEdge}px)` }, { transform: 'none' }], { duration: motion.duration.enter, easing: ease('out') });
    if (!prefersReduced(o)) more.animate([{ opacity: 0, transform: `translateX(-${motion.distance.rise}px)` }, { opacity: 1, transform: 'none' }], { duration: motion.duration.enter, easing: ease('out') });
    player.play();
  }

  // Closes whether the person, another answer or the app's own reader ended it.
  function close() {
    if (!player) return;
    const mine = player, inside = more.contains(document.activeElement);
    off(); off = () => {}; player = null; open = null;
    mine.destroy();
    render();
    if (inside) main.focus();
  }

  function nextSpeed() {
    speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    kept = speed;
    try { localStorage.setItem(KEPT, speed); } catch { /* kept above */ }
    player.rate(speed);
  }

  // Words that shimmer while something is really being waited for, in the place of the clock.
  let shimmer = null, waitingFor = '';
  function wait(text) {
    if (!text) { shimmer?.(); shimmer = null; return; }
    say(text);
    time.hidden = true;
    shimmer ??= shimmerText(said, o);
  }
  const say = text => { if (said.textContent !== text) said.textContent = text; };

  function render(event) {
    if (event?.status === 'closed') return close();
    const state = event?.status, failed = state === 'error', waiting = state === 'loading';
    root.dataset.state = state ?? 'closed';
    more.hidden = !player;
    main.setAttribute('aria-label', word(!player ? 'listen' : failed ? 'again' : state === 'paused' || state === 'ended' ? 'play' : 'pause'));
    const want = state === 'playing' || waiting ? 'pause' : 'play';
    if (want !== glyph) { if (glyph) iconSwap(main, icon(ICONS[want]), o); else main.append(icon(ICONS[want])); glyph = want; }
    back.setAttribute('aria-label', word('back')); forward.setAttribute('aria-label', word('forward')); stop.setAttribute('aria-label', word('stop'));
    rate.setAttribute('aria-label', word('speed', speed)); rate.textContent = `${speed}×`;
    if (failed && more.contains(document.activeElement) && document.activeElement !== stop) main.focus();
    back.hidden = forward.hidden = rate.hidden = failed;
    if (!waiting) { clearTimeout(late); late = 0; wait(''); say(failed ? event.error || word('failed') : ''); time.hidden = failed; }
    else {
      waitingFor = word(!event.made ? 'making' : event.waitingFor !== null ? 'notYet' : 'starting');
      // Counted from the start of the wait: the pieces that come meanwhile do not put it off.
      if (event.made && !said.textContent) late ||= setTimeout(() => { late = 0; wait(waitingFor); }, LATE); else wait(waitingFor);
    }
    if (event) time.textContent = event.length === null ? clock(event.position) : `${clock(event.position)} / ${clock(event.length)}`;
  }

  render();
  el.append(root);
  return {
    update(next) { o = { ...o, ...next }; render(player?.state()); },
    destroy() { clearTimeout(late); close(); root.remove(); },
  };
}
