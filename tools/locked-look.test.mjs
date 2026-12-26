import test from "node:test"
import assert from "node:assert/strict"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"

// The RHOBEAR look is locked (25 December 2026): black and white with silver under the pointer, the claw as the mark,
// no purple, no bear, no glass pictures, and the name never stands alone. This goes red when the old look comes back.
// It reads source files and opens no browser.
const root = new URL("../", import.meta.url).pathname

// Everything a person sees. Tests, labs and the copied design files (packages/app/vendor) are not read.
const SHOWN = [
  "packages/app/index.html",
  "packages/app/public",
  "packages/app/src",
  "packages/ui/src",
  "packages/session-ui/src",
  "packages/desktop/src",
  "packages/tui/src",
  "packages/core/src",
  "packages/server/src",
  "packages/cli/src",
  "packages/gui-plugins/src",
  "packages/plugin/src",
]

const skipped = /(^|\/)(node_modules|dist|test|e2e)(\/|$)|\.(test|lab|fixture)\./

const walk = (path) => {
  if (!existsSync(root + path) || skipped.test(path)) return []
  if (!statSync(root + path).isDirectory()) return [path]

  return readdirSync(root + path).flatMap((name) => walk(`${path}/${name}`))
}

const files = SHOWN.flatMap(walk)

const lines = files
  .filter((file) => /\.(css|html|js|jsx|json|mjs|svg|ts|tsx)$/.test(file))
  .flatMap((file) =>
    readFileSync(root + file, "utf8")
      .split("\n")
      .map((text, index) => ({ file, line: index + 1, text })),
  )

// Every way a colour is written here, as [lightness, chroma, hue] of OKLCH.
const linear = (value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4)

const fromRgb = (red, green, blue) => {
  const [r, g, b] = [red, green, blue].map(linear)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s

  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(a, bb), ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360]
}

const fromHsl = (hue, saturation, lightness) =>
  fromRgb(
    ...[0, 8, 4].map((n) => {
      const k = (n + hue / 30) % 12

      return 255 * (lightness - saturation * Math.min(lightness, 1 - lightness) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))
    }),
  )

// Six and eight digit hex anywhere; three and four only where a value starts, so "rho#407" in a comment is no colour.
const COLOUR =
  /(?<![\w&])#([0-9a-f]{8}|[0-9a-f]{6})\b|(?<=[:"'(=,]\s*)#([0-9a-f]{3,4})\b|rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)|hsla?\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%|oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)/gi

const colourOf = (match) => {
  const [, long, short, r, g, b, h, s, l, lightness, percent, chroma, hue] = match
  const hex = long ?? (short && [...short].map((digit) => digit + digit).join(""))

  if (hex) return fromRgb(...[0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16)))
  if (r) return fromRgb(+r, +g, +b)
  if (h) return fromHsl(+h, +s / 100, +l / 100)

  return [+lightness / (percent ? 100 : 1), +chroma, +hue]
}

