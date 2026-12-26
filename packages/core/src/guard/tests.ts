export * as GuardTests from "./tests.js"

import { find, type Finding, type Look } from "./finding.js"
import type { GuardPlace } from "./place.js"

// A test run starts every test file it finds, not only the one a line names.
const MAX_FILES = 200
const MAX_FOLDERS = 400
const SKIP = /^(?:node_modules|dist|build|out|coverage|target|vendor|venv|__pycache__|\..+)\/$/
const NODE = /(?:^|\/)(?:test|test-[^/]+|[^/]*[._-]test)\.[cm]?[jt]s$|(?:^|\/)test\/.*\.[cm]?js$/
const SPEC = /[._](?:test|spec)\.[cm]?[jt]sx?$|(?:^|\/)__tests__\/.*\.[cm]?[jt]sx?$/
const PYTEST = /(?:^|\/)(?:test_[^/]*|[^/]*_test|conftest)\.py$/
const LOADS = /^(?:-r|--require|--import|--loader|--preload|-c|--config|-t|--test-name-pattern|-k|-m|--reporter)$/

/** `filter`: a word that is no file picks the files whose path has it. */
type Run = { readonly words: readonly string[]; readonly fits: RegExp; readonly filter: boolean }

/** The files a test run starts, or undefined when the line is no test run. */
function names(program: string, args: readonly string[]): Run | undefined {
  // `npx vitest`, `pnpm exec jest`, `uv run pytest`.
  if (/^(?:npx|bunx|pnpm|yarn|uv|poetry|pipenv)$/.test(program)) {
    const at = args.findIndex((arg) => !arg.startsWith("-") && !/^(?:exec|dlx|run)$/.test(arg))
    return /^(?:jest|vitest|pytest)$/.test(args[at] ?? "") ? names(args[at], args.slice(at + 1)) : undefined
  }
  const plain = args.filter((arg, index) => !arg.startsWith("-") && !LOADS.test(args[index - 1] ?? ""))
  if (program === "node") return args.includes("--test") ? { words: plain, fits: NODE, filter: false } : undefined
  if (program === "bun" || program === "deno")
    return plain[0] === "test" ? { words: plain.slice(1), fits: SPEC, filter: program === "bun" } : undefined
  if (program === "jest" || program === "vitest")
    return /^(?:list|init|bench)$/.test(plain[0] ?? "")
      ? undefined
      : { words: plain.filter((word, index) => index > 0 || !/^(?:run|watch|dev|related)$/.test(word)), fits: SPEC, filter: true }
  if (program === "pytest" || program === "py.test") return { words: plain, fits: PYTEST, filter: false }
  if (/^py(?:thon[\d.]*)?$/.test(program) && args[0] === "-m" && args[1] === "pytest")
    return { words: plain.slice(1), fits: PYTEST, filter: false }
  return undefined
}

/**
 * What the tests a line starts would delete of the project. Tests make folders and clear them away again all day, so
 * only a delete that names a folder which is there now counts.
 */
export function judge(program: string, args: readonly string[], place: GuardPlace.Place, look: Look) {
  const run = names(program, args)
  if (!run) return undefined
  // Ten tests that empty the same folder are one question.
  const found = new Map<string, Finding>()
  for (const file of files(run, place, look)) {
    const text = look.read(place.resolve(file) ?? "")
    const lost = text === undefined ? undefined : loses(text, file, place)
    if (text !== undefined && lost !== undefined && !found.has(lost))
      found.set(lost, find.inside(find.remove("many", lost, undefined), file, text))
  }
  return [...found.values()]
}

