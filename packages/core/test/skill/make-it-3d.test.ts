import { describe, expect, mock, test } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"

// three (MIT) is not a dependency of this repo: the kits run in a browser with it. This is the smallest stand-in for the
// parts of three the kits touch, so that the kits' own code can be run here.
class Vector3 {
  x: number
  y: number
  z: number
  constructor(x = 0, y = 0, z = 0) {
    this.x = x
    this.y = y
    this.z = z
  }
  set(x: number, y: number, z: number) {
    this.x = x
    this.y = y
    this.z = z
    return this
  }
  copy(v: Vector3) {
    return this.set(v.x, v.y, v.z)
  }
  clone() {
    return new Vector3(this.x, this.y, this.z)
  }
  setScalar(s: number) {
    return this.set(s, s, s)
  }
  lengthSq() {
    return this.x ** 2 + this.y ** 2 + this.z ** 2
  }
  length() {
    return Math.sqrt(this.lengthSq())
  }
  normalize() {
    const length = this.length() || 1
    return this.set(this.x / length, this.y / length, this.z / length)
  }
  multiplyScalar(s: number) {
    return this.set(this.x * s, this.y * s, this.z * s)
  }
  addScaledVector(v: Vector3, s: number) {
    return this.set(this.x + v.x * s, this.y + v.y * s, this.z + v.z * s)
  }
  add(v: Vector3) {
    return this.set(this.x + v.x, this.y + v.y, this.z + v.z)
  }
  sub(v: Vector3) {
    return this.set(this.x - v.x, this.y - v.y, this.z - v.z)
  }
  dot(v: Vector3) {
    return this.x * v.x + this.y * v.y + this.z * v.z
  }
  crossVectors(a: Vector3, b: Vector3) {
    return this.set(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x)
  }
  applyAxisAngle() {
    return this
  }
  toArray() {
    return [this.x, this.y, this.z]
  }
}

class Vector2 {
  x: number
  y: number
  constructor(x = 0, y = 0) {
    this.x = x
    this.y = y
  }
  set(x: number, y: number) {
    this.x = x
    this.y = y
    return this
  }
}

class Object3D {
  static DEFAULT_UP = new Vector3(0, 1, 0)
  position = new Vector3()
  rotation = new Vector3()
  scale = new Vector3(1, 1, 1)
  children: Object3D[] = []
  parent: Object3D | null = null
  userData: Record<string, unknown> = {}
  visible = true
  name = ""
  castShadow = false
  receiveShadow = false
  add(...nodes: Object3D[]) {
    for (const node of nodes) {
      node.parent = this
      this.children.push(node)
    }
    return this
  }
  remove(node: Object3D) {
    const at = this.children.indexOf(node)
    if (at >= 0) this.children.splice(at, 1)
    return this
  }
  traverse(fn: (node: Object3D) => void) {
    fn(this)
    for (const child of this.children) child.traverse(fn)
  }
  traverseVisible(fn: (node: Object3D) => void) {
    if (!this.visible) return
    fn(this)
    for (const child of this.children) child.traverseVisible(fn)
  }
  updateMatrixWorld() {}
  getWorldPosition(v: Vector3) {
    return v.copy(this.position)
  }
  lookAt() {}
}

class Mesh extends Object3D {
  geometry: object
  material: object
  constructor(geometry: object, material: object) {
    super()
    this.geometry = geometry
    this.material = material
  }
}
class Line extends Mesh {}
class Group extends Object3D {}
class Camera extends Object3D {
  fov = 40
  aspect = 1
  near = 0.05
}
class PointLight extends Object3D {
  intensity: number
  constructor(
    public color: number,
    intensity: number,
    public distance: number,
  ) {
    super()
    this.intensity = intensity
  }
}

class Material {
  [key: string]: unknown
  constructor(options: Record<string, unknown> = {}) {
    Object.assign(this, options)
  }
}
class MeshStandardMaterial extends Material {}
class MeshBasicMaterial extends Material {}
class LineBasicMaterial extends Material {}
class MeshPhysicalMaterial extends Material {}

