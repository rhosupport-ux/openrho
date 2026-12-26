import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { NodeFileSystem, NodePath } from "@effect/platform-node"
import { Effect, Layer } from "effect"
import { cleanStages } from "./cli-stages"
import { placeCli } from "./cli-place"
import { chooseEngine, enginePlace, noteOwn } from "./engine-place"

let base: string

let root: string

let asked: string[]

beforeEach(() => {
  base = mkdtempSync(path.join(tmpdir(), "openrho-engine-"))
  root = path.join(base, "ai.rhobear.engine")
  asked = []
  writeFileSync(path.join(base, "OpenRho.exe"), "")
})

afterEach(() => rmSync(base, { recursive: true, force: true }))

const run = <A, E>(effect: Effect.Effect<A, E, never>) => Effect.runPromise(effect)

const provide = Effect.provide(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer))

const engine = (version: string) => {
  const file = path.join(root, `${version}-x64`, "openrho-cli.exe")
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, version)

  return file
}

/** The second program, as its own installer leaves it. */
const second = (needs: string, installed = true) => {
  const program = path.join(base, "Second.exe")

  if (installed) writeFileSync(program, "")
  mkdirSync(path.join(root, "users"), { recursive: true })
  writeFileSync(
    path.join(root, "users/ai.rhobear.second.json"),
    JSON.stringify({ app: "ai.rhobear.second", needs, program, checked: {} }),
  )
}

const choose = (version: string, options: { trusted?: boolean; missing?: boolean; unsigned?: string[] } = {}) =>
  run(
    chooseEngine({
      root,
      app: "ai.rhobear.openrho",
      program: path.join(base, "OpenRho.exe"),
      version,
      own: options.missing
        ? undefined
        : { path: path.join(root, `${version}-x64`, "openrho-cli.exe"), trusted: options.trusted ?? true },
      executable: "openrho-cli.exe",
      arch: "x64",
      signed: async (file) => {
        const found = path.basename(path.dirname(file))
        asked.push(found)

        return !options.unsigned?.includes(found)
      },
    }).pipe(provide),
  )

const clean = (current: string, keep: string[] = []) =>
  run(
    cleanStages(path.join(root, `${current}-x64`, "openrho-cli.exe"), {
      keep,
      roots: [],
      shared: root,
      app: "ai.rhobear.openrho",
    }).pipe(provide),
  )

describe("which engine starts", () => {
  test("alone, OpenRho runs its own and asks nobody about it, also after an older OpenRho was put back", async () => {
    engine("2.6.1")
    const own = engine("2.6.0")
    expect(await choose("2.6.0")).toEqual({ version: "2.6.0", path: own })
    expect(await choose("2.6.0", { trusted: false })).toEqual({ version: "2.6.0", path: own })
    expect(asked).toEqual([])
  })

  test("closed during its first start, right after the engine moved out of the app: the next start knows it", async () => {
    const bundled = path.join(base, "openrho-cli.exe")
    writeFileSync(bundled, "2.6.0")
    const moved = path.join(root, "2.6.0-x64", "openrho-cli.exe")
    const own = { app: "ai.rhobear.openrho", needs: "2.6.0", program: path.join(base, "OpenRho.exe") }
    await run(noteOwn(root, { ...own, bundled, stage: "2.6.0-x64" }).pipe(provide))
    await run(placeCli({ bundled, moved, copied: path.join(base, "copy.exe") }).pipe(provide))
    expect(existsSync(bundled)).toBe(false)
    expect(await choose("2.6.0", { trusted: false, unsigned: ["2.6.0-x64"] })).toEqual({
      version: "2.6.0",
      path: moved,
    })
    expect(asked).toEqual([])
  })

  test("another program's newer engine is used, and its signature is checked once", async () => {
    second("2.6.1")
    const newer = engine("2.7.0")
    engine("2.6.1")
    engine("2.6.0")
    expect(await choose("2.6.0")).toEqual({ version: "2.7.0", path: newer })
    expect(await choose("2.6.0")).toEqual({ version: "2.7.0", path: newer })
    expect(asked).toEqual(["2.7.0-x64"])
    writeFileSync(newer, "swapped for something else")
    await choose("2.6.0")
    expect(asked).toEqual(["2.7.0-x64", "2.7.0-x64"])
  })

  test("one that is not signed by us never starts: the next good one does", async () => {
    second("2.6.0")
    engine("2.8.0")
    const good = engine("2.7.0")
    const own = engine("2.6.0")
    expect(await choose("2.6.0", { unsigned: ["2.8.0-x64"] })).toEqual({ version: "2.7.0", path: good })
    writeFileSync(good, "swapped")
    expect(await choose("2.6.0", { unsigned: ["2.8.0-x64", "2.7.0-x64"] })).toEqual({ version: "2.6.0", path: own })
    expect(existsSync(path.join(root, "2.8.0-x64"))).toBe(true)
  })

  test("a too old one of the other program is left alone", async () => {
    second("2.5.0")
    engine("2.5.0")
    const own = engine("2.6.0")
    expect(await choose("2.6.0")).toEqual({ version: "2.6.0", path: own })
  })

  test("an app without its own engine takes a good one, and says so when there is none", async () => {
    const found = engine("2.6.2")
    engine("2.5.9")
    expect(await choose("2.6.0", { missing: true })).toEqual({ version: "2.6.2", path: found })
    expect(await choose("2.7.0", { missing: true })).toBeUndefined()
  })

  test("the app notes that it uses the folder, also for the uninstaller", async () => {
    engine("2.6.0")
    await choose("2.6.0")
    const program = path.join(base, "OpenRho.exe")
    expect(JSON.parse(readFileSync(path.join(root, "users/ai.rhobear.openrho.json"), "utf8"))).toMatchObject({
      app: "ai.rhobear.openrho",
      needs: "2.6.0",
      program,
    })
    expect(readFileSync(path.join(root, "users/ai.rhobear.openrho.path")).toString("utf16le")).toBe(program)
  })
})

