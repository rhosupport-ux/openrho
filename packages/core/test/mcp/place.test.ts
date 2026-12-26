import { describe, expect } from "bun:test"
import fs from "node:fs/promises"
import path from "node:path"
import { Effect, Layer } from "effect"
import { tmpdirScoped } from "../fixture/tmpdir"
import { testEffect } from "../lib/effect"
import type { Era } from "./fixture/server"
import { stdio, world } from "./harness"

const it = testEffect(Layer.empty)

// Each process appends its pid to a file in the folder it runs in, so a file says where a server ran and how often.
const PIDS = "server.pids"
// Kept awake, so that every place that has its own process shows one: a server whose tools are already known would start
// only at its first use.
const RUNS = { pids: PIDS, timeout: { idle: 0 } }
const ran = (directory: string) =>
  Effect.promise(() => fs.readFile(path.join(directory, PIDS), "utf8").catch(() => "")).pipe(
    Effect.map((text) => text.split("\n").filter(Boolean).length),
  )

const folders = Effect.gen(function* () {
  const root = (yield* tmpdirScoped()).path
  const made = {
    home: path.join(root, "home"),
    one: path.join(root, "one"),
    inside: path.join(root, "one", "packages", "app"),
    two: path.join(root, "two"),
  }
  yield* Effect.promise(() => Promise.all(Object.values(made).map((item) => fs.mkdir(item, { recursive: true }))))
  return made
})

