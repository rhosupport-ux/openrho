// Our own colored ripple, the one of the home page (sunrise.js): the same sky, the same dots, the same crest and trough.
// Two cheap steps a picture: one value per dot, then round dots drawn from it. A season adds what falls or bursts on it.
const VERT = `#version 300 es
void main(){ gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0., 1.); }`;
const HEAD = `#version 300 es
precision highp float; precision highp int;
uniform vec2 uRes; uniform float uCell, uT, uDpr, uSnow, uFire; uniform vec3 uPtr, uGather; uniform vec4 uRing[8], uBurst[5];
float sat(float x){ return clamp(x, 0., 1.); }
float hash(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f);
  return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec3 p){ float a = .5, s = 0.; for (int i = 0; i < 4; i++){ s += a * noise(p); p = p * 2.03 + 7.1; a *= .5; } return s; }
vec3 warm(float k){ vec3 c = mix(vec3(.42,.20,.88), vec3(.93,.26,.48), smoothstep(.15,.6,k)); return mix(c, vec3(1.,.52,.22), smoothstep(.6,1.,k)); }
`;
const SKY = `out vec4 o; void main(){ vec2 uv = gl_FragCoord.xy / 96.; uv.y = 1. - uv.y;
  float a = fbm(vec3(uv * vec2(1.6,1.3) + vec2(uT*.02, -uT*.03), uT*.05)), b = fbm(vec3(uv.yx * 1.9 + a * 1.3, uT*.06 + 4.));
  vec3 k = mix(vec3(.985,.975,1.), vec3(.80,.86,1.), sat(1.2 - uv.y*1.5 + (a-.5)*1.2));
  k = mix(k, vec3(.83,.74,1.), smoothstep(.32,.72, b + uv.y*.25)*.7);
  k = mix(k, vec3(1.,.74,.76), smoothstep(.46,.82, a*.8 + uv.y*.4)*.8);
  vec3 cold = mix(vec3(.74,.83,.98), vec3(.90,.89,1.), sat(uv.y*1.1 + (b-.5)*.9)); k = mix(k, cold, uSnow*.8);
  vec3 night = mix(vec3(.07,.05,.20), vec3(.25,.11,.40), sat(uv.y*1.05 + (a-.5)*.8)); k = mix(k, night, uFire);
  o = vec4(k, 1.); }`;
const DOTS = `out vec4 o;
  float waves(vec2 c){ float up = 0.; for (int i = 0; i < 8; i++){ vec4 g = uRing[i]; if (g.w <= 0.) continue;
    float b = 430. * g.z - distance(c, g.xy); up += g.w * exp(-g.z * 1.15) * (1.3 * exp(-b*b/1100.) - .75 * exp(-(b-56.)*(b-56.)/1500.)); }
    vec2 q = c - uPtr.xy; vec2 g = c - uGather.xy; float gd = length(g); return up + uPtr.z * exp(-dot(q,q)/5200.) + uGather.z * (.95 * exp(-gd*gd/26000.) + .55 * exp(-gd/330.) * (.5 + .5*sin(gd*.045 + uT*7.))); }
  void main(){ vec2 c = (floor(gl_FragCoord.xy) + .5) * uCell; float w = waves(c), v = sat(w * .85), k = sat(.5 + .5*sin(c.x*.0042 + uT*.22) * cos(c.y*.005 - uT*.17) + w*.25);
    vec3 col = mix(vec3(1.), warm(k), .72); float a = v * .78;
    if (uSnow > .01) { for (int i = 0; i < 3; i++){ float f = float(i), S = 74. + 34.*f, fall = uT * (26. + 17.*f); vec2 p = c + vec2(sin(uT*.35 + c.y*.006 + f*2.)*16. + w*22., -fall); vec2 id = floor(p / S);
        float h = hash(vec3(id, f + 3.)), g = hash(vec3(id, f + 9.)); if (h < .42) continue; vec2 q = p - (id + .28 + .44*vec2(g, fract(h*7.3))) * S; float flake = exp(-dot(q,q) / (30. + 34.*f)) * (.55 + .2*f) * uSnow;
        col = mix(col, vec3(1.), sat(flake*2.)); a = max(a, flake * 1.25); } }
    if (uFire > .01) { for (int i = 0; i < 5; i++){ vec4 b = uBurst[i]; if (b.z <= 0.) continue; float age = b.z; vec2 q = c - b.xy - vec2(0., 34.*age*age); float d = length(q), ang = atan(q.y,q.x), R = 235. * (1. - exp(-age*2.1));
        float ray = pow(.5 + .5*cos(ang * 18. + b.w*9.), 1.8), ray2 = pow(.5 + .5*cos(ang * 11. + b.w*31.), 2.), R2 = R*.56, head = exp(-(d-R)*(d-R)/260.) + .8*ray2*exp(-(d-R2)*(d-R2)/220.)/max(ray,.25), tail = exp(-max(0., R-d)/95.) * step(d, R) * .85, fade = exp(-age*1.35) * uFire;
        float s = (ray * (head*1.5 + tail) + exp(-d*d/500.) * exp(-age*7.)*1.4) * fade; vec3 t = b.w < .34 ? vec3(1.,.55,.30) : b.w < .67 ? vec3(1.,.42,.66) : vec3(.62,.62,1.); t = mix(t, vec3(1.,.96,.86), head*ray*.45);
        col = mix(col, t, sat(s*2.4)); a = max(a, s * 1.35); } }
    o = vec4(col, clamp(a, 0., 1.04)); }`;
