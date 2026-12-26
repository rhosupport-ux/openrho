import { appendFile, glob, readFile } from "node:fs/promises"

// first-start-verdict.ts <dir>: judges the first starts that first-start.ps1 recorded (every results.jsonl under <dir>).
// The bar for a release: 20 quiet and 20 busy starts, no error page or box over the window, and no engine ended by the app. Runs in plain Node.
const needed = 20

type Engine = {
  readonly pid: number
  readonly args: string
  /** Whether it was the registered engine, the one the app talks to, at any time. */
  readonly served: boolean
  /** Milliseconds after the app was opened, or null while it still ran when the watching ended. */
  readonly left: number | null
  readonly code: number | null
}

export type Start = {
  readonly start: string
  readonly kind: "quiet" | "busy"
  /** What made this start invalid as a measurement. */
  readonly setup: readonly string[]
  readonly readyMs: number
  readonly fatalMs: number
  /** When the app put a box over its window: its process ended, it hung, or its page did not load. */
  readonly windowMs: number
  readonly appRunning: boolean
  readonly engines: readonly Engine[]
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`

// The app may start a spare engine when the first one is slow. The spare finds the port taken and leaves with code 0
// without ever serving. Every other end of an engine during a first start was the app's doing, or a crash.
const lost = (engine: Engine) =>
  engine.args.startsWith("serve") && engine.left !== null && (engine.served || engine.code !== 0)

function problems(item: Start) {
  return [
    ...item.setup.map((reason) => `not a valid start: ${reason}`),
    ...(item.fatalMs > 0 ? [`ended on the error page after ${seconds(item.fatalMs)}`] : []),
    ...(item.windowMs > 0 ? [`the window died, hung or did not load after ${seconds(item.windowMs)}`] : []),
    ...(item.readyMs > 0 ? [] : ["the engine was never ready"]),
    ...(item.appRunning ? [] : ["the app is not running at the end"]),
    ...item.engines.flatMap((engine) =>
      lost(engine) ? [`engine ${engine.pid} ended after ${seconds(engine.left ?? 0)} (code ${engine.code})`] : [],
    ),
  ].map((problem) => `${item.start}: ${problem}`)
}

/** Everything that keeps these starts from passing; empty is a pass. A missing start is never a pass. */
export function judge(starts: readonly Start[]) {
  const names = new Map<string, number>()

  for (const item of starts) names.set(item.start, (names.get(item.start) ?? 0) + 1)

  return [
    ...(["quiet", "busy"] as const).flatMap((kind) => {
      const count = starts.filter((item) => item.kind === kind).length

      return count === needed ? [] : [`${count} ${kind} starts, ${needed} needed`]
    }),
    ...[...names].flatMap(([name, count]) => (count > 1 ? [`${name}: reported ${count} times`] : [])),
    ...starts.flatMap(problems),
  ]
}

function summary(starts: readonly Start[], found: readonly string[]) {
  const row = (kind: Start["kind"]) => {
    const own = starts.filter((item) => item.kind === kind)
    const ready = own.flatMap((item) => (item.readyMs > 0 ? [item.readyMs] : [])).sort((left, right) => left - right)
    const middle = ready[Math.floor(ready.length / 2)]

    return `| ${[
      kind,
      own.length,
      own.filter((item) => item.fatalMs > 0 || item.windowMs > 0).length,
      own.filter((item) => item.engines.some(lost)).length,
      middle === undefined ? "none" : seconds(middle),
      ready.length === 0 ? "none" : seconds(ready[ready.length - 1]!),
    ].join(" | ")} |`
  }

  return [
    `## First starts: ${found.length === 0 ? "PASS" : "FAIL"}`,
    "",
    "| computer | starts | error page or box | engine lost | ready, middle | ready, slowest |",
    "| --- | --- | --- | --- | --- | --- |",
    row("quiet"),
    row("busy"),
    "",
    ...found.map((problem) => `- ${problem}`),
    "",
  ].join("\n")
}

if (import.meta.main) {
  const starts: Start[] = []

  for await (const file of glob("**/results.jsonl", { cwd: process.argv[2]! })) {
    const lines = (await readFile(`${process.argv[2]}/${file}`, "utf8")).split("\n").filter((line) => line.trim() !== "")

    // SAFETY: first-start.ps1 of this same commit writes these lines, one complete Start each.
    starts.push(...lines.map((line) => JSON.parse(line) as Start))
  }

  const found = judge(starts)
  const text = summary(starts, found)

  console.log(text)

  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, text)

  if (found.length > 0) process.exitCode = 1
}