describe("clean-up in the shared folder", () => {
  const left = () => readdirSync(root).filter((name) => name !== "users")

  test("alone, only the current engine and the running one stay", async () => {
    for (const version of ["2.5.9", "2.6.0", "2.6.1"]) engine(version)
    await clean("2.6.0", ["2.5.9-x64"])
    expect(left().toSorted()).toEqual(["2.5.9-x64", "2.6.0-x64"])
  })

  test("with a second program, an old engine goes when the current one is good for both", async () => {
    second("2.5.9")

    for (const version of ["2.5.9", "2.6.0", "2.7.0"]) engine(version)
    await clean("2.6.0")
    expect(left().toSorted()).toEqual(["2.6.0-x64", "2.7.0-x64"])
  })

  test("what the second program still needs stays", async () => {
    second("2.6.5")

    for (const version of ["2.5.9", "2.6.0"]) engine(version)
    await clean("2.6.0")
    expect(left().toSorted()).toEqual(["2.5.9-x64", "2.6.0-x64"])
  })

  test("a second program that was deleted by hand no longer counts", async () => {
    second("2.6.5", false)

    for (const version of ["2.5.9", "2.6.0"]) engine(version)
    await clean("2.6.0")
    expect(left()).toEqual(["2.6.0-x64"])
  })
})

describe("enginePlace", () => {
  const appID = "ai.rhobear.openrho"
  const installed = "C:\\Users\\a\\AppData\\Local\\Programs\\ai.rhobear.openrho\\OpenRho.exe"

  test("lies beside the installed Windows app, where neither an update nor clearing the app's data reaches it", () => {
    expect(
      enginePlace({ platform: "win32", packaged: true, executable: installed, appID, home: "C:\\Users\\a" }),
    ).toEqual({
      root: "C:\\Users\\a\\AppData\\Local\\Programs\\ai.rhobear.engine",
      moves: true,
    })
  })

  test("is one folder per person on a Mac and on Linux, where the file is copied", () => {
    expect(
      enginePlace({
        platform: "darwin",
        packaged: true,
        executable: "/Applications/OpenRho.app/x",
        appID,
        home: "/Users/a",
      }),
    ).toEqual({ root: "/Users/a/Library/Application Support/ai.rhobear.engine", moves: false })
    expect(
      enginePlace({ platform: "linux", packaged: true, executable: "/opt/OpenRho/openrho", appID, home: "/home/a" }),
    ).toEqual({
      root: "/home/a/.local/share/ai.rhobear.engine",
      moves: false,
    })
  })

  test.each([
    ["an unpacked build", { packaged: true, executable: "C:\\build\\win-unpacked\\OpenRho.exe" }],
    ["a development run", { packaged: false, executable: installed }],
  ])("is not used for %s", (_name, input) => {
    expect(enginePlace({ platform: "win32", appID, home: "C:\\Users\\a", ...input })).toBeUndefined()
  })
})
