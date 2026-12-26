import { expect } from "bun:test"
import { Effect } from "effect"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { AppNodeBuilder } from "@openrho/core/effect/app-node-builder"
import { Bus } from "@openrho/core/bus"
import { Database } from "@openrho/core/database/database"
import { Project } from "@openrho/core/project"
import { ProjectTable } from "@openrho/core/project/sql"
import { AbsolutePath } from "@openrho/core/schema"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { Global } from "@openrho/util/global"
import { testEffect } from "./lib/effect"

const abs = (value: string) => AbsolutePath.make(value)

// The home as the person sees it is a link to a folder on another disk.
const real = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "rho-real-home-")))
const link = path.join(os.tmpdir(), "rho-linked-home-" + process.pid)
fs.symlinkSync(real, link)
process.on("exit", () => {
  fs.rmSync(link, { force: true })
  fs.rmSync(real, { recursive: true, force: true })
})

const layer = (home: string) =>
  AppNodeBuilder.build(LayerNode.group([Project.node, Database.node, Bus.node]), [
    Global.node.replace(Global.layerWith({ home })),
  ])

const itLink = testEffect(layer(link))
const itReal = testEffect(layer(real))

const chat = (home: string) => abs(path.join(home, "OpenRho", "Chats", "2026-12-25-ab12cd34"))

const seed = (directory: ReturnType<typeof abs>) =>
  Effect.gen(function* () {
    const db = (yield* Database.Service).db
    yield* db
      .insert(ProjectTable)
      .values([
        {
          id: Project.ID.make("chat"),
          worktree: directory,
          sandboxes: [],
          time_created: 1,
          time_updated: 1,
          time_active: 2,
        },
        {
          id: Project.ID.make("work"),
          worktree: abs("/work"),
          sandboxes: [],
          time_created: 1,
          time_updated: 1,
          time_active: 1,
        },
      ])
      .run()
  })

itReal.effect("a chat folder under the real home is hidden", () =>
  Effect.gen(function* () {
    yield* seed(chat(real))
    const project = yield* Project.Service
    const list = (yield* project.list()).map((item) => item.canonical)
    expect(list).not.toContain(chat(real))
  }),
)

itLink.effect("a chat folder under a symlinked home is hidden too", () =>
  Effect.gen(function* () {
    yield* seed(chat(real))
    const project = yield* Project.Service
    const list = (yield* project.list()).map((item) => item.canonical)
    expect(list).not.toContain(chat(real))
  }),
)
