export * as InstructionDiscovery from "./instruction-discovery.js"

import { Clock, Context, Effect, Layer, Schema, Types } from "effect"
import { makeLocationNode } from "@openrho/util/effect/app-node"
import { createPatch } from "diff"
import { Bus } from "./bus.js"
import { Instructions } from "./instructions/index.js"
import { State } from "./state.js"

export class File extends Schema.Class<File>("InstructionDiscovery.File")({
  // An absolute file path, or the URL of a configured remote instruction.
  path: Schema.String,
  content: Schema.String,
}) {}

const Files = Schema.Array(File)
const key = Instructions.Key.make("core/instructions")

// A file that is only held for a moment (a virus scanner, a sync program) can be read again soon after.
const TRIES = ["100 millis", "300 millis", "900 millis"] as const

// Files that stay unreadable are not waited for at every step.
const WAIT_AGAIN_MS = 30_000

export const Event = {
  Updated: Bus.ephemeral({ type: "instruction-discovery.updated", schema: {} }),
}

export type Data = {
  files: Map<string, Types.DeepMutable<File>>
  available: boolean
}

export type Editor = {
  list: () => readonly Types.DeepMutable<File>[]
  // Map insertion order is render order: config adds global then nearest-to-farthest project files;
  // sibling contributors interleave by transform registration order.
  add: (file: File) => void
  update: (path: string, update: (file: Types.DeepMutable<File>) => void) => void
  remove: (path: string) => void
  unavailable: () => void
}

export interface Interface extends State.Transformable<Editor> {
  // Discovery policy lives here because internal plugins have no per-composition options channel.
  // Move it into plugin config once plugins can consume their own options.
  readonly project: boolean
  readonly global: boolean
  // Read CLAUDE.md where no AGENTS.md exists, and ~/.claude/CLAUDE.md when the global AGENTS.md is missing.
  readonly claude: boolean
  readonly list: () => Effect.Effect<File[] | Instructions.Unavailable>
  /** Instructions that cannot be read are read again a few times first; after that the chat goes on without them. */
  readonly load: () => Effect.Effect<Instructions.List>
  /** Says how unavailable instructions are read again. */
  readonly recover: (read: Effect.Effect<void>) => Effect.Effect<void>
  /** Reads unavailable instructions again now; whether they can be read. */
  readonly retry: () => Effect.Effect<boolean>
}

export const Options = Schema.Struct({
  project: Schema.optional(Schema.Boolean),
  global: Schema.optional(Schema.Boolean),
  claude: Schema.optional(Schema.Boolean),
})
export type Options = typeof Options.Type

export class Service extends Context.Service<Service, Interface>()("@openrho/InstructionDiscovery") {}

export const layer = (options?: Options) =>
  Layer.effect(
    Service,
    Effect.gen(function* () {
      const bus = yield* Bus.Service
      const state = State.create<Data, Editor>({
        name: "instruction-discovery",
        initial: () => ({ files: new Map(), available: true }),
        editor: (editor) => ({
          list: () => Array.from(editor.files.values()),
          add: (file) => editor.files.set(file.path, new File(file) as Types.DeepMutable<File>),
          update: (path, update) => {
            const current = editor.files.get(path)
            if (!current) return
            update(current)
            current.path = path
          },
          remove: (path) => editor.files.delete(path),
          unavailable: () => {
            editor.available = false
          },
        }),
        notify: () => bus.publish(Event.Updated, {}).pipe(Effect.asVoid),
      })

      const source = (value: ReadonlyArray<File> | Instructions.Unavailable | Instructions.Removed) =>
        Instructions.make<ReadonlyArray<File>>({
          key,
          optional: true,
          codec: Schema.toCodecJson(Files),
          read: Effect.succeed(value),
          render: {
            initial: render,
            changed: renderUpdate,
            removed: () => "Previously loaded instructions no longer apply.",
          },
        })

      const list = Effect.fn("InstructionDiscovery.list")(function* () {
        const current = state.get()
        if (!current.available) return Instructions.unavailable
        return Array.from(current.files.values())
      })

      const recovery: { read?: Effect.Effect<void>; waited?: number } = {}

      const retry = Effect.fn("InstructionDiscovery.retry")(function* () {
        if (!state.get().available && recovery.read) yield* recovery.read
        return state.get().available
      })

      const settle = Effect.fn("InstructionDiscovery.settle")(function* () {
        if (state.get().available || !recovery.read || (yield* retry())) return
        const now = yield* Clock.currentTimeMillis
        if (recovery.waited !== undefined && now - recovery.waited < WAIT_AGAIN_MS) return
        recovery.waited = now
        for (const wait of TRIES) {
          yield* Effect.sleep(wait)
          if (yield* retry()) {
            recovery.waited = undefined
            return
          }
        }
        yield* Effect.logWarning("instructions stay unreadable; chats go on without them")
      })

      return Service.of({
        project: options?.project !== false,
        global: options?.global !== false,
        claude: options?.claude !== false,
        transform: state.transform,
        reload: state.reload,
        list,
        retry,
        recover: (read) => Effect.sync(() => void (recovery.read = read)),
        load: Effect.fn("InstructionDiscovery.load")(function* () {
          yield* settle()
          const files = yield* list()
          if (!Array.isArray(files)) return source(files)
          return source(files.length === 0 ? Instructions.removed : files)
        }),
      })
    }),
  )

export function configured(options?: Options) {
  return makeLocationNode({
    service: Service,
    layer: layer(options),
    deps: [Bus.node],
  })
}

export const node = configured()

// CLAUDE.md stands in for AGENTS.md in a directory that has none.
export function filenames(discovery: Pick<Interface, "claude">) {
  return discovery.claude ? ["AGENTS.md", "CLAUDE.md"] : ["AGENTS.md"]
}

export function render(files: ReadonlyArray<File>) {
  return files.map((file) => `Instructions from: ${file.path}\n${file.content}`).join("\n\n")
}

function renderUpdate(previous: ReadonlyArray<File>, current: ReadonlyArray<File>) {
  const changes = Instructions.diffByKey(
    previous,
    current,
    (file) => file.path,
    (before, after) => before.content !== after.content,
  )
  const parts = [
    ...changes.removed.map((file) => `The instructions from ${file.path} no longer apply.`),
    ...changes.added.map((file) => `New instructions apply from:\n${render([file])}`),
    ...changes.changed.map(({ previous: before, current: after }) => {
      const patch = createPatch(after.path, before.content, after.content, "", "", { context: 3 })
      const diff = [
        `The instructions from ${after.path} changed. Here's the diff:`,
        "```diff",
        patch.slice(patch.indexOf("@@")).trimEnd(),
        "```",
      ].join("\n")
      const replacement = `The instructions changed:\n${render([after])}`
      return diff.length < replacement.length ? diff : replacement
    }),
  ]
  return parts.length === 0 ? undefined : parts.join("\n\n")
}