describe("where a local server runs", () => {
  for (const era of ["modern", "legacy"] satisfies ReadonlyArray<Era>) {
    it.live(`a ${era} one from the person's settings once, in their home folder, for every folder`, () =>
      Effect.gen(function* () {
        const at = yield* folders
        const places = yield* world
        const servers = { fixture: stdio({ era }, RUNS) }
        for (const directory of [at.one, at.inside, at.two]) {
          const place = yield* places.open({ directory, home: at.home, own: true, servers })
          expect(yield* place.settled("fixture")).toEqual({ status: "connected" })
          expect(yield* place.mcp.callTool({ server: "fixture", name: "echo" })).toMatchObject({ isError: false })
        }
        expect(yield* Effect.all([ran(at.home), ran(at.one), ran(at.inside), ran(at.two)])).toEqual([1, 0, 0, 0])
      }),
    )

    it.live(`a ${era} one from a project's settings once per project, in the project's folder`, () =>
      Effect.gen(function* () {
        const at = yield* folders
        const places = yield* world
        const servers = { fixture: stdio({ era }, RUNS) }
        for (const [directory, project] of [
          [at.one, at.one],
          [at.inside, at.one],
          [at.two, at.two],
        ]) {
          const file = path.join(project, ".openrho", "openrho.jsonc")
          const place = yield* places.open({ directory, home: at.home, file, servers })
          expect(yield* place.settled("fixture")).toEqual({ status: "connected" })
          // It still learns which folder it is for.
          expect((yield* place.mcp.callTool({ server: "fixture", name: "roots" })).structured).toEqual({
            kind: "roots",
            roots: [{ uri: Bun.pathToFileURL(project).href }],
          })
        }
        expect(yield* Effect.all([ran(at.home), ran(at.one), ran(at.inside), ran(at.two)])).toEqual([0, 1, 0, 1])
      }),
    )
  }

  for (const [name, fields, expected] of [
    ["with pool off", { pool: false }, [0, 1, 1]],
    ["with a cwd that names a folder in each project", { cwd: "." }, [0, 1, 1]],
    ["that a project lists again", {}, [0, 1, 1]],
  ] as const)
    it.live(`one of the person's ${name} runs in every folder`, () =>
      Effect.gen(function* () {
        const at = yield* folders
        const places = yield* world
        for (const directory of [at.one, at.two]) {
          const listed = name.includes("lists again")
          const place = yield* places.open({
            directory,
            home: at.home,
            own: !listed,
            file: listed ? path.join(directory, "openrho.jsonc") : undefined,
            servers: { fixture: stdio({ era: "modern" }, { ...RUNS, ...fields }) },
          })
          expect(yield* place.settled("fixture")).toEqual({ status: "connected" })
        }
        expect(yield* Effect.all([ran(at.home), ran(at.one), ran(at.two)])).toEqual([...expected])
      }),
    )

  for (const era of ["modern", "legacy"] satisfies ReadonlyArray<Era>) {
    for (const [what, named] of [
      ["work on an open page", ["navigate_page", "click"]],
      ["keep a page until it is closed", ["look_at_page", "try_it", "close_page"]],
      ["click on a page", ["page_goto", "page_click"]],
      ["choose the project", ["activate_project"]],
      ["choose the folder", ["git_set_working_dir"]],
    ] as const)
      it.live(`a ${era} one whose tools ${what} runs in every folder`, () =>
        Effect.gen(function* () {
          const at = yield* folders
          const places = yield* world
          const servers = { fixture: stdio({ era, named }, RUNS) }
          for (const directory of [at.one, at.two]) {
            const place = yield* places.open({ directory, home: at.home, own: true, servers })
            expect(yield* place.settled("fixture")).toEqual({ status: "connected" })
            expect(yield* place.mcp.callTool({ server: "fixture", name: "echo" })).toMatchObject({ isError: false })
          }
          // The first one in the home folder told us its tools and went.
          expect(yield* Effect.all([ran(at.home), ran(at.one), ran(at.two)])).toEqual([1, 1, 1])
        }),
      )

    it.live(`a ${era} one that writes pages, and keeps none open, still runs once`, () =>
      Effect.gen(function* () {
        const at = yield* folders
        const places = yield* world
        const servers = { fixture: stdio({ era, named: ["board_read", "page_edit", "page_publish"] }, RUNS) }
        for (const directory of [at.one, at.two]) {
          const place = yield* places.open({ directory, home: at.home, own: true, servers })
          expect(yield* place.settled("fixture")).toEqual({ status: "connected" })
        }
        expect(yield* Effect.all([ran(at.home), ran(at.one), ran(at.two)])).toEqual([1, 0, 0])
      }),
    )

    it.live(`a ${era} one that asks for the project gets it, and runs in every folder from then on`, () =>
      Effect.gen(function* () {
        const at = yield* folders
        const places = yield* world
        const servers = { fixture: stdio({ era }, RUNS) }
        const open = (directory: string) =>
          places
            .open({ directory, home: at.home, own: true, servers })
            .pipe(Effect.tap((place) => place.settled("fixture")))
        const one = yield* open(at.one)
        const two = yield* open(at.two)
        const root = (directory: string) => ({ roots: [{ uri: Bun.pathToFileURL(directory).href }] })
        const ask = { server: "fixture", name: "roots" }
        expect((yield* one.mcp.callTool(ask)).structured).toMatchObject(root(at.one))
        // At once, while the other folder's own process is still starting.
        expect((yield* two.mcp.callTool(ask)).structured).toMatchObject(root(at.two))
        expect((yield* one.mcp.callTool(ask)).structured).toMatchObject(root(at.one))
        expect(yield* Effect.all([ran(at.home), ran(at.one), ran(at.two)])).toEqual([1, 1, 1])
      }),
    )
  }

  it.live("with pool on it is shared even so", () =>
    Effect.gen(function* () {
      const at = yield* folders
      const places = yield* world
      const servers = {
        fixture: stdio({ era: "legacy", named: ["navigate_page", "click"] }, { ...RUNS, pool: true }),
      }
      for (const directory of [at.one, at.two]) {
        const place = yield* places.open({ directory, home: at.home, own: true, servers })
        expect(yield* place.settled("fixture")).toEqual({ status: "connected" })
      }
      expect(yield* Effect.all([ran(at.home), ran(at.one), ran(at.two)])).toEqual([1, 0, 0])
    }),
  )

  it.live("one of the person's that refuses to run without a root runs in every folder", () =>
    Effect.gen(function* () {
      const at = yield* folders
      const places = yield* world
      const servers = { fixture: stdio({ era: "legacy", rooted: true }, RUNS) }
      for (const directory of [at.one, at.two]) {
        const place = yield* places.open({ directory, home: at.home, own: true, servers })
        expect(yield* place.settled("fixture")).toEqual({ status: "connected" })
        // The first answer may still come from the shared one; the second waits for the folder's own.
        for (const _ of [1, 2])
          expect((yield* place.mcp.callTool({ server: "fixture", name: "roots" })).structured).toMatchObject({
            roots: [{ uri: Bun.pathToFileURL(directory).href }],
          })
      }
      // The first one in the home folder was asked once.
      expect(yield* Effect.all([ran(at.home), ran(at.one), ran(at.two)])).toEqual([1, 1, 1])
    }),
  )

  it.live("the last folder to let go stops it, and the next one starts it again", () =>
    Effect.gen(function* () {
      const at = yield* folders
      const places = yield* world
      const servers = { fixture: stdio({ era: "legacy" }, { pids: PIDS }) }
      const open = (directory: string) =>
        places
          .open({ directory, home: at.home, own: true, servers })
          .pipe(Effect.tap((place) => place.settled("fixture")))
      const one = yield* open(at.one)
      const two = yield* open(at.two)
      expect(yield* two.mcp.callTool({ server: "fixture", name: "echo" })).toMatchObject({ isError: false })
      yield* one.close
      expect(yield* two.mcp.callTool({ server: "fixture", name: "echo" })).toMatchObject({ isError: false })
      yield* two.close
      expect(yield* ran(at.home)).toBe(1)
      // Opening the folder is no reason to start it, using it is.
      const again = yield* open(at.one)
      expect(yield* ran(at.home)).toBe(1)
      expect(yield* again.mcp.callTool({ server: "fixture", name: "echo" })).toMatchObject({ isError: false })
      expect(yield* ran(at.home)).toBe(2)
    }),
  )
})
