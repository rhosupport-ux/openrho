---
name: background-grass-texture
description: >-
  Apply grass texture to a website background when asked for grass, blades, turf, lawn, meadow texture.
license: MIT
---

# Grass texture

Use this for grass, blades, turf, lawn, meadow texture. The background is alive by default: it moves on its own, answers a finger on a phone, and rests when nobody can see it.

- **What moves:** A meadow of blades sways in gusts that travel across the field, with seed fluff drifting on the wind.
- **On a phone:** A finger or cursor lifts the blades near it against the wind, and the wind pushes them back. Tilt changes the wind. Hover is only the desktop extra.
- **Where it sits:** Grass fills the lower two thirds, sky above. Copy in the sky on a phone.
- **Look for:** Gusts visibly roll across the field, and blades spring back after the finger passes.

Paste the block as the first child of the hero. Give the hero `position:relative; isolation:isolate; overflow:hidden; min-height:100svh` (or at least 80svh). Keep headings and controls as HTML above it. Change the colours in the block to the brief's palette; keep the `bgLife(...)` loop, it pauses off-screen, holds one still frame for reduced motion, follows touch, drag, scroll and tilt, and lowers its own resolution if a phone struggles. Do not add a pause button. Do not replace the canvas with a static image.

Then run the design QA from the `background-design` skill and fix every FAIL. Finish only when you would put the hero on a showcase page.

```html
<div class="bg-art" id="bg-grass-texture" aria-hidden="true"><canvas></canvas></div>
<style>
.bg-art{position:absolute;inset:0;z-index:-1;overflow:hidden;pointer-events:none}
.bg-art canvas{display:block;width:100%;height:100%}
#bg-grass-texture{background:linear-gradient(#c9d8a6,#7fa05a 35%,#2f5530 60%,#102716)}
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
bgLife(document.getElementById("bg-grass-texture"), {
  name: "grass-texture", maxDpr: 2, maxPixels: 7e5,
  resize: function (s) {
    var seed = 11, R = function () { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    var n = Math.min(1200, Math.round(s.w * s.h / 280)), B = [], i;
    for (i = 0; i < n; i++) {
      var y = s.h * (.32 + .68 * Math.pow(R(), .7)), depth = (y - s.h * .32) / (s.h * .68);
      B.push({ x: R() * (s.w + 40) - 20, y: y + 6, h: (s.h * .16 + R() * s.h * .2) * (.45 + depth * .75), w: 1.2 + R() * 2.4 * (.5 + depth),
        lean: (R() - .5) * .35, k: 1.5 + R() * 2, a: 0, v: 0, d: depth, tip: R() < .08, band: Math.min(7, Math.floor(depth * 8)) * 2 + (R() < .5 ? 0 : 1) });
    }
    B.sort(function (a, b) { return a.band - b.band || a.y - b.y; }); this.B = B;
    this.colors = []; for (i = 0; i < 16; i++) { var d = (i >> 1) / 7; this.colors.push("hsl(" + (i & 1 ? 112 : 92) + "," + (i & 1 ? 42 : 50) + "%," + (13 + d * 26) + "%)"); }
    var sky = this.sky = document.createElement("canvas"); sky.width = Math.ceil(s.w / 2); sky.height = Math.ceil(s.h / 2); var k = sky.getContext("2d");
    var g = k.createLinearGradient(0, 0, 0, sky.height); g.addColorStop(0, "#c9d8a6"); g.addColorStop(.35, "#7fa05a"); g.addColorStop(.6, "#2f5530"); g.addColorStop(1, "#102716");
    k.fillStyle = g; k.fillRect(0, 0, sky.width, sky.height);
    var sun = k.createRadialGradient(sky.width * .78, sky.height * .12, 0, sky.width * .78, sky.height * .12, Math.max(sky.width, sky.height) * .6);
    sun.addColorStop(0, "rgba(255,246,205,.7)"); sun.addColorStop(1, "rgba(255,246,205,0)"); k.fillStyle = sun; k.fillRect(0, 0, sky.width, sky.height);
    this.fluff = []; for (i = 0; i < 18; i++) this.fluff.push({ x: R() * s.w, y: R() * s.h * .7, r: 1 + R() * 1.8, p: R() * 6 });
  },
  update: function (s) {
    var t = s.t, w = s.w, I = s.input, px = I.x * w, py = I.y * s.h, wind = .28 + I.px * .25;
    this.B.forEach(function (b) {
      var gust = Math.max(0, Math.sin(b.x * .006 - t * 1.1) * Math.sin(b.x * .0023 - t * .37 + 1)) * .55;
      var target = b.lean + wind * (.6 + .4 * Math.sin(t * 1.7 + b.x * .05)) * .5 + gust;
      var dx = b.x - px, dy = (b.y - b.h * .6) - py, d = Math.hypot(dx, dy * .7);
      if (I.active > 0 && d < 140) target -= (1 - d / 140) * (1 - d / 140) * (dx < 0 ? -1 : 1) * 1.1 * I.active * (dx < 0 ? .5 : 1) + (1 - d / 140) * .45 * I.active;
      b.v += (target - b.a) * b.k * 9 * s.dt; b.v *= Math.pow(.06, s.dt); b.a += b.v * s.dt * 6;
    });
    this.fluff.forEach(function (f) { f.x += (18 + wind * 40) * s.dt; f.y += Math.sin(t + f.p) * 6 * s.dt; if (f.x > w + 10) { f.x = -10; } });
  },
  draw: function (s) {
    var c = s.ctx, w = s.w, h = s.h, ox = s.input.px * 10, oy = -s.input.py * 6;
    c.drawImage(this.sky, ox * .6 - 8, -4, w + 16, h + 8);
    var band = -1, colors = this.colors, tips = [];
    this.B.forEach(function (b) {
      if (b.band !== band) { if (band >= 0) c.fill(); band = b.band; c.fillStyle = colors[band]; c.beginPath(); }
      var a = b.a, bx = b.x + ox * b.d, by = b.y + oy * b.d, tx = bx + Math.sin(a) * b.h, ty = by - Math.cos(a) * b.h;
      var mx = bx + Math.sin(a * .45) * b.h * .55, my = by - Math.cos(a * .45) * b.h * .55;
      c.moveTo(bx - b.w, by); c.quadraticCurveTo(mx - b.w * .5, my, tx, ty); c.quadraticCurveTo(mx + b.w * .5, my, bx + b.w, by);
      if (b.tip) tips.push(tx, ty, a);
    });
    c.fill(); c.fillStyle = "rgba(226,206,140,.85)"; c.beginPath();
    for (var i = 0; i < tips.length; i += 3) { c.moveTo(tips[i] + 1.6, tips[i + 1]); c.ellipse(tips[i], tips[i + 1], 1.6, 4, tips[i + 2], 0, 7); }
    c.fill();
    c.fillStyle = "rgba(255,250,230,.75)";
    this.fluff.forEach(function (f) { c.beginPath(); c.arc(f.x + ox, f.y, f.r, 0, 7); c.fill(); });
  }
});
</script>
```
