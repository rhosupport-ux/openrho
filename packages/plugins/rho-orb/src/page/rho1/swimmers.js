// The swimming lights between Rho's two membranes: a school of points that keeps its
// identity. They swim in trains along slowly precessing great circles and, on cue,
// file into a formation (arrow, ring, check, question mark...) in a procession, then
// swim off again. Nothing spawns or vanishes; every light is always the same light.
import * as THREE from '/vendor/three.module.js';

const TRAINS = 6;
const PER_TRAIN = 16;
export const COUNT = TRAINS * PER_TRAIN;
const TRAIL = 6;               // samples per light (head + 5 ghosts)
const SWITCH_S = 0.9;          // one light's travel time into a formation
const PROCESSION_S = 0.55;     // first to last light starting

// ---- formation outlines, in the plane facing the viewer, unit-disk coordinates ----
const line = (a, b, n = 12) => Array.from({ length: n }, (_, i) => [a[0] + (b[0] - a[0]) * i / (n - 1), a[1] + (b[1] - a[1]) * i / (n - 1)]);
const arc = (cx, cy, r, a0, a1, n = 24) => Array.from({ length: n }, (_, i) => { const a = a0 + (a1 - a0) * i / (n - 1); return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]; });
const curve = (f, n = 48) => Array.from({ length: n }, (_, i) => f(i / (n - 1)));

