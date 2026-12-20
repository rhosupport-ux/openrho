import assert from "node:assert/strict"
import { readFile, writeFile, mkdtemp, copyFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"

import { createRequire } from "node:module"

process.env.PLAYWRIGHT_MODULE ??= createRequire(new URL("../packages/app/package.json", import.meta.url)).resolve("@playwright/test")
const qaUrl = new URL("../.opencode/skills/background-design/qa.mjs", import.meta.url)
const fixtures = new URL("./fixtures/background-qa/", import.meta.url)
const skills = new URL("../.opencode/skills/", import.meta.url)
const fail = (report) => report.checks.filter((c) => c.status === "fail").map((c) => c.id)

async function fixture(name) {
  return new URL(name, fixtures).pathname
}

// A page built from a real recipe: the shipped water-ripples block pasted into a hero.
async function recipePage(name, base = "good.html") {
  const markdown = await readFile(new URL(`background-${name}/SKILL.md`, skills), "utf8")
  const block = markdown.match(/```html\n([\s\S]*?)\n```/)[1]
  const dir = await mkdtemp(join(tmpdir(), "bg-qa-"))
  const page = (await readFile(new URL(base, fixtures), "utf8")).replace("BLOCK", block)
  await writeFile(join(dir, "index.html"), page)
  return join(dir, "index.html")
}

test("a still hero fails the motion check", async () => {
  const { runQA } = await import(qaUrl)
  const report = await runQA(await fixture("still.html"))
  assert.ok(fail(report).includes("hero-moves"), JSON.stringify(report.checks))
})

test("motion that ignores prefers-reduced-motion fails", async () => {
  const { runQA } = await import(qaUrl)
  const report = await runQA(await fixture("ignores-reduced-motion.html"))
  assert.ok(!fail(report).includes("hero-moves"))
  assert.ok(fail(report).includes("reduced-motion"), JSON.stringify(report.checks))
})

test("an effect that only answers a mouse hover fails on a phone", async () => {
  const { runQA } = await import(qaUrl)
  const report = await runQA(await fixture("hover-only.html"))
  assert.ok(fail(report).includes("touch"), JSON.stringify(report.checks))
})

test("a full-resolution canvas that blocks the main thread fails the phone budget", async () => {
  const { runQA } = await import(qaUrl)
  const report = await runQA(await fixture("heavy.html"))
  assert.ok(fail(report).includes("phone-cost"), JSON.stringify(report.checks))
  assert.ok(fail(report).includes("offscreen"), JSON.stringify(report.checks))
})

test("white copy straight on bright moving art fails the contrast check", async () => {
  const { runQA } = await import(qaUrl)
  const report = await runQA(await recipePage("water-ripples", "bare-copy.html"))
  assert.ok(fail(report).includes("copy-contrast"), JSON.stringify(report.checks))
})

for (const name of ["water-ripples", "felt", "grass-texture"]) {
  test(`the ${name} recipe passes every check`, async () => {
    const { runQA } = await import(qaUrl)
    const report = await runQA(await recipePage(name))
    assert.deepEqual(fail(report), [], JSON.stringify(report.checks))
    assert.equal(report.pass, true)
  })
}