// Violet, lavender and purple. The claw violet stands at hue 286; blue ends near 265, pink begins past 330.
const violet = ([, chroma, hue]) => chroma >= 0.035 && hue >= 275 && hue <= 330
const NAMED = /:\s*[^;{}]*(?<![-\w])(violet|purple|lavender|lilac|rebeccapurple|orchid|plum|thistle|indigo)(?![-(\w])/i

const violetIn = ({ file, text }) => [
  ...[...text.matchAll(COLOUR)].filter((match) => violet(colourOf(match))).map((match) => match[0].toLowerCase()),
  ...(file.endsWith(".css") && NAMED.test(text) ? [NAMED.exec(text)[1].toLowerCase()] : []),
  // The design files' violet ramp by name: violet in every look.
  ...(/var\(\s*--rb-ramp-/.test(text) && !file.includes("rhobear-design/") ? ["--rb-ramp"] : []),
]

// The bear: the old mark and the little one, by the file names they have and by the word in a picture's words.
const BEAR_FILE = /(^|\/)(cub|rhobear-mark|boot-logo[\w.-]*|([a-z0-9]+[-_])?bear([-_][a-z0-9]+)*)\.(png|webp|svg|jpe?g|gif)$/i
const BEAR_SHOWN =
  /[\/"'(](cub|rhobear-mark|boot-logo[\w.-]*|([a-z0-9]+[-_])?bear([-_][a-z0-9]+)*)\.(png|webp|svg|jpe?g|gif)\b|\b(alt|aria-label)=\{?\s*["'`][^"'`]*\bbear\b/i

// The lavender glass pictures: everything in the design files' icons folder that is a picture.
const GLASS = /rhobear-design\/icons\/([\w-]+\.png)/

// Where violet may stand: in a palette a person picks, where people create, and in what is not ours to colour.
// `only` names the values that may stay; without it the file or folder may hold any. An entry that is not needed any
// more is red, so this list only gets shorter.
const VIOLET_MAY = [
  { at: ["packages/ui/src/theme/themes/"], why: "colour themes a person picks in Settings" },
  { at: ["packages/tui/src/theme/"], why: "colour themes a person picks for the terminal" },
  { at: ["packages/ui/src/theme/swatch.ts"], why: "the samples of those themes in Settings" },
  { at: ["packages/ui/src/theme/rhobear-design/"], why: "a copy of the design files, which hold the Violet palette a person can pick" },
  { at: ["packages/app/public/visual-widgets/rhobear-design/"], why: "a copy of the design files, which hold the Violet palette a person can pick" },
  { at: ["packages/core/src/oauth/rhobear-design/"], why: "a copy of the design files, which hold the Violet palette a person can pick" },
  { at: ["packages/tui/src/component/rho-look.ts"], only: ["#6d5bd0"], why: "the terminal's Violet palette a person can pick" },
  { at: ["packages/ui/src/theme/resolve.ts"], why: "the scales a theme is built from; the house look writes black over what is pressed" },
  { at: ["packages/ui/src/theme/v2/"], why: "the scales a theme is built from, and the colours a person gives a project" },
  { at: ["packages/ui/src/styles/"], why: "what stands before a theme is loaded, and the colours of kinds of files in the editor" },
  { at: ["packages/ui/src/data-display/project-avatar/generated.ts"], why: "the picture of a person's own project" },
  { at: ["packages/ui/src/components/file-icons/sprite.svg"], why: "one colour for each kind of file, in the editor's file list" },
  { at: ["packages/ui/src/assets/icons/file-types/"], why: "one colour for each kind of file, in the editor's file list" },
  { at: ["packages/gui-plugins/src/shape-it/read-model.ts"], only: ["#8455c4"], why: "ShapeRho, where people create" },
  { at: ["packages/app/src/openrho/picture-waits.tsx"], only: ["#141033", "#241a4d", "#38205a", "#47214f", "#8a6cf0"], why: "the wait while a picture is made: colour lives where people create and on loading dots (LOCKED.md 6)" },
  { at: ["packages/app/src/openrho/screens.css"], only: ["#362d59", "#4a154b"], why: "Sentry's and Slack's own colours on their letters" },
  { at: ["packages/app/src/marketplace/marks/figma.svg"], why: "Figma's mark in its own colours" },
  { at: ["packages/app/src/openrho/brand/figma.svg"], why: "Figma's mark in its own colours" },
  { at: ["packages/app/src/openrho/brand/canva.svg"], why: "Canva's mark in its own colours" },
  { at: ["packages/app/src/openrho/first-minute/marks/canva.svg"], why: "Canva's mark in its own colours" },
  { at: ["packages/app/src/openrho/brand/lmstudio.svg"], why: "LM Studio's mark in its own colours" },
  { at: ["packages/app/src/providers/marks/lmstudio.svg"], why: "LM Studio's mark in its own colours" },
]

// Empty: every sign on the app is drawn.
const GLASS_MAY = []

const covers = (entry, file, value) =>
  entry.at.some((at) => (at.endsWith("/") ? file.startsWith(at) : file === at)) &&
  (!entry.only || entry.only.includes(value))

const check = (found, may) => ({
  red: found
    .filter((hit) => !may.some((entry) => covers(entry, hit.file, hit.value)))
    .map((hit) => `${hit.file}:${hit.line} ${hit.value}`),
  notNeeded: may.flatMap((entry) =>
    (entry.only ?? [undefined]).filter(
      (value) => !found.some((hit) => covers(entry, hit.file, hit.value) && (!value || hit.value === value)),
    ).map((value) => `${entry.at.join(" or ")}${value ? ` ${value}` : ""}`),
  ),
})

test("no violet or lavender on the app", () => {
  const { red, notNeeded } = check(
    lines.flatMap((line) => violetIn(line).map((value) => ({ ...line, value }))),
    VIOLET_MAY,
  )

  assert.deepEqual(red, [], "the old violet: black, white or silver, or a palette the person picks")
  assert.deepEqual(notNeeded, [], "take these out of VIOLET_MAY")
})

// File names and code words in the chat text, and the file a step names, take these two colours. The theme file draws
// them from its violet, so Black has to write ink over them. Program code in a code block keeps its own colours.
test("no violet text in the chat", () => {
  const black = readFileSync(root + "packages/ui/src/theme/house.ts", "utf8")

  assert.deepEqual(
    ["v2-text-text-code-path", "v2-text-text-code-accent"].filter((name) => !black.includes(`"${name}": "ink",`)),
    [],
    "house.ts writes ink over these in Black",
  )
})

test("no bear", () => {
  assert.deepEqual(files.filter((file) => BEAR_FILE.test(file)), [], "a bear picture: the claw is the mark")
  assert.deepEqual(
    lines.filter((line) => BEAR_SHOWN.test(line.text)).map((line) => `${line.file}:${line.line} ${line.text.trim()}`),
    [],
    "a bear picture: the claw is the mark",
  )
})

test("no lavender glass pictures", () => {
  const { red, notNeeded } = check(
    lines.flatMap((line) => {
      const match = GLASS.exec(line.text)

      return match ? [{ ...line, value: match[1] }] : []
    }),
    GLASS_MAY,
  )

  assert.deepEqual(red, [], "a glass picture: draw the sign from rhobear-design/parts")
  assert.deepEqual(notNeeded, [], "take these out of GLASS_MAY")
})

// The header, the start screen and About: wherever one of them says the name, the claw stands beside it.
const NAMED_PLACES = [
  { file: "packages/app/src/openrho/brand.tsx", claw: /<OpenRhoSmallMark\b/ },
  { file: "packages/app/src/openrho/first-minute/opening.tsx", claw: /claw\.webm|app-icon-\d+\.png/ },
  { file: "packages/app/src/settings/about/about.tsx", claw: /<OpenRhoSmallMark\b/ },
]

test("the header, the start screen and About draw the claw beside the name", () => {
  assert.deepEqual(
    NAMED_PLACES.filter((place) => !place.claw.test(readFileSync(root + place.file, "utf8"))).map((place) => place.file),
    [],
  )
})
