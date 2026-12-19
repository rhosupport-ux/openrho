import assert from "node:assert/strict"
import { readFile, readdir } from "node:fs/promises"
import { createRequire } from "node:module"
import { join } from "node:path"
import { test } from "node:test"

const requireFromApp = createRequire(new URL("../packages/app/package.json", import.meta.url))
const skills = new URL("../.opencode/skills/", import.meta.url)
test("every recipe carries the same living loop and no stay-still advice", async () => {
  const life = (await readFile(new URL("background-design/life.js", skills), "utf8")).trim()
  const names = (await readdir(skills)).filter((name) => name.startsWith("background-"))
  for (const name of names) {
    const markdown = await readFile(new URL(name + "/SKILL.md", skills), "utf8")
    assert.doesNotMatch(markdown, /keep the effect still|static block|static defaults|still unless/i, name)
    if (name === "background-design") continue
    assert.ok(markdown.includes(life), name + " must paste background-design/life.js unchanged")
    assert.match(markdown, new RegExp('bgLife\\(document\\.getElementById\\("bg-' + name.slice(11) + '"\\)'), name)
  }
})

test("all 22 background recipes exist, render and run on phone and desktop", async () => {
  const names = (await readdir(skills)).filter((name) => name.startsWith("background-") && name !== "background-design")
  assert.equal(names.length, 22)
  const { chromium } = process.env.PLAYWRIGHT_MODULE
    ? await import(process.env.PLAYWRIGHT_MODULE)
    : requireFromApp("@playwright/test")
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ["--use-angle=swiftshader", "--use-gl=angle", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
  })
  try {
    for (const width of [390, 1440]) {
      const page = await browser.newPage({ viewport: { width, height: 640 } })
      try {
        for (const name of names) {
          const markdown = await readFile(new URL(name + "/SKILL.md", skills), "utf8")
          assert.match(markdown, new RegExp("^---\\nname: " + name + "\\n"))
          const snippets = [...markdown.matchAll(/```html\n([\s\S]*?)\n```/g)]
          assert.equal(snippets.length, 1, name)
          const art = new URL(name + "/art.webp", skills)
          const snippet = snippets[0][1].includes("art.webp")
            ? snippets[0][1].replaceAll("./art.webp", "data:image/webp;base64," + (await readFile(art)).toString("base64"))
            : snippets[0][1]
          const errors = []
          const onConsole = (msg) => { if (msg.type() === "error") errors.push(msg.text()) }
          const onError = (error) => errors.push(error.message)
          page.on("console", onConsole)
          page.on("pageerror", onError)
          await page.setContent('<!doctype html><meta name="viewport" content="width=device-width"><style>body{margin:0}.hero{position:relative;isolation:isolate;min-height:640px;overflow:hidden}</style><main class="hero">' + snippet + "</main>")
          await page.evaluate(() => Promise.all(Array.from(document.images, (img) => img.decode())))
          await page.waitForTimeout(300)
          const layer = page.locator(".bg-art")
          assert.equal(await layer.count(), 1, name)
          assert.equal(await layer.getAttribute("data-life"), "running", name + " loop is not running at " + width)
          const shot = await page.screenshot()
          const hasTexture = await page.evaluate(async (source) => {
            const image = new Image()
            image.src = source
            await image.decode()
            const canvas = new OffscreenCanvas(image.width, image.height)
            const context = canvas.getContext("2d")
            context.drawImage(image, 0, 0)
            const { data } = context.getImageData(0, 0, image.width, image.height)
            for (let pixel = 4; pixel < data.length; pixel += 4) {
              if (data[pixel] !== data[0] || data[pixel + 1] !== data[1] || data[pixel + 2] !== data[2]) return true
            }
            return false
          }, "data:image/png;base64," + shot.toString("base64"))
          assert.ok(hasTexture, name + " is blank or visually flat at " + width)
          await layer.evaluate((element) => { element.style.display = "none" })
          assert.ok(!shot.equals(await page.screenshot()), name + " didn't paint")
          assert.deepEqual(errors, [], name + " at " + width)
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, name)
          if (process.env.BACKGROUND_SCREENSHOTS) {
            await layer.evaluate((element) => { element.style.display = "" })
            await page.screenshot({path: join(process.env.BACKGROUND_SCREENSHOTS, name + "-" + width + ".png")})
          }
          page.off("console", onConsole)
          page.off("pageerror", onError)
        }
      } finally {
        await page.close()
      }
    }
  } finally {
    await browser.close()
  }
})
