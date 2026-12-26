// rho-backdrop: a quiet sky behind your app, with dots that ripple under the pointer. No library, one file.
// How it looks is a recipe (recipes/*.json); this file only draws. MIT, Copyright (c) 2026 Sun Sponge, LLC.
const VERT = `#version 300 es
void main(){ gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0., 1.); }`;
const HEAD = `#version 300 es
precision highp float; precision highp int;
uniform vec2 uRes; uniform float uCell, uT, uDpr; uniform vec3 uPtr; uniform vec4 uRing[8], uBurst[5], uRest; uniform vec2 uHalo;
uniform vec3 uSky[4], uWash[2], uDot[3], uFall[3], uFire[3], uSpark; uniform vec2 uVeil, uMark; uniform vec4 uWashK, uDotK, uFallK, uFireK;
uniform vec4 uClear[16]; uniform int uClears; // boxes the dots keep off: left, top, right, bottom
float sat(float x){ return clamp(x, 0., 1.); }
float hash(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f);
  return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec3 p){ float a = .5, s = 0.; for (int i = 0; i < 4; i++){ s += a * noise(p); p = p * 2.03 + 7.1; a *= .5; } return s; }
vec3 crest(float k){ vec3 c = mix(uDot[0], uDot[1], smoothstep(.15,.6,k)); return mix(c, uDot[2], smoothstep(.6,1.,k)); }
// Where dot k lies. Braille: two by four dots to a letter, a little closer to each other than to the next letter.
vec2 spot(ivec2 k){ if (uMark.x < .5) return (vec2(k) + .5) * uCell; ivec2 n = k / ivec2(2,4); return (vec2(n * ivec2(2,4)) + vec2(1.,2.) + (vec2(k - n * ivec2(2,4)) - vec2(.5,1.5)) * vec2(.74,.82)) * uCell; }
float letter(vec2 n){ return hash(vec3(n, 5.)); } // above .88 the letter is an ASCII mark
float waves(vec2 c){ float up = 0.; for (int i = 0; i < 8; i++){ vec4 g = uRing[i]; if (g.w <= 0.) continue;
  float b = 430. * g.z - distance(c, g.xy); up += g.w * exp(-g.z * 1.15) * (1.3 * exp(-b*b/1100.) - .75 * exp(-(b-56.)*(b-56.)/1500.)); }
  vec2 q = c - uPtr.xy; return up + uPtr.z * exp(-dot(q,q)/5200.); }
`;
// The sky: four colors drifting through each other, and a wash over them (a colder day, a night).
const SKY = `out vec4 o; void main(){ vec2 uv = gl_FragCoord.xy / 96.; uv.y = 1. - uv.y;
  float a = fbm(vec3(uv * vec2(1.6,1.3) + vec2(uT*.02, -uT*.03), uT*.05)), b = fbm(vec3(uv.yx * 1.9 + a * 1.3, uT*.06 + 4.));
  vec3 k = mix(uSky[0], uSky[1], sat(1.2 - uv.y*1.5 + (a-.5)*1.2));
  k = mix(k, uSky[2], smoothstep(.32,.72, b + uv.y*.25)*uVeil.x);
  k = mix(k, uSky[3], smoothstep(.46,.82, a*.8 + uv.y*.4)*uVeil.y);
  vec3 wash = mix(uWash[0], uWash[1], sat(uv.y*uWashK.x + (mix(a, b, uWashK.z)-.5)*uWashK.y));
  o = vec4(mix(k, wash, uWashK.w), 1.); }`;
