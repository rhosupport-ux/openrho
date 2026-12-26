import { expect, test } from "bun:test"
import { judge, type Start } from "./first-start-verdict"

// The release bar (.github/workflows/openrho-first-start.yml): 20 quiet and 20 busy first starts, none of which may
// end on the error page or lose an engine to the app.
const serving = { pid: 10, args: "serve --service", served: true, left: null, code: null }

const good = (start: string): Start => ({
  start,
  kind: start.endsWith("busy") ? "busy" : "quiet",
  setup: [],
  readyMs: 7_700,
  fatalMs: 0,
  windowMs: 0,
  appRunning: true,
  engines: [serving],
})

const all = () =>
  ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"].flatMap((machine) =>
    ["1-quiet", "2-busy", "3-quiet", "4-busy"].map((name) => good(machine + name)),
  )

const withStart = (change: Partial<Start>) => all().map((item) => (item.start === "c2-busy" ? { ...item, ...change } : item))

test("40 good first starts pass", () => {
  expect(judge(all())).toEqual([])
})

test.each<[string, Partial<Start>, string]>([
  ["the error page", { fatalMs: 42_900 }, "c2-busy: ended on the error page after 42.9 s"],
  // Real case, 2.5.99: "OpenRho window terminated unexpectedly" on a white window, with the engine ready behind it.
  ["a window that died", { windowMs: 15_700 }, "c2-busy: the window died, hung or did not load after 15.7 s"],
  ["an engine that never got ready", { readyMs: 0 }, "c2-busy: the engine was never ready"],
  ["an app that is gone", { appRunning: false }, "c2-busy: the app is not running at the end"],
  // Real case, 2.5.9 build 2: the app killed the engine it was using and started another.
  [
    "a killed engine",
    { engines: [{ ...serving, left: 39_700, code: 1 }, { ...serving, pid: 11 }] },
    "c2-busy: engine 10 ended after 39.7 s (code 1)",
  ],
  [
    "a killed engine that never served",
    { engines: [{ ...serving, served: false, left: 9_000, code: 1 }, { ...serving, pid: 11 }] },
    "c2-busy: engine 10 ended after 9.0 s (code 1)",
  ],
  [
    "a serving engine told to leave",
    { engines: [{ ...serving, left: 30_000, code: 0 }, { ...serving, pid: 11 }] },
    "c2-busy: engine 10 ended after 30.0 s (code 0)",
  ],
  ["a machine that was not clean", { setup: ["virus scanner off"] }, "c2-busy: not a valid start: virus scanner off"],
])("%s fails", (_name, change, problem) => {
  expect(judge(withStart(change))).toEqual([problem])
})

test("a spare engine that leaves by itself is not a fault", () => {
  const spare = { pid: 11, args: "serve --service", served: false, left: 25_500, code: 0 }

  expect(judge(withStart({ engines: [serving, spare] }))).toEqual([])
})

test("other runs of the CLI are not engines", () => {
  const version = { pid: 9, args: "--version", served: false, left: 8_900, code: 1 }

  expect(judge(withStart({ engines: [version, serving] }))).toEqual([])
})

test("starts that are missing or counted twice fail", () => {
  expect(judge(all().filter((item) => !item.start.startsWith("c")))).toEqual([
    "18 quiet starts, 20 needed",
    "18 busy starts, 20 needed",
  ])
  expect(judge([...all().slice(1), good("b1-quiet")])).toEqual(["b1-quiet: reported 2 times"])
  expect(judge([])).toEqual(["0 quiet starts, 20 needed", "0 busy starts, 20 needed"])
})
