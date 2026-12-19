---
name: background-water-ripples
description: >-
  Apply water ripples to a website background when asked for water ripples, pool caustics, refracted water, sunlight in a pool.
license: MIT
---

# Water ripples

Use this for water ripples, pool caustics, refracted water, sunlight in a pool. The background is alive by default: it moves on its own, answers a finger on a phone, and rests when nobody can see it.

- **What moves:** Sunlit pool caustics: a bright net of light lines that keeps reforming over turquoise water.
- **On a phone:** Every tap drops a ring of ripples that bends the caustics as it spreads. A dragged finger leaves a wake. Tilt shifts the depth. Hover is only the desktop extra.
- **Where it sits:** Fill the hero. The calm lower-left area takes the copy, over a soft scrim.
- **Look for:** The net reforms continuously, and a tap sends a visible ring outward.

Paste the block as the first child of the hero. Give the hero `position:relative; isolation:isolate; overflow:hidden; min-height:100svh` (or at least 80svh). Keep headings and controls as HTML above it. Change the colours in the block to the brief's palette; keep the `bgLife(...)` loop, it pauses off-screen, holds one still frame for reduced motion, follows touch, drag, scroll and tilt, and lowers its own resolution if a phone struggles. Do not add a pause button. Do not replace the canvas with a static image.

Then run the design QA from the `background-design` skill and fix every FAIL. Finish only when you would put the hero on a showcase page.