// One value per dot: the crest and trough of every ring, what falls, and what bursts.
const DOTS = `out vec4 o;
  // Braille: a quiet cloud of letters at rest; where something is drawn or moved the dots draw together, then settle.
  vec4 marks(vec2 c){ vec2 id = floor(gl_FragCoord.xy), n = floor(id / vec2(2,4)); bool ascii = letter(n) > .88; if (ascii) { c = (n + .5) * vec2(2,4) * uCell; id = n + 900.; }
    float near = 0.; for (int i = 0; i < 8; i++){ vec4 g = uRing[i]; if (g.w <= 0.) continue; float r = 50. + 120. * exp(-g.z * 2.4), d = distance(c, g.xy); near += g.w * exp(-d*d / (2.*r*r)) * smoothstep(0., .3, g.z) * exp(-g.z * .95) * (1. - smoothstep(3., 4., g.z)); }
    near = sat(near); float rest = smoothstep(.46, .74, fbm(vec3(c * .0052, 3. + uT * .02))) * uMark.y, lit = smoothstep(-.05, .05, max(rest, near * .8) - .07 - .93 * hash(vec3(id, 7.)));
    return vec4(crest(sat(.5 + .5*sin(c.x*.0042) * cos(c.y*.005) + near * .3)), lit * mix(.26, .5, near)); }
  void main(){ if (uMark.x > .5) { o = marks(spot(ivec2(gl_FragCoord.xy))); return; } vec2 c = (floor(gl_FragCoord.xy) + .5) * uCell; float w = waves(c), v = sat(w * .85), k = sat(.5 + .5*sin(c.x*.0042 + uT*.22) * cos(c.y*.005 - uT*.17) + w*.25);
    vec3 col = mix(vec3(1.), crest(k), uDotK.x); float a = v * uDotK.y;
    if (uRest.a > .5) { col = mix(uRest.rgb, crest(k), sat(v * 1.6)); a = max(.34, a + v * .4); } // asleep in one color until woken
    if (uFallK.x > .01) { for (int i = 0; i < 3; i++){ float f = float(i), S = 74. + 34.*f, fall = uT * (26. + 17.*f) * uFallK.z; vec2 p = c + vec2(sin(uT*.35 + c.y*.006 + f*2.)*uDotK.w + w*22., -fall); vec2 id = floor(p / S);
        float h = hash(vec3(id, f + 3.)), g = hash(vec3(id, f + 9.)); if (h < uFallK.y) continue; vec2 q = p - (id + .28 + .44*vec2(g, fract(h*7.3))) * S; float flake = exp(-dot(q,q) / ((30. + 34.*f) * uFallK.w)) * (.55 + .2*f) * uFallK.x;
        float pick = fract(h * 91.7); col = mix(col, pick < .334 ? uFall[0] : pick < .667 ? uFall[1] : uFall[2], sat(flake*2.)); a = max(a, flake * 1.25); } }
    if (uFireK.x > .01) { for (int i = 0; i < 5; i++){ vec4 b = uBurst[i]; if (b.z <= 0.) continue; float age = b.z; vec2 q = c - b.xy - vec2(0., 34.*age*age); float d = length(q), ang = atan(q.y,q.x), R = 235. * uFireK.y * (1. - exp(-age*2.1));
        float ray = pow(.5 + .5*cos(ang * 18. + b.w*9.), 1.8), ray2 = pow(.5 + .5*cos(ang * 11. + b.w*31.), 2.), R2 = R*.56, head = exp(-(d-R)*(d-R)/260.) + .8*ray2*exp(-(d-R2)*(d-R2)/220.)/max(ray,.25), tail = exp(-max(0., R-d)/95.) * step(d, R) * .85, fade = exp(-age*1.35) * uFireK.x;
        float s = (ray * (head*1.5 + tail) + exp(-d*d/500.) * exp(-age*7.)*1.4) * fade; vec3 t = b.w < .34 ? uFire[0] : b.w < .67 ? uFire[1] : uFire[2]; t = mix(t, uSpark, head*ray*.45);
        col = mix(col, t, sat(s*2.4)); a = max(a, s * 1.35); } }
    o = vec4(col, clamp(a, 0., 1.04)); }`;
