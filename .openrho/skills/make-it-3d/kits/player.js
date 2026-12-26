// player.js: walk, look, shoot, reload, hear, and people who walk. RHOBEAR, MIT. Needs three (MIT).
//   const me = player({ stage: s, heightAt: land.heightAt, walls: old.walls }); const ears = sound()
//   const gun = weapon({ stage: s, me, ears, targets: () => alive.map((p) => p.body), onHit: (hit, person) => person.fall() })
// onHit gets the person() whose body was hit; anything else it hits is handed over as it is.
//   s.tick((dt, t) => { me.update(dt); gun.update(dt) })
// Turn the orbit camera off: stage({ orbit: false }).
import * as THREE from "three"
import { keepOut } from "./ground.js"

export function player({ stage, heightAt = () => 0, walls = [], at = [0, 0], turn = 0, eye = 1.65, speed = 4.2, run = 1.7, jump = 4.6, edge = 60, ears = null }) {
  const { camera, renderer } = stage, dom = renderer.domElement, keys = new Set(), v = new THREE.Vector3(), wish = new THREE.Vector3()
  const me = { position: new THREE.Vector3(at[0], heightAt(...at), at[1]), yaw: turn, pitch: 0, kick: 0, playing: false, keys, moving: 0, update, down: false }
  let up = 0, bob = 0, foot = 0
  camera.rotation.order = "YXZ"
  stage.scene.add(camera) // so that what hangs on the camera (hands, gun) is drawn
  addEventListener("keydown", (e) => { keys.add(e.code); if (["Space", "ArrowUp", "ArrowDown"].includes(e.code)) e.preventDefault() })
  addEventListener("keyup", (e) => keys.delete(e.code))
  addEventListener("blur", () => { keys.clear(); me.down = false })
  dom.addEventListener("pointerdown", (e) => {
    me.playing = true
    if (e.button === 0) me.down = true
    if (document.pointerLockElement !== dom) try { dom.requestPointerLock()?.catch?.(() => {}) } catch {}
  })
  addEventListener("pointerup", () => { me.down = false })
  addEventListener("pointermove", (e) => {
    if (!me.playing) return
    me.yaw -= e.movementX * 0.0022
    me.pitch = THREE.MathUtils.clamp(me.pitch - e.movementY * 0.0022, -1.45, 1.45)
  })
  const on = (...codes) => codes.some((c) => keys.has(c))
  function update(dt) {
    const f = +on("KeyW", "ArrowUp") - +on("KeyS", "ArrowDown"), r = +on("KeyD", "ArrowRight") - +on("KeyA", "ArrowLeft"), fast = on("ShiftLeft", "ShiftRight")
    wish.set(r, 0, -f)
    if (wish.lengthSq()) wish.normalize().applyAxisAngle(THREE.Object3D.DEFAULT_UP, me.yaw).multiplyScalar(speed * (fast ? run : 1))
    v.lerp(wish, 1 - Math.exp(-12 * dt)) // starts and stops softly
    const p = me.position
    p.x += v.x * dt; p.z += v.z * dt
    keepOut(p, walls, 0.35)
    const far = Math.hypot(p.x, p.z)
    if (far > edge) { p.x *= edge / far; p.z *= edge / far }
    const floor = heightAt(p.x, p.z), standing = p.y <= floor + 0.02
    if (standing && on("Space")) up = jump
    up -= 13 * dt; p.y += up * dt
    if (p.y < floor || (standing && up <= 0)) { p.y = floor; up = 0 }
    me.moving = standing ? Math.hypot(v.x, v.z) : 0
    bob += me.moving * dt * 1.9
    if (me.moving > 1 && Math.floor(bob / Math.PI) !== foot) { foot = Math.floor(bob / Math.PI); ears?.step() }
    me.kick = Math.max(0, me.kick - me.kick * 9 * dt)
    camera.position.set(p.x, p.y + eye + Math.sin(bob * 2) * 0.022 * Math.min(1, me.moving / speed), p.z)
    camera.rotation.set(me.pitch + me.kick, me.yaw, Math.sin(bob) * 0.004)
  }
  return me
}