function files(run: Run, place: GuardPlace.Place, look: Look) {
  const all = (folder: string) => {
    const queue = [folder]
    const seen: string[] = []
    for (let at = 0; at < queue.length && at < MAX_FOLDERS; at++) {
      const from = queue[at]
      for (const item of look.list?.(place.resolve(from || ".") ?? "") ?? []) {
        if (!item.endsWith("/")) seen.push(from + item)
        else if (!SKIP.test(item)) queue.push(from + item)
      }
    }
    return seen
  }
  const words = run.words.map((word) => word.replaceAll("\\", "/").replace(/^\.\//, "").replace(/::.*$/, ""))
  const picked =
    words.length === 0
      ? all("").filter((file) => run.fits.test(file))
      : words.flatMap((word) => {
          if (/[*?[{]/.test(word)) {
            const fits = pattern(word)
            return all(word.replace(/[^/]*[*?[{].*$/, "")).filter((file) => fits.test(file))
          }
          if (/\.\w+$/.test(word) && look.exists(place.resolve(word) ?? "")) return [word]
          const inside = all(`${word.replace(/\/$/, "")}/`.replace(/^\.?\/$/, "")).filter((file) => run.fits.test(file))
          if (inside.length > 0 || !run.filter) return inside
          return all("").filter((file) => run.fits.test(file) && file.includes(word))
        })
  return [...new Set(picked)].slice(0, MAX_FILES)
}

const pattern = (glob: string) =>
  new RegExp(
    `^${glob
      .replace(/[.+^$()|]/g, "\\$&")
      .replace(/\{([^}]*)\}/g, (_, list: string) => `(?:${list.replaceAll(",", "|")})`)
      .replace(/\*\*\/|\*\*|\*|\?/g, (part) =>
        part === "**/" ? "(?:.*/)?" : part === "**" ? ".*" : part === "*" ? "[^/]*" : "[^/]",
      )}$`,
  )

const DELETES = /\b(?:rmtree|rimraf|rm_rf|remove_tree|rm(?:Sync|dirSync|dir)?|emptyDir(?:Sync)?|removeSync)\s*\(\s*/g

/** A folder or file of the project that is there now and that a delete in the text names. */
function loses(code: string, file: string, place: GuardPlace.Place) {
  for (const match of code.matchAll(DELETES)) {
    const said = target(code, code.slice(match.index + match[0].length), file)
    if (said === undefined) continue
    const where = place.judge(said)
    if (!where.exists || where.sort === "scratch") continue
    if (/(?:^|[\\/])(?:dist|build|out|tmp|temp|coverage|target|node_modules|\.\w[^\\/]*)(?:[\\/]|$)/.test(said)) continue
    return where.path
  }
  return undefined
}

/** The path a call is given: written there, joined from written parts, or a name that stands for one of these. */
function target(code: string, rest: string, file: string, named = true): string | undefined {
  const text = /^(["'`])([^"'`$\n]+)\1\s*[,)\n;]/.exec(rest)
  if (text) return text[2]
  const joined = /^(?:(?:path|os\.path)\.)?(?:join|resolve)\(([^()]*(?:process\.cwd\(\)|os\.getcwd\(\))?[^()]*)\)/.exec(rest)
  if (joined) {
    const parts = joined[1]
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) =>
        /^(?:__dirname|import\.meta\.(?:dir|dirname))$/.test(part)
          ? file.replace(/[^/]*$/, "") || "."
          : /^(?:process\.cwd\(\)|os\.getcwd\(\))$/.test(part)
            ? "."
            : /^(["'`])([^"'`$]*)\1$/.exec(part)?.[2],
      )
    return parts.includes(undefined) ? undefined : normal(parts.join("/"))
  }
  const name = /^([A-Za-z_$][\w$]*)\s*[,)]/.exec(rest)?.[1]
  if (!name || !named) return undefined
  // Set more than once, it is not known which one counts.
  const set = Array.from(code.matchAll(new RegExp(`(?<![\\w$.])${name.replaceAll("$", "\\$")}\\s*=(?!=)\\s*`, "g")))
  return set.length === 1
    ? target(code, `${code.slice(set[0].index + set[0][0].length).split("\n", 1)[0]}\n`, file, false)
    : undefined
}

const normal = (path: string) =>
  path
    .split("/")
    .reduce<string[]>((out, part) => {
      if (part === "" && out.length > 0) return out
      if (part === ".") return out
      if (part === ".." && out.length > 0 && out.at(-1) !== "..") return out.slice(0, -1)
      return [...out, part]
    }, [])
    .join("/")
