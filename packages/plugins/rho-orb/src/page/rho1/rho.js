// Rho, assembled: outer liquid-glass body, inner membrane, plasma iris + vapour, and the
// swimming lights in the chamber between the membranes. Three layers stay independent:
//   body   = physical personality (hover, viscous bounce, lean, tilt; springs)
//   iris   = emotion (mood palette and plasma pattern)
//   lights = intent / action (swimming, formations)
// The legacy Firefly voice states (idle/active/thinking/speaking) still work through
// setState/setLevel, the same contract as rho-orb-live.js.
import * as THREE from '/vendor/three.module.js';
import { buildMembrane } from './shell.js';
import { buildCore } from './core.js';
import { buildSwimmers } from './swimmers.js';
import { MOODS, STATE_ALIAS, resolveMood } from './moods.js';
import { BEHAVIORS, BEHAVIOR_NAMES } from './behaviors.js';
import { FORMATIONS } from './swimmers.js';

const OUTER_R = 1.0, INNER_R = 0.7, CORE_R = 0.66, CHAMBER_R = 0.85;
const FIREFLY = { idle: 'idle', listening: 'active', thinking: 'thinking', speaking: 'speaking' };
const CALM_MOODS = new Set(['idle', 'calm']);
const INTENTS = new Set(['none', 'searching', ...FORMATIONS.filter(f => f !== 'swim')]);

// vibrancy: the approved hues, pushed toward full saturation (pale iris centres keep their light)
const VIVID = new Map();
function vivid(hex) {
  let c = VIVID.get(hex);
  if (!c) {
    const h = {}; c = new THREE.Color(hex); c.getHSL(h);
    c.setHSL(h.h, Math.min(1, h.s * 1.3 + 0.12), Math.min(h.l, 0.86));
    VIVID.set(hex, c);
  }
  return c;
}
// Levitation ("like a bubble in the air"): a constant hum around one median height. Each dip turns
// around quicker than the top (a rounded |sin|), the top lingers, and the depth and median wander slowly so
// no two dips match. Not tied to mood. Returns height in body radii for phase ph.
function levitate(ph) {
  const u = Math.sin(ph), b = (Math.sqrt(u * u + 0.06) - 0.245) / 0.785;
  const amp = 0.075 * (1 + 0.3 * Math.sin(ph * 0.23 + 1));
  return amp * (b - 0.5) + 0.02 * Math.sin(ph * 0.11 + 2);
}
const LEV_RATE = Math.PI / 2.3;   // one dip every ~2.3 s

// damped spring on one axis: viscous, slightly under-critical
class Spring {
  constructor(k, c) { this.k = k; this.c = c; this.x = 0; this.v = 0; }
  step(dt, target = 0, force = 0) {
    const a = -this.k * (this.x - target) - this.c * this.v + force;
    this.v += a * dt; this.x += this.v * dt;
    return this.x;
  }
}

const GESTURES = {
  // name: (rho, scale) => spring impulses; a gesture completes once the springs settle
  bounce: (r, k) => { r.springs.y.v += 1.15 * k; r.ripple(0.010 * k, new THREE.Vector3(0, 1, 0)); },
  playful_bounce: (r, k) => { r.springs.y.v += 1.4 * k; r.springs.roll.v += 1.6 * k; r.ripple(0.012 * k, new THREE.Vector3(0.4, 1, 0)); },
  tilt: (r, k) => { r.springs.roll.v += 2.4 * k; },
  nod: (r, k) => { r.springs.pitch.v += 2.6 * k; },
  shake: (r, k) => { r.springs.yaw.v += 3.2 * k; },
  lean_left: (r, k) => { r.springs.x.v -= 0.9 * k; r.springs.roll.v += 1.2 * k; },
  lean_right: (r, k) => { r.springs.x.v += 0.9 * k; r.springs.roll.v -= 1.2 * k; },
  startle: (r, k) => { r.springs.y.v += 0.7 * k; r.springs.squash.v -= 3.0 * k; r.ripple(0.016 * k, new THREE.Vector3(0, 0, 1)); },
  settle: (r, k) => { r.springs.y.v -= 0.5 * k; },
  stretch: (r, k) => { r.springs.squash.v += 2.2 * k; r.springs.y.v += 0.3 * k; },
  accelerate: (r, k) => { r.springs.x.v += 1.3 * k; },
  decelerate: (r, k) => { r.springs.x.v -= 1.0 * k; r.ripple(0.006 * k, new THREE.Vector3(1, 0, 0)); },
};
const GESTURE_MIN_S = 0.4, GESTURE_MAX_S = 4, SETTLED_V = 0.03;
const MOOD_BLEND_S = 0.9;
const LAYERS = ['mood', 'intent', 'voicePhase', 'focusDirection'];
const finite = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.min(Math.max(+v, lo), hi) : d);

