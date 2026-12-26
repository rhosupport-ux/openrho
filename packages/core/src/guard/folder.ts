export * as GuardFolder from "./folder.js"

import { createHash } from "node:crypto"
import path from "node:path"
import { Directory, Document, Info, type Entry } from "@openrho/schema/config"
import { Guard } from "@openrho/schema/guard"
import { FSUtil } from "@openrho/util/fs-util"
import { makeGlobalNode } from "@openrho/util/effect/app-node"
import { Clock, Context, Effect, Layer, Option, Schema } from "effect"
import { Bus } from "../bus.js"
import { GuardMemory } from "./memory.js"
import { PluginSourceDirectory } from "../plugin/source-directory.js"

export const EVERYTHING = "guard:choice:everything"
const FOLDER = "guard:folder:"
const decodeChoice = Schema.decodeUnknownOption(Guard.Choice)
const decodeAnswer = Schema.decodeUnknownOption(Schema.Struct({ mark: Schema.String, yes: Schema.Boolean }))

/**
 * What a folder's own settings may say before a person said yes to that folder. Everything else waits: it starts a
 * program, sends something somewhere, or decides where a key goes. A setting nobody thought of here waits too.
 */
const PLAIN = new Set<string>([
  "$schema",
  "model",
  "default_agent",
  "permissions",
  "policies",
  "agents",
  "snapshots",
  "watcher",
  "media",
  "tool_output",
  "compaction",
  "skills",
  "pick_skills",
  "next_asks",
  "commands",
  "instructions",
  "username",
  "timezone",
] satisfies (keyof Info | "$schema")[])