export function weapon({ stage, me, ears = null, targets, solid = [], onHit = () => {}, magazine = 12, spare = 60, every = 0.16, reload = 1.4, range = 90, color = 0x4a5058, grip = 0x6b4a32 }) {
  const { scene, camera } = stage, metal = new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.35 }), wood = new THREE.MeshStandardMaterial({ color: grip, roughness: 0.7 }), hand = new THREE.MeshStandardMaterial({ color: 0x7a6a55, roughness: 0.9 })
  const model = new THREE.Group(), add = (g, m, x, y, z, rx = 0) => { const b = new THREE.Mesh(g, m); b.position.set(x, y, z); b.rotation.x = rx; model.add(b); return b }, box = (x, y, z) => new THREE.BoxGeometry(x, y, z)
  add(box(0.052, 0.075, 0.36), metal, 0, 0, -0.1); add(box(0.04, 0.03, 0.3), metal, 0, 0.05, -0.1)
  add(new THREE.CylinderGeometry(0.014, 0.014, 0.24, 14), metal, 0, 0.012, -0.38, Math.PI / 2); add(box(0.046, 0.05, 0.17), wood, 0, -0.02, -0.27)
  add(box(0.044, 0.13, 0.06), wood, 0, -0.09, 0.05, 0.3); add(box(0.008, 0.03, 0.012), metal, 0, 0.08, -0.24)
  const clip = add(box(0.034, 0.15, 0.055), metal, 0, -0.1, -0.1, 0.12)
  add(new THREE.CapsuleGeometry(0.04, 0.05, 6, 12), hand, 0.005, -0.1, 0.055); add(new THREE.CapsuleGeometry(0.038, 0.24, 6, 12), hand, 0.05, -0.17, 0.2, 1.1)
  const left = new THREE.Group(); model.add(left)
  for (const [g, y, z, rx] of [[new THREE.CapsuleGeometry(0.038, 0.05, 6, 12), -0.065, -0.27, 1.5], [new THREE.CapsuleGeometry(0.036, 0.26, 6, 12), -0.14, -0.13, 1.0]]) { const b = new THREE.Mesh(g, hand); b.position.set(-0.035, y, z); b.rotation.set(rx, 0, -0.35); left.add(b) }
  const flash = new THREE.Mesh(new THREE.IcosahedronGeometry(0.05, 0), new THREE.MeshBasicMaterial({ color: 0xffd68a, transparent: true })), glow = new THREE.PointLight(0xffb45e, 0, 9)
  flash.position.set(0, 0.012, -0.54); flash.visible = false; glow.position.copy(flash.position); model.add(flash, glow)
  model.name = "gun"; model.scale.setScalar(0.8); camera.add(model)
  const ray = new THREE.Raycaster(), mid = new THREE.Vector2(), sparks = [], lines = [], gun = { loaded: magazine, spare, magazine, reloading: 0, shots: 0, hits: 0, update, startReload }
  let wait = 0, back = 0, was = false
  const muzzle = new THREE.Vector3(), bit = new THREE.SphereGeometry(0.022, 6, 4)
  function startReload() { if (gun.reloading || gun.loaded === magazine || !gun.spare) return; gun.reloading = reload; ears?.reload(reload) }
  function shoot() {
    gun.loaded--; gun.shots++; wait = every; back = 1; me.kick += 0.016; ears?.shot()
    flash.visible = true; flash.rotation.set(Math.random() * 6, Math.random() * 6, 0); flash.scale.setScalar(0.8 + Math.random() * 0.9); glow.intensity = 14
    camera.updateMatrixWorld(); ray.setFromCamera(mid, camera); ray.far = range
    const people = targets(), hit = ray.intersectObjects([...people, ...solid], true)[0]
    const end = hit ? hit.point : ray.ray.at(range, new THREE.Vector3())
    flash.getWorldPosition(muzzle)
    const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([muzzle.clone(), end]), new THREE.LineBasicMaterial({ color: 0xffe2a8, transparent: true, opacity: 0.7 })); scene.add(l); lines.push(l)
    if (!hit) return
    let who = hit.object; while (who && !people.includes(who)) who = who.parent
    for (let i = 0; i < 9; i++) { const s = new THREE.Mesh(bit, new THREE.MeshBasicMaterial({ color: who ? 0xc8553d : 0xcdbb98 })); s.position.copy(end); s.userData = { v: new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5).multiplyScalar(4), life: 0.45 }; scene.add(s); sparks.push(s) }
    if (who) { gun.hits++; ears?.hit(); onHit(hit, who.userData.person ?? who) }
  }
  function update(dt) {
    wait -= dt; flash.visible = flash.visible && wait > every - 0.05; glow.intensity *= Math.exp(-30 * dt); back *= Math.exp(-14 * dt)
    if (me.keys.has("KeyR")) startReload()
    if (gun.reloading) {
      gun.reloading = Math.max(0, gun.reloading - dt)
      if (!gun.reloading) { const n = Math.min(magazine - gun.loaded, gun.spare); gun.loaded += n; gun.spare -= n }
    } else if (me.playing && me.down && wait <= 0) { if (gun.loaded) shoot(); else { if (!was) ears?.empty(); startReload(); wait = 0.25 } }
    was = me.down
    // Reload in the hand: tip down, clip out, clip in, back up.
    const k = gun.reloading ? 1 - gun.reloading / reload : 1, tip = Math.sin(Math.min(1, k * 1.0) * Math.PI), out = THREE.MathUtils.smoothstep(k, 0.12, 0.35) * (1 - THREE.MathUtils.smoothstep(k, 0.55, 0.78))
    clip.position.y = -0.1 - out * 0.3; left.position.y = -out * 0.26; left.position.z = out * 0.12
    const sway = performance.now() / 1000, walk = Math.min(1, me.moving / 4)
    model.position.set(0.17 + Math.sin(sway * 6.5) * 0.006 * walk, -0.19 + Math.sin(sway * 1.4) * 0.002 + Math.abs(Math.cos(sway * 6.5)) * 0.009 * walk - tip * 0.05, -0.36 + back * 0.055)
    model.rotation.set(back * 0.07 - tip * 0.35, tip * 0.25, tip * 0.45)
    for (let i = lines.length; i--;) { lines[i].material.opacity -= dt * 9; if (lines[i].material.opacity <= 0) { scene.remove(lines[i]); lines[i].geometry.dispose(); lines.splice(i, 1) } }
    for (let i = sparks.length; i--;) { const s = sparks[i], d = s.userData; d.life -= dt; d.v.y -= 9 * dt; s.position.addScaledVector(d.v, dt); if (d.life <= 0) { scene.remove(s); sparks.splice(i, 1) } }
  }
  return gun
}

