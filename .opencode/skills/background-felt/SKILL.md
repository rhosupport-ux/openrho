---
name: background-felt
description: >-
  Apply felt texture to a website background when asked for felt, wool, fuzzy fibers, pool table cloth.
license: MIT
---

# Felt texture

Use this for felt, wool, fuzzy fibers, pool table cloth. The background is alive by default: it moves on its own, answers a finger on a phone, and rests when nobody can see it.

- **What moves:** A pool table plays itself: the break, then the cue lines up behind the cue ball and shoots every few seconds; balls roll, bounce off cushions and the copy, and drop into pockets, and the rack resets.
- **On a phone:** A tap shoots the cue ball toward the finger. A finger resting near a ball nudges it. Tilting the phone tips the table, so the balls roll downhill. Hover is only the desktop extra.
- **Where it sits:** The cloth fills the hero, rails on the edges. Put the copy in the lower half on a phone and on the left on desktop, and mark its block with `data-keepout`: every text block in it becomes a cushion, so the balls and the cue never cross the words.
- **Look for:** The break happens within a second, the cue slides back before each shot, and the balls have soft shadows that move with tilt.

Paste the block as the first child of the hero. Give the hero `position:relative; isolation:isolate; overflow:hidden; min-height:100svh` (or at least 80svh). Keep headings and controls as HTML above it. Change the colours in the block to the brief's palette; keep the `bgLife(...)` loop, it pauses off-screen, holds one still frame for reduced motion, follows touch, drag, scroll and tilt, and lowers its own resolution if a phone struggles. Do not add a pause button. Do not replace the canvas with a static image.

Then run the design QA from the `background-design` skill and fix every FAIL. Finish only when you would put the hero on a showcase page.