const DRAW = `uniform sampler2D sSky, sDot; out vec4 o;
  void main(){ vec2 c = vec2(gl_FragCoord.x, uRes.y * uDpr - gl_FragCoord.y) / uDpr, uv = c / uRes; ivec2 k = ivec2(c / uCell); vec2 q = c - (vec2(k) + .5) * uCell;
    vec3 col = texture(sSky, vec2(uv.x, 1. - uv.y)).rgb; vec4 f = texelFetch(sDot, k, 0); float px = .75 / uDpr, R = f.a * uCell * .56;
    if (uMark.x > .5) { vec2 n = floor(c / (uCell * vec2(2,4))), p = c - (n + .5) * vec2(2,4) * uCell; float kind = letter(n), d = length(c - spot(k)) - uCell * .27, thin = uCell * .11;
      if (kind > .88) { f = texelFetch(sDot, ivec2(n) * ivec2(2,4), 0); kind = fract(kind * 97.); vec2 a = abs(p), l = vec2(.7,.6) * uCell;
        d = kind < .3 ? min(max(a.x - l.x, a.y - thin), max(a.y - l.x, a.x - thin)) : kind < .55 ? length(vec2(p.x, a.y - l.y)) - thin * 1.7 : kind < .8 ? max(abs(p.x * 2. + p.y) / 2.236 - thin, a.y - uCell * 1.2) : max(a.x - l.x, a.y - thin); }
      col = mix(col, f.rgb, smoothstep(px, -px, d) * f.a); }
    else if (uHalo.y < .5) col = mix(col, f.rgb, smoothstep(R + px, R - px, length(q)) * step(.02, f.a));
    else { // dots on rings round a clean middle, a slow ripple going out
      vec2 mid = uRes * .5, p = c - mid; float gap = clamp(min(uRes.x, uRes.y) / 36., 11., 24.), rr = floor(length(p) / gap + .5) * gap;
      if (rr > uHalo.x) { float turn = 6.28318 / floor(6.28318 * rr / gap), ang = floor(atan(p.y, p.x) / turn + .5) * turn;
        vec2 at = mid + rr * vec2(cos(ang), sin(ang)); float wave = .5 + .5 * sin(rr / (gap * 1.4) - uT * 1.1), up = sat(waves(at));
        float shown = smoothstep(uHalo.x, uHalo.x + gap * 5., rr) * (1. - .55 * smoothstep(.62, 1., rr / length(mid)));
        vec3 hue = crest(sat(.5 + .5 * sin(at.x * .0042 + uT * .22) * cos(at.y * .005 - uT * .17) + up * .3));
        float open = 1.; for (int i = 0; i < uClears; i++){ vec4 b = uClear[i]; open = min(open, smoothstep(gap * .4, gap * 3., length(max(max(b.xy - at, at - b.zw), 0.)))); }
        float r = gap * uDotK.y * .2 * (.72 + .46 * wave + .7 * up) * mix(.35, 1., open);
        col = mix(col, mix(vec3(1.), hue, sat(uDotK.x + up)), smoothstep(r + px, r - px, length(c - at)) * sat(shown * (.4 + .6 * wave) + up) * open); } }
    o = vec4(col + (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715)))) - .5) / 160., 1.); }`;
function program(gl, frag) {
  const p = gl.createProgram();
  for (const [kind, text] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, HEAD + frag]]) { const s = gl.createShader(kind); gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(p, s); }
  gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) + [...gl.getAttachedShaders(p)].map((s) => gl.getShaderInfoLog(s)));
  const at = {}; for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const u = gl.getActiveUniform(p, i).name.replace('[0]', ''); at[u] = gl.getUniformLocation(p, u); }
  return { p, at };
}
const css = (c) => {
  const hex = /^#([0-9a-f]{6})$/i.exec(c), part = /^rgb\(\s*([\d.]+)%[ ,]+([\d.]+)%[ ,]+([\d.]+)%\s*\)$/i.exec(c);
  if (hex) return [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16) / 255);
  if (part) return part.slice(1).map((v) => v / 100);
  throw new Error(`A color is written as "#aabbcc" or "rgb(10% 20% 30%)", not "${c}"`);
};
const num = (v, or, lo, hi) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : or);
const three = (list, name) => { if (!Array.isArray(list) || !list.length || list.length > 3) throw new Error(`${name}: one to three colors`); return [0, 1, 2].flatMap((i) => css(list[Math.min(i, list.length - 1)])); };

/** Turns a recipe into the numbers the picture is drawn from. Throws with a plain sentence when the recipe is wrong. */
export function read(recipe) {
  if (!recipe || typeof recipe !== 'object' || !recipe.sky) throw new Error('A recipe needs a name, a sky and dots');
  const { sky, wash, dots, falls, bursts } = recipe;
  if (!Array.isArray(sky.colors) || sky.colors.length !== 4) throw new Error('sky.colors: four colors');
  if (!dots) throw new Error('dots.colors: one to three colors');
  if (wash && wash.colors?.length !== 2) throw new Error('wash.colors: two colors');
  const every = bursts?.every ?? [.7, 1.8];
  if (dots.shape !== undefined && !['round', 'braille', 'rings'].includes(dots.shape)) throw new Error('dots.shape: "round", "braille" or "rings"');
  return {
    mark: dots.shape === 'braille' ? [1, num(dots.rest, .42, 0, 1)] : [0, 0], // Braille marks move only while something happens
    rings: dots.shape === 'rings' ? 1 : 0, halo: num(dots.halo, .2, 0, .45), // the clean middle, as a share of the shorter side
    look: { // everything here fades from one recipe into the next
      uSky: sky.colors.flatMap(css), uVeil: [num(sky.veils?.[0], .7, 0, 1), num(sky.veils?.[1], .8, 0, 1)],
      uWash: (wash?.colors ?? [sky.colors[0], sky.colors[1]]).flatMap(css),
      uWashK: [num(wash?.slope, 1.05, -3, 3), num(wash?.drift, .8, 0, 3), wash?.cloud === 'second' ? 1 : 0, wash ? num(wash.amount, 1, 0, 1) : 0],
      uDot: three(dots.colors, 'dots.colors'), uDotK: [num(dots.strength, .72, 0, 1), num(dots.size, .78, .2, 1.2)],
      uRest: dots.asleep === undefined ? [0, 0, 0, 0] : [...css(dots.asleep), 1],
    },
    falls: falls && { colors: three(falls.colors, 'falls.colors'), none: 1 - num(falls.amount, .58, 0, 1), speed: num(falls.speed, 1, -4, 4), size: num(falls.size, 1, .4, 2) ** 2, sway: 16 * num(falls.sway, 1, 0, 4) },
    bursts: bursts && { colors: three(bursts.colors, 'bursts.colors'), spark: css(bursts.spark ?? '#fff5db'), size: num(bursts.size, 1, .3, 1.6), every: [num(every[0], .7, .3, 30), num(every[1], 1.8, .3, 60)] },
  };
}