class Geometry {
  attributes: Record<string, unknown> = {}
  setFromPoints() {
    return this
  }
  dispose() {}
}
class BufferGeometry extends Geometry {}
class BoxGeometry extends Geometry {}
class CylinderGeometry extends Geometry {}
class CapsuleGeometry extends Geometry {}
class IcosahedronGeometry extends Geometry {}
class SphereGeometry extends Geometry {}
class TorusGeometry extends Geometry {}
class PlaneGeometry extends Geometry {}

let shot: { object: Object3D; point: Vector3 } | null = null
class Raycaster {
  far = Infinity
  private at = new Vector2()
  ray = { at: (distance: number, v: Vector3) => v.set(0, 0, -distance) }
  setFromCamera(at: Vector2) {
    this.at.set(at.x, at.y)
  }
  intersectObject(thing: Object3D) {
    return Math.abs(this.at.x) <= 1 && Math.abs(this.at.y) <= 1 ? [{ object: thing, point: new Vector3() }] : []
  }
  intersectObjects() {
    return shot ? [shot] : []
  }
}

const MathUtils = {
  clamp: (value: number, low: number, high: number) => Math.min(high, Math.max(low, value)),
  smoothstep: (x: number, low: number, high: number) => {
    const t = Math.min(1, Math.max(0, (x - low) / (high - low)))
    return t * t * (3 - 2 * t)
  },
  lerp: (a: number, b: number, t: number) => a + (b - a) * t,
  degToRad: (degrees: number) => (degrees * Math.PI) / 180,
}

mock.module("three", () => ({
  Vector2,
  Vector3,
  Object3D,
  Mesh,
  Line,
  Group,
  Camera,
  PointLight,
  Raycaster,
  MeshStandardMaterial,
  MeshBasicMaterial,
  LineBasicMaterial,
  MeshPhysicalMaterial,
  BufferGeometry,
  BoxGeometry,
  CylinderGeometry,
  CapsuleGeometry,
  IcosahedronGeometry,
  SphereGeometry,
  TorusGeometry,
  PlaneGeometry,
  MathUtils,
  DoubleSide: 2,
}))

const folder = path.resolve(import.meta.dir, "../../../../.openrho/skills/make-it-3d")
const player = await import(pathToFileURL(path.join(folder, "kits/player.js")).href)
const moves = await import(pathToFileURL(path.join(folder, "kits/moves.js")).href)

type Handler = (event: Record<string, unknown>) => void
class FakeDom {
  handlers = new Map<string, Handler[]>()
  addEventListener(type: string, fn: Handler) {
    const list = this.handlers.get(type) ?? []
    list.push(fn)
    this.handlers.set(type, list)
  }
  fire(type: string, event: Record<string, unknown> = {}) {
    for (const fn of this.handlers.get(type) ?? []) fn(event)
  }
}

const fire = (event: Event) => (globalThis as unknown as { dispatchEvent(event: Event): boolean }).dispatchEvent(event)

