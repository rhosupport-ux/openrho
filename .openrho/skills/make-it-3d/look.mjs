#!/usr/bin/env node
// Look at your 3D page the way a person does, and get it in words too.
//   node look.mjs                                   pictures at 0.5, 2 and 5 seconds
//   node look.mjs --at 1,2,3 --do "1 move 640 360" --do "2 hold KeyW 1.5" --do "4 press KeyR" --do "5 fire 0.5" --do "5 turn 300 0"
// Writes look.png (all pictures side by side, numbered) and look-1.png ... Prints errors, what changed, and where things stand.
// Page time is stepped, not real: second 3 is second 3, even on a slow computer. Actions: move x y | click x y | press Key |
// hold Key seconds | fire seconds | turn dx dy. The picture is 1280 x 720.
import { createServer } from "node:http"
import { readFileSync, statSync, writeFileSync } from "node:fs"
import { extname, join, normalize } from "node:path"
import { chromium } from "playwright-core"

// Page time: performance.now, Date, timers and frames only move when __step(ms) is called.
export const CLOCK = `(() => { let now = 0, id = 1; const frames = new Map(), timers = new Map(), base = Date.now(), D = Date
  performance.now = () => now; window.Date = class extends D { constructor(...a) { a.length ? super(...a) : super(base + now) } static now() { return base + now } }
  window.requestAnimationFrame = (f) => (frames.set(++id, f), id); window.cancelAnimationFrame = (i) => frames.delete(i)
  window.setTimeout = (f, ms = 0, ...a) => (timers.set(++id, { f, a, at: now + (+ms || 0) }), id); window.setInterval = (f, ms = 0, ...a) => (timers.set(++id, { f, a, at: now + Math.max(4, +ms || 0), every: Math.max(4, +ms || 0) }), id)
  window.clearTimeout = window.clearInterval = (i) => timers.delete(i)
  const run = (f, a) => { try { typeof f === "function" && f(...a) } catch (e) { reportError(e) } }
  window.__step = (ms) => { now += ms; for (const [i, t] of [...timers].sort((a, b) => a[1].at - b[1].at)) while (timers.has(i) && t.at <= now) { if (t.every) t.at += t.every; else timers.delete(i); run(t.f, t.a) }
    const list = [...frames.values()]; frames.clear(); for (const f of list) run(f, [now]) }
  // No real mouse lock in a window nobody sees: say yes, so the page plays as it would for a person.
  let held = null; Object.defineProperty(Document.prototype, "pointerLockElement", { get: () => held, configurable: true })
  const told = () => document.dispatchEvent(new Event("pointerlockchange")); Element.prototype.requestPointerLock = function () { held = this; told(); return Promise.resolve() }; Document.prototype.exitPointerLock = () => { held = null; told() }
  window.__turn = (x, y) => { const o = { movementX: x, movementY: y, clientX: 640, clientY: 360, bubbles: true }, to = held || document.elementFromPoint(640, 360) || document.body
    for (const [K, n] of [[PointerEvent, "pointermove"], [MouseEvent, "mousemove"]]) { const e = new K(n, o); if (e.movementX !== x) Object.defineProperties(e, { movementX: { value: x }, movementY: { value: y } }); to.dispatchEvent(e) } } })()`

export function serve(folder) {
  const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".glb": "model/gltf-binary", ".wasm": "application/wasm" }
  const s = createServer((q, r) => { const f = join(folder, normalize(decodeURIComponent(q.url.split("?")[0]))); const p = /[\\/]$/.test(f) ? f + "index.html" : f; if (!statSync(p, { throwIfNoEntry: false })?.isFile()) return r.writeHead(404).end(); r.writeHead(200, { "content-type": types[extname(p)] || "application/octet-stream" }).end(readFileSync(p)) })
  return new Promise((ok) => s.listen(0, "127.0.0.1", () => ok({ url: `http://127.0.0.1:${s.address().port}/`, close: () => s.close() })))
}

export async function browser() {
  const args = ["--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--mute-audio", "--autoplay-policy=no-user-gesture-required"], tries = [{ executablePath: process.env.CHROMIUM_PATH }, { channel: "chrome" }, { channel: "msedge" }, {}]
  for (const t of tries) if (!("executablePath" in t) || t.executablePath) try { return await chromium.launch({ ...t, args }) } catch {}
  throw new Error("No Chrome or Edge found. Run: npx playwright-core install chromium-headless-shell")
}

export async function act(page, line) {
  const [what, a, b] = line
  if (what === "move") await page.mouse.move(+a, +b, { steps: 4 })
  else if (what === "click") await page.mouse.click(+a, +b)
  else if (what === "press") { await page.keyboard.down(a); return { in: 80, end: () => page.keyboard.up(a) } }
  else if (what === "hold") { await page.keyboard.down(a); return { in: b * 1000, end: () => page.keyboard.up(a) } }
  else if (what === "fire") { await page.mouse.down(); return { in: a * 1000, end: () => page.mouse.up() } }
  else if (what === "turn") await page.evaluate(([x, y]) => __turn(x, y), [+a, +b])
  else console.log(`unknown action: ${what}`)
}

