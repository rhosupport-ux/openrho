import { expect } from "bun:test"
import { Effect } from "effect"
import { KV } from "@openrho/core/kv"
import { PluginHost } from "@openrho/core/plugin/host"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { testEffect } from "../lib/effect"

const it = testEffect(LayerNode.compile(KV.node))

it.effect("what a built-in plugin saved under its earlier id is there under ours, carried once", () =>
  Effect.gen(function* () {
    const kv = yield* KV.Service
    // The earlier id in pieces: the own-name rename must leave it as that release wrote it.
    const before = PluginHost.storage(kv, ["open", "code.goal"].join(""))
    const after = PluginHost.storage(kv, "openrho.goal")
    yield* before.set("session:one", { text: "made up" })
    yield* before.set("session:two", { text: "old" })
    yield* after.set("session:two", { text: "newer" })

    yield* PluginHost.carryStorage(kv, "openrho.")

    expect(yield* after.get("session:one")).toEqual({ text: "made up" })
    expect(yield* after.get("session:two")).toEqual({ text: "newer" })
    expect(yield* before.get("session:one")).toEqual({ text: "made up" })
    // What is removed since is not brought back.
    yield* after.remove("session:one")
    yield* PluginHost.carryStorage(kv, "openrho.")
    expect(yield* after.get("session:one")).toBeUndefined()
  }),
)