export class Rho {
  // quality: 'high' (reference look) or 'low' (fewer iris samples; main.js also drops the reflection)
  constructor(env, { quality = 'high' } = {}) {
    this.quality = quality;
    this.root = new THREE.Group();        // world placement (hover lives here)
    this.body = new THREE.Group();        // squash, lean, tilt
    this.coreGroup = new THREE.Group();   // lags the body (plasma inertia) and turns to gaze
    this.root.add(this.body);
    this.body.add(this.coreGroup);

    this.outer = buildMembrane(env, OUTER_R, { order: 10, tint: '#f4fbff', ior: 1.33, reflect: 1.0, refract: 0.9, rim: 4.5, irid: 0.35, wobble: 0.0035 });
    this.inner = buildMembrane(env, INNER_R, { order: 20, tint: '#f2f8ff', ior: 1.08, reflect: 0.22, refract: 0.12, rim: 5.0, irid: 0.3, wobble: 0.0025, strength: 0.45 });
    this.body.add(this.outer.back, this.outer.front, this.inner.back, this.inner.front);
    this.core = buildCore(CORE_R, { steps: quality === 'low' ? 24 : 48 });
    this.coreGroup.add(this.core.mesh);
    this.lights = buildSwimmers(CHAMBER_R);
    this.body.add(this.lights.front, this.lights.back);
    this.membraneMats = [...this.outer.materials, ...this.inner.materials];

    this.springs = {
      y: new Spring(14, 2.6), x: new Spring(12, 4.5), squash: new Spring(60, 7),
      roll: new Spring(16, 4.8), pitch: new Spring(16, 4.8), yaw: new Spring(14, 4.4),
      lagX: new Spring(22, 5.5), lagY: new Spring(22, 5.5),
    };
    this.rippleAmp = 0;

    // the layered state (rho.d.ts documents it). `focus` is kept as an alias of focusDirection.
    this.state = {
      voicePhase: 'idle', mood: 'idle', intensity: 1, intent: 'none', intentAngle: 0,
      activityIntensity: 1, speechEnergy: 0, focus: null, gesture: null, bodyMotion: 'hover',
      behavior: null, transitionProgress: { mood: 1, intent: 1 },
    };
    this.palette = { inner: new THREE.Color(), outer: new THREE.Color(), gas: new THREE.Color(), spark: new THREE.Color(), glow: 0.35, pace: 0.6, heat: 0.35, style: new THREE.Vector4(1, 0.25, 0, 0) };
    this._applyPalette(resolveMood('idle'), 1);
    this.gaze = new THREE.Vector3(0, 0, 1);
    this.listeners = [];
    this._time = 0;
    this.baseY = 0;
    this._spark = new THREE.Color();
    this.reducedMotion = false;
    this._lev = 0;              // levitation phase
    this._pull = new Spring(38, 3.2);   // soft-body pull: under-damped, so the oval jiggles back like jelly
    this._seq = 0;
    this._open = {};            // layer -> { id, value, at } of the change still blending in
    this._gesture = null;       // { id, name, at }
    this._behavior = null;      // { id, name, at, def, next, prior: {layer: value} }
  }

  get focusDirection() { return this.state.focus; }

