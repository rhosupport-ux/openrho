export * as GuardMemory from "./memory.js"

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto"
import { copyFileSync, linkSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { Global } from "@openrho/util/global"
import { makeGlobalNode } from "@openrho/util/effect/app-node"
import { isRecord } from "@openrho/util/record"
import { Context, Effect, Layer, type Schema } from "effect"
import { KV } from "../kv.js"

const PREFIX = "guard:"

/**
 * What a person chose and allowed. While the engine runs it stands in the engine's own memory, from the person's own
 * click: a program that writes the same words into the database changes nothing. For the next start each entry is kept
 * with a seal, and one without a right seal is as if nobody had ever said it.
 */
export interface Interface {
  readonly get: (key: string) => Schema.Json | undefined
  readonly list: (prefix: string) => readonly { readonly key: string; readonly value: Schema.Json }[]
  readonly set: (key: string, value: Schema.Json) => Effect.Effect<void>
  /** Holds until the engine stops; the next start finds what was set before. */
  readonly hold: (key: string, value: Schema.Json) => Effect.Effect<void>
  readonly remove: (key: string) => Effect.Effect<void>
}

export class Service extends Context.Service<Service, Interface>()("@openrho/GuardMemory") {}

// The database gives an object back with its names in another order.
const plain = (value: unknown): string =>
  Array.isArray(value)
    ? `[${value.map(plain).join(",")}]`
    : isRecord(value)
      ? `{${Object.keys(value)
          .toSorted()
          .map((key) => `${JSON.stringify(key)}:${plain(value[key])}`)
          .join(",")}}`
      : JSON.stringify(value)

const kept = (file: string) => {
  try {
    const key = readFileSync(file)
    return key.length === 32 ? key : undefined
  } catch {
    return undefined
  }
}

/**
 * Lies among the engine's own keys: a program that names it is asked about first. Unreadable, it is made anew. Of two
 * engines that start at once, both use the key of the first: with its own, one would forget every yes at its next start.
 */
export function secret(folder: string) {
  const file = path.join(folder, "guard.key")
  const found = kept(file)
  if (found) return found
  const made = randomBytes(32)
  const own = `${file}.${randomBytes(6).toString("hex")}`
  try {
    mkdirSync(folder, { recursive: true, mode: 0o700 })
    writeFileSync(own, made, { mode: 0o600 })
    try {
      linkSync(own, file)
    } catch {
      const other = kept(file)
      if (other) return other
      copyFileSync(own, file)
    }
  } catch {
  } finally {
    rmSync(own, { force: true })
  }
  return made
}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const kv = yield* KV.Service
    const key = secret((yield* Global.Service).state)
    const seal = (name: string, value: unknown) =>
      createHmac("sha256", key)
        .update(`${name}\n${plain(value)}`)
        .digest()
    const known = new Map<string, Schema.Json>()
    for (const entry of yield* KV.scanAll(kv, PREFIX)) {
      const { value, seal: found } = isRecord(entry.value) ? entry.value : {}
      const given = typeof found === "string" ? Buffer.from(found, "base64url") : Buffer.alloc(0)
      const right = value === undefined ? undefined : seal(entry.key, value)
      if (right && given.length === right.length && timingSafeEqual(given, right)) {
        known.set(entry.key, value as Schema.Json)
        continue
      }
      yield* Effect.logWarning("guard entry without a right seal is left out", { key: entry.key })
      yield* kv.remove(entry.key)
    }
    return Service.of({
      get: (name) => known.get(name),
      list: (prefix) =>
        Array.from(known, ([name, value]) => ({ key: name, value })).filter((entry) => entry.key.startsWith(prefix)),
      set: Effect.fn("GuardMemory.set")(function* (name, value) {
        known.set(name, value)
        yield* kv.set(name, { value, seal: seal(name, value).toString("base64url") })
      }),
      hold: (name, value) => Effect.sync(() => void known.set(name, value)),
      remove: Effect.fn("GuardMemory.remove")(function* (name) {
        known.delete(name)
        yield* kv.remove(name)
      }),
    })
  }),
)

export const node = makeGlobalNode({ service: Service, layer, deps: [KV.node, Global.node] })
