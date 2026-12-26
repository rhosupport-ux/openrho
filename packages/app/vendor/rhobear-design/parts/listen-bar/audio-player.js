// The sound behind the Listen bar. A voice hands over raw pieces while it makes them; they are kept, so going back
// costs nothing, and played by one audio element, which keeps the voice's pitch at 1.5 and 2.
//
// What on(listener) and state() give, times in seconds of speech:
//   { status, position, made, length, rate, waitingFor, error, reason }
//   status      idle | loading (asked to play, no sound for that place yet) | playing | paused | ended | error
//               | closed (once, after destroy())
//   length      null until end(): before that nobody knows it
//   error       what the voice said when it failed, '' when the sound itself failed, else null
//   reason      then the browser's own words, for a log
//   waitingFor  the place asked for while it is not made yet, or null; it goes on by itself when add() gets there

const LEAST = 1;       // seconds to have in hand before a stretch starts, so it does not stutter on tiny pieces
const FRAME = .02;     // the length of a quiet spot
const HEARD = .1;      // a fresh Chrome jumps to .04 and stands still there until its sound output is open

// Where to cut sound that goes on: the middle of the quietest 20 ms in its second half. Two stretches meet there, and
// the breath between them is not heard; in the middle of a word it would be a click.
export function quietest(samples, sampleRate) {
  const size = Math.max(1, Math.round(sampleRate * FRAME));
  let best = samples.length, least = Infinity;
  for (let from = samples.length >> 1; from + size <= samples.length; from += size) {
    let loud = 0;
    for (let i = from; i < from + size; i++) loud += Math.abs(samples[i]);
    if (loud < least) { least = loud; best = from + (size >> 1); }
  }
  return best;
}