  // ---- public control surface (explicit commands outrank a playing behaviour) ----
  setMood(mood, { intensity = 1 } = {}, _internal = false) {
    if (!MOODS[mood] && !CALM_MOODS.has(mood)) return this._reject('mood', mood);
    if (!_internal) this._release('mood');
    this.state.mood = mood;
    this.state.intensity = finite(intensity, 0, 1, 1);
    return this._begin('mood', mood);
  }
  // Colour the lights for a moment (a caller's colour, blue while words come back). null lets the mood's colour return.
  setLightTint(hex) { this._tintOn = !!hex; if (hex) (this._tint ||= new THREE.Color()).set(hex); }
  setIntent(intent, { angle = 0 } = {}, _internal = false) {
    intent = intent || 'none';
    if (!INTENTS.has(intent)) return this._reject('intent', intent);
    if (!_internal) this._release('intent');
    this.state.intent = intent;
    this.state.intentAngle = finite(angle, -Math.PI * 4, Math.PI * 4, 0);
    this.lights.setSearching(intent === 'searching');
    return this._begin('intent', intent);
  }
  setVoicePhase(phase, _internal = false) {
    if (!FIREFLY[phase]) return this._reject('voicePhase', phase);
    if (!_internal) this._release('voicePhase');
    this.state.voicePhase = phase;
    return this._begin('voicePhase', phase, true);
  }
  setSpeechEnergy(v) { this.state.speechEnergy = finite(v, 0, 1, 0); }
  setActivityIntensity(v) { this.state.activityIntensity = finite(v, 0, 1, 1); }
  // focus is its own layer: pointing shows an arrow while set, and never erases the intent
  pointToward(dir, _internal = false) {
    if (!_internal) this._release('focusDirection');
    if (!dir) { this.state.focus = null; return this._begin('focusDirection', null, true); }
    const v = new THREE.Vector3(finite(dir.x, -1e3, 1e3, 0), finite(dir.y, -1e3, 1e3, 0), finite(dir.z, -1e3, 1e3, 0));
    if (v.lengthSq() < 1e-8) return this._reject('focusDirection', dir);
    this.state.focus = v.normalize();
    return this._begin('focusDirection', { x: v.x, y: v.y, z: v.z }, true);
  }
  playGesture(name) {
    const g = GESTURES[name];
    if (!g) return this._reject('gesture', name);
    if (this._gesture) this._emit('gesture', 'interrupt', this._gesture.name, this._gesture.id);
    g(this, this.reducedMotion ? 0.35 : 1);
    const id = this._id('gesture');
    this._gesture = { id, name, at: this._time };
    this.state.gesture = this.state.bodyMotion = name;
    this._emit('gesture', 'start', name, id);
    return id;
  }
  // a composed behaviour from behaviors.js; returns its id (cancel(id) stops it and restores)
  play(name) {
    const def = BEHAVIORS[name];
    if (!def) return this._reject('behavior', name);
    let prior = {};
    if (this._behavior) { prior = this._behavior.prior; this._emit('behavior', 'interrupt', this._behavior.name, this._behavior.id); }
    const id = this._id('behavior');
    this._behavior = { id, name, at: this._time, def, next: 0, prior };
    this.state.behavior = name;
    this._emit('behavior', 'start', name, id);
    this._runBehavior(this._time);
    return id;
  }
  cancel(id) {
    const b = this._behavior;
    if (!b || (id && b.id !== id)) return false;
    this._endBehavior('cancel');
    return true;
  }
  setReducedMotion(on) { this.reducedMotion = !!on; }
  // after a GL context restore the room is recaptured; the glass needs the new cube map
  setEnvironment(cube) { this.membraneMats.forEach(m => { m.uniforms.uEnv.value = cube; }); }
  on(fn) { this.listeners.push(fn); return () => { this.listeners = this.listeners.filter(f => f !== fn); }; }
  // legacy Firefly contract (window.RhoSetState / RhoSetLevel), same aliases as rho-orb-live.js;
  // unknown states fall back to idle there too
  setState(s) { const p = { active: 'listening', idle: 'idle', thinking: 'thinking', speaking: 'speaking' }[STATE_ALIAS[s] || s]; return this.setVoicePhase(p || 'idle'); }
  setLevel(v) { this.setSpeechEnergy(v); }
  static get gestures() { return Object.keys(GESTURES); }
  static get behaviors() { return BEHAVIOR_NAMES; }
  static get intents() { return [...INTENTS]; }