/** The recipe whose dates hold this day, or undefined. Dates are "MM-DD" pairs; the shorter season wins (New Year's Eve inside snow). */
export function ofDay(recipes, day = new Date()) {
  const n = (s) => { const [m, d] = s.split('-').map(Number); return m * 31 + d; }, at = (day.getMonth() + 1) * 31 + day.getDate(), long = ([a, b]) => (n(b) - n(a) + 372) % 372;
  const hit = recipes.flatMap((r) => (r.dates ?? []).filter(([a, b]) => (n(a) <= n(b) ? at >= n(a) && at <= n(b) : at >= n(a) || at <= n(b))).map((d) => [long(d), r]));
  return hit.sort((a, b) => a[0] - b[0])[0]?.[1];
}

/** The same recipe after dark: its own `night` part, or a plain night wash. A recipe that is always night stays as it is. */
export const atNight = (recipe) => (recipe.words === 'light' ? recipe : { ...recipe, wash: { colors: ['#12103a', '#3b2160'], amount: 1 }, ...recipe.night, words: 'light' });

/** A recipe from a person's own three colors. Whether words on it must be light is worked out from them. */
export function ofColors({ sky, drift, dots }) {
  const lum = (c) => css(c).map((v) => (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)).reduce((n, v, i) => n + v * [.2126, .7152, .0722][i], 0), toward = (c, to, k) => `#${css(c).map((v) => Math.round((v + (to - v) * k) * 255).toString(16).padStart(2, '0')).join('')}`;
  const dark = (lum(sky) + lum(drift)) / 2 < .18;
  return { format: 1, id: 'own', name: 'Your Own Colors', words: dark ? 'light' : 'dark', sky: { colors: [toward(sky, dark ? 0 : 1, .35), sky, drift, toward(drift, dark ? 0 : 1, .25)], veils: [.7, .6] }, dots: { colors: [dots, toward(dots, 1, .15), toward(dots, 1, .3)], strength: .72, size: .78 }, ...(dark && { night: {} }) };
}

const NOTHING = { drop() {}, burst() {}, clear() {}, show() {}, stop() {}, drawn: false };
/**
 * Draws the backdrop into a canvas. `host` is the element whose pointer makes rings (the canvas's parent if left out).
 * `still` draws one quiet picture; a person who asked their computer for less motion always gets that.
 */