```html
<div class="bg-art" id="bg-water-ripples" aria-hidden="true"><canvas></canvas></div>
<style>
.bg-art{position:absolute;inset:0;z-index:-1;overflow:hidden;pointer-events:none}
.bg-art canvas{display:block;width:100%;height:100%}
#bg-water-ripples{background:radial-gradient(at 70% 10%,#7fd9cd,#16707f 60%,#0c4658)}
</style>
<script>
/* bg-life 1: one loop for a living background (OpenRho background skills, MIT).
   Pauses off-screen and in hidden tabs, holds one still frame for prefers-reduced-motion, follows a finger, a
   mouse, scroll and device tilt (asks iOS once, on the first tap), and lowers its own resolution if frames run slow. */
function bgLife(layer, scene) {
  var canvas = layer.querySelector("canvas"), host = layer.parentElement || document.body;
  var rm = matchMedia("(prefers-reduced-motion: reduce)");
  var mode = scene.frag ? "gl" : "2d", ctx = null, gl = null, prog = null, loc = {};
  var input = { x: .5, y: .5, sx: .5, sy: .5, vx: 0, vy: 0, down: false, active: 0, touch: false,
    tiltX: 0, tiltY: 0, px: 0, py: 0, scroll: 0, taps: [], hasTilt: false };
  var s = { canvas: canvas, layer: layer, input: input, t: 0, dt: 0, w: 1, h: 1, dpr: 1, still: rm.matches };
  var raf = 0, last = 0, onScreen = true, base = 1, quality = 1, slow = 0, lastInput = -9, beta0 = null, asked = false;
  window.bgLifeStats = window.bgLifeStats || [];
  var stats = { name: scene.name || "scene", frames: 0, quality: 1, state: "" }; window.bgLifeStats.push(stats);

  function setState(v) { layer.dataset.life = stats.state = v; }
  function size(again) {
    var r = layer.getBoundingClientRect(); if (!r.width || !r.height) return;
    if (!again && r.width === s.w && r.height === s.h && canvas.width > 1) return;
    base = Math.min(window.devicePixelRatio || 1, scene.maxDpr || 1.5) * (scene.res || 1);
    var px = r.width * r.height * base * base, cap = scene.maxPixels || 1.1e6;
    if (px > cap) base *= Math.sqrt(cap / px);
    s.dpr = base * quality; s.w = r.width; s.h = r.height;
    canvas.width = Math.max(1, Math.round(r.width * s.dpr)); canvas.height = Math.max(1, Math.round(r.height * s.dpr));
    if (ctx) ctx.setTransform(s.dpr, 0, 0, s.dpr, 0, 0);
    if (gl) gl.viewport(0, 0, canvas.width, canvas.height);
    if (scene.resize) scene.resize(s);
    draw();
  }
  function local(cx, cy) { var r = layer.getBoundingClientRect(); return [(cx - r.left) / r.width, (cy - r.top) / r.height]; }
  function point(cx, cy, isTouch) {
    var p = local(cx, cy); input.vx = p[0] - input.x; input.vy = p[1] - input.y; input.x = p[0]; input.y = p[1];
    input.touch = isTouch; lastInput = s.t; poke();
  }
  function tap(cx, cy) {
    var p = local(cx, cy); if (p[0] < 0 || p[0] > 1 || p[1] < 0 || p[1] > 1) return;
    input.taps.push({ x: p[0], y: p[1], t: s.t }); if (input.taps.length > 8) input.taps.shift();
    if (scene.tap) scene.tap(s, p[0], p[1]);
    if (!asked && window.DeviceOrientationEvent && DeviceOrientationEvent.requestPermission) {
      asked = true; DeviceOrientationEvent.requestPermission().catch(function () {});
    }
  }
  addEventListener("pointermove", function (e) { point(e.clientX, e.clientY, e.pointerType !== "mouse"); }, { passive: true });
  addEventListener("pointerdown", function (e) { input.down = true; point(e.clientX, e.clientY, e.pointerType !== "mouse"); tap(e.clientX, e.clientY); }, { passive: true });
  addEventListener("pointerup", function () { input.down = false; }, { passive: true });
  addEventListener("touchmove", function (e) { var t = e.touches[0]; if (t) point(t.clientX, t.clientY, true); }, { passive: true });
  addEventListener("deviceorientation", function (e) {
    if (e.gamma == null) return; if (beta0 == null) beta0 = e.beta;
    input.hasTilt = true; input.tiltX = Math.max(-1, Math.min(1, e.gamma / 30));
    input.tiltY = Math.max(-1, Math.min(1, (e.beta - beta0) / 30)); lastInput = s.t; poke();
  }, { passive: true });

  function poke() {
    if (!s.still) return;
    input.sx = input.x; input.sy = input.y; input.active = 1;
    input.px = input.hasTilt ? input.tiltX : (input.x - .5) * 2; input.py = input.hasTilt ? input.tiltY : (input.y - .5) * 2; draw();
  }
  function step(dt) {
    var r = layer.getBoundingClientRect();
    input.scroll = Math.max(0, Math.min(1, -r.top / Math.max(1, r.height)));
    var k = 1 - Math.exp(-dt * 6);
    input.sx += (input.x - input.sx) * k; input.sy += (input.y - input.sy) * k;
    input.active = Math.max(0, Math.min(1, 1.4 - (s.t - lastInput) / 1.5));
    // Tilt leads when the phone has it; otherwise a finger or the cursor pulls the parallax while it is active.
    var tx = input.hasTilt ? input.tiltX : (input.x - .5) * 2 * input.active;
    var ty = input.hasTilt ? input.tiltY : (input.y - .5) * 2 * input.active;
    input.px += (tx - input.px) * k; input.py += (ty - input.py) * k;
    input.vx *= .9; input.vy *= .9;
    while (input.taps.length && s.t - input.taps[0].t > 6) input.taps.shift();
  }
  function draw() {
    if (gl) {
      gl.useProgram(prog);
      gl.uniform2f(loc.res, canvas.width, canvas.height); gl.uniform1f(loc.time, s.t);
      gl.uniform3f(loc.pointer, input.sx, 1 - input.sy, input.active);
      gl.uniform3f(loc.tilt, input.px, -input.py, input.scroll);
      var taps = new Float32Array(24);
      input.taps.forEach(function (p, i) { taps[i * 3] = p.x; taps[i * 3 + 1] = 1 - p.y; taps[i * 3 + 2] = s.t - p.t; });
      for (var i = input.taps.length; i < 8; i++) taps[i * 3 + 2] = 99;
      gl.uniform3fv(loc.taps, taps);
      if (scene.uniforms) scene.uniforms(s, gl, prog);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    } else if (ctx) scene.draw(s);
    stats.frames++;
  }
  function frame(now) {
    raf = 0; var dt = Math.min(.05, last ? (now - last) / 1000 : 1 / 60); last = now;
    if (scene.fps && dt < 1 / scene.fps - .004) { raf = requestAnimationFrame(frame); last = now - dt * 1000; return; }
    s.dt = dt; s.t += dt; step(dt);
    if (scene.update) scene.update(s);
    draw();
    slow = dt > .024 ? slow + 1 : Math.max(0, slow - 1);
    if (slow > 30 && quality > .45) { quality *= .8; stats.quality = quality; slow = 0; size(true); }
    run();
  }
  function run() {
    var go = !s.still && onScreen && !document.hidden;
    setState(s.still ? "still" : go ? "running" : "paused");
    if (go && !raf) { last = 0; raf = requestAnimationFrame(frame); }
  }
  if (mode === "gl") {
    gl = canvas.getContext("webgl", { antialias: false, alpha: true, premultipliedAlpha: false, powerPreference: "low-power" });
    if (gl) {
      var sh = function (type, src) { var o = gl.createShader(type); gl.shaderSource(o, src); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
      prog = gl.createProgram();
      gl.attachShader(prog, sh(gl.VERTEX_SHADER, "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}"));
      gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, "precision highp float;uniform vec2 u_res;uniform float u_time;uniform vec3 u_pointer,u_tilt;uniform vec3 u_taps[8];\n" +
        "float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}\n" +
        "float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}\n" +
        "float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<5;i++){v+=a*noise(p);p=p*2.03+17.1;a*=.5;}return v;}\n" + scene.frag));
      gl.linkProgram(prog); gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      var a = gl.getAttribLocation(prog, "p"); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
      ["res", "time", "pointer", "tilt", "taps"].forEach(function (n) { loc[n] = gl.getUniformLocation(prog, "u_" + n); });
    } else layer.classList.add("no-gl");
  } else ctx = canvas.getContext("2d");
  s.ctx = ctx; s.gl = gl;
  if (scene.init) scene.init(s);
  s.t = scene.still || 4;
  new ResizeObserver(function () { size(); }).observe(layer);
  new IntersectionObserver(function (e) { onScreen = e[0].isIntersecting; run(); }).observe(host);
  document.addEventListener("visibilitychange", run);
  rm.addEventListener("change", function () { s.still = rm.matches; run(); draw(); });
  size(); run();
  return s;
}
bgLife(document.getElementById("bg-water-ripples"), {
  name: "water-ripples", res: .8,
  frag: [
    "float caustic(vec2 p,float t){vec2 g=floor(p),f=fract(p);float f1=8.,f2=8.;",
    " for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){vec2 o=vec2(i,j),h=vec2(hash(g+o),hash(g+o+19.));",
    "  vec2 c=o+.5+.42*sin(t+6.2831*h)-f;float d=dot(c,c);if(d<f1){f2=f1;f1=d;}else if(d<f2)f2=d;}",
    " return sqrt(f2)-sqrt(f1);}",
    "void main(){",
    " float A=u_res.x/u_res.y; vec2 uv=gl_FragCoord.xy/u_res.y; float t=u_time*.55; vec2 off=vec2(0.);",
    " for(int i=0;i<8;i++){vec3 k=u_taps[i]; vec2 d=uv-vec2(k.x*A,k.y); float r=length(d), a=k.z;",
    "  off+=d/(r+1e-3)*sin(r*60.-a*8.)*exp(-a*.9-r*2.5)*smoothstep(a*.16+.04,a*.16-.04,r)*.05;}",
    " vec2 pp=vec2(u_pointer.x*A,u_pointer.y); float pr=length(uv-pp); off+=(uv-pp)/(pr+1e-3)*sin(pr*55.-u_time*6.)*exp(-pr*10.)*.03*u_pointer.z;",
    " vec2 q=(uv+off+u_tilt.xy*.03)*5.5; q+=vec2(fbm(q*.25+t*.15),fbm(q*.25-t*.12+7.))*1.6;",
    " float e1=caustic(q,t), e2=caustic(q*1.07+.37,t*1.1+1.7);",
    " float c=pow(1.-smoothstep(0.,.22,e1),4.)*.75+pow(1.-smoothstep(0.,.2,e2),4.)*.5;",
    " float sh=fbm(uv*2.+t*.1);",
    " vec3 deep=vec3(.02,.27,.35), shal=vec3(.12,.58,.6);",
    " vec3 col=mix(deep,shal,clamp(uv.y*.7+sh*.5-.1,0.,1.));",
    " col+=vec3(.75,1.,.93)*c*(.45+.4*uv.y);",
    " col*=1.-.25*smoothstep(.5,1.2,length(off)*30.)*0.;",
    " col+=vec3(1.,.96,.85)*.12*smoothstep(1.,0.,length(uv-vec2(A*.8,1.)));",
    " gl_FragColor=vec4(col,1.);}"].join("\n")
});
</script>
```
