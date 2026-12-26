// Liquid-glass membranes. Each membrane is two draws of one sphere: the back face shows the
// room refracted through the far wall, the front face carries Fresnel reflections of the
// ceiling lights. Thin-film tint gives the pearlescent sheen; a slow low-frequency
// displacement gives the surface tension wobble.
import * as THREE from '/vendor/three.module.js';

const vert = /* glsl */`
uniform float uTime;
uniform float uWobble;     // standing surface-tension wobble, ~0.004
uniform float uRipple;     // decaying impulse after a bounce
uniform vec3 uRippleDir;
uniform float uPull;       // levitation inertia: >0 draws the bottom into a soft oval, <0 the top (a little)
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
void main() {
  vec3 p = position;
  vec3 n = normalize(normal);
  float w = sin(dot(n, vec3(2.1, 1.3, 0.7)) * 3.0 + uTime * 0.9)
          + sin(dot(n, vec3(-0.8, 2.4, 1.1)) * 2.0 - uTime * 0.6);
  float r = uRipple * sin(dot(n, uRippleDir) * 5.0 - uTime * 7.0);
  p += n * (w * uWobble + r);
  // the shell lags its own lift like a soap film: the far end gets drawn out, the waist narrows a touch
  float pull = n.y < 0.0 ? max(uPull, 0.0) : max(-uPull, 0.0) * 0.5;
  float reach = n.y * n.y * pull;
  p.y += sign(n.y) * reach * length(position);
  p.xz *= 1.0 - reach * 0.35;
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * n);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const frag = /* glsl */`
uniform samplerCube uEnv;
uniform vec3 uTint;
uniform float uIor;
uniform float uReflect;    // reflection strength
uniform float uRefract;    // how much refracted room the back face draws
uniform float uRimWidth;   // Fresnel exponent: higher = thinner rim
uniform float uIrid;       // thin-film sheen
uniform float uBack;       // 1 when drawing the back face
uniform float uStrength;   // overall presence (the inner membrane is fainter)
varying vec3 vWorldPos;
varying vec3 vWorldNormal;

vec3 thinFilm(float c) {
  // cheap interference tint: phase shifts with the viewing angle
  float ph = c * 9.0;
  return 0.5 + 0.5 * cos(vec3(0.0, 2.1, 4.2) + ph);
}

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  if (uBack > 0.5) N = -N;
  float c = clamp(dot(N, V), 0.0, 1.0);
  float fres = 0.04 + 0.96 * pow(1.0 - c, uRimWidth);

  vec3 refl = textureCube(uEnv, reflect(-V, N)).rgb;
  vec3 col; float a;
  if (uBack > 0.5) {
    // far wall: the room seen through two interfaces, slightly displaced and tinted
    vec3 refr = textureCube(uEnv, refract(-V, N, 1.0 / uIor)).rgb;
    col = refr * uTint + refl * fres * uReflect * 0.5;
    a = uRefract * (0.35 + 0.65 * fres);
  } else {
    vec3 sheen = mix(vec3(1.0), thinFilm(c), uIrid * (1.0 - c));
    col = refl * sheen * uReflect;
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    // bright ceiling panels read on the glass even where the Fresnel term is small
    a = clamp(fres * 0.9 + smoothstep(0.9, 3.0, lum) * 0.55, 0.0, 0.92);
    col *= mix(1.0, 1.0 / max(a, 0.05), 0.35);
  }
  gl_FragColor = vec4(col, a * uStrength);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function membraneMaterial(env, opts, back) {
  return new THREE.ShaderMaterial({
    vertexShader: vert,
    fragmentShader: frag,
    transparent: true,
    depthWrite: false,
    side: back ? THREE.BackSide : THREE.FrontSide,
    uniforms: {
      uEnv: { value: env },
      uTime: { value: 0 },
      uWobble: { value: opts.wobble },
      uRipple: { value: 0 },
      uPull: { value: 0 },
      uRippleDir: { value: new THREE.Vector3(0, 1, 0) },
      uTint: { value: new THREE.Color(opts.tint) },
      uIor: { value: opts.ior },
      uReflect: { value: opts.reflect },
      uRefract: { value: opts.refract },
      uRimWidth: { value: opts.rim },
      uIrid: { value: opts.irid },
      uBack: { value: back ? 1 : 0 },
      uStrength: { value: opts.strength ?? 1 },
    },
  });
}

// returns { back, front } meshes; back draws before the interior, front after it
export function buildMembrane(env, radius, opts) {
  const geo = new THREE.SphereGeometry(radius, 160, 112);
  const back = new THREE.Mesh(geo, membraneMaterial(env, opts, true));
  const front = new THREE.Mesh(geo, membraneMaterial(env, opts, false));
  back.renderOrder = opts.order;
  front.renderOrder = 100 - opts.order;   // nested membranes close in reverse order
  return { back, front, materials: [back.material, front.material] };
}