const SHAPES = {
  ring:     { pts: arc(0, 0, 0.78, 0, Math.PI * 2, 64), closed: true, flow: 0.08 },
  circle:   { pts: [...arc(0, 0, 0.7, 0.2, 1.9), ...arc(0, 0, 0.7, 2.3, 4.0), ...arc(0, 0, 0.7, 4.4, 6.1)], closed: true, flow: 0.3 },
  spiral:   { pts: curve(s => { const a = s * Math.PI * 4.2; const r = 0.12 + 0.68 * s; return [Math.cos(a) * r, Math.sin(a) * r]; }), spin: 0.6 },
  arrow:    { pts: [...line([-0.72, 0], [0.62, 0], 20), ...line([0.62, 0], [0.3, 0.32], 9), ...line([0.62, 0], [0.3, -0.32], 9)], arrow: true },
  question: { pts: [...arc(0, 0.32, 0.3, Math.PI * 0.95, -Math.PI * 0.45, 22), ...line([0.13, 0.05], [0.0, -0.2], 8), ...line([0, -0.46], [0.001, -0.47], 4)] },
  check:    { pts: [...line([-0.52, 0.02], [-0.14, -0.38], 12), ...line([-0.14, -0.38], [0.58, 0.42], 20)] },
  inward:   { pts: [0, 1, 2, 3].flatMap(k => { const a = k * Math.PI / 2 + Math.PI / 4; return line([Math.cos(a) * 0.82, Math.sin(a) * 0.82], [Math.cos(a) * 0.18, Math.sin(a) * 0.18], 10); }), flow: 0.6, open: true },
  burst:    { pts: Array.from({ length: 8 }, (_, k) => k * Math.PI / 4).flatMap(a => line([Math.cos(a) * 0.15, Math.sin(a) * 0.15], [Math.cos(a) * 0.85, Math.sin(a) * 0.85], 6)), flow: -0.7, open: true },
  petals:   { pts: curve(s => { const a = s * Math.PI * 2; const r = 0.78 * Math.abs(Math.cos(3 * a)); return [Math.cos(a) * r, Math.sin(a) * r]; }, 72), closed: true, flow: 0.12, spin: 0.15 },
  low:      { pts: arc(0, 0.25, 0.85, -Math.PI * 0.82, -Math.PI * 0.18, 40), flow: 0.05 },
  stack:    { pts: [-0.5, 0, 0.5].flatMap((v, k) => arc(0, 0, 0.7 - k * 0.12, 0, Math.PI * 2, 24).map(([x, y]) => [x, v + y * 0.18])), closed: true, flow: 0.15 },
  helix:    { pts: [0, Math.PI].flatMap(ph => curve(s => [Math.sin(s * Math.PI * 3 + ph) * 0.35, -0.8 + 1.6 * s], 32)), flow: 0.25, open: true },
  atom:     { pts: [0, Math.PI / 3, -Math.PI / 3].flatMap(r => arc(0, 0, 1, 0, Math.PI * 2, 24).map(([x, y]) => [x * 0.8 * Math.cos(r) - y * 0.28 * Math.sin(r), x * 0.8 * Math.sin(r) + y * 0.28 * Math.cos(r)])), closed: true, flow: 0.2 },
  nodes:    { pts: Array.from({ length: 6 }, (_, k) => k * Math.PI / 3).flatMap(a => arc(Math.cos(a) * 0.6, Math.sin(a) * 0.6, 0.07, 0, Math.PI * 2, 8)), spin: 0.2 },
  fountain: { pts: [-1, -0.5, 0.5, 1].flatMap(k => curve(s => [k * 0.55 * s, -0.75 + 1.4 * s - 1.0 * s * s * Math.abs(k)], 12)), flow: 0.4, open: true },
  scatter:  { pts: line([-0.8, 0.5], [-0.3, 0.1], 8).concat(line([-0.3, 0.1], [0.05, 0.35], 8), line([0.05, 0.35], [0.35, -0.2], 8), line([0.35, -0.2], [0.8, 0.1], 8), line([-0.3, 0.1], [-0.4, -0.6], 8), line([0.35, -0.2], [0.2, -0.7], 8)) },
  arrowUp:  { pts: null, alias: 'arrow', angle: Math.PI / 2 },
  // The orb says what's happening with these (orb-stage.js). Each is one unbroken path, so no lights stray across a gap.
  spiralBack: { pts: curve(s => { const a = -s * Math.PI * 4.2; const r = 0.12 + 0.68 * s; return [Math.cos(a) * r, Math.sin(a) * r]; }), spin: -0.9 },
  magnifier: { pts: [...arc(0.18, 0.2, 0.42, Math.PI * 1.25, Math.PI * 3.25, 40), ...line([-0.117, -0.097], [-0.62, -0.6], 16)] },
  key:      { pts: [...arc(-0.44, 0, 0.26, 0, Math.PI * 2, 30), ...line([-0.18, 0], [0.42, 0], 16), ...line([0.42, 0], [0.42, -0.24], 6), ...line([0.42, -0.24], [0.42, 0], 6), ...line([0.42, 0], [0.7, 0], 8), ...line([0.7, 0], [0.7, -0.24], 6)] },
  phone:    { pts: [...line([-0.62, 0.22], [-0.3, 0.22], 8), ...line([-0.3, 0.22], [-0.45, 0.22], 4), ...line([-0.45, 0.22], [-0.45, 0.38], 4), ...arc(0, 0.38, 0.45, Math.PI, 0, 26), ...line([0.45, 0.38], [0.45, 0.22], 4), ...line([0.45, 0.22], [0.3, 0.22], 4), ...line([0.3, 0.22], [0.62, 0.22], 8)] },
  mic:      { pts: [...arc(0, 0.05, 0.42, Math.PI, Math.PI * 2, 18), ...arc(0, 0.05, 0.42, 0, -Math.PI / 2, 9), ...line([0, -0.37], [0, -0.68], 8), ...line([0, -0.68], [0, -0.1], 8), ...arc(0, 0.12, 0.2, -Math.PI / 2, Math.PI * 1.5, 12), ...line([-0.2, 0.12], [-0.2, 0.42], 8), ...arc(0, 0.42, 0.2, Math.PI, 0, 12), ...line([0.2, 0.42], [0.2, 0.12], 8)] },
};

