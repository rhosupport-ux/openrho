export * as ConfigFound from "./found.js"

import path from "path"
import { parse } from "jsonc-parser"
import { isRecord } from "@openrho/util/record"
import type { FoundProvider } from "@openrho/schema/config"
import { ConfigMigrateV1 } from "../v1/config/migrate.js"

// What other programs on this computer already have. Names only: a key leaves its file when the person asks for it.

/** Where OpenRho keeps its settings and its keys: beside ours. */
export const places = (global: { readonly config: string; readonly data: string }) => ({
  settings: ["config.json", "opencode.json", "opencode.jsonc"].map((name) =>
    path.join(path.dirname(global.config), "opencode", name),
  ),
  keys: path.join(path.dirname(global.data), "opencode", "auth.json"),
})

type Text = (path: string) => string | undefined
type Entry = { readonly root: "provider" | "providers"; readonly name: string; readonly value: unknown }

const read = (text: string | undefined): Record<string, unknown> => {
  const parsed: unknown = text === undefined ? undefined : parse(text, [], { allowTrailingComma: true })
  return isRecord(parsed) ? parsed : {}
}

/** Both forms a settings file may write a provider in. */
const written = (text: string | undefined): Entry[] => {
  const file = read(text)
  return (["provider", "providers"] as const).flatMap((root) => {
    const entries = file[root]
    return isRecord(entries) ? Object.entries(entries).map(([name, value]) => ({ root, name, value })) : []
  })
}

const identity = (entry: Entry) => (entry.root === "provider" ? ConfigMigrateV1.providerID(entry.name) : entry.name)

const keys = (text: string | undefined) =>
  Object.entries(read(text)).flatMap(([id, value]) =>
    isRecord(value) && value.type === "api" && typeof value.key === "string" && value.key
      ? [{ id: ConfigMigrateV1.providerID(id), key: value.key }]
      : [],
  )

const VARIABLE = /^.+_API_KEY$/

export function list(
  at: ReturnType<typeof places>,
  text: Text,
  env: Readonly<Record<string, string | undefined>>,
): FoundProvider[] {
  const found = new Map<string, FoundProvider>()
  for (const file of at.settings) {
    for (const entry of written(text(file))) {
      const value = isRecord(entry.value) ? entry.value : {}
      found.set(identity(entry), {
        id: identity(entry),
        ...(typeof value.name === "string" && value.name ? { name: value.name } : {}),
        from: "opencode",
        path: file,
        models: isRecord(value.models) ? Object.keys(value.models).length : 0,
      })
    }
  }
  for (const { id } of keys(text(at.keys)))
    if (!found.has(id)) found.set(id, { id, from: "opencode", path: at.keys, models: 0 })
  const variables = Object.entries(env)
    .flatMap(([name, value]): FoundProvider[] => {
      return value?.trim() && VARIABLE.test(name) ? [{ id: name, from: "env", env: name, models: 0 }] : []
    })
    .toSorted((a, b) => a.id.localeCompare(b.id))
  return [...found.values(), ...variables]
}

/** All of one provider: its entries as they are written, and its key. */
export function one(at: ReturnType<typeof places>, text: Text, id: string) {
  const entry = at.settings
    .flatMap((file) => written(text(file)).map((item) => ({ ...item, file })))
    .findLast((item) => identity(item) === id)
  const key = keys(text(at.keys)).find((item) => item.id === id)?.key
  if (!entry && !key) return undefined
  return {
    ...(entry ? { entry: { root: entry.root, name: entry.name, value: moved(entry.value, path.dirname(entry.file)) } } : {}),
    ...(key ? { key } : {}),
  }
}

/** `{file:./key}` counts from the file it stands in, so a copy elsewhere names the whole path. */
function moved(value: unknown, from: string): unknown {
  if (typeof value === "string")
    return value.replace(/\{file:([^}]+)\}/g, (all, file: string) =>
      file.startsWith("~") || path.isAbsolute(file) ? all : `{file:${path.join(from, file)}}`,
    )
  if (Array.isArray(value)) return value.map((item) => moved(item, from))
  if (isRecord(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, moved(item, from)]))
  return value
}
