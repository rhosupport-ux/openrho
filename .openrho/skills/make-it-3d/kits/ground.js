// ground.js: land, grass, stones, ruins, and the walls you cannot walk through. RHOBEAR, MIT. Needs three (MIT).
//   const land = terrain({ size: 160, hills: 5, flat: 25 }); scene.add(land.mesh, grass(land), stones(land), ...)
//   const old = ruins(land, { count: 9 }); scene.add(old.group)   old.walls goes to player()
import * as THREE from "three"

export function random(seed = 1) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s) }
export function noise(x, y) {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v)
  return THREE.MathUtils.lerp(THREE.MathUtils.lerp(hash(i, j), hash(i + 1, j), a), THREE.MathUtils.lerp(hash(i, j + 1), hash(i + 1, j + 1), a), b)
}
export function rough(x, y, octaves = 4) { let s = 0, a = 0.5; for (let i = 0; i < octaves; i++) { s += a * noise(x, y); x = x * 2.03 + 11.3; y = y * 2.03 + 5.7; a *= 0.5 } return s }

// A grain picture made here, for stone, plaster, earth: used as bump and roughness so big faces are not flat.
export function grain(seed = 1, repeat = 2) {
  const c = document.createElement("canvas"); c.width = c.height = 256
  const x = c.getContext("2d"), d = x.createImageData(256, 256)
  for (let i = 0; i < 65536; i++) {
    const u = i % 256, v = i >> 8, w = Math.min(1, Math.min(u, v, 255 - u, 255 - v) / 24) // fades to the middle at the edge, so it tiles
    const n = 0.5 + (rough(u / 22 + seed * 9, v / 22, 5) - 0.48) * 1.5 * w
    d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = Math.max(0, Math.min(255, n * 255)); d.data[i * 4 + 3] = 255
  }
  x.putImageData(d, 0, 0)
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); t.anisotropy = 4
  return t
}

export function terrain({ size = 160, hills = 5, flat = 20, seed = 1, low = 0x6f7f45, high = 0x9a8f6a, cliff = 0x7b7468, detail = 160 } = {}) {
  // Flat in the middle (radius `flat`), rising to a ring of hills that closes the view.
  const heightAt = (x, z) => {
    const r = Math.hypot(x, z), out = THREE.MathUtils.smoothstep(r, flat, size * 0.5)
    return (rough(x / 26 + seed * 17, z / 26 + 40) - 0.45) * hills * 2.2 * (0.06 + out) + out * out * hills * 1.4
  }
  const g = new THREE.PlaneGeometry(size * 1.6, size * 1.6, detail, detail).rotateX(-Math.PI / 2), p = g.attributes.position
  for (let i = 0; i < p.count; i++) p.setY(i, heightAt(p.getX(i), p.getZ(i)))
  g.computeVertexNormals()
  const n = g.attributes.normal, colors = new Float32Array(p.count * 3), a = new THREE.Color(low), b = new THREE.Color(high), s = new THREE.Color(cliff), c = new THREE.Color()
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i)
    c.copy(a).lerp(b, THREE.MathUtils.smoothstep(rough(x / 9 + 3, z / 9), 0.35, 0.62)).lerp(s, THREE.MathUtils.smoothstep(1 - n.getY(i), 0.12, 0.35))
    c.multiplyScalar(0.86 + 0.28 * noise(x * 1.7, z * 1.7)).toArray(colors, i * 3)
  }
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3))
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, bumpMap: grain(seed, size / 5), bumpScale: 1.2 }))
  mesh.receiveShadow = true
  mesh.name = "land"
  return { mesh, heightAt, size, flat, seed }
}

