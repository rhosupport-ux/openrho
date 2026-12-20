#!/usr/bin/env node
// Design QA for a living background, judged the way a person sees it: on a 390 px phone with a finger and tilt.
// usage: node qa.mjs <index.html | folder> [--shots <folder>] [--json]
// Checks: hero-moves, touch, tilt (warning), reduced-motion, offscreen, phone-cost, overflow, errors.
// Page time runs on a fake clock and Math.random is seeded, so "did it move" and "did a finger change it" compare the same
// moment of two runs instead of guessing through machine load. Needs Playwright (set PLAYWRIGHT_MODULE to its path if it
// is not installed where this file can import it) and Chromium (CHROMIUM_PATH, or Playwright's own browser).
import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"

const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }
const LIMITS = { moved: 0.01, still: 0.003, touch: 0.004, canvasPixels: 2.2e6, longFrames: 3, busyPerSecond: 0.5, offscreenBusy: 0.12 }

export async function loadChromium() {
  const names = [process.env.PLAYWRIGHT_MODULE, "playwright", "playwright-core", "@playwright/test"].filter(Boolean)
  for (const name of names) {
    try {
      const mod = await import(existsSync(name) ? pathToFileURL(name).href : name)
      const chromium = mod.chromium || (mod.default && mod.default.chromium)
      if (chromium) return chromium
    } catch {}
  }
  const local = createRequire(join(process.cwd(), "qa.cjs"))
  for (const name of ["playwright", "playwright-core", "@playwright/test"]) {
    try { return local(name).chromium } catch {}
  }
  throw new Error("Playwright is not installed here. Install it (npm i -D playwright) or set PLAYWRIGHT_MODULE to its path.")
}

const SEED = `(() => { let a = 1234567; Math.random = function () { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  window.__qaLong = 0; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.blockingDuration > 0) window.__qaLong++; })
  .observe({ type: "long-animation-frame", buffered: true }); } catch {} })()`

async function diff(lab, a, b) {
  return lab.evaluate(async ([a, b]) => {
    const load = (s) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = "data:image/png;base64," + s })
    const [ia, ib] = await Promise.all([load(a), load(b)])
    const w = 160, h = Math.round((ia.height * 160) / ia.width)
    const px = (i) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d"); x.drawImage(i, 0, 0, w, h); return x.getImageData(0, 0, w, h).data }
    const da = px(ia), db = px(ib); let changed = 0
    for (let k = 0; k < da.length; k += 4) if (Math.abs(da[k] - db[k]) + Math.abs(da[k + 1] - db[k + 1]) + Math.abs(da[k + 2] - db[k + 2]) > 24) changed++
    return changed / (w * h)
  }, [a.toString("base64"), b.toString("base64")])
}

async function strip(lab, frames) {
  const data = await lab.evaluate(async (frames) => {
    const imgs = await Promise.all(frames.map((s) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = "data:image/png;base64," + s })))
    const w = 260, h = Math.round((imgs[0].height * w) / imgs[0].width), c = document.createElement("canvas")
    c.width = imgs.length * (w + 8) - 8; c.height = h; const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height)
    imgs.forEach((i, k) => x.drawImage(i, k * (w + 8), 0, w, h))
    return c.toDataURL("image/jpeg", 0.8).split(",")[1]
  }, frames.map((f) => f.toString("base64")))
  return Buffer.from(data, "base64")
}

// One run on the fake clock. `act(page, cdp)` happens at 0.5 s; screenshots are taken at each of `marks` (ms of page time).
const NO_MOUSE = `["mousemove","mouseover","mouseout","mouseenter","mouseleave","mousedown","mouseup"].forEach((t) =>
  window.addEventListener(t, (e) => e.stopImmediatePropagation(), true));
  document.addEventListener("DOMContentLoaded", () => { const s = document.createElement("style");
    s.textContent = "html,body{touch-action:none!important;overscroll-behavior:none!important}"; document.head.appendChild(s) })`