describe("the make-it-3d kits", () => {
  test("a tap on a phone keeps the piece falling", () => {
    Object.assign(globalThis, { innerWidth: 1280, innerHeight: 720 })
    const dom = new FakeDom()
    const over: boolean[] = []
    const stage = { camera: {}, renderer: { domElement: dom }, tick: () => {} }
    moves.pointing(stage, new Group(), (yes: boolean) => over.push(yes))
    dom.fire("pointerdown", { clientX: 640, clientY: 360, pointerType: "touch" })
    expect(over).toEqual([true])
    dom.fire("pointerleave", { clientX: 640, clientY: 360, pointerType: "touch" })
    expect(over).toEqual([true])
    dom.fire("pointerleave", { clientX: 640, clientY: 360, pointerType: "mouse" })
    expect(over).toEqual([true, false])
  })

  test("a hit hands onHit the person, so person.fall() works", () => {
    const stage = { scene: new Group(), camera: new Camera() }
    const target = player.person({})
    const me = { playing: true, down: true, keys: new Set<string>(), kick: 0, moving: 0 }
    let got: unknown = null
    const gun = player.weapon({
      stage,
      me,
      targets: () => [target.body],
      onHit: (_hit: unknown, who: { fall: () => void }) => {
        got = who
        who.fall()
      },
    })
    shot = { object: target.body.children[0]!, point: new Vector3() }
    gun.update(1)
    expect(got).toBe(target)
    expect(target.dead).toBe(true)
  })

  test("wind asked for before the first click starts when the sound wakes", () => {
    let sources = 0
    const param = (value = 0) => ({
      value,
      setValueAtTime: () => {},
      exponentialRampToValueAtTime: () => {},
    })
    const node = () => ({ connect: (to: unknown) => to })
    class FakeAudioContext {
      currentTime = 0
      sampleRate = 8000
      destination = {}
      createDynamicsCompressor = node
      createGain = () => ({ ...node(), gain: param(1) })
      createBuffer = (_channels: number, length: number) => ({ getChannelData: () => new Float32Array(length) })
      createBufferSource = () => {
        sources++
        return { ...node(), buffer: null, loop: false, start: () => {} }
      }
      createBiquadFilter = () => ({ ...node(), type: "", frequency: param(), Q: param() })
      createOscillator = () => ({ ...node(), type: "", frequency: param(), start: () => {}, stop: () => {} })
      resume = () => {}
    }
    Object.assign(globalThis, { AudioContext: FakeAudioContext })
    const ears = player.sound()
    ears.wind()
    fire(new Event("pointerdown"))
    expect(sources).toBe(1)
    ears.wind()
    expect(sources).toBe(1)
  })

  test("parts start at their homes, so fit and around see the finished piece", () => {
    const parts = [new Group(), new Group()]
    parts[1]!.position.y = 1
    const a = moves.assemble(parts, { from: 5 })
    expect([a.clock, a.together]).toEqual([0, false])
    expect(parts.map((part) => part.position.y)).toEqual([0, 1])
    expect(parts.map((part) => part.visible)).toEqual([false, false])
    a.close()
    a.update(0.1)
    expect(parts[1]!.position.y).toBe(6)
  })
})

const skill = (file: string) => path.join(folder, file)
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), "make-it-3d-"))