const REPORT = `(() => { const s = window.__stage; if (!s) return null; let more = 0; const all = [1e9, -1e9, 1e9, -1e9], out = [], V = s.camera.position.constructor, B = window.__Box3, cam = s.camera; s.scene.updateMatrixWorld(true); cam.updateMatrixWorld()
  const corner = new V(), size = (o) => { let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], any = false
    o.traverseVisible((m) => { if (!m.geometry?.attributes?.position || m.material?.opacity === 0 || m.material?.visible === false) return; m.geometry.boundingBox || m.geometry.computeBoundingBox(); if (m.isInstancedMesh && !m.boundingBox) m.computeBoundingBox(); const b = m.isInstancedMesh ? m.boundingBox : m.geometry.boundingBox; if (!b || b.isEmpty()) return
      for (let i = 0; i < 8; i++) { corner.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(m.matrixWorld); any = true; ["x", "y", "z"].forEach((k, j) => { lo[j] = Math.min(lo[j], corner[k]); hi[j] = Math.max(hi[j], corner[k]) }) } }); return any && { lo, hi } }
  const row = (o, depth) => { if (out.length >= 45) { more++; return } if (["sky", "touch box"].includes(o.name) || o.isLight || o.isCamera) return; const b = size(o); if (!b) { if (o.name) out.push("  ".repeat(depth) + o.name + ": nothing to see in it"); return }
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, behind = 0; for (let i = 0; i < 8; i++) { corner.set(i & 1 ? b.hi[0] : b.lo[0], i & 2 ? b.hi[1] : b.lo[1], i & 4 ? b.hi[2] : b.lo[2]).applyMatrix4(cam.matrixWorldInverse); if (corner.z > -cam.near) { behind++; continue } corner.applyMatrix4(cam.projectionMatrix); const x = (corner.x + 1) * 640, y = (1 - corner.y) * 360; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
    // The land and what grows on it is not the piece: counting it made the size line always say 100 % and never TOO SMALL.
    if (!depth && !behind && !["land", "grass", "stones", "ruins"].includes(o.name)) all.splice(0, 4, Math.min(all[0], x0), Math.max(all[1], x1), Math.min(all[2], y0), Math.max(all[3], y1))
    const f = (n) => +n.toFixed(2), off = behind === 8 || x1 < 0 || x0 > 1280 || y1 < 0 || y0 > 720
    out.push("  ".repeat(depth) + (o.name || o.type) + ": " + b.hi.map((h, i) => f(h - b.lo[i])).join(" x ") + " m, from " + f(b.lo[1]) + " up to " + f(b.hi[1]) + ", middle x " + f((b.lo[0] + b.hi[0]) / 2) + " z " + f((b.lo[2] + b.hi[2]) / 2) + (off ? ", OUT OF THE PICTURE" : behind ? ", around the camera" : (y0 < -4 || y1 > 724 || x0 < -4 || x1 > 1284 ? ", CUT OFF at the " + [y0 < -4 && "top", y1 > 724 && "bottom", x0 < -4 && "left", x1 > 1284 && "right"].filter(Boolean).join(" and ") : "") + ", in the picture " + Math.round(x0) + ".." + Math.round(x1) + " across, " + Math.round(y0) + ".." + Math.round(y1) + " down"))
    if (depth < 2) for (const c of o.children) if (c.name) row(c, depth + 1) }
  for (const o of s.scene.children) row(o, 0); if (more) out.push("... and " + more + " more, not listed"); const i = s.renderer.info.render
  const wide = Math.round((all[1] - all[0]) / 12.8), high = Math.round((all[3] - all[2]) / 7.2)
  if (wide > 0) out.unshift("everything but the land fills " + high + " % of the height and " + wide + " % of the width" + (Math.max(wide, high) < 45 ? ": TOO SMALL, bring the camera closer" : ""))
  return { rows: out, triangles: i.triangles, calls: i.calls } })()`