async function frozenRun(browser, url, { reduced = false, freezeCss = true, act = null, marks = [3000], realWait = 0, mouse = false } = {}) {
  const context = await browser.newContext({ ...PHONE, reducedMotion: reduced ? "reduce" : "no-preference" })
  const page = await context.newPage()
  const errors = []
  page.on("pageerror", (e) => errors.push(e.message.slice(0, 200)))
  await page.addInitScript(SEED)
  // A finger drag on a phone sends touch and pointer events, never hover; Chrome's emulation adds mouse events, so drop them.
  if (!mouse) await page.addInitScript(NO_MOUSE)
  // An installed clock still follows real time; pause it so only runFor moves page time.
  await page.clock.install({ time: new Date("2026-06-01T12:00:00Z") })
  await page.clock.pauseAt(new Date("2026-06-01T12:00:01Z"))
  await page.goto(url, { waitUntil: "load" })
  const cdp = await context.newCDPSession(page)
  if (freezeCss) { await cdp.send("Animation.enable"); await cdp.send("Animation.setPlaybackRate", { playbackRate: 0 }) }
  await page.clock.runFor(500)
  const first = await page.screenshot()
  let used = 500
  if (act) used += await act(page, cdp)
  if (realWait) await page.waitForTimeout(realWait)
  const shots = []
  for (const mark of marks) {
    if (mark > used) { await page.clock.runFor(mark - used); used = mark }
    await page.evaluate(() => window.scrollTo(0, 0))
    shots.push(await page.screenshot())
  }
  await context.close()
  return { first, last: shots[shots.length - 1], shots, errors }
}

async function touchDrag(page, cdp) {
  const pts = [[200, 520], [230, 480], [260, 440], [290, 400], [310, 370], [300, 340]]
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: pts[0][0], y: pts[0][1] }] })
  for (const [x, y] of pts.slice(1)) { await page.clock.runFor(16); await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y }] }) }
  await page.clock.runFor(16); await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  return 16 * pts.length
}

async function tilt(page) {
  const angles = [[45, 0], [52, 10], [60, 20], [64, 26], [66, 28]]
  for (const [beta, gamma] of angles) {
    await page.evaluate(([beta, gamma]) => window.dispatchEvent(new DeviceOrientationEvent("deviceorientation", { alpha: 0, beta, gamma })), [beta, gamma])
    await page.clock.runFor(60)
  }
  return 60 * angles.length
}

async function hover(page) {
  for (let i = 0; i < 6; i++) { await page.mouse.move(150 + i * 30, 500 - i * 30); await page.clock.runFor(16) }
  return 96
}