  ripple(amp, dir) { this.rippleAmp = Math.max(this.rippleAmp, amp); this.membraneMats.forEach(m => m.uniforms.uRippleDir.value.copy(dir).normalize()); }

  // ---- events: { seq, id, layer, phase: start|complete|interrupt|cancel|reject, value, t } ----
  _id(layer) { return `${layer}-${++this._seq}`; }
  _emit(layer, phase, value, id) {
    const ev = { seq: this._seq, id, layer, phase, value, t: this._time };
    this.listeners.forEach(f => f(ev));
    return ev;
  }
  _reject(layer, value) { this._emit(layer, 'reject', value, this._id(layer)); return null; }
  _begin(layer, value, instant = false) {
    const open = this._open[layer];
    if (open) this._emit(layer, 'interrupt', open.value, open.id);
    const id = this._id(layer);
    this._emit(layer, 'start', value, id);
    if (instant) { delete this._open[layer]; this._emit(layer, 'complete', value, id); }
    else this._open[layer] = { id, value, at: this._time };
    return id;
  }
  // an explicit command takes a layer away from the playing behaviour for good
  _release(layer) { if (this._behavior) { delete this._behavior.prior[layer]; (this._behavior.lost ||= new Set()).add(layer); } }
  _take(layer) {
    const b = this._behavior;
    if (!b || (b.lost && b.lost.has(layer)) || layer in b.prior) return;
    const S = this.state;
    b.prior[layer] = layer === 'mood' ? S.mood : layer === 'intent' ? S.intent : layer === 'voicePhase' ? S.voicePhase
      : layer === 'focusDirection' ? (S.focus && S.focus.clone()) : S.speechEnergy;
  }
  _runBehavior(t) {
    const b = this._behavior;
    if (!b) return;
    const el = t - b.at;
    while (b.next < b.def.steps.length && b.def.steps[b.next].at <= el + 1e-9) {
      const c = b.def.steps[b.next++];
      const lost = l => b.lost && b.lost.has(l);
      if (c.mood !== undefined && !lost('mood')) { this._take('mood'); this.setMood(c.mood, {}, true); }
      if (c.intent !== undefined && !lost('intent')) { this._take('intent'); this.setIntent(c.intent === 'swim' ? 'none' : c.intent, {}, true); }
      if (c.voice !== undefined && !lost('voicePhase')) { this._take('voicePhase'); this.setVoicePhase(c.voice, true); }
      if (c.point !== undefined && !lost('focusDirection')) { this._take('focusDirection'); this.pointToward(c.point, true); }
      if (c.energy !== undefined) { this._take('speechEnergy'); this.setSpeechEnergy(c.energy); }
      if (c.gesture) this.playGesture(c.gesture);
    }
    if (el >= b.def.duration) this._endBehavior('complete');
  }
  _endBehavior(phase) {
    const b = this._behavior;
    this._behavior = null;
    const p = b.prior;
    if ('mood' in p) this.setMood(p.mood, {}, true);
    if ('intent' in p) this.setIntent(p.intent, {}, true);
    if ('voicePhase' in p) this.setVoicePhase(p.voicePhase, true);
    if ('focusDirection' in p) this.pointToward(p.focusDirection, true);
    if ('speechEnergy' in p) this.setSpeechEnergy(p.speechEnergy);
    this.state.behavior = null;
    this._emit('behavior', phase, b.name, b.id);
  }

  _applyPalette(m, k) {
    const P = this.palette;
    P.inner.lerp(vivid(m.iris[0]), k);
    P.outer.lerp(vivid(m.iris[1]), k);
    P.gas.lerp(vivid(m.gas), k);
    P.spark.lerp(vivid(m.spark), k);
    P.glow += (m.glow - P.glow) * k;
    P.heat += (m.heat - P.heat) * k;
    P.pace += (m.pace - P.pace) * k;
    P.style.lerp(new THREE.Vector4(m.style.fibers, m.style.rings, m.style.bolts, m.style.spiral), k);
  }

