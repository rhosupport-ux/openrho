import { expect, test } from "bun:test"
import path from "node:path"
import { buildReport } from "../src/component/error-component"

// Owner's rule, 25 Dec 2026: nothing we ship may lead a person to another company.
const FOREIGN = /https?:\/\/(?:[a-z0-9-]+\.)*(?:opencode\.ai|anoma\.ly|sst\.dev)|github\.com\/anomalyco\/opencode(?![a-z-])/i

test("no screen of the terminal app leads to the first makers", async () => {
  const found: string[] = []
  for (const folder of ["../src", "../../cli/src", "../../cli/script"]) {
    const root = path.resolve(import.meta.dir, folder)
    for await (const file of new Bun.Glob("**/*.{ts,tsx}").scan(root)) {
      const lines = (await Bun.file(path.join(root, file)).text()).split("\n")
      lines.forEach((line, index) => {
        if (FOREIGN.test(line) && !/^\s*(\/\/|\*|\/\*)/.test(line)) found.push(`${folder}/${file}:${index + 1} ${line.trim()}`)
      })
    }
  }
  expect(found).toEqual([])
})

test("the crash and update screens say our name", async () => {
  for (const file of ["error-component.tsx", "dialog-update.tsx"]) {
    const text = await Bun.file(path.resolve(import.meta.dir, "../src/component", file)).text()
    expect(text.replace(/theme\/assets\/openrho\.json/g, "")).not.toMatch(/OpenCode|run opencode/)
  }
})

test("the crash report is plain text of our own", () => {
  const report = buildReport("boom", "Error: boom\n    at x.ts:1", "2.6.0")
  expect(report).toContain("OpenRho stopped in the terminal.")
  expect(report).toContain("Version: 2.6.0")
  expect(report).toContain("at x.ts:1")
  expect(report).not.toMatch(/https?:\/\/|opencode/i)
})