describe("the make-it-3d tools", () => {
  test("pack puts an imported picture and a picture named at run time into the one file", () => {
    const at = temp()
    try {
      fs.copyFileSync(skill("pack.mjs"), path.join(at, "pack.mjs"))
      fs.writeFileSync(
        path.join(at, "index.html"),
        '<!doctype html>\n<html><head><link rel="stylesheet" href="style.css"></head><body><script type="module" src="./main.js"></script></body></html>\n',
      )
      fs.writeFileSync(path.join(at, "main.js"), 'import tex from "./tex.png"\nconsole.log(tex)\n')
      fs.writeFileSync(path.join(at, "style.css"), "body { background: red }\n")
      fs.writeFileSync(path.join(at, "tex.png"), "PNGDATA")
      fs.mkdirSync(path.join(at, "node_modules/esbuild"), { recursive: true })
      fs.writeFileSync(
        path.join(at, "node_modules/esbuild/package.json"),
        JSON.stringify({ name: "esbuild", version: "0.0.0", type: "module", main: "index.js" }),
      )
      fs.writeFileSync(
        path.join(at, "node_modules/esbuild/index.js"),
        'import { writeFileSync } from "node:fs"\nexport async function build(options) { writeFileSync("esbuild-options.json", JSON.stringify(options)); return { outputFiles: [{ text: "const tex = \\"./tex.png\\"" }] } }\n',
      )
      const run = Bun.spawnSync({ cmd: ["node", "pack.mjs"], cwd: at, stdout: "pipe", stderr: "pipe" })
      const options = JSON.parse(fs.readFileSync(path.join(at, "esbuild-options.json"), "utf8"))
      expect(run.exitCode).toBe(0)
      expect(options.loader[".png"]).toBe("dataurl")
      const piece = fs.readFileSync(path.join(at, "piece.html"), "utf8")
      expect(piece).toContain("body { background: red }")
      expect(piece).toContain("data:image/png;base64," + Buffer.from("PNGDATA").toString("base64"))
    } finally {
      fs.rmSync(at, { recursive: true, force: true })
    }
  })

  test("start adds what is missing to a folder that already has a package.json, and keeps its own versions and kits", () => {
    if (process.platform === "win32") return
    const at = temp()
    try {
      fs.writeFileSync(
        path.join(at, "package.json"),
        JSON.stringify({ name: "my-existing-app", private: true, dependencies: { "left-pad": "1.3.0", three: "0.179.0" } }),
      )
      // Started once before, and changed since.
      fs.mkdirSync(path.join(at, "kits"))
      fs.writeFileSync(path.join(at, "kits/moves.js"), "// my change\n")
      fs.writeFileSync(path.join(at, "look.mjs"), "// mine too\n")
      const bin = path.join(at, "bin")
      fs.mkdirSync(bin)
      fs.writeFileSync(
        path.join(bin, "npm"),
        '#!/bin/sh\nfor p in three esbuild playwright-core; do mkdir -p "node_modules/$p"; printf \'{"name":"%s","version":"0.0.0","main":"index.js"}\' "$p" > "node_modules/$p/package.json"; : > "node_modules/$p/index.js"; done\n',
      )
      fs.chmodSync(path.join(bin, "npm"), 0o755)
      const run = Bun.spawnSync({
        cmd: ["node", skill("start.mjs"), at],
        cwd: at,
        env: { ...process.env, PATH: bin + path.delimiter + (process.env.PATH ?? "") },
        stdout: "pipe",
        stderr: "pipe",
      })
      expect(run.stderr.toString()).not.toContain("npm install failed")
      expect(run.exitCode).toBe(0)
      const pkg = JSON.parse(fs.readFileSync(path.join(at, "package.json"), "utf8"))
      expect(pkg.name).toBe("my-existing-app")
      expect(fs.readFileSync(path.join(at, "kits/moves.js"), "utf8")).toBe("// my change\n")
      expect(fs.readFileSync(path.join(at, "look.mjs"), "utf8")).toBe("// mine too\n")
      expect(fs.existsSync(path.join(at, "kits/stage.js"))).toBe(true)
      expect(pkg.dependencies).toMatchObject({
        "left-pad": "1.3.0",
        three: "0.179.0",
        esbuild: "0.25.10",
        "playwright-core": "1.55.1",
      })
    } finally {
      fs.rmSync(at, { recursive: true, force: true })
    }
  })

  test("start does not say ready when npm left the packages out", () => {
    if (process.platform === "win32") return
    const at = temp()
    try {
      fs.writeFileSync(path.join(at, "package.json"), JSON.stringify({ name: "my-existing-app" }))
      const bin = path.join(at, "bin")
      fs.mkdirSync(bin)
      fs.writeFileSync(path.join(bin, "npm"), "#!/bin/sh\nexit 0\n")
      fs.chmodSync(path.join(bin, "npm"), 0o755)
      const run = Bun.spawnSync({
        cmd: ["node", skill("start.mjs"), at],
        cwd: at,
        env: { ...process.env, PATH: bin + path.delimiter + (process.env.PATH ?? "") },
        stdout: "pipe",
        stderr: "pipe",
      })
      expect(run.exitCode).toBe(1)
      expect(run.stdout.toString()).not.toContain("ready")
      expect(run.stderr.toString()).toContain("three, esbuild or playwright-core is not there")
    } finally {
      fs.rmSync(at, { recursive: true, force: true })
    }
  })
})
