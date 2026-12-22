---
name: background-blueprint-grid
description: >-
  Apply blueprint grid to a website background when asked for blueprint, drafting grid, CAD lines, graph paper engineering.
license: MIT
---

# Blueprint grid

Use this for blueprint, drafting grid, CAD lines, graph paper engineering. The background is alive by default: it moves on its own, answers a finger on a phone, and rests when nobody can see it.

- **What moves:** On a drafting-blue grid, a pen draws an object part by part with dimension lines, then fades and draws the next. The grid drifts slowly.
- **On a phone:** A finger or cursor shows a crosshair with live coordinates. Tilt shifts the drawing against the grid. Hover is only the desktop extra.
- **Where it sits:** Drawing on the right on desktop, upper half on a phone; copy in the clear area.
- **Look for:** You can watch the pen dot travel, and the crosshair follows the finger.

Paste the block as the first child of the hero. Give the hero `position:relative; isolation:isolate; overflow:hidden; min-height:100svh` (or at least 80svh). Keep headings and controls as HTML above it. Change the colours in the block to the brief's palette; keep the `bgLife(...)` loop, it pauses off-screen, holds one still frame for reduced motion, follows touch, drag, scroll and tilt, and lowers its own resolution if a phone struggles. Do not add a pause button. Do not replace the canvas with a static image.

Then run the design QA from the `background-design` skill and fix every FAIL. Finish only when you would put the hero on a showcase page.