// Real time: what the phone pays per second, and whether the work stops when the hero leaves the screen.
// The copy over the moving art: hide the text, then read what sits behind each text line at a few moments.
// The text must hold its contrast against the worst 5% of those pixels (the brightest behind light text, the
// darkest behind dark text): 4.5:1 for body text, 3:1 for large text (24 px, or 18.66 px bold).
async function contrastRun(browser, lab, url) {
  const context = await browser.newContext(PHONE)
  const page = await context.newPage()
  await page.addInitScript(SEED)
  await page.clock.install({ time: new Date("2026-06-01T12:00:00Z") })
  await page.clock.pauseAt(new Date("2026-06-01T12:00:01Z"))
  await page.goto(url, { waitUntil: "load" })
  const texts = await page.evaluate(() => {
    const out = []
    for (const el of document.querySelectorAll("h1,h2,h3,p,li,a,button,blockquote,figcaption,label,span")) {
      // Only the element's own words: a badge or an icon inside it has its own colours and is checked on its own.
      const own = [...el.childNodes].filter((n) => n.nodeType === 3 && /[\p{L}\p{N}]/u.test(n.textContent))
      if (!own.length) continue
      // The box of the glyphs themselves, not the element: a button's own corners are not behind its text.
      let box = null
      for (const n of own) { const q = document.createRange(); q.selectNodeContents(n)
        for (const b of q.getClientRects()) box = box ? { l: Math.min(box.l, b.left), t: Math.min(box.t, b.top), r: Math.max(box.r, b.right), b: Math.max(box.b, b.bottom) } : { l: b.left, t: b.top, r: b.right, b: b.bottom } }
      if (!box) continue
      const r = { x: box.l, y: box.t, width: box.r - box.l, height: box.b - box.t, bottom: box.b, top: box.t }, cs = getComputedStyle(el)
      if (r.width < 4 || r.height < 4 || r.bottom <= 0 || r.top >= innerHeight || cs.visibility === "hidden" || +cs.opacity === 0) continue
      const size = parseFloat(cs.fontSize), large = size >= 24 || (size >= 18.66 && +cs.fontWeight >= 700)
      out.push({ x: Math.max(0, r.x), y: Math.max(0, r.y), w: Math.min(r.width, innerWidth - r.x), h: Math.min(r.height, innerHeight - r.y),
        color: cs.color, large, text: own.map((n) => n.textContent).join(" ").trim().slice(0, 40) })
      if (out.length >= 12) break
    }
    const st = document.createElement("style")
    st.textContent = "*{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important;caret-color:transparent!important}"
    document.head.appendChild(st)
    return out
  })
  const worst = texts.map(() => 99), behind = texts.map(() => "")
  for (const step of [500, 1000, 1500]) {
    await page.clock.runFor(step)
    for (let i = 0; i < texts.length; i++) {
      const t = texts[i]
      if (t.w < 2 || t.h < 2) continue
      const shot = (await page.screenshot({ clip: { x: t.x, y: t.y, width: t.w, height: t.h }, scale: "css" })).toString("base64")
      const r = await lab.evaluate(async ([b64, color]) => {
        const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]) }
        const fg = color.match(/[\d.]+/g).slice(0, 3).map(Number)
        const img = new Image(); img.src = "data:image/png;base64," + b64; await img.decode()
        const c = document.createElement("canvas"); c.width = img.width; c.height = img.height
        const x = c.getContext("2d"); x.drawImage(img, 0, 0)
        const d = x.getImageData(0, 0, c.width, c.height).data, ls = []
        for (let i = 0; i < d.length; i += 12) ls.push(lum([d[i], d[i + 1], d[i + 2]]))
        ls.sort((a, b) => a - b)
        const lf = lum(fg), bg = lf > 0.5 ? ls[Math.floor(ls.length * 0.95)] : ls[Math.floor(ls.length * 0.05)]
        return { ratio: (Math.max(lf, bg) + 0.05) / (Math.min(lf, bg) + 0.05) }
      }, [shot, t.color])
      if (r.ratio < worst[i]) { worst[i] = r.ratio; behind[i] = `${(step === 500 ? 0.5 : step === 1000 ? 1.5 : 3)} s` }
    }
  }
  await context.close()
  return texts.map((t, i) => ({ ...t, ratio: worst[i], when: behind[i], need: t.large ? 3 : 4.5 }))
}

async function costRun(browser, url) {
  const context = await browser.newContext(PHONE)
  const page = await context.newPage()
  await page.addInitScript(SEED)
  await page.goto(url, { waitUntil: "load" })
  const cdp = await context.newCDPSession(page)
  await cdp.send("Performance.enable")
  const busy = async () => (await cdp.send("Performance.getMetrics")).metrics.find((m) => m.name === "TaskDuration").value
  await page.waitForTimeout(600)
  const b0 = await busy(), t0 = Date.now()
  await page.waitForTimeout(2000)
  const busyPerSecond = (await busy() - b0) / ((Date.now() - t0) / 1000)
  const view = await page.evaluate(() => {
    let canvasPixels = 0
    for (const c of document.querySelectorAll("canvas")) { const r = c.getBoundingClientRect(); if (r.width && r.height && r.bottom > 0 && r.top < innerHeight) canvasPixels += c.width * c.height }
    const costly = []
    for (const a of document.getAnimations()) {
      const kf = a.effect && a.effect.getKeyframes ? a.effect.getKeyframes() : []
      for (const k of kf) for (const p of Object.keys(k)) if (/^(filter|backdropFilter|boxShadow|width|height|top|left|right|bottom|margin|padding|inset)/.test(p)) costly.push(p)
    }
    return { canvasPixels, costly: [...new Set(costly)], longFrames: window.__qaLong || 0, overflow: document.documentElement.scrollWidth > innerWidth + 1, scrollable: document.documentElement.scrollHeight > innerHeight * 2 }
  })
  let offscreenBusy = null
  if (view.scrollable) {
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    await page.waitForTimeout(400)
    const o0 = await busy(), s0 = Date.now()
    await page.waitForTimeout(1500)
    offscreenBusy = (await busy() - o0) / ((Date.now() - s0) / 1000)
  }
  await context.close()
  return { busyPerSecond, offscreenBusy, ...view }
}

