---
name: background-ascii-pixels
description: >-
  Apply ascii and pixels to a website background when asked for ASCII art, text mode, terminal pixels, character mosaic.
license: MIT
---

# ASCII and pixels

Use this for ASCII art, text mode, terminal pixels, character mosaic. The background is alive by default: it moves on its own, answers a finger on a phone, and rests when nobody can see it.

- **What moves:** A text-mode skyline with windows that flicker on and off, under falling streams of glyphs.
- **On a phone:** A finger or cursor is a flashlight: glyphs near it brighten. Hover is only the desktop extra.
- **Where it sits:** Skyline along the bottom; copy in the dark sky above.
- **Look for:** Windows change and glyphs fall at an even, calm pace.

Paste the block as the first child of the hero. Give the hero `position:relative; isolation:isolate; overflow:hidden; min-height:100svh` (or at least 80svh). Keep headings and controls as HTML above it. Change the colours in the block to the brief's palette; keep the `bgLife(...)` loop, it pauses off-screen, holds one still frame for reduced motion, follows touch, drag, scroll and tilt, and lowers its own resolution if a phone struggles. Do not add a pause button. Do not replace the canvas with a static image.

Then run the design QA from the `background-design` skill and fix every FAIL. Finish only when you would put the hero on a showcase page.

```html
<div class="bg-art" id="bg-ascii-pixels" aria-hidden="true"><canvas></canvas></div>
<style>
.bg-art{position:absolute;inset:0;z-index:-1;overflow:hidden;pointer-events:none}
.bg-art canvas{display:block;width:100%;height:100%}
#bg-ascii-pixels{background:#0b1022}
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
bgLife(document.getElementById("bg-ascii-pixels"), {
  name: "ascii-pixels", maxDpr: 2, fps: 30,
  resize: function (s) {
    var seed = 9, R = function () { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    this.cw = s.w > 700 ? 10 : 8; this.ch = this.cw * 1.6; this.cols = Math.ceil(s.w / this.cw); this.rows = Math.ceil(s.h / this.ch);
    this.sky = []; var x = 0; this.tops = [];
    while (x < this.cols) { var bw = 3 + Math.floor(R() * 6), bh = Math.floor(this.rows * (.12 + R() * .38)); for (var i = 0; i < bw && x < this.cols; i++, x++) this.tops[x] = { top: this.rows - bh, edge: i === 0 || i === bw - 1, seed: R() }; x++; this.tops[x - 1] = this.tops[x - 1] || { top: this.rows, edge: false, seed: 0 }; }
    this.drops = []; for (var k = 0; k < this.cols / 3; k++) this.drops.push({ x: Math.floor(R() * this.cols), y: R() * this.rows, v: 4 + R() * 9 });
  },
  draw: function (s) {
    var c = s.ctx, w = s.w, h = s.h, cw = this.cw, ch = this.ch, t = s.t, I = s.input, px = I.sx * this.cols, py = I.sy * this.rows;
    var lit = this.lit || (this.lit = {}), shift = Math.round(I.px * 3), lift = Math.round(-I.py * 2);
    if (I.active >= 1) for (var lx = Math.floor(px) - 3; lx <= px + 3; lx++) for (var ly = Math.floor(py) - 3; ly <= py + 3; ly++) lit[(lx - shift) + "," + (ly - lift)] = t;
    c.fillStyle = "#0b1022"; c.fillRect(0, 0, w, h); c.font = Math.round(ch * .82) + "px ui-monospace,Menlo,Consolas,monospace"; c.textBaseline = "top";
    var glyphs = "░▒▓█", win = ".:+#", self = this, sp = this.sparks || (this.sparks = []);
    if (I.active >= 1 && (I.touch || I.down || Math.abs(I.vx) + Math.abs(I.vy) > .002)) for (var k = 0; k < 3; k++) sp.push({ x: I.x * w + (Math.sin(t * 50 + k * 2) * cw * 2), y: I.y * h + Math.cos(t * 37 + k) * ch, t: t, g: "*+x·:"[(k + (t * 60 | 0)) % 5] });
    while (sp.length && (t - sp[0].t > 3 || sp.length > 240)) sp.shift();
    if (I.active > .02) for (var gx = Math.floor(px) - 9; gx <= px + 9; gx++) for (var gy = Math.floor(py) - 6; gy <= py + 6; gy++) {
      var dd = Math.hypot((gx - px) * .6, gy - py) / 6; if (dd > 1 || gx < 0 || gy < 0) continue;
      c.fillStyle = "rgba(150,190,255," + ((1 - dd) * .7 * I.active).toFixed(2) + ")"; c.fillText(".:+*"[(gx * 3 + gy + (t * 8 | 0)) & 3], gx * cw, gy * ch);
    }
    sp.forEach(function (p) { var age = t - p.t; c.fillStyle = "rgba(255," + (220 - age * 30 | 0) + ",120," + (1 - age / 3).toFixed(2) + ")"; c.fillText(p.g, Math.round(p.x / cw) * cw, Math.round((p.y + age * age * 40) / ch) * ch); });
    this.drops.forEach(function (d) { d.y += d.v * (s.dt || 0); if (d.y > self.rows) { d.y = -2; } var cy = Math.floor(d.y); for (var j = 0; j < 5; j++) { if (cy - j < 0) continue; var top = self.tops[d.x] ? self.tops[d.x].top : self.rows; if (cy - j >= top) continue; c.fillStyle = "rgba(120,170,255," + (.5 - j * .1) + ")"; c.fillText("01·:"[(d.x + cy - j) % 4], d.x * cw, (cy - j) * ch); } });
    for (var x = 0; x < this.cols; x++) {
      var T = this.tops[x - shift]; if (!T) continue;
      for (var y = Math.max(0, T.top + lift); y < this.rows; y++) {
        var by = y - lift, touched = lit[(x - shift) + "," + by], glow = touched != null ? Math.max(0, 1 - (t - touched) / 8) : 0;
        var dist = Math.hypot((x - px) * .6, y - py), lit2 = Math.max(I.active * Math.max(0, 1 - dist / 9), glow);
        var on = glow > 0 || Math.sin(x * 12.9898 + by * 78.233 + Math.floor(t * .5 + T.seed * 9) * 3.1) > .55;
        var g = y === T.top ? "▄" : T.edge ? "█" : (on ? win[(x + y + Math.floor(t * 2)) % 4] : glyphs[(x * 7 + y) % 2]);
        c.fillStyle = on ? "rgba(255," + (180 + lit2 * 75 | 0) + "," + (70 + lit2 * 150 | 0) + "," + (.75 + lit2 * .25) + ")" : "rgba(255,170,60," + (.18 + lit2 * .6 + (T.edge ? .2 : 0)) + ")";
        c.fillText(g, x * cw, y * ch);
      }
    }
  }
});
</script>
```