// resample a polyline to COUNT evenly spaced slots
function resample(pts, closed) {
  const P = closed ? [...pts, pts[0]] : pts;
  const seg = [0];
  for (let i = 1; i < P.length; i++) seg.push(seg[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const L = seg[seg.length - 1] || 1;
  const out = new Float32Array(COUNT * 2);
  let k = 0;
  for (let i = 0; i < COUNT; i++) {
    const d = (closed ? i / COUNT : i / (COUNT - 1)) * L;
    while (k < seg.length - 2 && seg[k + 1] < d) k++;
    const f = (d - seg[k]) / Math.max(seg[k + 1] - seg[k], 1e-6);
    out[i * 2] = P[k][0] + (P[k + 1][0] - P[k][0]) * f;
    out[i * 2 + 1] = P[k][1] + (P[k + 1][1] - P[k][1]) * f;
  }
  return { slots: out, length: L };
}
const SAMPLED = {};
for (const [name, s] of Object.entries(SHAPES)) if (s.pts) SAMPLED[name] = resample(s.pts, !!s.closed);

const vert = /* glsl */`
attribute float aSize;
attribute float aAlpha;
attribute float aHead;
uniform float uScale;
uniform float uHalf;       // +1 draws lights in front of the centre, -1 those behind
uniform float uBoost;      // 0 swimming .. 1 holding a formation: bigger, brighter
uniform vec3 uCenterView;
varying float vAlpha;
varying float vHead;
void main() {
  vHead = aHead;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float side = mv.z - uCenterView.z;
  float keep = step(0.0, side * uHalf);
  vAlpha = aAlpha * mix(0.45, 1.0, smoothstep(-0.6, 0.4, side)) * keep * (1.0 + 0.5 * uBoost);
  gl_PointSize = aSize * (1.0 + 0.1 * uBoost) * uScale / -mv.z * keep;
  gl_Position = projectionMatrix * mv;
}`;
// heads are lit glass beads (a ball with a highlight and a glowing rim inside a soft halo),
// so each light reads as one solid nanobot; trail ghosts stay soft and faint
const frag = /* glsl */`
uniform vec3 uColor;
varying float vAlpha;
varying float vHead;
void main() {
  vec2 q = (gl_PointCoord - 0.5) * 2.0;
  float d = length(q);
  if (d > 1.0) discard;
  float halo = exp(-d * d * 4.5);
  vec3 c; float a;
  if (vHead > 0.5) {
    const float R = 0.5;
    float inBall = smoothstep(R, R - 0.08, d);
    vec2 b = q / R;
    vec3 n = vec3(b.x, -b.y, sqrt(max(0.0, 1.0 - dot(b, b))));
    vec3 L = normalize(vec3(-0.45, 0.6, 0.65));
    float diff = max(dot(n, L), 0.0);
    float spec = pow(max(dot(reflect(-L, n), vec3(0.0, 0.0, 1.0)), 0.0), 28.0);
    float rim = pow(1.0 - n.z, 2.0);
    vec3 ball = uColor * (0.5 + 0.8 * diff) + uColor * rim * 0.9 + vec3(1.0) * spec * 0.95;
    vec3 glow = uColor * halo * 0.55;
    c = mix(glow, ball, inBall);
    a = max(inBall, halo * 0.45);
  } else {
    float core = exp(-d * d * 14.0);
    c = uColor * (core * 0.8 + halo * 0.3);
    a = core * 0.7 + halo * 0.25;
  }
  gl_FragColor = vec4(c * vAlpha, min(a * vAlpha, 1.0));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function buildSwimmers(radius) {
  const n = COUNT * TRAIL;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(n * 3);
  const size = new Float32Array(n);
  const alpha = new Float32Array(n);
  const head = new Float32Array(n);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
  geo.setAttribute('aHead', new THREE.BufferAttribute(head, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), radius * 1.3);
  for (let i = 0; i < COUNT; i++) for (let k = 0; k < TRAIL; k++) {
    size[i * TRAIL + k] = k === 0 ? 0.088 : 0.026 * (1 - k / TRAIL * 0.7);
    alpha[i * TRAIL + k] = k === 0 ? 1 : 0.22 * (1 - k / TRAIL) ** 1.5;
    head[i * TRAIL + k] = k === 0 ? 1 : 0;
  }
  const uniforms = { uColor: { value: new THREE.Color('#bdf3ff') }, uScale: { value: 800 }, uCenterView: { value: new THREE.Vector3() }, uHalf: { value: 1 }, uBoost: { value: 0 } };
  const mat = (half) => new THREE.ShaderMaterial({
    vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false,
    premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { ...uniforms, uHalf: { value: half } },
  });
  const front = new THREE.Points(geo, mat(1));
  const back = new THREE.Points(geo, mat(-1));
  front.renderOrder = 35;
  back.renderOrder = 25;
  front.frustumCulled = back.frustumCulled = false;
  const mats = [front.material, back.material];
  // uColor / uScale / uCenterView are shared objects; keep them in step on both draws
  mats.forEach(m => { m.uniforms.uColor = uniforms.uColor; m.uniforms.uScale = uniforms.uScale; m.uniforms.uCenterView = uniforms.uCenterView; m.uniforms.uBoost = uniforms.uBoost; });

  // ---- state ----
  const r0 = radius;
  const phase = new Float32Array(TRAINS).map((_, k) => k * 1.7);
  const axes = Array.from({ length: TRAINS }, (_, k) => new THREE.Vector3(Math.sin(k * 2.4), Math.cos(k * 1.3) * 0.8, Math.cos(k * 2.4)).normalize());
  const history = new Float32Array(COUNT * TRAIL * 3);
  let frame = 0;
  // A formation is { name, at, angle }. An interrupted transition becomes { name: 'mix', a, b }: the old
  // blend keeps running (its targets keep moving) while the new one pulls away from it.
  let cur = { name: 'swim', at: -10, angle: 0 };
  let prev = { name: 'swim', at: -10, angle: 0 };
  const MAX_MIX_DEPTH = 4;
  let search = 0, searchTarget = 0;   // 0 calm swimming .. 1 scanning sweep
  const live = new Float32Array(COUNT * 3);
  const tmpA = new THREE.Vector3(), P = new THREE.Vector3(), Q = new THREE.Vector3();
  const R = new THREE.Vector3(), U = new THREE.Vector3(), F = new THREE.Vector3();
  const pool = Array.from({ length: 2 * MAX_MIX_DEPTH + 4 }, () => new THREE.Vector3());
  const scan = new THREE.Vector3();

  function swimPos(i, t, out) {
    const k = Math.floor(i / PER_TRAIN), j = i % PER_TRAIN;
    const A = tmpA.copy(axes[k]).applyAxisAngle(THREE.Object3D.DEFAULT_UP, t * 0.045 * (k % 2 ? 1 : -1));
    if (search > 1e-4) {
      // searching: every train swings onto one tilted axis that turns fast, so the school
      // gathers into a band sweeping around the body like a scanner
      const a = t * 1.7 + k * 0.09;
      scan.set(Math.cos(a), 0.32 + 0.05 * k, Math.sin(a)).normalize();
      A.lerp(scan, search).normalize();
    }
    P.set(0, 1, 0).cross(A); if (P.lengthSq() < 1e-4) P.set(1, 0, 0); P.normalize();
    Q.copy(A).cross(P);
    const ph = phase[k] - j * 0.13;
    const lat = 0.2 * (1 - 0.8 * search) * Math.sin(ph * 2.0 + k);
    out.copy(P).multiplyScalar(Math.cos(ph)).addScaledVector(Q, Math.sin(ph)).addScaledVector(A, lat).normalize();
    return out.multiplyScalar(r0 * (1 + 0.03 * Math.sin(phase[k] * 1.3 + k * 2.1)));
  }

  function shapePos(f, i, t, out) {
    const spec = SHAPES[f.name];
    const shape = SAMPLED[spec.alias || f.name];
    const base = SHAPES[spec.alias || f.name];
    const flow = base.flow || 0;
    // closed shapes circulate along their outline; open ones stream from start to end
    let s = i + t * flow * COUNT * 0.12;
    s = ((s % COUNT) + COUNT) % COUNT;
    const i0 = Math.floor(s), i1 = base.closed || base.open ? (i0 + 1) % COUNT : Math.min(i0 + 1, COUNT - 1), fr = s - i0;
    let u = shape.slots[i0 * 2] * (1 - fr) + shape.slots[i1 * 2] * fr;
    let v = shape.slots[i0 * 2 + 1] * (1 - fr) + shape.slots[i1 * 2 + 1] * fr;
    if (base.open && i1 < i0) { u = shape.slots[i0 * 2]; v = shape.slots[i0 * 2 + 1]; }
    const ang = (spec.angle ?? (base.arrow ? f.angle : 0)) + (base.spin || 0) * t;
    const c = Math.cos(ang), sn = Math.sin(ang);
    const x = (u * c - v * sn) * 0.95, y = (u * sn + v * c) * 0.95;
    const z = Math.sqrt(Math.max(0.04, 1 - (x * x + y * y)));
    return out.copy(F).multiplyScalar(z).addScaledVector(R, x).addScaledVector(U, y).normalize().multiplyScalar(r0 * 1.01);
  }

  function ease(x) { x = Math.min(Math.max(x, 0), 1); return x * x * (3 - 2 * x); }
  // one light's progress into formation f (the procession: later lights start later)
  const weight = (f, i, t) => ease((t - f.at - (i / COUNT) * PROCESSION_S) / SWITCH_S);
  const settled = (f, t) => t - f.at >= SWITCH_S + PROCESSION_S;

  // travel along the shell between two positions: a great-circle arc, radius blended
  function arcBlend(a, b, w, out) {
    const la = a.length(), lb = b.length();
    const d = THREE.MathUtils.clamp(a.dot(b) / (la * lb || 1), -1, 1);
    if (d > 0.9995) return out.copy(a).lerp(b, w).setLength(la + (lb - la) * w);
    let axis = pool[pool.length - 1].crossVectors(a, b);
    if (axis.lengthSq() < 1e-10) axis.set(0, 1, 0).cross(a);   // opposite sides: go round, not through the middle
    if (axis.lengthSq() < 1e-10) axis.set(1, 0, 0);
    axis.normalize();
    return out.copy(a).applyAxisAngle(axis, Math.acos(d) * w).setLength(la + (lb - la) * w);
  }

  function formPos(f, i, t, out, depth = 0) {
    if (f.name === 'swim') return swimPos(i, t, out);
    if (f.name !== 'mix') return shapePos(f, i, t, out);
    const a = formPos(f.a, i, t, pool[2 * depth], depth + 1);
    const b = formPos(f.b, i, t, pool[2 * depth + 1], depth + 1);
    return arcBlend(a, b, weight(f.b, i, t), out);
  }

  function depthOf(f) { return f.name === 'mix' ? 1 + Math.max(depthOf(f.a), depthOf(f.b)) : 0; }
  // drop finished halves of a mix so interrupted chains don't grow without bound
  function prune(f, t) {
    if (f.name !== 'mix') return f;
    if (settled(f.b, t)) return prune(f.b, t);
    return { name: 'mix', a: prune(f.a, t), b: f.b };
  }

  for (let i = 0; i < COUNT; i++) { swimPos(i, 0, P); live[i * 3] = P.x; live[i * 3 + 1] = P.y; live[i * 3 + 2] = P.z; }

  return {
    front, back, uniforms,
    setColor(c) { uniforms.uColor.value.copy(c); },
    setSearching(on) { searchTarget = on ? 1 : 0; },
    // formation: 'swim' or a SHAPES name; angle (radians, in the facing plane) aims arrows
    setFormation(name, t, angle = 0) {
      if (!SHAPES[name] && name !== 'swim') name = 'swim';
      if (name === cur.name) {
        // same formation re-aimed: small turns track smoothly instead of restarting it
        let d = angle - cur.angle; d = Math.atan2(Math.sin(d), Math.cos(d));
        if (Math.abs(d) < 0.6) { cur.angle += d * 0.15; return; }
      }
      prev = settled(cur, t) ? cur : prune({ name: 'mix', a: prev, b: cur }, t);
      while (depthOf(prev) > MAX_MIX_DEPTH) prev = prev.b;   // pathological interrupt storms: keep the newest
      cur = { name, at: t, angle };
    },
    get formation() { return cur.name; },
    transitionProgress(t) { return Math.min(1, Math.max(0, (t - cur.at) / (SWITCH_S + PROCESSION_S))); },
    get positions() { return live; },
    // facing basis: F points from the centre toward the viewer (or a focus target)
    update(t, dt, pace, facing, upHint) {
      for (let k = 0; k < TRAINS; k++) phase[k] += dt * (0.55 + 0.08 * k) * pace;
      search += (searchTarget - search) * (1 - Math.exp(-dt * 2.5));
      if (Math.abs(search - searchTarget) < 1e-4) search = searchTarget;
      F.copy(facing).normalize();
      R.copy(upHint).cross(F).normalize();
      U.copy(F).cross(R);
      if (prev.name === 'mix') prev = prune(prev, t);
      let held = 0;
      for (let i = 0; i < COUNT; i++) {
        const w = weight(cur, i, t);
        held += cur.name === 'swim' ? 0 : w;
        const from = formPos(prev, i, t, pool[pool.length - 2]);
        const to = formPos(cur, i, t, pool[pool.length - 3]);
        const p = w >= 1 ? to : w <= 0 ? from : arcBlend(from, to, w, pool[pool.length - 4]);
        live[i * 3] = p.x; live[i * 3 + 1] = p.y; live[i * 3 + 2] = p.z;
      }
      uniforms.uBoost.value = held / COUNT;
      // trails: shift history every other frame, write heads every frame
      if (frame === 0) for (let k = 1; k < TRAIL; k++) history.set(live, k * COUNT * 3);
      if ((frame++ & 1) === 0) history.copyWithin(3 * COUNT, 0, 3 * COUNT * (TRAIL - 1));
      history.set(live, 0);
      for (let i = 0; i < COUNT; i++) for (let k = 0; k < TRAIL; k++) {
        const src = (k * COUNT + i) * 3, dst = (i * TRAIL + k) * 3;
        pos[dst] = history[src]; pos[dst + 1] = history[src + 1]; pos[dst + 2] = history[src + 2];
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}

export const FORMATIONS = ['swim', ...Object.keys(SHAPES)];