```html
<div class="bg-art" id="bg-blueprint-grid" aria-hidden="true"><canvas></canvas></div>
<style>
.bg-art{position:absolute;inset:0;z-index:-1;overflow:hidden;pointer-events:none}
.bg-art canvas{display:block;width:100%;height:100%}
#bg-blueprint-grid{background:#123d73}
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
bgLife(document.getElementById("bg-blueprint-grid"), {
  name: "blueprint-grid", maxDpr: 2,
  init: function () { this.seed = 3; this.job = null; },
  rnd: function () { this.seed = (this.seed * 16807) % 2147483647; return (this.seed - 1) / 2147483646; },
  plan: function (s) {
    var R = this.rnd.bind(this), w = s.w, h = s.h, cx = w * (w > h ? .7 : .55), cy = h * (w > h ? .5 : .3), u = Math.min(w, h) * (w > h ? .18 : .25), P = [];
    var bw = u * (1.6 + R()), bh = u * (.8 + R() * .6);
    P.push(["rect", cx - bw / 2, cy - bh / 2, bw, bh]);
    P.push(["circle", cx - bw * .25, cy + bh * .5 + u * .35, u * (.25 + R() * .15)]);
    P.push(["circle", cx + bw * .25, cy + bh * .5 + u * .35, u * (.25 + R() * .15)]);
    P.push(["line", cx - bw / 2, cy - bh / 2 - u * .45, cx + bw / 2, cy - bh / 2 - u * .45, "dim"]);
    P.push(["line", cx + bw / 2 + u * .45, cy - bh / 2, cx + bw / 2 + u * .45, cy + bh / 2, "dim"]);
    P.push(["arc", cx, cy - bh / 2, bw * .38, Math.PI, Math.PI * 2]);
    P.push(["line", cx - bw * .7, cy, cx + bw * .7, cy, "center"]);
    this.job = { parts: P, t: 0, label: "DWG " + (100 + Math.floor(R() * 800)) + "  ·  " + Math.round(bw / u * 120) + " × " + Math.round(bh / u * 120) };
  },
  draw: function (s) {
    var c = s.ctx, w = s.w, h = s.h, I = s.input, ox = I.px * 6 + s.t * 3, oy = -I.py * 6 + s.t * 1.5;
    c.fillStyle = "#123d73"; c.fillRect(0, 0, w, h);
    var vg = c.createRadialGradient(w * .6, h * .4, 0, w * .5, h * .5, Math.max(w, h) * .8); vg.addColorStop(0, "rgba(60,120,190,.35)"); vg.addColorStop(1, "rgba(0,0,0,.25)");
    c.fillStyle = vg; c.fillRect(0, 0, w, h);
    var step = 16, x, y;
    c.lineWidth = 1;
    for (x = (ox % step) - step; x < w; x += step) { c.strokeStyle = Math.round((x - ox) / step) % 5 ? "rgba(170,205,255,.10)" : "rgba(170,205,255,.24)"; c.beginPath(); c.moveTo(x + .5, 0); c.lineTo(x + .5, h); c.stroke(); }
    for (y = (oy % step) - step; y < h; y += step) { c.strokeStyle = Math.round((y - oy) / step) % 5 ? "rgba(170,205,255,.10)" : "rgba(170,205,255,.24)"; c.beginPath(); c.moveTo(0, y + .5); c.lineTo(w, y + .5); c.stroke(); }
    if (!this.job) this.plan(s);
    var J = this.job; J.t += s.dt || 0; var per = 1.1, total = J.parts.length * per, fade = J.t > total + 3 ? Math.max(0, 1 - (J.t - total - 3)) : 1;
    if (J.t > total + 4.2) this.plan(s);
    c.save(); c.translate(I.px * 3, -I.py * 3); c.globalAlpha = fade; c.strokeStyle = "#e4efff"; c.lineWidth = 2; var pen = null;
    J.parts.forEach(function (p, i) {
      var k = Math.max(0, Math.min(1, (J.t - i * per) / per)); if (!k) return; c.setLineDash(p[5] === "center" ? [10, 4, 2, 4] : []);
      c.beginPath();
      if (p[0] === "rect") { var L = 2 * (p[3] + p[4]), d = L * k, pts = [[p[1], p[2]], [p[1] + p[3], p[2]], [p[1] + p[3], p[2] + p[4]], [p[1], p[2] + p[4]], [p[1], p[2]]], acc = 0;
        c.moveTo(p[1], p[2]); for (var j = 1; j < 5; j++) { var a = pts[j - 1], b = pts[j], seg = Math.hypot(b[0] - a[0], b[1] - a[1]); if (acc + seg >= d) { var f = (d - acc) / seg; pen = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; c.lineTo(pen[0], pen[1]); break; } c.lineTo(b[0], b[1]); acc += seg; } }
      else if (p[0] === "circle") { c.arc(p[1], p[2], p[3], -Math.PI / 2, -Math.PI / 2 + k * Math.PI * 2); pen = [p[1] + Math.cos(-Math.PI / 2 + k * 6.283) * p[3], p[2] + Math.sin(-Math.PI / 2 + k * 6.283) * p[3]]; }
      else if (p[0] === "arc") { c.arc(p[1], p[2], p[3], p[4], p[4] + (p[5] - p[4]) * k); }
      else { pen = [p[1] + (p[3] - p[1]) * k, p[2] + (p[4] - p[2]) * k]; c.moveTo(p[1], p[2]); c.lineTo(pen[0], pen[1]);
        if (p[5] === "dim" && k === 1) { c.moveTo(p[1], p[2] - 4); c.lineTo(p[1], p[2] + 4); c.moveTo(p[3], p[4] - 4); c.lineTo(p[3], p[4] + 4); } }
      c.stroke(); if (k < 1) pen = pen; else if (i < J.parts.length - 1 && J.t < (i + 1) * per) pen = null;
    });
    c.setLineDash([]);
    if (pen && J.t < total) { c.fillStyle = "#fff"; c.beginPath(); c.arc(pen[0], pen[1], 2.5, 0, 7); c.fill(); }
    c.font = "11px ui-monospace,Menlo,monospace"; c.fillStyle = "rgba(219,233,255,.7)"; c.fillText(J.label, w * (w > h ? .55 : .2), h * (w > h ? .78 : .5));
    c.restore(); c.globalAlpha = 1;
    var ink = this.ink || (this.ink = []), now = s.t;
    if ((I.touch || I.down) && I.active >= 1) { var q = ink[ink.length - 1], nx = I.x * w, ny = I.y * h; if (!q || Math.hypot(q.x - nx, q.y - ny) > 2) ink.push({ x: nx, y: ny, t: now }); }
    while (ink.length && (now - ink[0].t > 8 || ink.length > 400)) ink.shift();
    c.lineWidth = 1.6; c.lineCap = "round";
    for (var i = 1; i < ink.length; i++) {
      var a = ink[i - 1], b = ink[i]; if (b.t - a.t > .25) continue;
      c.strokeStyle = "rgba(255,255,255," + (.85 * Math.max(0, 1 - (now - b.t) / 8)).toFixed(3) + ")";
      c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
    }
    if (I.active > .05) {
      var px = I.sx * w, py = I.sy * h; c.globalAlpha = I.active; c.strokeStyle = "rgba(255,255,255,.55)"; c.lineWidth = 1;
      c.beginPath(); c.moveTo(px, 0); c.lineTo(px, h); c.moveTo(0, py); c.lineTo(w, py); c.stroke();
      c.fillStyle = "rgba(255,255,255,.85)"; c.fillText("x " + (px / 4).toFixed(1) + "  y " + (py / 4).toFixed(1), px + 8, py - 8); c.globalAlpha = 1;
    }
  }
});
</script>
```