// All sounds are made here, no files. A browser lets sound start only after a click or a key.
export function sound({ volume = 0.5 } = {}) {
  let ac = null, out, hiss, windAsked = false, windOn = false
  const startWind = () => {
    if (!ac || windOn) return
    windOn = true
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(), l = ac.createOscillator(), a = ac.createGain(); s.buffer = hiss; s.loop = true; f.type = "lowpass"; f.frequency.value = 380; g.gain.value = 0.035; l.frequency.value = 0.13; a.gain.value = 0.02; l.connect(a).connect(g.gain); s.connect(f).connect(g).connect(out); s.start(); l.start()
  }
  const wake = () => {
    if (ac) return ac.resume?.()
    ac = new AudioContext(); out = ac.createDynamicsCompressor(); const g = ac.createGain(); g.gain.value = volume; out.connect(g).connect(ac.destination)
    hiss = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = hiss.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    if (windAsked) startWind() // asked for before the first click, when there was no sound yet
  }
  addEventListener("pointerdown", wake); addEventListener("keydown", wake)
  const burst = (freq, q, len, loud, type = "lowpass", after = 0) => { if (!ac) return; const t = ac.currentTime + after, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = hiss; f.type = type; f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(Math.max(40, freq * 0.25), t + len); f.Q.value = q; g.gain.setValueAtTime(loud, t); g.gain.exponentialRampToValueAtTime(0.001, t + len); s.connect(f).connect(g).connect(out); s.start(t, Math.random() * 0.5, len + 0.05) }
  const tone = (from, to, len, loud, type = "sine", after = 0) => { if (!ac) return; const t = ac.currentTime + after, o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + len); g.gain.setValueAtTime(loud, t); g.gain.exponentialRampToValueAtTime(0.001, t + len); o.connect(g).connect(out); o.start(t); o.stop(t + len + 0.02) }
  return {
    burst, tone,
    shot() { burst(5200, 0.7, 0.16, 0.9); burst(900, 0.6, 0.45, 0.35); tone(170, 42, 0.18, 0.8) },
    reload(len = 1.4) { burst(2600, 5, 0.05, 0.5, "bandpass", len * 0.15); burst(1500, 4, 0.07, 0.5, "bandpass", len * 0.62); burst(3400, 6, 0.05, 0.6, "bandpass", len * 0.86) },
    empty() { burst(3000, 8, 0.03, 0.4, "bandpass") },
    step() { burst(420 + Math.random() * 200, 0.8, 0.09, 0.16) },
    hit() { tone(880, 520, 0.07, 0.25, "triangle") },
    hurt() { tone(150, 70, 0.25, 0.5, "sawtooth") },
    thud(loud = 0.6) { tone(110, 38, 0.22, loud); burst(500, 0.7, 0.12, loud * 0.5) },
    wind() { windAsked = true; startWind() },
  }
}

