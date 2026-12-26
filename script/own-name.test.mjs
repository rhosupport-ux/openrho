import { expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs"
import { keptFile, left, movesUnread, rename, unlisted } from "./own-name.mjs"

test("the name becomes ours in every casing, and twice changes nothing more", () => {
  const text = "@opencode/core OpenCodeClient OPENCODE_FLAGS openCode Opencode opencode.db"
  const ours = "@openrho/core OpenRhoClient OPENRHO_FLAGS openRho Openrho openrho.db"
  expect(rename(text)).toBe(ours)
  expect(rename(ours)).toBe(ours)
  expect(rename("https://github.com/anomalyco/opencode/pull/1")).toBe("https://github.com/rhobear75/rho/pull/1")
})

test("what is someone else's keeps its name", () => {
  for (const text of [
    '"@opencode/pty-linux-x64-gnu": "0.6.0"',
    '"openrho.keys.found.opencode": "From OpenCode on this computer",',
    'import plugin from "@brendonovich/vite-plugin-opencode"',
  ]) {
    expect(rename(text)).toBe(text)
    expect(left(text)).toEqual([])
  }
  expect(keptFile("packages/ui/LICENSE")).toBe(true)
  expect(keptFile("packages/util/src/legacy-name.ts")).toBe(true)
  expect(keptFile("packages/util/src/brand.ts")).toBe(false)
})

test("their addresses are never made up as ours, and the check names them in what ships", () => {
  const text = 'fetch("https://app.opencode.ai/x"); fetch("https://share.opncd.ai"); host.endsWith(".opencode.ai")'
  expect(rename(text, "packages/core/src/any.ts")).toBe(text)
  expect(left(text, "packages/core/src/any.ts")).toHaveLength(1)
  // In a test an address is an example, of the same length.
  expect(rename('open("https://opencode.ai/docs")', "packages/core/test/any.test.ts")).toBe('open("https://example.com/docs")')
  // The one refusal goes on knowing them, subdomains too.
  expect(rename('host.endsWith(".opencode.ai")', "packages/core/src/models-dev.ts")).toBe('host.endsWith(".opencode.ai")')
})

test("the licence's credit stays true, and what is held out of the app is still held out", () => {
  const credit = "OpenRho. Built on OpenCode by Anomaly Innovations, Inc., under the MIT License."
  expect(rename(credit)).toBe(credit)
  expect(left(credit)).toEqual([])
  const guard = "packages/app/src/openrho/shipped-links.test.ts"
  expect(rename('import x from "@opencode/util/x"; expect(source).not.toContain("opencode.ai")', guard)).toBe(
    'import x from "@openrho/util/x"; expect(source).not.toContain("opencode.ai")',
  )
  expect(rename("OpenRho never calls OpenCode's servers")).toBe("OpenRho never calls upstream's servers")
})

test("the outside element picker is still asked for by its own names", () => {
  // Renamed, the package finds no module to load and the dev picker hangs.
  const own = 'resolveId("virtual:vite-opencode-picker/client"); "data-opencode-picker-source"; opencodePickerUi'
  expect(rename(own)).toBe(own)
  expect(left(own)).toEqual([])
})

test("their account is named for outside packages we use, and for nothing of ours", () => {
  expect(left("github:anomalyco/ghostty-web#e91e")).toEqual([])
  expect(left("see anomalyco/opentui#2064 and github.com/anomalyco/models.dev")).toEqual([])
  expect(left("git@github.com:anomalyco/homebrew-tap.git")).toHaveLength(1)
  expect(left("https://anoma.ly/team")).toHaveLength(1)
  // A job that ran only in their repository stays off in ours.
  for (const file of readdirSync(".github/workflows"))
    expect(readFileSync(`.github/workflows/${file}`, "utf8")).not.toMatch(/github\.repository == '(anomalyco|rhobear75)/)
})

test("where both names are known, both stay known", () => {
  const guard = "/(?:(?:opencode|rho|openrho)\\.jsonc?|\\.(?:opencode|rho|openrho)\\/)/"
  expect(rename(guard)).toBe(guard)
  expect(rename("\\.(claude|agents|rho|openrho|opencode)")).toBe("\\.(claude|agents|rho|openrho|opencode)")
  // No product line may name the same thing twice after the rename.
  for (const file of ["packages/core/src/guard/place.ts", "packages/app/src/openrho/skills/model.ts"])
    expect(rename(readFileSync(file, "utf8"), file)).toMatch(/opencode\|rho\|openrho|rho\|openrho\|opencode/)
})

test("the outside terminal helper is still found by the build", () => {
  const file = "packages/cli/script/opencode-pty.ts"
  const ours = rename(
    'const name = `@opencode/pty-${suffix}`\n`${name}/bin/${win ? "opencode-pty.exe" : "opencode-pty"}`',
    file,
  )
  expect(ours).toContain("`@opencode/pty-${suffix}`")
  expect(ours).toContain('? "opencode-pty.exe" : "opencode-pty"}`')
  expect(left(ours, file)).toEqual([])
})

test("the password two of our programs talk with keeps its name, in tests too", () => {
  const text = 'btoa("opencode:secret") Buffer.from(`opencode:${password}`) "opencode:updated"'
  expect(rename(text)).toBe('btoa("opencode:secret") Buffer.from(`opencode:${password}`) "openrho:updated"')
})

test("what a phone, the public catalog or a saved sign-in knows by the name keeps it", () => {
  for (const [file, name] of [
    ["packages/core/src/push/crypto.ts", '"OpenCode mobile notifications v2"'],
    ["packages/core/src/rho/panels.ts", "`opencode|${"],
    ["packages/core/src/models-dev.ts", "sdk?.opencodeai"],
    ["packages/gui-plugins/src/browser/profile/index.ts", '"persist:opencode-browser"'],
    ["packages/gui-plugins/src/browser/electron-main.ts", '"persist:opencode-browser"'],
  ])
    expect(rename(readFileSync(file, "utf8"), file)).toContain(name)
})

test("the import of their own OpenCode still reads their folders, under renamed packages", () => {
  const file = "packages/core/src/config/found.ts"
  const line = 'import { x } from "@opencode/util/record"; path.join(dir, "opencode", "opencode.json")'
  const ours = 'import { x } from "@openrho/util/record"; path.join(dir, "opencode", "opencode.json")'
  expect(rename(line, file)).toBe(ours)
  expect(left(ours, file)).toEqual([])
})

test("every name this head writes on a person's disk is on the list", () => {
  const found = execFileSync("git", ["ls-files", "-z", "packages"], { encoding: "utf8", maxBuffer: 1 << 28 })
    .split("\0")
    .filter((file) => file && existsSync(file) && lstatSync(file).isFile())
    .filter((file) => unlisted(file, readFileSync(file, "utf8")))
  expect(found).toEqual([])
}, 120_000)

test("words two programs speak or sign with stay, so a paired phone stays paired", () => {
  for (const file of ["packages/server/src/pairing-token.ts", "packages/server/src/auth.ts"]) {
    const text = readFileSync(file, "utf8")
    const labels = text.match(/"opencode-[a-z-]+-v\d+"/g)
    expect(labels.length).toBeGreaterThan(0)
    for (const label of labels) expect(rename(text, file)).toContain(label)
  }
  const spoken = '"x-opencode-directory" "opencode-link/1" indexedDB.open("opencode-drafts") username: "opencode"'
  expect(rename(spoken)).toBe(spoken)
})

test("after the rename the app still signs in, and browsers stay signed in", () => {
  const found = execFileSync("git", ["grep", "-lE", "opencode:\\$\\{|opencode_session|X-OpenCode", "--", "packages"], {
    encoding: "utf8",
  })
    .split("\n")
    .filter((file) => file && !keptFile(file))
  expect(found.length).toBeGreaterThan(5)
  for (const file of found) {
    const text = readFileSync(file, "utf8")
    const ours = rename(text, file)
    const count = (input) => input.match(/openrho:\$\{|openrho_session(_\$\{|")/g)?.length ?? 0
    expect({ file, added: count(ours) - count(text) }).toEqual({ file, added: 0 })
    for (const header of text.match(/x-opencode-[a-z-]+/gi) ?? []) expect(ours).toContain(header)
  }
}, 120_000)

test("the outside model service keeps its ids", () => {
  const text = 'providerID: "opencode" Provider.ID.make("opencode-go") model.provider.id === "opencode"'
  expect(rename(text)).toBe(text)
  expect(rename('opencode: schema.make("opencode"),', "packages/schema/src/provider.ts")).toBe(
    'opencode: schema.make("opencode"),',
  )
})

test("our own runner and the outside model service never become one", () => {
  const text = 'new Set(["openrho", "opencode"]) Provider.ID.opencode opencode: schema.make("opencode") "OpenCode Zen"'
  const ours = rename(text, "packages/core/src/rho/this-computer.ts")
  expect(ours).toBe(text.replace("OpenCode Zen", "Upstream Zen"))
  expect(left(ours, "packages/core/src/rho/this-computer.ts")).toEqual([])
})
