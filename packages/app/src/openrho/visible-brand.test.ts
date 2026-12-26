import { expect, setDefaultTimeout, test } from "bun:test"
import { Glob } from "bun"
import path from "node:path"

// These read every shipped source file, which takes longer than the default 5 s on a busy machine.
setDefaultTimeout(30_000)

const root = path.resolve(import.meta.dir, "../../../..")

// Every place a person or an agent can read the product's name: UI strings and locales, manifests, titles, tool
// descriptions, skills and prompts. Tests, lab stories, fixtures and docs are not shipped screens.
const scopes = [
  "packages/app",
  "packages/ui",
  "packages/desktop",
  "packages/gui-plugins",
  "packages/plugin-browser",
  "packages/core",
  "packages/protocol",
  "packages/schema",
  "packages/server",
]

const skip =
  /(^|\/)(node_modules|vendor\/rhobear-design\/(?:skill|retired)|out|dist|e2e|test|tests|fixtures?|component-tests|storybook|lab|perf)(\/|$)|\.(test|spec|lab|fixture)\.|(^|\/)(README|AGENTS)\.md$/

const extensions = new Set([".ts", ".tsx", ".js", ".jsx", ".json", ".html", ".webmanifest", ".txt", ".md"])

const credit = "Built on OpenCode by Anomaly Innovations, Inc., under the MIT License."

// Strings that are protocol or storage identifiers, or mean that program and not ours.
const identifiers = new Map([
  ["packages/core/src/push/crypto.ts", new Set(["OpenCode mobile notifications v2"])],
  ["packages/core/src/plugin/provider/attribution.ts", new Set(["OpenCode"])],
  // The other program itself, whose settings may hold the person's keys.
  ["packages/app/src/providers/known-names.ts", new Set(["OpenCode"])],
  [
    "packages/app/src/runtime/i18n/en.ts",
    new Set([
      "From OpenCode on this computer",
      "From OpenCode on this computer, {{count}} model",
      "From OpenCode on this computer, {{count}} models",
    ]),
  ],
])

function visibleText(source: string, file: string) {
  const text = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")
  const found: string[] = []

  if (file.endsWith(".md") || file.endsWith(".txt")) {
    for (const line of text.split("\n")) {
      if (!line.includes("OpenCode") || line.includes(credit)) continue

      if (line.replace(/\b\w*OpenCode\w+\b/g, "").includes("OpenCode")) found.push(line.trim())
    }

    return found
  }

  const strings = /"((?:\\.|[^"\\\n])*)"|'((?:\\.|[^'\\\n])*)'|`((?:\\.|[^`\\])*)`/g

  for (const match of text.matchAll(strings)) {
    const value = (match[1] ?? match[2] ?? match[3] ?? "").replace(/\$\{[^}]*\}/g, "")

    if (!value.includes("OpenCode") || value.includes(credit)) continue

    if (identifiers.get(file)?.has(value)) continue

    const stripped = value.replace(/\b\w*OpenCode\w+\b/g, "").replace(/\bOpenCode(?=\.[A-Za-z_$])/g, "")

    if (stripped.includes("OpenCode")) found.push(value)
  }

  // JSX text nodes and HTML text, such as <title>OpenCode</title>.
  for (const match of text.matchAll(/>([^<>\n]*)</g)) {
    const value = match[1].replace(/\{[^}]*\}/g, "").trim()

    if (value.includes("OpenCode") && !value.includes(credit)) found.push(value)
  }

  return found
}

test("visible brand surfaces retain only the upstream licence credit", async () => {
  const violations: string[] = []

  for (const scope of scopes) {
    for await (const file of new Glob(`${scope}/**/*`).scan({ cwd: root })) {
      if (skip.test(file) || !extensions.has(path.extname(file))) continue

      const source = await Bun.file(path.join(root, file)).text()

      if (!source.includes("OpenCode")) continue

      for (const text of visibleText(source, file)) violations.push(`${file}: ${text}`)
    }
  }

  expect(violations).toEqual([])
  expect(await Bun.file(path.join(root, "packages/app/src/runtime/i18n/en.ts")).text()).toContain(
    `"settings.about.trademark": "${credit}"`,
  )
})

test("no shipped screen or endpoint points at OpenCode or Anomaly", async () => {
  const upstream =
    /https?:\/\/[^\s"'`]*?(?:opencode\.ai|anomalyco|anoma\.ly|discord\.com\/invite\/opencode|mfnicocicmmlkpjnaffgihfjhdgjkdjg)[^\s"'`]*/i
  const violations: string[] = []

  for (const scope of scopes) {
    for await (const file of new Glob(`${scope}/**/*`).scan({ cwd: root })) {
      if (skip.test(file) || !extensions.has(path.extname(file))) continue

      // Package metadata and the catalog's refusal name upstream without calling it.
      if (file === "packages/core/src/models-dev.ts" || path.basename(file) === "package.json") continue

      const source = (await Bun.file(path.join(root, file)).text())
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/^\s*\/\/.*$/gm, "")

      if (upstream.test(source)) violations.push(file)
    }
  }

  expect(violations).toEqual([])
  expect(await Bun.file(path.join(root, "packages/core/src/models-dev.ts")).text()).toContain(
    "export const servedUpstream",
  )
})

// DeskRho has its own approved mark; the trumpet drawn for its old name is not shown anywhere.
test("no screen shows the old trumpet for DeskRho", async () => {
  const files = [...new Glob("**/*.{ts,tsx,css}").scanSync({ cwd: path.join(root, "packages/app/src") })].filter(
    (file) => !skip.test(file),
  )
  const old = await Promise.all(
    files.map(async (file) =>
      (await Bun.file(path.join(root, "packages/app/src", file)).text()).includes("icons/herald.png") ? file : [],
    ),
  )

  expect(files.length).toBeGreaterThan(100)
  expect(old.flat()).toEqual([])
})
