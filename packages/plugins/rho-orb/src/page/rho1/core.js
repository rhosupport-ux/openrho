// Rho's iris and inner vapour: one ray-marched volume inside the inner membrane.
// The iris is a thin lens of ionised filaments facing Rho's focus direction (no pupil, no
// face): a deep, dimmer centre, bright fibres, a glowing limbal edge. Mood decides its
// colours and pattern mix (fibres / rings / bolts / spiral). Blending is premultiplied
// "over", so the plasma keeps its colour against a white room instead of washing out.
import * as THREE from '/vendor/three.module.js';

const vert = /* glsl */`
varying vec3 vLocal;
void main() {
  vLocal = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const frag = /* glsl */`
uniform vec3 uCamLocal;
uniform float uTime;
uniform float uRadius;
uniform float uIrisR;
uniform vec3 uInner, uOuter, uGas;
uniform float uGlow;       // iris brightness
uniform float uGasAmt;
uniform float uEnergy;     // speech / activity energy 0..1
uniform vec4 uStyle;       // fibers, rings, bolts, spiral
uniform float uDilate;     // centre opening 0..1 (surprise widens, focus narrows)
uniform float uHeat;       // 0 dim and timid .. 1 blazing (the Sauron end: hot, high contrast, slit centre)
varying vec3 vLocal;

float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
float h31(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vn3(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z);
}

// emission and absorption of the iris at a point (local units, iris in the xy plane)
vec2 iris(vec3 p, out float rr) {
  float r = length(p.xy) / uIrisR;
  rr = r;
  if (r > 1.9) return vec2(0.0);
  float th = uIrisR * (0.16 - 0.08 * r * r);
  float lens = exp(-(p.z * p.z) / (th * th)) * smoothstep(1.12, 0.92, r);
  float t = uTime;
  float a = atan(p.y, p.x);

  float sa = a + uStyle.w * (r * 3.4 - t * 0.9);
  float n1 = vn(vec2(sa * 2.0 + 7.0, r * 6.0 - t * 0.35));
  float fibers = pow(0.5 + 0.5 * sin(sa * 31.0 + n1 * 6.0), 5.0) * (0.6 + 0.4 * n1);
  float rings = pow(0.5 + 0.5 * sin(r * 26.0 - t * (1.4 + 5.0 * uEnergy)), 3.0);
  float s = a / 6.2831853 * 9.0 + (vn(vec2(r * 4.0 - t * 2.2, floor(a * 1.43))) - 0.5) * 0.9;
  float d = abs(fract(s) - 0.5);
  float flick = 0.55 + 0.45 * step(0.3, h21(vec2(floor(s), floor(t * 6.0))));
  float bolts = exp(-d * 34.0) * flick * smoothstep(1.0, 0.25, r);

  float pattern = fibers * uStyle.x + rings * uStyle.y * (0.55 + 0.9 * uEnergy) + bolts * uStyle.z;
  // heat sharpens the fibres (darker gaps, hotter strands): contrast, not just brightness
  pattern = pow(pattern, mix(1.0, 1.6, uHeat)) * mix(0.75, 1.9, uHeat);
  float open = 0.2 + 0.12 * uDilate;
  // at the hot end the dim well narrows into an upright slit
  float slit = smoothstep(0.75, 1.0, uHeat);
  float rd = length(vec2(p.x * mix(1.0, 3.4, slit), p.y * mix(1.0, 0.7, slit))) / uIrisR;
  float deep = smoothstep(open * 0.45, open, rd);             // dim well at the centre, not a disc
  float limbus = exp(-pow((r - 0.97) / 0.07, 2.0)) * mix(0.55, 1.7, uHeat);
  float spark = exp(-r * r * 90.0) * 0.5 * (1.0 - slit);
  float e = lens * (pattern * deep * 1.1 + limbus * 0.9 + spark + mix(0.05, 0.16, uHeat) * deep);
  // soft glow the plasma throws into the vapour around it: emits, barely absorbs
  float halo = exp(-(p.z * p.z) / (uIrisR * uIrisR * 0.09)) * exp(-pow(max(r - 0.85, 0.0) * 2.6, 2.0)) * 0.025;
  return vec2(e + halo, lens * (0.55 + 0.45 * deep) + halo * 0.15);
}

void main() {
  vec3 ro = uCamLocal;
  vec3 rd = normalize(vLocal - ro);
  // chord through the sphere
  float b = dot(ro, rd), c = dot(ro, ro) - uRadius * uRadius;
  float h = b * b - c;
  if (h < 0.0) discard;
  h = sqrt(h);
  float t0 = max(-b - h, 0.0), t1 = -b + h;
  const int STEPS = MARCH_STEPS;
  float dt = (t1 - t0) / float(STEPS);
  vec3 col = vec3(0.0);
  float trans = 1.0;
  float jitter = h21(gl_FragCoord.xy) * dt;
  for (int i = 0; i < STEPS; i++) {
    vec3 p = ro + rd * (t0 + jitter + dt * float(i));
    float r;
    vec2 ea = iris(p, r);
    vec3 ic = mix(uInner, uOuter, smoothstep(0.15, 0.95, r));
    ic = mix(ic, uInner * 1.5 + 0.2, uHeat * exp(-r * r * 2.5) * 0.45);   // white-hot middle when blazing
    float gas = vn3(p * 3.0 + vec3(0.0, uTime * 0.12, uTime * 0.05));
    gas = gas * gas * uGasAmt * smoothstep(uRadius, uRadius * 0.3, length(p));
    vec3 em = ic * ea.x * uGlow * 9.0 + uGas * gas * 1.4;
    float ab = (ea.y * uGlow * 7.0 + gas * 2.0) * dt;
    col += trans * em * dt;
    trans *= exp(-ab);
    if (trans < 0.02) break;
  }
  float alpha = 1.0 - trans;
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  col = max(mix(vec3(lum), col, 1.35), 0.0);   // vibrancy: push the plasma away from grey
  gl_FragColor = vec4(col, alpha);   // premultiplied
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// steps: ray-march samples (48 is the reference look; the low-power tier uses fewer)
export function buildCore(radius, { steps = 48 } = {}) {
  const material = new THREE.ShaderMaterial({
    defines: { MARCH_STEPS: steps | 0 },
    vertexShader: vert,
    fragmentShader: frag,
    transparent: true,
    depthWrite: false,
    premultipliedAlpha: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: {
      uCamLocal: { value: new THREE.Vector3() },
      uTime: { value: 0 },
      uRadius: { value: radius },
      uIrisR: { value: radius * 0.78 },
      uInner: { value: new THREE.Color() },
      uOuter: { value: new THREE.Color() },
      uGas: { value: new THREE.Color() },
      uGlow: { value: 0.5 },
      uGasAmt: { value: 0.35 },
      uEnergy: { value: 0 },
      uStyle: { value: new THREE.Vector4(1, 0.2, 0, 0) },
      uDilate: { value: 0.5 },
      uHeat: { value: 0.35 },
    },
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 64, 48), material);
  mesh.renderOrder = 30;
  const inv = new THREE.Matrix4();
  const cam = new THREE.Vector3();
  // the march runs in the core's local frame, so squash and focus turns come for free
  // (a function, not an arrow: the floor reflection draws a clone of this mesh, and each
  // draw needs its own camera position, re-uploaded even when the material repeats)
  mesh.onBeforeRender = function (renderer, scene, camera) {
    inv.copy(this.matrixWorld).invert();
    material.uniforms.uCamLocal.value.copy(cam.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(inv));
    material.uniformsNeedUpdate = true;
  };
  return { mesh, material };
}