function wav(samples, sampleRate) {
  const head = new DataView(new ArrayBuffer(44));
  const text = (at, s) => [...s].forEach((c, i) => head.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'); head.setUint32(4, 36 + samples.byteLength, true); text(8, 'WAVEfmt ');
  head.setUint32(16, 16, true); head.setUint16(20, 1, true); head.setUint16(22, 1, true);
  head.setUint32(24, sampleRate, true); head.setUint32(28, sampleRate * 2, true); head.setUint16(32, 2, true); head.setUint16(34, 16, true);
  text(36, 'data'); head.setUint32(40, samples.byteLength, true);
  return new Blob([head, samples], { type: 'audio/wav' });
}

export function createAudioPlayer({ audio = new Audio() } = {}) {
  const stretches = [];                   // ready for the element: { url, samples, sampleRate, start, end }
  let loose = [], looseRate = 0;          // handed over, not cut into a stretch yet
  let half = null;                        // the first byte of a sample whose second is in the next piece
  let ready = 0, made = 0;                // where the stretches end, and where the loose pieces end
  const listeners = new Set();
  let complete = false, speed = 1, wanted = false, started = false, error = null, reason = null, closed = false;
  let index = -1;                         // the stretch in the element
  let target = 0;                         // the place to go to, or null once the element is there
  let back = false;                       // the person went back into cut sound: what is made after it is played, however little
  let sounding = false, from = 0;         // really heard: the element's time has moved on from where play() was called

  const position = () => target ?? Math.min(stretches[index].start + audio.currentTime, stretches[index].end);
  const over = () => complete && target !== null && target >= made;
  const status = () => closed ? 'closed' : error !== null ? 'error' : over() ? 'ended' : !started ? 'idle' : !wanted ? 'paused' : target !== null || !sounding ? 'loading' : 'playing';
  const state = () => ({
    status: status(), position: position(), made, length: complete ? made : null, rate: speed,
    waitingFor: !closed && started && !complete && target !== null && target >= made ? target : null, error, reason,
  });
  const tell = () => { const now = state(); for (const listener of [...listeners]) listener(now); };

  function cut(all) {
    if (!loose.length || (!all && made - ready < LEAST)) return;
    const joined = new Int16Array(loose.reduce((n, p) => n + p.length, 0));
    let n = 0;
    for (const p of loose) { joined.set(p, n); n += p.length; }
    const at = all ? joined.length : quietest(joined, looseRate);
    const samples = joined.slice(0, at), start = ready;
    loose = at < joined.length ? [joined.slice(at)] : [];
    ready = loose.length ? start + at / looseRate : made;
    stretches.push({ url: URL.createObjectURL(wav(samples, looseRate)), samples, sampleRate: looseRate, start, end: ready });
  }

  function broken(why) {
    if (closed || error !== null || why?.name === 'AbortError') return;   // a new stretch cut the old one's play() off
    if (why?.name === 'NotAllowedError') wanted = false;                 // the browser wants a press first
    else { error = ''; reason = why?.message || 'This sound could not be played.'; }
    tell();
  }

  // Put the element where the person wants to be, if that is made.
  function settle() {
    if (closed || error !== null) return;
    for (let before = -1; target !== null && target >= ready && ready !== before;) { before = ready; cut(complete); }
    if (target !== null && target < ready) {
      const i = stretches.findIndex(s => target < s.end), offset = target - stretches[i].start;
      if (i !== index) {
        index = i;
        audio.src = stretches[i].url;
        audio.preservesPitch = true;
        audio.defaultPlaybackRate = audio.playbackRate = speed;
      }
      audio.currentTime = from = offset;
      target = null;
    } else if (target !== null) {
      audio.pause();
      sounding = false;
      if (complete) target = made;
    }
    if (over()) wanted = sounding = false;
    if (wanted && target === null) audio.play().catch(broken);
    tell();
  }

  const heard = () => {
    if (closed || target !== null) return;
    target = stretches[index].end;
    if (back && target >= ready) { back = false; cut(false); if (target >= ready) cut(true); }
    settle();
  };
  const moved = () => {
    if (closed || !wanted || target !== null) return;
    sounding ||= audio.currentTime > from + HEARD;
    tell();
  };
  const failed = () => { if (audio.getAttribute('src')) broken(audio.error); };
  // Earphones pulled out, a call, a headset button: the element was paused, or started again, by somebody else.
  const outside = () => {
    if (closed || error !== null) return;
    // Started while there is nothing to hear yet, or after the end: the same as play() here, not the old stretch again.
    if (target !== null && index >= 0 && !audio.paused) { audio.pause(); play(); return; }
    if (target !== null || audio.ended || audio.paused !== wanted) return;
    wanted = !audio.paused;
    sounding = false;
    from = audio.currentTime;
    tell();
  };
  audio.addEventListener('pause', outside);
  audio.addEventListener('play', outside);
  audio.addEventListener('ended', heard);
  audio.addEventListener('timeupdate', moved);
  audio.addEventListener('error', failed);

  function play() {
    if (closed || error !== null) return;
    if (over()) target = 0;
    wanted = started = true;
    // Asked for inside the person's press, before there is a sound: some browsers only allow a later one after this.
    if (index < 0) audio.play().catch(() => {});
    settle();
  }

  return {
    /** 16-bit mono sound, of any length, as the voice hands it over (bytes, lowest first). */
    add({ samples, sampleRate }) {
      if (closed) return;
      if (sampleRate !== looseRate) { cut(true); looseRate = sampleRate; half = null; }
      const before = half ? 1 : 0, bytes = new Uint8Array(before + samples.length);
      if (half) bytes.set(half);
      bytes.set(samples, before);
      half = bytes.length % 2 ? bytes.slice(-1) : null;
      const piece = new Int16Array(bytes.buffer, 0, bytes.length >> 1);
      if (!piece.length) return;
      loose.push(piece);
      made += piece.length / sampleRate;
      if (target !== null) settle(); else tell();
    },
    /** Nothing more comes. */
    end() { complete = true; settle(); },
    /** The voice could not go on. */
    fail(message) { if (closed) return; error = message || ''; audio.pause(); tell(); },
    play,
    pause() { if (closed) return; wanted = sounding = false; audio.pause(); from = audio.currentTime; tell(); },
    /** Forward, or back when negative. From the end, back plays on. */
    seek(seconds) {
      if (closed || error !== null) return;
      if (over()) wanted = true;
      target = Math.max(0, position() + seconds);
      back = target < ready;
      if (!back && target < made) cut(true);   // made but not cut yet: play it now, however little it is
      settle();
    },
    rate(x) { speed = x; audio.defaultPlaybackRate = audio.playbackRate = x; if (!closed) tell(); },
    /** How loud it is now, 0 to 1. Read from the sound itself, so nothing listens to the element. */
    level() {
      if (status() !== 'playing') return 0;
      const { samples, sampleRate, start } = stretches[index], from = Math.floor((position() - start) * sampleRate);
      let most = 0;
      for (const v of samples.subarray(from, from + 256)) most = Math.max(most, Math.abs(v));
      return Math.min(1, most / 24576);   // speech seldom reaches full scale: three quarters is loud
    },
    state,
    on(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    /** Lets the sound go and says 'closed' once. The element stays, empty. */
    destroy() {
      if (closed) return;
      target = position();
      closed = true; wanted = false;
      audio.removeEventListener('pause', outside); audio.removeEventListener('play', outside);
      audio.removeEventListener('ended', heard); audio.removeEventListener('timeupdate', moved); audio.removeEventListener('error', failed);
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      stretches.forEach(s => URL.revokeObjectURL(s.url));
      loose = [];
      tell();
      listeners.clear();
    },
  };
}