export async function runQA(target, { shots = null } = {}) {
  let file = resolve(target)
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html")
  if (!existsSync(file)) throw new Error("No page at " + file)
  const url = pathToFileURL(file).href
  const chromium = await loadChromium()
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--use-angle=swiftshader", "--use-gl=angle", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] })
  const checks = [], add = (id, status, detail) => checks.push({ id, status, detail })
  try {
    const lab = await (await browser.newContext()).newPage()
    const motion = await frozenRun(browser, url, { freezeCss: false, realWait: 2500 })
    const moved = await diff(lab, motion.first, motion.last)
    add("hero-moves", moved >= LIMITS.moved ? "pass" : "fail", moved >= LIMITS.moved
      ? `${(moved * 100).toFixed(1)}% of the first screen changed in 2.5 s`
      : `the first screen is still: ${(moved * 100).toFixed(2)}% changed in 2.5 s (needs ${LIMITS.moved * 100}%). A background that is only a picture fails.`)

    // Compare each gesture with an untouched run at the same moment, 0.3 s after the gesture ends.
    const T = 500 + 96 + 300, L = 500 + 300 + 300, marks = [T, L]
    const base = await frozenRun(browser, url, { marks }), again = await frozenRun(browser, url, { marks })
    const noise = Math.max(await diff(lab, base.shots[0], again.shots[0]), await diff(lab, base.shots[1], again.shots[1]))
    const touched = await frozenRun(browser, url, { act: touchDrag, marks: [T, 3000] })
    const touch = (await diff(lab, base.shots[0], touched.shots[0])) - noise
    let touchDetail = `a finger dragged across the hero changed ${(touch * 100).toFixed(1)}% of the screen (two identical runs differ by ${(noise * 100).toFixed(1)}%)`
    if (touch < LIMITS.touch) {
      const hovered = await frozenRun(browser, url, { act: hover, mouse: true, marks: [T] })
      const hov = (await diff(lab, base.shots[0], hovered.last)) - noise
      touchDetail = hov >= LIMITS.touch
        ? `only a mouse hover changes it (${(hov * 100).toFixed(1)}%); a finger on a phone gets nothing. Read pointer and touch events, not hover.`
        : noise > 0.05
          ? `could not judge touch: two identical runs differ by ${(noise * 100).toFixed(1)}%, so the page is not repeatable (use seeded randomness and the requestAnimationFrame timestamp, not real time)`
          : `nothing answers a finger: a drag across the hero changed ${(Math.max(0, touch) * 100).toFixed(2)}%. Give the effect a touch, drag or tilt path.`
    }
    add("touch", touch >= LIMITS.touch ? "pass" : "fail", touchDetail)
    const tilted = await frozenRun(browser, url, { act: tilt, marks: [L, 3000] })
    const tiltChange = (await diff(lab, base.shots[1], tilted.shots[0])) - noise
    add("tilt", tiltChange >= LIMITS.touch ? "pass" : "warn", tiltChange >= LIMITS.touch
      ? `tilting the phone changed ${(tiltChange * 100).toFixed(1)}%` : "tilting the phone changes nothing (add deviceorientation parallax or gravity)")

    const reduced = await frozenRun(browser, url, { reduced: true, freezeCss: false, realWait: 2500 })
    const drift = await diff(lab, reduced.first, reduced.last)
    add("reduced-motion", drift <= LIMITS.still ? "pass" : "fail", drift <= LIMITS.still
      ? "with reduced motion on, the page holds one still frame"
      : `ignores reduced motion: ${(drift * 100).toFixed(1)}% still moves when the person asked for less motion`)

    const copy = await contrastRun(browser, lab, url)
    const weak = copy.filter((t) => t.ratio < t.need)
    add("copy-contrast", weak.length ? "fail" : copy.length ? "pass" : "warn", weak.length
      ? "text over the moving art is hard to read: " + weak.slice(0, 4).map((t) => `"${t.text}" ${t.ratio.toFixed(1)}:1 at ${t.when} (needs ${t.need}:1)`).join("; ") + ". Give the text block a scrim that fades up from behind it, use dark ink on light art, or calm the art where the text sits."
      : copy.length ? `every text line on the first screen holds its contrast over the moving art (lowest ${Math.min(...copy.map((t) => t.ratio)).toFixed(1)}:1)` : "no text on the first screen to check")

    const cost = await costRun(browser, url)
    const why = []
    if (cost.canvasPixels > LIMITS.canvasPixels) why.push(`${(cost.canvasPixels / 1e6).toFixed(1)} MP of canvas on screen (cap devicePixelRatio; at most ${LIMITS.canvasPixels / 1e6} MP)`)
    if (cost.longFrames > LIMITS.longFrames) why.push(`${cost.longFrames} frames where the page's own work blocked the main thread past 50 ms`)
    if (cost.busyPerSecond > LIMITS.busyPerSecond) why.push(`main thread busy ${(cost.busyPerSecond * 1000) | 0} ms per second`)
    if (cost.costly.length) why.push(`animates ${cost.costly.join(", ")} (animate transform and opacity, or draw in a canvas)`)
    add("phone-cost", why.length ? "fail" : "pass", why.length ? "drops frames on a phone: " + why.join("; ")
      : `${(cost.canvasPixels / 1e6).toFixed(2)} MP canvas, main thread ${(cost.busyPerSecond * 1000) | 0} ms/s, ${cost.longFrames} blocked frames (the emulator's software GPU is not timed)`)
    if (cost.offscreenBusy == null) add("offscreen", "warn", "nothing below the hero to scroll to, so pausing off-screen was not checked")
    else add("offscreen", cost.offscreenBusy <= LIMITS.offscreenBusy ? "pass" : "fail", cost.offscreenBusy <= LIMITS.offscreenBusy
      ? "the loop rests when the hero is scrolled away" : `keeps working off-screen: ${(cost.offscreenBusy * 1000) | 0} ms per second after the hero left the screen (pause with IntersectionObserver)`)
    add("overflow", cost.overflow ? "fail" : "pass", cost.overflow ? "the page scrolls sideways at 390 px" : "no sideways scroll at 390 px")
    const errors = [...new Set([...motion.errors, ...base.errors, ...touched.errors, ...reduced.errors])]
    add("errors", errors.length ? "fail" : "pass", errors.length ? errors.join(" | ") : "no script errors")

    const frames = [motion.first, motion.last, touched.shots[0], tilted.shots[0]]
    const sheet = await strip(lab, frames)
    if (shots) { mkdirSync(shots, { recursive: true }); writeFileSync(join(shots, "qa-strip.jpg"), sheet) }
    const pass = !checks.some((c) => c.status === "fail")
    return { pass, page: file, checks, strip: sheet.toString("base64"), stripOrder: ["0.5 s", "3 s", "just after a finger drag", "just after a tilt"] }
  } finally {
    await browser.close()
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const args = process.argv.slice(2), at = args.indexOf("--shots")
  const shots = at >= 0 ? args[at + 1] : null
  const target = args.find((a, i) => !a.startsWith("--") && (at < 0 || i !== at + 1)) || "index.html"
  runQA(target, { shots }).then((r) => {
    if (args.includes("--json")) { const { strip: _, ...rest } = r; console.log(JSON.stringify(rest, null, 1)) }
    else {
      for (const c of r.checks) console.log(`${c.status.toUpperCase().padEnd(5)} ${c.id.padEnd(15)} ${c.detail}`)
      console.log(r.pass ? "\nPASS. Now look at the strip and ask: would I put this on a showcase page?" : "\nFAIL. Fix every FAIL above, then run this again.")
      if (shots) console.log("frames: " + join(shots, "qa-strip.jpg") + " (" + r.stripOrder.join(" | ") + ")")
    }
    process.exitCode = r.pass ? 0 : 1
  }).catch((e) => { console.error(e.message); process.exitCode = 2 })
}