```html
<div class="bg-art" id="bg-felt" aria-hidden="true"><canvas></canvas></div>
<style>
.bg-art{position:absolute;inset:0;z-index:-1;overflow:hidden;pointer-events:none}
.bg-art canvas{display:block;width:100%;height:100%}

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
bgLife(document.getElementById("bg-felt"), {
  name: "felt", maxDpr: 2, maxPixels: 8e5,
  init: function (s) {
    var seed = 7; this.rnd = function () { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    this.felt = document.createElement("canvas"); this.balls = []; this.cue = null; this.wait = .35; this.lastShot = 0;
  },
  resize: function (s) {
    var w = s.w, h = s.h, f = this.felt, c, i, R = this.rnd;
    this.rail = Math.max(14, Math.min(34, Math.min(w, h) * .055));
    this.r = Math.max(9, Math.min(17, Math.min(w, h) * .03));
    this.pocket = this.r * 1.9; this.portrait = h > w;
    f.width = Math.ceil(w); f.height = Math.ceil(h); c = f.getContext("2d");
    var g = c.createRadialGradient(w * .5, h * .38, 0, w * .5, h * .5, Math.max(w, h) * .75);
    g.addColorStop(0, "#2f8a5c"); g.addColorStop(.55, "#1c6b45"); g.addColorStop(1, "#0d3f29");
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    for (i = 0; i < w * h / 26; i++) {
      var x = R() * w, y = R() * h, a = R() * 6.28, l = 1 + R() * 2.4;
      c.strokeStyle = R() < .5 ? "rgba(255,255,255,.05)" : "rgba(0,20,10,.09)";
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke();
    }
    var shade = c.createLinearGradient(0, 0, 0, h); shade.addColorStop(0, "rgba(255,240,200,.08)"); shade.addColorStop(1, "rgba(0,0,0,.18)");
    c.fillStyle = shade; c.fillRect(0, 0, w, h);
    var lamp = c.createRadialGradient(w / 2, h * .42, 0, w / 2, h * .45, Math.max(w, h) * .6); lamp.addColorStop(0, "rgba(255,236,190,.16)"); lamp.addColorStop(1, "rgba(255,236,190,0)");
    c.fillStyle = lamp; c.fillRect(0, 0, w, h);
    this.sprites = {}; this.keepout(s);
    if (!this.balls.length) this.rack(s); else this.balls.forEach(function (b) { b.x = Math.min(Math.max(b.x, 40), w - 40); b.y = Math.min(Math.max(b.y, 40), h - 40); });
    if (s.still && !this.settled) { for (i = 0; i < 400; i++) this.sim(s, 1 / 120, true); this.settled = true; }
  },
  // The copy is a no-go zone: each text block in [data-keepout] (or the block around the hero's h1) becomes a
  // cushion the balls bounce off, so they never roll across the words.
  keepout: function (s) {
    var hero = s.layer.parentElement, box = hero && (hero.querySelector("[data-keepout]") || (hero.querySelector("h1") || {}).parentElement), out = [];
    if (box) {
      var c = s.canvas.getBoundingClientRect(), pad = 8, range = document.createRange();
      Array.prototype.forEach.call(box.children, function (el) {
        if (el.contains(s.layer) || /^(SCRIPT|STYLE|CANVAS)$/.test(el.tagName)) return;
        range.selectNodeContents(el);
        [el.matches("a,button") ? el.getBoundingClientRect() : range.getBoundingClientRect()].forEach(function (r) {
          if (r.width > 2 && r.height > 2 && r.width * r.height < c.width * c.height * .6) out.push({ x0: r.left - c.left - pad, y0: r.top - c.top - pad, x1: r.right - c.left + pad, y1: r.bottom - c.top + pad });
        });
      });
    }
    this.zones = out; this.zoneAge = 0;
  },
  free: function (x, y, m) {
    var r = this.r * (m || 1.2); return !(this.zones || []).some(function (z) { return x > z.x0 - r && x < z.x1 + r && y > z.y0 - r && y < z.y1 + r; });
  },
  rack: function (s) {
    var cols = ["#f2c230", "#1f4fb8", "#d0342c", "#5b2a86", "#ef7a1a", "#1f7a3c", "#7a1f22", "#111", "#f2c230", "#1f4fb8", "#d0342c", "#5b2a86", "#ef7a1a", "#1f7a3c", "#7a1f22"];
    var r = this.r, P = this.portrait, cx = s.w / 2, cy = s.h / 2, k = 0, row, j;
    var fx = P ? cx : s.w * .68, fy = P ? s.h * .3 : cy;
    var qx = P ? cx : s.w * .26, qy = P ? s.h * .74 : cy;
    for (var tries = 0; tries < 40 && !this.free(qx, qy, 4); tries++) { if (P) qy -= r * 1.5; else qx = s.w * (.26 + tries * .02); }
    this.balls = [{ x: qx, y: qy, vx: 0, vy: 0, c: "#f7f3e8", cueBall: true, a: 1 }];
    for (row = 0; row < 5; row++) for (j = 0; j <= row; j++) {
      var u = row * r * 1.75, v = (j - row / 2) * r * 2.02;
      this.balls.push({ x: P ? fx + v : fx + u, y: P ? fy - u : fy + v, vx: 0, vy: 0, c: cols[k], stripe: k > 7, a: 1 }); k++;
    }
  },
  pockets: function (s) {
    var m = this.rail * .7, w = s.w, h = s.h, p = [[m, m], [w - m, m], [m, h - m], [w - m, h - m]];
    if (this.portrait) p.push([m * .8, h / 2], [w - m * .8, h / 2]); else p.push([w / 2, m * .8], [w / 2, h - m * .8]);
    return p;
  },
  shoot: function (s, tx, ty, power, quick) {
    var c = this.balls[0], dx = tx - c.x, dy = ty - c.y, d = Math.hypot(dx, dy) || 1;
    // The table's own shots wind up slowly; a tap is the person's shot, so it strikes after a short pull-back.
    this.cue = { ang: Math.atan2(dy, dx), t: quick ? .67 : 0, power: power || Math.min(1100, 520 + d * 1.6) };
  },
  tap: function (s, x, y) {
    var q = this.balls[0], tx = x * s.w, ty = y * s.h;
    if (!q || q.a <= .9) return;
    // A tap on the words is not an aim at the table: play the nearest ball instead, so the tap still answers.
    if (!this.free(tx, ty)) { var best = null, bd = 1e9;
      this.balls.forEach(function (b) { var d = Math.hypot(b.x - q.x, b.y - q.y); if (b !== q && !b.sink && b.a > .9 && d < bd) { bd = d; best = b; } });
      if (best) { tx = best.x; ty = best.y; } }
    this.shoot(s, tx, ty, 900, true);
  },
  sim: function (s, dt, quiet) {
    var B = this.balls, r = this.r, rail = this.rail, w = s.w, h = s.h, i, j, in_ = s.input, P = this.pockets(s), Z = this.zones || [];
    var gx = in_.hasTilt ? in_.px * 260 : 0, gy = in_.hasTilt ? in_.py * 260 : 0;
    for (i = 0; i < B.length; i++) {
      var b = B[i]; if (b.sink) continue;
      if (!quiet && in_.active > .5 && in_.touch) {
        var fx = b.x - in_.x * w, fy = b.y - in_.y * h, fd = Math.hypot(fx, fy);
        if (fd < r * 5 && fd > 1) { b.vx += fx / fd * 900 * dt; b.vy += fy / fd * 900 * dt; }
      }
      b.vx += gx * dt; b.vy += gy * dt;
      var sp = Math.hypot(b.vx, b.vy), fr = Math.max(0, sp - 95 * dt);
      if (sp > 0) { b.vx *= fr / sp; b.vy *= fr / sp; }
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.x < rail + r) { b.x = rail + r; b.vx = Math.abs(b.vx) * .78; }
      if (b.x > w - rail - r) { b.x = w - rail - r; b.vx = -Math.abs(b.vx) * .78; }
      if (b.y < rail + r) { b.y = rail + r; b.vy = Math.abs(b.vy) * .78; }
      if (b.y > h - rail - r) { b.y = h - rail - r; b.vy = -Math.abs(b.vy) * .78; }
      for (j = 0; j < Z.length; j++) {
        var z = Z[j], L = b.x - (z.x0 - r), Rt = z.x1 + r - b.x, T = b.y - (z.y0 - r), Bt = z.y1 + r - b.y;
        if (L > 0 && Rt > 0 && T > 0 && Bt > 0) {
          var m = Math.min(L, Rt, T, Bt);
          if (m === L) { b.x -= L; b.vx = -Math.abs(b.vx) * .78; } else if (m === Rt) { b.x += Rt; b.vx = Math.abs(b.vx) * .78; }
          else if (m === T) { b.y -= T; b.vy = -Math.abs(b.vy) * .78; } else { b.y += Bt; b.vy = Math.abs(b.vy) * .78; }
        }
      }
      for (j = 0; j < P.length; j++) if (Math.hypot(b.x - P[j][0], b.y - P[j][1]) < this.pocket) { b.sink = 1; b.px = P[j][0]; b.py = P[j][1]; }
    }
    for (i = 0; i < B.length; i++) for (j = i + 1; j < B.length; j++) {
      var a = B[i], c = B[j]; if (a.sink || c.sink) continue;
      var dx = c.x - a.x, dy = c.y - a.y, d = Math.hypot(dx, dy);
      if (d < r * 2 && d > 0) {
        var nx = dx / d, ny = dy / d, o = (r * 2 - d) / 2;
        a.x -= nx * o; a.y -= ny * o; c.x += nx * o; c.y += ny * o;
        var rv = (c.vx - a.vx) * nx + (c.vy - a.vy) * ny;
        if (rv < 0) { a.vx += rv * nx * .96; a.vy += rv * ny * .96; c.vx -= rv * nx * .96; c.vy -= rv * ny * .96; }
      }
    }
  },
  update: function (s) {
    var B = this.balls, self = this, moving = false, i;
    // The script can run before the copy is in the page: measure until it is there, then rack clear of it.
    if (!this.zones.length || (this.zoneAge += s.dt) > 1) { var had = this.zones.length; this.keepout(s); if (!had && this.zones.length && !this.broken) this.rack(s); }
    for (i = 0; i < 3; i++) this.sim(s, s.dt / 3);
    B.forEach(function (b) {
      if (b.sink) {
        b.sink += s.dt; b.x += (b.px - b.x) * .2; b.y += (b.py - b.y) * .2; b.a = Math.max(0, 1 - b.sink * 3);
        if (b.sink > 3.5) { b.sink = 0; b.a = 0; b.vx = b.vy = 0; for (var k = 0; k < 20; k++) { b.x = s.w * (.3 + self.rnd() * .4); b.y = s.h * (.15 + self.rnd() * .5); if (self.free(b.x, b.y)) break; } }
      } else if (b.a < 1) b.a = Math.min(1, b.a + s.dt * 1.5);
      if (Math.hypot(b.vx, b.vy) > 6) moving = true;
    });
    if (this.cue) {
      this.cue.t += s.dt;
      if (this.cue.t > .85 && !this.cue.hit) { var c = B[0]; c.vx = Math.cos(this.cue.ang) * this.cue.power; c.vy = Math.sin(this.cue.ang) * this.cue.power; this.cue.hit = true; }
      if (this.cue.t > 1.4) this.cue = null;
    } else if (!moving) {
      this.wait -= s.dt;
      if (this.wait < 0 && !B[0].sink) {
        var live = B.filter(function (b, k) { return k && !b.sink && b.a > .9; });
        if (live.length < 4) { this.rack(s); this.broken = false; this.wait = 1; return; }
        if (!this.broken) { this.broken = true; this.shoot(s, B[1].x, B[1].y, 1400); return; }
        var t = live[Math.floor(this.rnd() * live.length)];
        this.shoot(s, t.x + (this.rnd() - .5) * this.r, t.y + (this.rnd() - .5) * this.r);
        this.wait = 1.6 + this.rnd() * 1.4;
      }
    }
  },
  sprite: function (b, dpr) {
    var key = b.c + (b.stripe ? "s" : ""), sp = this.sprites[key]; if (sp) return sp;
    var rr = this.r * Math.min(2, dpr) * 1.5, c; sp = document.createElement("canvas"); sp.width = sp.height = Math.ceil(rr * 2); c = sp.getContext("2d");
    c.beginPath(); c.arc(rr, rr, rr, 0, 7); c.clip();
    c.fillStyle = b.stripe ? "#f4efe2" : b.c; c.fillRect(0, 0, rr * 2, rr * 2);
    if (b.stripe) { c.fillStyle = b.c; c.fillRect(0, rr * .45, rr * 2, rr * 1.1); }
    var g = c.createRadialGradient(rr * .6, rr * .55, rr * .05, rr, rr, rr * 1.1);
    g.addColorStop(0, "rgba(255,255,255,.85)"); g.addColorStop(.18, "rgba(255,255,255,.12)"); g.addColorStop(.75, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0,.45)");
    c.fillStyle = g; c.fillRect(0, 0, rr * 2, rr * 2);
    return this.sprites[key] = sp;
  },
  draw: function (s) {
    var c = s.ctx, w = s.w, h = s.h, r = this.r, rail = this.rail, ox = s.input.px * 5, oy = -s.input.py * 5;
    c.drawImage(this.felt, 0, 0, w, h);
    var B = this.balls, self = this;
    c.globalAlpha = .4; c.fillStyle = "#03140c"; c.beginPath();
    B.forEach(function (b) { if (b.a < .5) return; c.moveTo(b.x + r * 1.4 - ox, b.y + r * .55 - oy); c.ellipse(b.x + r * .35 - ox, b.y + r * .55 - oy, r * 1.05, r * .8, 0, 0, 7); });
    c.fill(); c.globalAlpha = 1;
    B.forEach(function (b) {
      if (!b.a) return; c.globalAlpha = b.a; var rr = r * (b.sink ? Math.max(.4, 1 - b.sink) : 1);
      c.drawImage(self.sprite(b, s.dpr), b.x - rr, b.y - rr, rr * 2, rr * 2);
    });
    c.globalAlpha = 1;
    if (this.cue && B[0]) {
      var cb = B[0], k = this.cue.t, pull = k < .85 ? 10 + Math.sin(Math.min(1, k / .85) * 3.1) * 26 : Math.max(0, 6 - (k - .85) * 40), a = this.cue.ang;
      var x0 = cb.x - Math.cos(a) * (r + pull), y0 = cb.y - Math.sin(a) * (r + pull), L = Math.max(w, h) * .55;
      c.globalAlpha = Math.min(1, k * 4, (1.4 - k) * 4);
      // The stick stays out of the text too: clip it to the table minus the copy zones.
      c.save(); (this.zones || []).forEach(function (z) { c.beginPath(); c.rect(0, 0, w, h); c.rect(z.x0, z.y0, z.x1 - z.x0, z.y1 - z.y0); c.clip("evenodd"); });
      c.lineCap = "round"; c.strokeStyle = "rgba(0,0,0,.28)"; c.lineWidth = r * .55;
      c.beginPath(); c.moveTo(x0 + 6, y0 + 9); c.lineTo(x0 - Math.cos(a) * L + 6, y0 - Math.sin(a) * L + 9); c.stroke();
      var cg = c.createLinearGradient(x0, y0, x0 - Math.cos(a) * L, y0 - Math.sin(a) * L);
      cg.addColorStop(0, "#f1ead8"); cg.addColorStop(.03, "#d9b27a"); cg.addColorStop(.6, "#a0652e"); cg.addColorStop(1, "#3a1d0d");
      c.strokeStyle = cg; c.lineWidth = r * .42; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x0 - Math.cos(a) * L, y0 - Math.sin(a) * L); c.stroke();
      c.restore(); c.globalAlpha = 1;
    }
    c.lineWidth = rail; var wood = c.createLinearGradient(0, 0, w, h); wood.addColorStop(0, "#6b3b1c"); wood.addColorStop(.5, "#8a4f25"); wood.addColorStop(1, "#4a2611");
    c.strokeStyle = wood; c.strokeRect(rail / 2, rail / 2, w - rail, h - rail);
    c.lineWidth = 2; c.strokeStyle = "rgba(0,0,0,.35)"; c.strokeRect(rail, rail, w - rail * 2, h - rail * 2);
    this.pockets(s).forEach(function (p) { var g = c.createRadialGradient(p[0], p[1], r * .4, p[0], p[1], r * 1.7); g.addColorStop(0, "#020604"); g.addColorStop(.75, "#0a1a12"); g.addColorStop(1, "rgba(10,26,18,0)"); c.fillStyle = g; c.beginPath(); c.arc(p[0], p[1], r * 1.7, 0, 7); c.fill(); });
    c.fillStyle = "#e9dcbc"; var n = 0, step = (this.portrait ? h : w) / 8;
    for (n = 1; n < 8; n++) if (n !== 4) {
      if (this.portrait) { c.fillRect(rail * .45, n * step, 3, 3); c.fillRect(w - rail * .45 - 3, n * step, 3, 3); }
      else { c.fillRect(n * step, rail * .45, 3, 3); c.fillRect(n * step, h - rail * .45 - 3, 3, 3); }
    }
  }
});
</script>
```
