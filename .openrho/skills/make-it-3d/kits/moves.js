// moves.js: things that fall together and fly apart, soft movement, arms that reach. RHOBEAR, MIT. Needs three (MIT).
import * as THREE from "three"

export const ease = {
  out: (k) => 1 - (1 - k) ** 3,
  inOut: (k) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2),
  // A fall: faster and faster, touches the ground at 72 %, one small bounce of 4 %.
  drop: (k) => (k < 0.72 ? (k / 0.72) ** 2 : 1 - 0.04 * Math.sin(((k - 0.72) / 0.28) * Math.PI)),
}

// Every part is one Object3D standing where it belongs when finished, lowest first.
//   const a = assemble(floors, { stage: s, from: 5 }); a.close(); a.open()
// With `stage` it runs by itself. Without it, call a.update(dt) in your own tick, or nothing ever moves.
// together: each part starts `from` metres higher, one after another, `gap` seconds apart (about 28 % of `time`).
// apart: the same backwards, top first. It can turn round in the middle and never jumps.
export function assemble(parts, { stage, from = 5, time = 0.62, gap = 0.17, spin = 0.12, start = "apart", onLand = () => {} } = {}) {
  const home = parts.map((p) => ({ y: p.position.y, turn: p.rotation.y, scale: p.scale.clone() })), total = time + gap * (parts.length - 1), landed = parts.map(() => start !== "apart")
  const a = { parts, total, clock: start === "apart" ? 0 : total, going: 0, close: () => { a.going = 1 }, open: () => { a.going = -1 }, get together() { return a.clock >= total }, get apart() { return a.clock <= 0 }, update: stage ? () => {} : update }
  function update(dt) {
    a.clock = THREE.MathUtils.clamp(a.clock + a.going * dt, 0, total)
    const idle = a.clock === 0 && a.going === 0
    parts.forEach((p, i) => {
      // Not started: hidden at home, so fit() and around() see the finished piece, not the pieces in the air.
      if (idle) { p.visible = false; p.position.y = home[i].y; p.rotation.y = home[i].turn; p.scale.copy(home[i].scale); return }
      const k = THREE.MathUtils.clamp((a.clock - i * gap) / time, 0, 1), e = ease.drop(k), squash = k > 0.72 && k < 1 ? Math.sin(((k - 0.72) / 0.28) * Math.PI) * 0.05 : 0
      p.visible = k > 0
      p.position.y = home[i].y + (1 - e) * from
      p.rotation.y = home[i].turn + (1 - e) * spin * (i % 2 ? 1 : -1)
      const s = Math.min(1, 0.6 + k * 1.6) // grows in while still high up
      p.scale.set(home[i].scale.x * s * (1 + squash * 0.4), home[i].scale.y * s * (1 - squash), home[i].scale.z * s * (1 + squash * 0.4))
      const now = k >= 0.72
      if (now && !landed[i] && a.going > 0) onLand(p, i)
      landed[i] = now
    })
  }
  update(0)
  stage?.tick((dt) => update(dt))
  return a
}

// Is the mouse or finger on the thing? over(true/false) on change. Give it a simple, invisible, never moving box around the
// finished thing as `thing`: parts that fly away from under the mouse would switch it on and off.
export function pointing(stage, thing, over) {
  const ray = new THREE.Raycaster(), at = new THREE.Vector2(9, 9), dom = stage.renderer.domElement
  let was = false
  const look = (e) => { at.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2) }
  // Check at once, not only on the next frame: a click or a finger comes before any frame, and must still count.
  const check = () => { ray.setFromCamera(at, stage.camera); const now = Math.abs(at.x) <= 1 && ray.intersectObject(thing, true).length > 0; if (now !== was) over((was = now)); return now }
  const here = (e) => { look(e); check() }
  dom.addEventListener("pointermove", here); dom.addEventListener("pointerdown", here)
  // A finger lifts after every tap and fires pointerleave: that is not the person pointing away.
  dom.addEventListener("pointerleave", (e) => { if (e.pointerType === "touch") return; at.set(9, 9); check() })
  stage.tick(check)
}
export function around(thing, grow = 1.05) {
  const b = new THREE.Box3().setFromObject(thing), s = b.getSize(new THREE.Vector3()).multiplyScalar(grow), m = new THREE.Mesh(new THREE.BoxGeometry(s.x, s.y, s.z), new THREE.MeshBasicMaterial({ visible: false }))
  b.getCenter(m.position); m.name = "touch box"
  return m
}

// Smooth follow, the same at any frame rate. Bigger rate = tighter.
export const follow = (now, goal, rate, dt) => now + (goal - now) * (1 - Math.exp(-rate * dt))

// Two-part arm. Shoulder and elbow are groups; the upper part lies along +y from the shoulder, the elbow sits at its end,
// the lower part along +y from the elbow. After reach() the tip is at `goal` (world) and the elbow points towards `pole`.
export function reach(shoulder, elbow, upper, lower, goal, pole = new THREE.Vector3(0, 1, 0)) {
  const from = shoulder.getWorldPosition(new THREE.Vector3()), to = goal.clone().sub(from), d = THREE.MathUtils.clamp(to.length(), Math.abs(upper - lower) + 1e-3, upper + lower - 1e-3), dir = to.normalize()
  const side = pole.clone().addScaledVector(dir, -pole.dot(dir)); if (side.lengthSq() < 1e-6) side.set(1, 0, 0).addScaledVector(dir, -dir.x); side.normalize()
  const a = Math.acos(THREE.MathUtils.clamp((upper * upper + d * d - lower * lower) / (2 * upper * d), -1, 1)), bone = dir.clone().multiplyScalar(Math.cos(a)).addScaledVector(side, Math.sin(a))
  const face = new THREE.Vector3().crossVectors(dir, side).normalize(), basis = (y) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(y, face), y, face))
  const outer = shoulder.parent.getWorldQuaternion(new THREE.Quaternion()).invert(), q = basis(bone)
  shoulder.quaternion.copy(outer.multiply(q)); shoulder.updateMatrixWorld(true)
  const second = dir.clone().multiplyScalar(d).addScaledVector(bone, -upper).normalize()
  elbow.quaternion.copy(q.clone().invert().multiply(basis(second))); elbow.updateMatrixWorld(true)
}

// A list of poses played one after another: play([{ to: { x: 1, grip: 0 }, time: 0.6 }, ...], state). Loops when asked.
export function play(steps, state, { loop = true, onStep = () => {} } = {}) {
  let i = 0, t = 0, from = { ...state }
  return (dt) => {
    if (i >= steps.length) return false
    const s = steps[i]; t += dt
    const k = ease.inOut(Math.min(1, t / s.time)); for (const n in s.to) state[n] = from[n] + (s.to[n] - from[n]) * k
    if (t >= s.time) { onStep(i, s); t = 0; from = { ...state }; i++; if (i >= steps.length && loop) i = 0 }
    return true
  }
}