  // ---- per frame ----
  update(t, dt, camera) {
    this._time = t;
    this._runBehavior(t);
    const S = this.state, sp = this.springs;
    const calm = CALM_MOODS.has(S.mood);
    // emotion: a real mood wins; a calm Rho wears the Firefly colour of the voice phase
    const moodName = calm ? FIREFLY[S.voicePhase] : S.mood;
    const m = resolveMood(moodName);
    const k = 1 - Math.exp(-dt * 3.2);
    this._applyPalette(m, k);
    const P = this.palette;

    // lights: pointing > explicit intent (searching = the scanning sweep) > thinking spiral >
    // the mood's own choreography > swimming
    let form = S.focus ? 'arrow' : S.intent === 'searching' ? 'swim' : S.intent !== 'none' ? S.intent
      : S.voicePhase === 'thinking' ? 'spiral' : (calm ? 'swim' : m.form);
    if (form === 'low' && calm) form = 'swim';
    let pace = P.pace * (S.intent === 'searching' ? 2.6 : 1) * (S.voicePhase === 'speaking' ? 1 + S.speechEnergy * 0.8 : 1);
    if (S.activityIntensity !== 1) pace *= 0.4 + 0.6 * S.activityIntensity;
    if (this.reducedMotion) pace *= 0.5;

    // gaze: Rho looks at whoever it's listening or speaking to, otherwise drifts ahead
    const toCam = new THREE.Vector3().subVectors(camera.position, this.root.position).normalize();
    const wander = new THREE.Vector3(Math.sin(t * 0.21) * 0.35, Math.sin(t * 0.17 + 1) * 0.18, 1).normalize();
    const attending = S.voicePhase !== 'idle' || !calm;
    const gazeTarget = (S.focus ? toCam.clone().lerp(S.focus, 0.3) : attending ? toCam.clone().lerp(wander, 0.2) : wander.lerp(toCam, 0.45)).normalize();
    this.gaze.lerp(gazeTarget, 1 - Math.exp(-dt * (S.focus ? 4 : 1.6))).normalize();

    // arrows aim at the focus (projected into the plane the lights form on)
    // (formations are drawn on the side facing the viewer, so symbols stay readable)
    let angle = S.intentAngle;
    if (S.focus) {
      const F = toCam, R = new THREE.Vector3(0, 1, 0).cross(F).normalize(), U = F.clone().cross(R);
      angle = Math.atan2(S.focus.dot(U), S.focus.dot(R));
    }
    this.lights.setFormation(form, t, angle);

    // body: levitation + springs. Acceleration feeds the soft-body pull, the squash and the plasma lag.
    const rm = this.reducedMotion ? 0.3 : 1;
    this._lev += dt * LEV_RATE;
    const ph = this._lev, d = 0.01;
    const hover = levitate(ph) * rm;
    // upward thrust out of a dip draws the bottom of the shell into a soft oval
    const liftAcc = (levitate(ph + d) - 2 * levitate(ph) + levitate(ph - d)) / (d * d) * LEV_RATE * LEV_RATE * rm;
    const pull = this._pull.step(dt, Math.max(-0.02, Math.min(0.07, liftAcc * 0.05)));
    const vy0 = sp.y.v;
    sp.y.step(dt);
    const leanTarget = S.focus ? S.focus.x * 0.08 : 0;
    sp.x.step(dt, leanTarget);
    const ay = (sp.y.v - vy0) / Math.max(dt, 1e-3);
    sp.squash.step(dt, Math.max(-0.08, Math.min(0.08, sp.y.v * 0.05)) + (S.voicePhase === 'speaking' ? S.speechEnergy * 0.012 : 0));
    sp.roll.step(dt, S.mood === 'curious' ? 0.12 : -leanTarget * 0.8);
    sp.pitch.step(dt); sp.yaw.step(dt);
    sp.lagY.step(dt, 0, -(ay + liftAcc) * 0.012);
    sp.lagX.step(dt, 0, -sp.x.v * 0.5);

    this.root.position.y = this.baseY + hover + sp.y.x;
    this.root.position.x = sp.x.x;
    const sq = sp.squash.x;
    this.body.scale.set(1 - sq * 0.5, 1 + sq, 1 - sq * 0.5);
    this.body.rotation.set(sp.pitch.x * 0.2, sp.yaw.x * 0.2, sp.roll.x * 0.2 + Math.sin(ph * 0.37) * 0.025 * rm);
    this.coreGroup.position.set(sp.lagX.x, sp.lagY.x, 0);
    // turn the iris toward the gaze, in the body's frame
    const toLocal = this.body.getWorldQuaternion(new THREE.Quaternion()).invert();
    const localGaze = this.gaze.clone().applyQuaternion(toLocal);
    const localCam = toCam.clone().applyQuaternion(toLocal);
    this.coreGroup.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), localGaze);

    // membranes
    this.rippleAmp *= Math.exp(-dt * 2.2);
    this.membraneMats.forEach(mat => { mat.uniforms.uTime.value = t; mat.uniforms.uRipple.value = this.rippleAmp; mat.uniforms.uPull.value = pull; });

    // iris
    const u = this.core.material.uniforms;
    const energy = S.voicePhase === 'speaking' ? S.speechEnergy : S.voicePhase === 'listening' ? S.speechEnergy * 0.6 : 0;
    u.uTime.value = t;
    u.uInner.value.copy(P.inner); u.uOuter.value.copy(P.outer); u.uGas.value.copy(P.gas);
    // the eye: dim and wavering when timid, a slow hot throb when blazing
    const throb = 1 + (1 - P.heat) * 0.1 * Math.sin(t * 1.3) + P.heat * P.heat * 0.14 * Math.sin(t * 2.4);
    u.uGlow.value = P.glow * (0.55 + 1.0 * P.heat) * (0.6 + 0.4 * S.intensity) * (1 + energy * 0.35) * throb;
    u.uHeat.value = P.heat * (0.7 + 0.3 * S.intensity);
    u.uEnergy.value = energy;
    u.uStyle.value.copy(P.style);
    if (S.voicePhase === 'speaking') u.uStyle.value.y = Math.max(u.uStyle.value.y, 0.6 + energy);
    u.uDilate.value += ((S.mood === 'surprised' ? 1 : S.voicePhase === 'listening' ? 0.7 : 0.4) - u.uDilate.value) * k;

    // lights: face the gaze; positions in the body's frame
    this._spark.copy(P.spark).lerp(P.outer, 0.8);
    this._tintAmt = (this._tintAmt || 0) + ((this._tintOn ? 1 : 0) - (this._tintAmt || 0)) * (1 - Math.exp(-dt * 5));
    if (this._tint && this._tintAmt > 0.01) this._spark.lerp(this._tint, this._tintAmt);
    this.lights.setColor(this._spark);
    const lu = this.lights.uniforms;
    lu.uCenterView.value.setFromMatrixPosition(this.body.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
    this.lights.update(t, dt, pace, localCam, new THREE.Vector3(0, 1, 0));
    this._settle(t);
  }

  // transition progress and completion events for the blending layers and the gesture
  _settle(t) {
    const S = this.state, tp = S.transitionProgress;
    const mo = this._open.mood;
    tp.mood = mo ? Math.min(1, (t - mo.at) / MOOD_BLEND_S) : 1;
    tp.intent = this.lights.transitionProgress(t);
    for (const layer of ['mood', 'intent']) {
      const o = this._open[layer];
      if (o && (layer === 'mood' ? tp.mood : t - o.at >= 1.45 ? 1 : 0) >= 1) { delete this._open[layer]; this._emit(layer, 'complete', o.value, o.id); }
    }
    const g = this._gesture;
    if (g) {
      const el = t - g.at;
      const v = Math.max(...Object.values(this.springs).map(s => Math.abs(s.v)));
      if ((el > GESTURE_MIN_S && v < SETTLED_V) || el > GESTURE_MAX_S) {
        this._gesture = null;
        S.gesture = null; S.bodyMotion = 'hover';
        this._emit('gesture', 'complete', g.name, g.id);
      }
    }
  }
}
