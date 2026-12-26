import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { NodeFileSystem, NodePath } from "@effect/platform-node"
import { Effect, Layer } from "effect"
import { placeCli, placeSecretTool } from "./cli-place"

let root: string

let bundled: string

let moved: string

let copied: string

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "openrho-cli-place-"))
  bundled = path.join(root, "app/resources/openrho-cli.exe")
  moved = path.join(root, "ai.rhobear.engine/2.5.10-x64/openrho-cli.exe")
  copied = path.join(root, "data/cli/2.5.10-x64/openrho-cli.exe")
  mkdirSync(path.dirname(bundled), { recursive: true })
  writeFileSync(bundled, "new")
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

const place = (input: { bundled: string; moved?: string; copied: string }) =>
  Effect.runPromise(placeCli(input).pipe(Effect.provide(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer))))

const put = (file: string, content: string) => {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, content)
}

// The service outlives the app, and Windows cannot replace a running program, so the CLI must never run from the
// install directory an update replaces. These cases say where it runs instead, and that there is always one to run.
describe("placeCli", () => {
  test("a first start moves the CLI out of the install directory, leaving one copy", async () => {
    expect(await place({ bundled, moved, copied })).toEqual({ path: moved, how: "moved" })
    expect(readFileSync(moved, "utf8")).toBe("new")
    expect(existsSync(bundled)).toBe(false)
    expect(existsSync(copied)).toBe(false)
  })

  test("a later start runs the moved CLI", async () => {
    await place({ bundled, moved, copied })
    expect(await place({ bundled, moved, copied })).toEqual({ path: moved, how: "reused" })
  })

  test("a move that fails copies, as before, and keeps the installed file", async () => {
    // A file where the directory should be: nothing can be created or renamed there.
    writeFileSync(path.join(root, "ai.rhobear.engine"), "")
    expect(await place({ bundled, moved, copied })).toEqual({ path: copied, how: "copied" })
    expect(readFileSync(copied, "utf8")).toBe("new")
    expect(readFileSync(bundled, "utf8")).toBe("new")
    expect(await place({ bundled, moved, copied })).toEqual({ path: copied, how: "reused" })
  })

  test("installing the same version again replaces a damaged CLI", async () => {
    put(moved, "damaged")
    expect(await place({ bundled, moved, copied })).toEqual({ path: moved, how: "moved" })
    expect(readFileSync(moved, "utf8")).toBe("new")
  })

  test("a moved CLI that cannot be replaced, because it runs, is used as it is", async () => {
    // A directory cannot be replaced by a file, as a running program cannot on Windows.
    mkdirSync(path.join(moved, "in-use"), { recursive: true })
    expect(await place({ bundled, moved, copied })).toEqual({ path: moved, how: "reused" })
    expect(existsSync(bundled)).toBe(true)
  })

  test("without a place to move to, the CLI is copied", async () => {
    expect(await place({ bundled, copied })).toEqual({ path: copied, how: "copied" })
    expect(existsSync(bundled)).toBe(true)
  })
})

describe("secret-tool travels with the engine", () => {
  const travel = (from: string, to: string) =>
    Effect.runPromise(placeSecretTool(from, to).pipe(Effect.provide(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer))))

  test("the folder is copied beside the engine, because an AppImage is gone when it closes", async () => {
    const resources = path.join(root, "mount/resources")
    const engine = path.join(root, "ai.rhobear.engine/2.6.0-x64")
    mkdirSync(path.join(resources, "linux-secret/lib"), { recursive: true })
    writeFileSync(path.join(resources, "linux-secret/secret-tool"), "tool")
    writeFileSync(path.join(resources, "linux-secret/lib/libsecret-1.so.0"), "library")

    await travel(resources, engine)
    await travel(resources, engine)

    expect(readFileSync(path.join(engine, "linux-secret/lib/libsecret-1.so.0"), "utf8")).toBe("library")
    expect(statSync(path.join(engine, "linux-secret/secret-tool")).mode & 0o111).not.toBe(0)
  })

  test("a package without the folder changes nothing", async () => {
    await travel(path.join(root, "app/resources"), path.join(root, "engine"))

    expect(existsSync(path.join(root, "engine/linux-secret"))).toBe(false)
  })
})