if (process.argv[1]?.endsWith("look.mjs")) {
  const args = process.argv.slice(2), all = (n) => args.flatMap((a, i) => (a === n ? [args[i + 1]] : []))
  const at = (all("--at")[0] || "0.5,2,5").split(",").map(Number).sort((a, b) => a - b).slice(0, 9)
  const todo = all("--do").map((l) => l.trim().split(/\s+/)).map(([t, ...line]) => ({ t: +t * 1000, line })).sort((a, b) => a.t - b.t)
  const web = await serve(process.cwd()), b = await browser(), page = await b.newPage({ viewport: { width: 1280, height: 720 } }), wrong = new Set()
  page.on("pageerror", (e) => wrong.add("ERROR " + (e.stack || e.message).split("\n").slice(0, 3).join(" ").replaceAll(web.url, "")))
  page.on("console", (m) => { if (["error", "warning"].includes(m.type()) && !/GPU stall|GL Driver|favicon|404/.test(m.text())) wrong.add(m.type() + ": " + m.text().slice(0, 400)) })
  page.on("response", (r) => { if (r.status() >= 400 && !r.url().includes("favicon")) wrong.add(`not found: ${r.url().replace(web.url, "")}`) })
  await page.addInitScript(CLOCK)
  await page.goto(web.url, { waitUntil: "load" }); await page.waitForTimeout(300)
  const shots = [], ends = []; let now = 0, ms = 0, frames = 0
  for (const mark of at) {
    while (now < mark * 1000 - 1) {
      while (todo.length && todo[0].t <= now) { const e = await act(page, todo.shift().line); if (e) ends.push({ at: now + e.in, end: e.end }) }
      for (let i = ends.length; i--;) if (ends[i].at <= now) await ends.splice(i, 1)[0].end()
      const t0 = Date.now(); await page.evaluate(() => __step(1000 / 30)); ms += Date.now() - t0; frames++; now += 1000 / 30
    }
    shots.push({ mark, png: await page.screenshot({ path: `look-${shots.length + 1}.png` }) })
  }
  const report = await page.evaluate(REPORT).catch((e) => ({ rows: ["no report: " + e.message], triangles: 0, calls: 0 }))
  const lab = await b.newPage()
  const seen = await lab.evaluate(async (list) => {
    const imgs = await Promise.all(list.map((s) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = "data:image/png;base64," + s.data })))
    const cols = Math.min(imgs.length, imgs.length === 4 ? 2 : 3), w = cols === 1 ? 1280 : 640, h = (w * 9) / 16, c = document.createElement("canvas"); c.width = cols * w; c.height = Math.ceil(imgs.length / cols) * h
    const x = c.getContext("2d"), words = []; let before = null
    imgs.forEach((im, i) => { const px = (i % cols) * w, py = Math.floor(i / cols) * h; x.drawImage(im, px, py, w, h); x.fillStyle = "#000a"; x.fillRect(px, py, 92, 26); x.fillStyle = "#fff"; x.font = "16px sans-serif"; x.fillText(`${i + 1}: ${list[i].mark} s`, px + 8, py + 18)
      const s = document.createElement("canvas"); s.width = 160; s.height = 90; const g = s.getContext("2d"); g.drawImage(im, 0, 0, 160, 90); const d = g.getImageData(0, 0, 160, 90).data; let dark = 0, white = 0, sum = 0, moved = 0, x0 = 160, x1 = 0, y0 = 90, y1 = 0; const cols8 = {}
      for (let k = 0; k < d.length; k += 4) { const l = 0.21 * d[k] + 0.72 * d[k + 1] + 0.07 * d[k + 2], q = (k / 4) % 160, v = Math.floor(k / 640); sum += l; if (l < 14) dark++; if (l > 246) white++; const n = [d[k], d[k + 1], d[k + 2]].map((z) => (Math.round(z / 36) * 36 > 255 ? 255 : Math.round(z / 36) * 36).toString(16).padStart(2, "0")).join(""); cols8[n] = (cols8[n] || 0) + 1
        if (before && Math.abs(d[k] - before[k]) + Math.abs(d[k + 1] - before[k + 1]) + Math.abs(d[k + 2] - before[k + 2]) > 30) { moved++; x0 = Math.min(x0, q); x1 = Math.max(x1, q); y0 = Math.min(y0, v); y1 = Math.max(y1, v) } }
      const n = d.length / 4, pc = (z) => Math.round((z / n) * 100) + " %"
      words.push(`${i + 1} (${list[i].mark} s): brightness ${Math.round((sum / n / 255) * 100)} %, near black ${pc(dark)}, burnt white ${pc(white)}, most seen #${Object.entries(cols8).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([c, k]) => c + " " + pc(k)).join(", #")}` + (before ? `; changed since the last ${pc(moved)}` + (moved ? ` (x ${x0 * 8}..${x1 * 8}, y ${y0 * 8}..${y1 * 8})` : ": NOTHING MOVED") : "")); before = d })
    return { sheet: c.toDataURL("image/png").split(",")[1], words }
  }, shots.map((s) => ({ mark: s.mark, data: s.png.toString("base64") })))
  writeFileSync("look.png", Buffer.from(seen.sheet, "base64"))
  await b.close(); web.close()
  console.log(wrong.size ? [...wrong].join("\n") : "no errors"); console.log(seen.words.join("\n"))
  if (report) console.log(`${report.triangles} triangles, ${report.calls} draw calls\nAt the last picture:\n${report.rows.join("\n")}`)
  console.log("Now open look.png and look at it.")
  process.exit(wrong.size && [...wrong].some((w) => w.startsWith("ERROR")) ? 1 : 0)
}