const DRAW = `uniform sampler2D sSky, sDot; out vec4 o;
  void main(){ vec2 c = vec2(gl_FragCoord.x, uRes.y * uDpr - gl_FragCoord.y) / uDpr, uv = c / uRes; ivec2 k = ivec2(c / uCell); vec2 q = c - (vec2(k) + .5) * uCell;
    vec3 col = texture(sSky, vec2(uv.x, 1. - uv.y)).rgb; vec4 f = texelFetch(sDot, k, 0); float px = .75 / uDpr, R = f.a * uCell * .56;
    col = mix(col, f.rgb, smoothstep(R + px, R - px, length(q)) * step(.02, f.a));
    o = vec4(col + (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715)))) - .5) / 160., 1.); }`;
function program(gl, frag) {
  const p = gl.createProgram();
  for (const [kind, text] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, HEAD + frag]]) { const s = gl.createShader(kind); gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(p, s); }
  gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) + [...gl.getAttachedShaders(p)].map((s) => gl.getShaderInfoLog(s)));
  const at = {}; for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const u = gl.getActiveUniform(p, i).name.replace('[0]', ''); at[u] = gl.getUniformLocation(p, u); }
  return { p, at };
}
/** The season of a day: snow from 1 December to 6 January, fireworks from 1 to 7 July and on New Year's Eve, else none. */
export const seasonOf = (d) => { const m = d.getMonth() + 1, n = d.getDate(); return (m === 7 && n <= 7) || (m === 12 && n === 31) ? 'fireworks' : m === 12 || (m === 1 && n <= 6) ? 'snow' : 'none'; };
export function pool(canvas, host = canvas.parentElement) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'low-power' });
  const none = { drop() {}, gather() {}, season() {} }; if (!gl) return none;
  const sky = program(gl, SKY), dots = program(gl, DOTS), draw = program(gl, DRAW); gl.bindVertexArray(gl.createVertexArray());
  const target = (filter) => { const t = gl.createTexture(), f = gl.createFramebuffer(); gl.bindTexture(gl.TEXTURE_2D, t); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return { t, f }; };
  const size = ({ t }, w, h) => { gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); };
  const toSky = target(gl.LINEAR), toDot = target(gl.NEAREST); size(toSky, 96, 96);
  let W = 0, H = 0, D = 1, cap = 2, C = 9, cols = 0, rows = 0, seen = false, last = 0, t = 9, slow = 0, frames = 0, asleep = true, still = false, now = 'none', snow = 0, fire = 0, next = .4;
  const rings = [], bursts = [], ptr = { x: 0, y: 0, on: 0, want: 0 }, hold = { x: 0, y: 0, on: 0, want: 0 }, ringData = new Float32Array(32), burstData = new Float32Array(20);
  const measure = () => { W = canvas.clientWidth; H = canvas.clientHeight; D = Math.min(cap, devicePixelRatio || 1); C = W < 700 ? 7 : Math.max(8, W / 150); canvas.width = Math.round(W * D); canvas.height = Math.round(H * D); cols = Math.ceil(W / C) + 1; rows = Math.ceil(H / C) + 1; size(toDot, cols, rows); if (calm || still) frame(); };
  const drop = (x, y, w = 1) => { rings.push({ x, y, t: 0, w }); if (rings.length > 8) rings.shift(); };
  const burst = (x, y) => { bursts.push({ x, y, t: .01, c: Math.random() }); if (bursts.length > 5) bursts.shift(); drop(x, y, .4); };
  function frame() {
    ringData.fill(0); rings.forEach((g, i) => ringData.set([g.x, g.y, g.t, g.w], i * 4)); burstData.fill(0); bursts.forEach((b, i) => burstData.set([b.x, b.y, b.t, b.c], i * 4));
    const pass = ({ p, at }, to, w, h) => { gl.useProgram(p); gl.bindFramebuffer(gl.FRAMEBUFFER, to); gl.viewport(0, 0, w, h); gl.uniform2f(at.uRes, W, H); gl.uniform1f(at.uCell, C); gl.uniform1f(at.uT, t); gl.uniform1f(at.uDpr, D); gl.uniform1f(at.uSnow, snow); gl.uniform1f(at.uFire, fire); gl.uniform3f(at.uPtr, ptr.x, ptr.y, ptr.on * .8); gl.uniform3f(at.uGather, hold.x, hold.y, hold.on); gl.uniform4fv(at.uRing, ringData); gl.uniform4fv(at.uBurst, burstData);
      if (at.sSky) { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, toDot.t); gl.uniform1i(at.sDot, 1); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, toSky.t); gl.uniform1i(at.sSky, 0); } gl.drawArrays(gl.TRIANGLES, 0, 3); };
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, null); pass(sky, toSky.f, 96, 96); pass(dots, toDot.f, cols, rows); pass(draw, null, canvas.width, canvas.height);
  }
  function tick(at) {
    if (!seen || document.hidden) { asleep = true; return; }
    const d = Math.max(0, Math.min(.05, last ? (at - last) / 1000 : .016)); if (last && frames++ > 20) { slow += ((at - last > 21 ? 1 : 0) - slow) * .03; if (slow > .6 && cap === 1 && at - last > 70) return hush(); if (slow > .6 && cap > 1) { cap -= .5; slow = 0; frames = 0; measure(); } }
    last = at; t += d; snow += ((now === 'snow' ? 1 : 0) - snow) * (1 - Math.exp(-d * 2)); fire += ((now === 'fireworks' ? 1 : 0) - fire) * (1 - Math.exp(-d * 2));
    hold.on += (hold.want - hold.on) * (1 - Math.exp(-d * (hold.want ? 9 : 4))); ptr.on += (ptr.want - ptr.on) * (1 - Math.exp(-d * (ptr.want ? 14 : 3))); for (const g of rings) g.t += d; while (rings[0]?.t > 4) rings.shift(); for (const b of bursts) b.t += d; while (bursts[0]?.t > 3.4) bursts.shift();
    if (now === 'fireworks' && (next -= d) < 0) { next = .7 + Math.random() * 1.1; burst(W * (.12 + .76 * Math.random()), H * (.12 + .36 * Math.random())); }
    frame(); requestAnimationFrame(tick);
  }
  /** Too slow for a moving background: one picture of it, and nothing more to draw. */
  function hush() { still = true; asleep = true; cap = .5; rings.length = bursts.length = 0; snow = now === 'snow' ? 1 : 0; fire = 0; ptr.on = hold.on = 0; measure(); frame(); }
  const wake = () => { if (still) return; if (asleep && seen && !document.hidden && !calm) { asleep = false; last = 0; requestAnimationFrame(tick); } }, spot = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  let from = null, rest = 0;
  host.addEventListener('pointermove', (e) => { const [x, y] = spot(e); ptr.x = x; ptr.y = y; ptr.want = 1; clearTimeout(rest); rest = setTimeout(() => { ptr.want = 0; }, 260); if (!from || Math.hypot(x - from[0], y - from[1]) > 90) { if (from) drop(x, y, .42); from = [x, y]; } }, { passive: true });
  host.addEventListener('pointerdown', (e) => { const [x, y] = spot(e); if (now === 'fireworks' && !e.target.closest('button,input,a')) burst(x, y); else drop(x, y, 1); }, { passive: true });
  host.addEventListener('pointerleave', () => { ptr.want = 0; from = null; }); document.addEventListener('visibilitychange', wake);
  new IntersectionObserver((es) => { seen = es.at(-1).isIntersecting; wake(); }).observe(canvas); new ResizeObserver(measure).observe(canvas); measure();
  return { drop, burst, still: hush, gather(x, y, on) { if (on) { hold.x = x; hold.y = y; } hold.want = on; wake(); }, get W() { return W; }, get H() { return H; }, season(s) { now = s; next = .2; host.dataset.season = s; if (still) return hush(); if (calm) { snow = s === 'snow' ? 1 : 0; fire = s === 'fireworks' ? 1 : 0; frame(); } } };
}