export function backdrop(canvas, recipe, { host = canvas.parentElement, still = false } = {}) {
  const less = matchMedia('(prefers-reduced-motion: reduce)');
  let made = read(recipe), calm = still || less.matches;
  const paper = (r) => { canvas.style.background = `linear-gradient(${(r.wash?.amount ?? (r.wash ? 1 : 0)) > .5 ? r.wash.colors.join(',') : [r.sky.colors[1], r.sky.colors[2]].join(',')})`; };
  paper(recipe); // what shows where there is no graphics chip
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'low-power' });
  if (!gl) return { ...NOTHING, show: (r) => { read(r); paper(r); } };
  const sky = program(gl, SKY), dots = program(gl, DOTS), draw = program(gl, DRAW); gl.bindVertexArray(gl.createVertexArray());
  const target = (filter) => { const t = gl.createTexture(), f = gl.createFramebuffer(); gl.bindTexture(gl.TEXTURE_2D, t); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return { t, f }; };
  const size = ({ t }, w, h) => { gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); };
  const toSky = target(gl.LINEAR), toDot = target(gl.NEAREST); size(toSky, 96, 96);
  let W = 0, H = 0, D = 1, cap = 2, C = 9, cols = 0, rows = 0, seen = false, last = 0, t = 9, slow = 0, frames = 0, half = false, asleep = true, over = false, next = .2;
  // What falls and what bursts fade out before the next kind fades in; the colors slide.
  let look = structuredClone(made.look), fall = made.falls, fallOn = 0, fire = made.bursts, fireOn = 0;
  const clears = new Float32Array(64); let cleared = 0;
  const rings = [], bursts = [], ptr = { x: 0, y: 0, on: 0, want: 0 }, ringData = new Float32Array(32), burstData = new Float32Array(20), white = new Array(9).fill(1);
  const settle = () => { look = structuredClone(made.look); fall = made.falls; fire = made.bursts; fallOn = fall ? 1 : 0; fireOn = fire ? 1 : 0; };
  const measure = () => { W = canvas.clientWidth; H = canvas.clientHeight; if (!W || !H) return; D = Math.min(cap, devicePixelRatio || 1); C = made.mark[0] ? Math.max(5, Math.min(7, W / 260)) : W < 700 ? 7 : Math.max(8, W / 150); canvas.width = Math.round(W * D); canvas.height = Math.round(H * D); cols = Math.ceil(W / C) + 1; rows = Math.ceil(H / C) + 1; size(toDot, cols, rows); if (calm) { settle(); frame(); } else wake(); };
  const drop = (x, y, w = 1) => { if (calm) return; rings.push({ x, y, t: 0, w }); if (rings.length > 8) rings.shift(); wake(); };
  const burst = (x, y) => { if (calm) return; bursts.push({ x, y, t: .01, c: Math.random() }); if (bursts.length > 5) bursts.shift(); drop(x, y, .4); };
  function frame() {
    if (over || !W) return;
    ringData.fill(0); rings.forEach((g, i) => ringData.set([g.x, g.y, g.t, g.w], i * 4)); burstData.fill(0); bursts.forEach((b, i) => burstData.set([b.x, b.y, b.t, b.c], i * 4));
    const pass = ({ p, at }, to, w, h) => { gl.useProgram(p); gl.bindFramebuffer(gl.FRAMEBUFFER, to); gl.viewport(0, 0, w, h); gl.uniform2f(at.uRes, W, H); gl.uniform1f(at.uCell, C); gl.uniform1f(at.uT, t); gl.uniform1f(at.uDpr, D); gl.uniform2fv(at.uMark, made.mark); gl.uniform2f(at.uHalo, made.halo * Math.min(W, H), made.rings); gl.uniform4fv(at.uClear, clears); gl.uniform1i(at.uClears, cleared); gl.uniform4fv(at.uRest, look.uRest); gl.uniform3f(at.uPtr, ptr.x, ptr.y, ptr.on * .8); gl.uniform4fv(at.uRing, ringData); gl.uniform4fv(at.uBurst, burstData);
      gl.uniform3fv(at.uSky, look.uSky); gl.uniform2fv(at.uVeil, look.uVeil); gl.uniform3fv(at.uWash, look.uWash); gl.uniform4fv(at.uWashK, look.uWashK); gl.uniform3fv(at.uDot, look.uDot); gl.uniform4f(at.uDotK, look.uDotK[0], look.uDotK[1], 0, fall?.sway ?? 16);
      gl.uniform3fv(at.uFall, fall?.colors ?? white); gl.uniform4f(at.uFallK, fallOn, fall?.none ?? 1, fall?.speed ?? 1, fall?.size ?? 1); gl.uniform3fv(at.uFire, fire?.colors ?? white); gl.uniform3fv(at.uSpark, fire?.spark ?? [1, 1, 1]); gl.uniform4f(at.uFireK, fireOn, fire?.size ?? 1, 0, 0);
      if (at.sSky) { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, toDot.t); gl.uniform1i(at.sDot, 1); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, toSky.t); gl.uniform1i(at.sSky, 0); } gl.drawArrays(gl.TRIANGLES, 0, 3); };
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, null); pass(sky, toSky.f, 96, 96); if (!made.rings) pass(dots, toDot.f, cols, rows); pass(draw, null, canvas.width, canvas.height);
  }
  function tick(at) {
    if (over || calm || !seen || document.hidden) { asleep = true; return; }
    const busy = rings.length || bursts.length || ptr.on > .02; if (!busy && last && at - last < 30) { half = true; requestAnimationFrame(tick); return; } // half the pictures do when only the sky drifts
    const d = Math.max(0, Math.min(.05, last ? (at - last) / 1000 : .016)), full = !half; half = false; if (last && full && frames++ > 20) { slow += ((at - last > 21 ? 1 : 0) - slow) * .03; if (slow > .6 && cap > 1) { cap -= .5; slow = 0; frames = 0; measure(); } }
    const near = 1 - Math.exp(-d * 2);
    last = at; t += d; for (const k in look) look[k].forEach((v, i) => { look[k][i] = v + (made.look[k][i] - v) * near; });
    if (fall !== made.falls && fallOn < .02) fall = made.falls; if (fire !== made.bursts && fireOn < .02) { fire = made.bursts; bursts.length = 0; }
    fallOn += ((fall && fall === made.falls ? 1 : 0) - fallOn) * near; fireOn += ((fire && fire === made.bursts ? 1 : 0) - fireOn) * near;
    ptr.on += (ptr.want - ptr.on) * (1 - Math.exp(-d * (ptr.want ? 14 : 3))); for (const g of rings) g.t += d; while (rings[0]?.t > 4) rings.shift(); for (const b of bursts) b.t += d; while (bursts[0]?.t > 3.4) bursts.shift();
    if (made.bursts && (next -= d) < 0) { const [a, b] = made.bursts.every; next = a + Math.random() * (b - a); burst(W * (.12 + .76 * Math.random()), H * (.12 + .36 * Math.random())); }
    frame();
    if (made.mark[0] && !busy && fallOn < .01 && fireOn < .01 && Object.keys(look).every((k) => look[k].every((v, i) => Math.abs(v - made.look[k][i]) < .003))) { asleep = true; return; } // nothing happens: it stands still and costs nothing
    requestAnimationFrame(tick);
  }
  const wake = () => { if (asleep && seen && !document.hidden && !calm && !over) { asleep = false; last = 0; requestAnimationFrame(tick); } }, spot = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  let from = null, rest = 0;
  const gone = new AbortController(), on = (el, name, f) => el.addEventListener(name, f, { passive: true, capture: true, signal: gone.signal });
  on(host, 'pointermove', (e) => { const [x, y] = spot(e), quiet = made.mark[0]; if (quiet && !e.buttons) { from = null; return; } ptr.x = x; ptr.y = y; ptr.want = quiet ? 0 : 1; clearTimeout(rest); rest = setTimeout(() => { ptr.want = 0; }, 260); if (!from || Math.hypot(x - from[0], y - from[1]) > (quiet ? 60 : 90)) { if (from) drop(x, y, quiet ? .8 : .42); from = [x, y]; } });
  on(host, 'pointerdown', (e) => { const [x, y] = spot(e); if (made.bursts && !e.target.closest('button,input,a')) burst(x, y); else drop(x, y, 1); });
  on(canvas, 'webglcontextlost', () => { over = true; canvas.style.visibility = 'hidden'; }); // never a black sheet: what lies behind shows, and the page may start again on a new canvas
  host.addEventListener('pointerleave', () => { ptr.want = 0; from = null; }, { signal: gone.signal }); on(document, 'visibilitychange', wake);
  on(less, 'change', () => { calm = still || less.matches; if (calm) { rings.length = bursts.length = 0; settle(); frame(); } else wake(); });
  const eye = new IntersectionObserver((es) => { seen = es.at(-1).isIntersecting; wake(); }), rule = new ResizeObserver(measure); eye.observe(canvas); rule.observe(canvas); measure();
  return {
    drop, burst, drawn: true,
    /** Where words lie: up to 16 boxes { x, y, width, height } in the canvas's own pixels. The dots of the rings grow small and fade round them. */
    clear(boxes) { cleared = Math.min(16, boxes.length); boxes.slice(0, 16).forEach((b, i) => clears.set([b.x, b.y, b.x + b.width, b.y + b.height], i * 4)); if (calm) frame(); else wake(); },
    /** Changes to another recipe: it slides over in about a second, or at once in a still picture. */
    show(r) { const was = made.mark[0]; made = read(r); paper(r); next = .2; if (was !== made.mark[0]) measure(); if (calm) { settle(); frame(); } else wake(); },
    stop() { over = true; gone.abort(); eye.disconnect(); rule.disconnect(); clearTimeout(rest); gl.getExtension('WEBGL_lose_context')?.loseContext(); },
  };
}