// A person 1.75 m tall out of round parts, with joints. body.position is where the feet stand; faces +z.
//   const p = person({ coat: 0x6b5a45 }); scene.add(p.body); p.walk(dt, speed); p.aim(true); p.fall()
export function person({ coat = 0x6b5a45, legs = 0x3b3a38, skin = 0xb98d6c, extra = 0x8a3d2c, hood = true, armed = true } = {}) {
  const m = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.88 }), body = new THREE.Group(), hips = new THREE.Group(), C = m(coat), L = m(legs), S = m(skin), X = m(extra)
  hips.position.y = 0.9; body.add(hips)
  const part = (to, r, len, mt, x, y, z = 0) => { const b = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 6, 14), mt); b.position.set(x, y, z); b.castShadow = true; to.add(b); return b }, joint = (to, x, y, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); to.add(g); return g }
  const chest = joint(hips, 0, 0.08); part(chest, 0.17, 0.26, C, 0, 0.22).scale.set(1.12, 1, 0.78); part(hips, 0.155, 0.08, C, 0, -0.02).scale.set(1.1, 1, 0.85); part(chest, 0.1, 0.18, X, 0, 0.27, -0.19)
  const neck = joint(chest, 0, 0.5); const head = part(neck, 0.1, 0.05, S, 0, 0.13); head.scale.z = 1.08
  if (hood) { const h = new THREE.Mesh(new THREE.SphereGeometry(0.135, 20, 14, 0, 6.283, 0, 1.75), C); h.position.set(0, 0.14, -0.022); h.rotation.x = -0.45; h.castShadow = true; neck.add(h) }
  const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.04, 8, 18), X); scarf.rotation.x = 1.5; scarf.position.y = 0.03; neck.add(scarf)
  const leg = (x) => { const a = joint(hips, x, -0.04); part(a, 0.078, 0.28, L, 0, -0.2); const b = joint(a, 0, -0.42); part(b, 0.062, 0.26, L, 0, -0.18); part(b, 0.055, 0.12, m(0x2a2420), 0, -0.4, 0.05).rotation.x = 1.57; return [a, b] }
  const arm = (x) => { const a = joint(chest, x, 0.4); part(a, 0.056, 0.2, C, 0, -0.13); const b = joint(a, 0, -0.29); part(b, 0.046, 0.18, C, 0, -0.11); part(b, 0.045, 0.03, S, 0, -0.26); return [a, b] }
  const [la, lb] = leg(-0.1), [ra, rb] = leg(0.1), [lc, ld] = arm(-0.24), [rc, rd] = arm(0.24)
  if (armed) { const g = new THREE.Group(), b = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.07, 0.62), m(0x34363a)); b.castShadow = true; g.add(b); g.position.set(0, -0.29, 0.1); g.rotation.x = 1.45; rd.add(g) }
  const easy = new THREE.Mesh(new THREE.CapsuleGeometry(0.27, 1.25, 4, 8), new THREE.MeshBasicMaterial({ visible: false })) // what a shot has to touch: a little bigger than the body
  easy.name = "touch box"; easy.position.y = 0; hips.add(easy)
  let phase = Math.random() * 6, aiming = 0, want = 0, falling = -1
  const self = {
    body, dead: false, flinch: 0,
    aim(on) { want = on ? 1 : 0 },
    walk(dt, speed = 0) {
      if (falling >= 0) { // knees give in, then down: 0.7 s, with a small bounce
        falling = Math.min(1, falling + dt / 0.7); const e = falling < 0.8 ? (falling / 0.8) ** 2 : 1 - Math.sin(((falling - 0.8) / 0.2) * Math.PI) * 0.04
        hips.rotation.x = -1.5 * e; hips.position.y = 0.9 - 0.74 * e; la.rotation.x = -0.5 * e; lb.rotation.x = 0.8 * e; rb.rotation.x = 0.3 * e; lc.rotation.z = -1.0 * e; rc.rotation.z = 0.8 * e; return
      }
      phase += speed * dt * 2.7; aiming += (want - aiming) * Math.min(1, dt * 8); self.flinch *= Math.exp(-9 * dt)
      const k = Math.min(1, speed / 1.6), s = Math.sin(phase), swing = 0.62 * k
      la.rotation.x = -s * swing; ra.rotation.x = s * swing; lb.rotation.x = Math.max(0, Math.cos(phase)) * 0.95 * k; rb.rotation.x = Math.max(0, -Math.cos(phase)) * 0.95 * k
      hips.position.y = 0.9 - 0.02 * k + Math.abs(Math.cos(phase)) * 0.035 * k; chest.rotation.set(0.06 + 0.06 * k - self.flinch * 0.5, s * 0.09 * k, 0); neck.rotation.x = -0.05
      const mix = (a, b) => a + (b - a) * aiming
      lc.rotation.set(mix(s * swing * 0.8, -1.25), 0, mix(-0.08, 0.45)); rc.rotation.set(mix(-s * swing * 0.8, -1.35), 0, mix(0.08, -0.1)); ld.rotation.x = mix(-0.35, -0.45); rd.rotation.x = mix(-0.35, -0.1)
    },
    fall() { if (falling < 0) { falling = 0; self.dead = true } },
  }
  self.walk(0, 0)
  body.userData.person = self // so a shot can hand the person, not the body, to onHit
  return self
}