export function grass(land, { count = 14000, radius = 34, tall = 0.42, color = 0x7d8f45, clear = 0, seed = 3 } = {}) {
  const blade = new THREE.PlaneGeometry(0.045, 1, 1, 3).translate(0, 0.5, 0), p = blade.attributes.position
  for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * (1 - p.getY(i) * 0.85))
  const time = { value: 0 }, m = new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide, roughness: 0.9 })
  m.onBeforeCompile = (s) => {
    s.uniforms.time = time
    s.vertexShader = "uniform float time;\n" + s.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
      vec3 at = instanceMatrix[3].xyz; float bend = position.y * position.y;
      transformed.x += bend * (0.25 * sin(time * 1.6 + at.x * 0.5 + at.z * 0.3) + 0.1 * sin(time * 4.1 + at.z));`)
  }
  const mesh = new THREE.InstancedMesh(blade, m, count), r = random(seed), o = new THREE.Object3D(), c = new THREE.Color()
  for (let i = 0; i < count; i++) {
    const a = r() * 6.283, d = Math.sqrt(clear * clear + r() * (radius * radius - clear * clear)), x = Math.cos(a) * d, z = Math.sin(a) * d
    const patch = THREE.MathUtils.smoothstep(noise(x / 4 + 9, z / 4), 0.3, 0.65)
    o.position.set(x, land.heightAt(x, z) - 0.02, z); o.rotation.set((r() - 0.5) * 0.5, r() * 6.283, (r() - 0.5) * 0.5)
    o.scale.set(1, tall * (0.35 + r() * 0.8) * (0.25 + patch), 1); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix)
    mesh.setColorAt(i, c.set(0xffffff).multiplyScalar(0.65 + r() * 0.6))
  }
  mesh.receiveShadow = true
  mesh.name = "grass"
  mesh.onBeforeRender = () => { time.value = performance.now() / 1000 }
  return mesh
}

export function stones(land, { count = 60, radius = 45, clear = 4, big = 0.9, color = 0x8a847a, seed = 5 } = {}) {
  const g = new THREE.IcosahedronGeometry(1, 2), p = g.attributes.position
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 0.72 + 0.5 * rough(x * 1.4 + 5, y * 1.4 + z * 1.1, 3); p.setXYZ(i, x * k, y * k * 0.75, z * k) }
  g.computeVertexNormals()
  const mesh = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color, roughness: 0.95, bumpMap: grain(seed, 2), bumpScale: 2 }), count), r = random(seed), o = new THREE.Object3D()
  for (let i = 0; i < count; i++) {
    const a = r() * 6.283, d = clear + Math.sqrt(r()) * (radius - clear), x = Math.cos(a) * d, z = Math.sin(a) * d, s = big * (0.15 + 0.85 * r() ** 3)
    o.position.set(x, land.heightAt(x, z) + s * 0.15, z); o.rotation.set(r() * 0.5, r() * 6.283, r() * 0.5); o.scale.set(s, s * (0.7 + r() * 0.5), s); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix)
  }
  mesh.castShadow = mesh.receiveShadow = true
  mesh.name = "stones"
  return mesh
}

// Broken walls with window holes, column rows and fallen blocks. `walls` are flat boxes { x, z, w, d, turn, top } for collisions.
export function ruins(land, { count = 8, radius = 24, clear = 7, color = 0xb0a48f, seed = 7 } = {}) {
  const r = random(seed), blocks = [], drums = [], walls = [], o = new THREE.Object3D()
  const place = (list, x, y, z, sx, sy, sz, ry, tip = 0) => { o.position.set(x, y, z); o.rotation.set(tip, ry, tip * 0.6); o.scale.set(sx, sy, sz); o.updateMatrix(); list.push(o.matrix.clone()) }
  for (let k = 0; k < count; k++) {
    const a = (k / count) * 6.283 + (r() - 0.5) * 0.5, d = clear + (radius - clear) * (0.15 + 0.85 * r()), x = Math.cos(a) * d, z = Math.sin(a) * d
    const turn = Math.round(r() * 4) * (Math.PI / 4) + (r() - 0.5) * 0.2, cos = Math.cos(turn), sin = Math.sin(turn), y = land.heightAt(x, z) - 0.15
    if (k % 3 === 2) {
      const n = 3 + Math.floor(r() * 3)
      for (let i = 0; i < n; i++) {
        const u = (i - (n - 1) / 2) * 2.3, cx = x + cos * u, cz = z - sin * u, h = 1 + Math.floor(r() * 5), base = land.heightAt(cx, cz) - 0.1
        place(blocks, cx, base + 0.15, cz, 1.1, 0.3, 1.1, turn)
        for (let j = 0; j < h; j++) place(drums, cx + (r() - 0.5) * 0.04, base + 0.3 + (j + 0.5) * 0.7, cz, 0.4 - j * 0.012, 0.7, 0.4 - j * 0.012, r() * 3)
        if (h > 4) place(blocks, cx, base + 0.3 + h * 0.7 + 0.14, cz, 1.05, 0.28, 1.05, turn)
        walls.push({ x: cx, z: cz, w: 0.9, d: 0.9, turn, top: base + 0.3 + h * 0.7 })
      }
      continue
    }
    const long = 4 + Math.floor(r() * 5), rows = 6 + Math.floor(r() * 4), bw = 0.92, bh = 0.46, hole = 1 + Math.floor(r() * (long - 2)), lean = r() * 5
    let top = 0
    for (let i = 0; i < long; i++) {
      const upto = Math.max(1, Math.round(rows * (0.3 + 0.9 * noise(i * 0.55 + lean, k * 3.1))))
      for (let j = 0; j < upto; j++) {
        if (i === hole && j > 1 && j < 5) continue
        const u = (i - (long - 1) / 2) * bw + (j % 2 ? bw / 2 : 0)
        place(blocks, x + cos * u, y + (j + 0.5) * bh, z - sin * u, bw * 0.985, bh * 0.97, 0.62 + (r() - 0.5) * 0.08, turn + (r() - 0.5) * 0.02)
        top = Math.max(top, y + (j + 1) * bh)
      }
    }
    walls.push({ x, z, w: long * bw + 0.4, d: 0.75, turn, top })
    for (let i = 0; i < 9; i++) { const u = (r() - 0.5) * long * 1.3, v = (0.7 + r() * 1.6) * (r() < 0.5 ? -1 : 1), bx = x + cos * u + sin * v, bz = z - sin * u + cos * v, s = 0.35 + r() * 0.6; place(blocks, bx, land.heightAt(bx, bz) + 0.12 * s, bz, 0.9 * s, 0.46 * s, 0.6 * s, r() * 3, (r() - 0.5) * 0.7) }
  }
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.94, bumpMap: grain(seed, 1), bumpScale: 1.1 }), group = new THREE.Group(), tint = new THREE.Color()
  const box = new THREE.BoxGeometry(1, 1, 1, 3, 3, 3), p = box.attributes.position // knock the corners off the blocks
  for (let i = 0; i < p.count; i++) { const v = new THREE.Vector3().fromBufferAttribute(p, i), e = [v.x, v.y, v.z].filter((q) => Math.abs(q) > 0.49).length; if (e > 1) p.setXYZ(i, ...v.multiplyScalar(e === 3 ? 0.93 : 0.97).toArray()) }
  box.computeVertexNormals()
  for (const [geo, list] of [[box, blocks], [new THREE.CylinderGeometry(1, 1, 0.98, 18), drums]]) {
    const mesh = new THREE.InstancedMesh(geo, m, list.length)
    list.forEach((q, i) => { mesh.setMatrixAt(i, q); mesh.setColorAt(i, tint.set(0xffffff).multiplyScalar(0.72 + r() * 0.4)) })
    mesh.castShadow = mesh.receiveShadow = true
    group.add(mesh)
  }
  group.name = "ruins"
  return { group, walls }
}

// Pushes a round body out of the boxes. Returns true when it touched one. pos needs x, y, z.
export function keepOut(pos, walls, radius = 0.35) {
  let hit = false
  for (const w of walls) {
    if (pos.y > w.top) continue
    const c = Math.cos(w.turn), s = Math.sin(w.turn), dx = pos.x - w.x, dz = pos.z - w.z
    let u = dx * c - dz * s, v = dx * s + dz * c
    const a = w.w / 2 + radius, b = w.d / 2 + radius
    if (Math.abs(u) >= a || Math.abs(v) >= b) continue
    if (a - Math.abs(u) < b - Math.abs(v)) u = Math.sign(u || 1) * a; else v = Math.sign(v || 1) * b
    pos.x = w.x + u * c + v * s; pos.z = w.z - u * s + v * c; hit = true
  }
  return hit
}