/** A command's text runs this in the shell before anybody reads it. */
export const RUNS = /!`[^`]+`/

type Item = Guard.FolderItem

export interface Interface {
  /** A folder's settings without what waits for a person's yes, and whether anything does. */
  readonly hold: (input: {
    readonly folder: string
    readonly home: string
    readonly entries: readonly Entry[]
  }) => Effect.Effect<readonly Entry[]>
  readonly list: () => Effect.Effect<readonly Guard.Folder[]>
  /** A person's answer to exactly what they were shown: when it has changed since, it is asked again. */
  readonly answer: (input: {
    readonly folder: string
    readonly mark: string
    readonly yes: boolean
  }) => Effect.Effect<void>
  /** Whether a change of the choice changes anything for this folder. */
  readonly concerns: (folder: string) => boolean
}

export class Service extends Context.Service<Service, Interface>()("@openrho/GuardFolder") {}

const url = (text: string) => /^[a-z][a-z\d+.-]*:/i.test(text) && !path.isAbsolute(text)
const short = (text: string) => (text.length > 400 ? `${text.slice(0, 400)}…` : text)

/** One settings file in two parts: what may count now, and what waits. */
function part(info: Info) {
  const plain: Record<string, unknown> = {}
  const waits: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(info)) {
    if (value === undefined) continue
    if (!PLAIN.has(key)) {
      waits[key] = value
      continue
    }
    if (key === "skills" || key === "instructions") {
      const all = value as readonly string[]
      plain[key] = all.filter((item) => !url(item))
      if (all.some(url)) waits[key] = all.filter(url)
      continue
    }
    if (key === "commands") {
      const all = Object.entries(value as NonNullable<Info["commands"]>)
      plain[key] = Object.fromEntries(all.filter(([, item]) => !RUNS.test(item.template)))
      const run = all.filter(([, item]) => RUNS.test(item.template))
      if (run.length) waits[key] = Object.fromEntries(run)
      continue
    }
    plain[key] = value
  }
  return { plain: new Info(plain), waits: waits as Partial<Info> }
}

/** What waits, in a person's words: the line that would run, never a value that may be a key. */
function items(waits: Partial<Info>, file: string): Item[] {
  return Object.entries(waits).flatMap(([key, value]): Item[] => {
    if (key === "mcp")
      return Object.entries((value as NonNullable<Info["mcp"]>).servers ?? {}).map(([name, server]) => ({
        kind: "connector",
        name,
        text: short("command" in server ? server.command.join(" ") : "url" in server ? String(server.url) : ""),
        file,
      }))
    if (key === "plugins")
      return (value as NonNullable<Info["plugins"]>)
        .map((plugin) => (typeof plugin === "string" ? plugin : plugin.package))
        .filter((name) => !name.startsWith("-"))
        .map((name) => ({ kind: "plugin", name, text: name, file }))
    if (key === "commands")
      return Object.entries(value as NonNullable<Info["commands"]>).map(([name, command]) => ({
        kind: "command",
        name: `/${name}`,
        text: short(RUNS.exec(command.template)?.[0].slice(2, -1) ?? ""),
        file,
      }))
    if (key === "providers")
      return Object.entries(value as NonNullable<Info["providers"]>).map(([name, provider]) => {
        const address = provider.settings && "baseURL" in provider.settings ? provider.settings.baseURL : undefined
        return { kind: "provider", name, text: typeof address === "string" ? address : name, file }
      })
    if (key === "lsp" || key === "formatter")
      return typeof value === "object" && value !== null
        ? Object.entries(value).map(([name, tool]) => ({
            kind: "program" as const,
            name,
            text: short(Array.isArray(tool?.command) ? tool.command.join(" ") : name),
            file,
          }))
        : [{ kind: "setting", name: key, text: String(value), file }]
    if (key === "skills" || key === "instructions")
      return (value as readonly string[]).map((text) => ({ kind: "setting", name: key, text: short(text), file }))
    return [{ kind: "setting", name: key, text: typeof value === "object" ? key : short(String(value)), file }]
  })
}

const make = (open: boolean) =>
  Effect.gen(function* () {
    const memory = yield* GuardMemory.Service
    const bus = yield* Bus.Service
    const fs = yield* FSUtil.Service
    const known = new Map<string, { readonly mark: string; readonly items: readonly Item[] }>()

    const go = Effect.fnUntraced(function* () {
      if (open) return true
      const choice = Option.getOrUndefined(decodeChoice(memory.get(EVERYTHING)))
      return choice?.mode === "go" && (choice.until === undefined || choice.until > (yield* Clock.currentTimeMillis))
    })

    const said = (folder: string) => Option.getOrUndefined(decodeAnswer(memory.get(FOLDER + folder)))

    /** The files in a settings folder that start by themselves, and the commands that run something. */
    const starts = Effect.fnUntraced(function* (directory: string) {
      const plugins = yield* PluginSourceDirectory.discover(fs, directory)
      const commands = yield* fs
        .scan("{command,commands}/**/*.md", { cwd: directory, absolute: true, dot: true, symlink: true })
        .pipe(Effect.orElseSucceed(() => [] as string[]))
      const running = yield* Effect.filter(commands, (file) =>
        fs.readFileStringSafe(file).pipe(
          Effect.map((text) => text !== undefined && RUNS.test(text)),
          Effect.orElseSucceed(() => false),
        ),
      )
      return { plugins, commands: running.toSorted() }
    })

    const hold = Effect.fn("GuardFolder.hold")(function* (input: {
      readonly folder: string
      readonly home: string
      readonly entries: readonly Entry[]
    }) {
      if (open) return input.entries
      const relative = (file: string) => path.relative(input.folder, file) || file
      const waiting: Item[] = []
      const all: unknown[] = []
      const parts = yield* Effect.forEach(input.entries, (entry) =>
        Effect.gen(function* () {
          const place = entry.path === undefined ? undefined : path.dirname(entry.path)
          // The person's own home folder, and what lies above it, is no project somebody else wrote.
          if (place === undefined || place === input.home || FSUtil.contains(place, input.home))
            return { held: entry, whole: entry }
          if (entry.type === "directory") {
            const found = yield* starts(entry.path)
            const targets = [...found.plugins, ...found.commands]
            all.push(targets.map(relative))
            waiting.push(
              ...found.plugins.map(
                (file): Item => ({ kind: "plugin", name: path.basename(file), text: relative(file), file }),
              ),
              ...found.commands.map(
                (file): Item => ({
                  kind: "command",
                  name: `/${path.basename(file, ".md")}`,
                  text: relative(file),
                  file,
                }),
              ),
            )
            return {
              held: new Directory({ ...entry, starts: [] }),
              whole: new Directory({ ...entry, starts: targets }),
            }
          }
          const { plain, waits } = part(entry.info)
          const found = items(waits, entry.path!)
          if (found.length === 0) return { held: entry, whole: entry }
          waiting.push(...found)
          all.push([relative(entry.path!), waits])
          return { held: new Document({ ...entry, info: plain }), whole: entry }
        }),
      )
      if (waiting.length === 0) {
        known.delete(input.folder)
        return parts.map((item) => item.whole)
      }
      const mark = createHash("sha256").update(JSON.stringify(all)).digest("hex")
      const before = known.get(input.folder)?.mark
      known.set(input.folder, { mark, items: waiting })
      // A window that shows this folder asks its person now.
      if (before !== mark) yield* bus.publish(Guard.Event.Updated, {})
      if (yield* go()) return parts.map((item) => item.whole)
      const answer = said(input.folder)
      return parts.map((item) => (answer?.yes === true && answer.mark === mark ? item.whole : item.held))
    })

    const list = Effect.fn("GuardFolder.list")(function* () {
      const free = yield* go()
      return Array.from(known, ([folder, found]) => {
        const answer = said(folder)
        const same = answer?.mark === found.mark
        const state = free || (same && answer.yes) ? ("yes" as const) : same ? ("no" as const) : ("waits" as const)
        return { folder, ...found, state }
      })
    })

    const answer = Effect.fn("GuardFolder.answer")(function* (input: {
      readonly folder: string
      readonly mark: string
      readonly yes: boolean
    }) {
      if (known.get(input.folder)?.mark === input.mark)
        yield* memory.set(FOLDER + input.folder, { mark: input.mark, yes: input.yes })
      yield* bus.publish(Guard.Event.Updated, {})
    })

    return Service.of({ hold, list, answer, concerns: (folder) => known.has(folder) })
  })

/** `open`: every folder may start what it names, for a machine whose owner said so as the engine started. */
export const configured = (open: boolean) =>
  makeGlobalNode({
    service: Service,
    layer: Layer.effect(Service, make(open)),
    deps: [GuardMemory.node, Bus.node, FSUtil.node],
  })

export const node = configured(["off", "go"].includes(process.env.OPENRHO_GUARD ?? ""))
