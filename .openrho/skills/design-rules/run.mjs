#!/usr/bin/env node
// Runs the design rule checkers on a page at phone and desktop width and prints what each one found.
// usage: node run.mjs <index.html | url> [--only ux,type,depth,corners,commerce,motion] [--widths 390,1440] [--json]
// Each finding is a prompt to look: fix it, or say why it is right for this page. Exit 1 when any checker found something.
import { readFileSync, existsSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { loadChromium } from "../background-design/qa.mjs"

const here = dirname(fileURLToPath(import.meta.url))
const CHECKERS = {
  ux: "../ux-laws/ux_check.js",
  type: "../typography/type_check.js",
  depth: "../depth-light/depth_check.js",
  corners: "../corners-spacing/concentric_check.js",
  commerce: "../honest-commerce/commerce_check.js",
  motion: "../ui-motion/motion_check.js",
}

export async function runRules(target, { only = Object.keys(CHECKERS), widths = [390, 1440] } = {}) {
  const url = /^[a-z]+:\/\//.test(target) ? target : pathToFileURL(resolve(existsSync(join(target, "index.html")) ? join(target, "index.html") : target)).href
  const chromium = await loadChromium()
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined })
  const results = []
  try {
    for (const width of widths) {
      const phone = width < 700
      const context = await browser.newContext({ viewport: { width, height: phone ? 844 : 900 }, deviceScaleFactor: phone ? 3 : 1, isMobile: phone, hasTouch: phone })
      const page = await context.newPage()
      const broken = []
      page.on("pageerror", (e) => broken.push({ problem: "a script stopped, so what comes after it never runs", error: String(e.message || e) }))
      await page.goto(url, { waitUntil: "load" })
      await page.waitForTimeout(400)
      for (const name of only) {
        const out = await page.evaluate(readFileSync(join(here, CHECKERS[name]), "utf8")).catch((e) => ({ error: String(e.message || e) }))
        const rows = Array.isArray(out) ? out : out && out.rows ? out.rows : []
        results.push({ width, checker: name, rows, error: out && out.error })
      }
      results.push({ width, checker: "script", rows: broken, error: undefined })
      await context.close()
    }
  } finally {
    await browser.close()
  }
  return results
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const opt = (name) => { const i = args.indexOf(name); return i < 0 ? null : args.splice(i, 2)[1] }
  const only = opt("--only"), widths = opt("--widths"), json = args.includes("--json")
  const target = args.find((a) => !a.startsWith("--"))
  if (!target) { console.error("usage: node run.mjs <index.html | url> [--only ux,type,depth,corners,commerce,motion] [--widths 390,1440] [--json]"); process.exit(2) }
  const results = await runRules(target, { only: only ? only.split(",") : undefined, widths: widths ? widths.split(",").map(Number) : undefined })
  if (json) console.log(JSON.stringify(results, null, 1))
  else for (const r of results) {
    console.log(`${r.error ? "ERROR" : r.rows.length ? "LOOK " : "OK   "} ${r.checker} at ${r.width} px${r.error ? ": " + r.error : r.rows.length ? `: ${r.rows.length} finding(s)` : ""}`)
    for (const row of r.rows.slice(0, 12)) console.log("      " + Object.entries(row).map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : v}`).join(" | ").slice(0, 220))
  }
  process.exit(results.some((r) => r.error || r.rows.length) ? 1 : 0)
}
