export * as OpenRhoSettings from "./openrho-settings.js"

import { ToolFailure } from "@openrho/ai/effect"
import { FSUtil } from "@openrho/util/fs-util"
import { isRecord } from "@openrho/util/record"
import type { Document, Entry } from "@openrho/schema/config"
import { isDeepStrictEqual } from "node:util"
import { Effect, Option, Schema } from "effect"
import type { Config } from "../../config.js"
import { Permission } from "../../permission.js"
import type { Tool } from "../../tool.js"
import { OpenRhoSettingsList } from "./openrho-settings-list.js"

const Input = Schema.Struct({
  action: Schema.optionalKey(Schema.Literals(["list", "change"])).annotate({
    description: "`list` reads the settings; `change` changes one of them. Left out, a name with a value is a change.",
  }),
  about: Schema.optionalKey(Schema.String).annotate({
    description:
      "Words to look for in a setting's name or what it does. Only for `list`; without it every setting is listed.",
  }),
  name: Schema.optionalKey(Schema.String).annotate({
    description: "The setting's name from `list`. Only for `change`.",
  }),
  value: Schema.optionalKey(Schema.Json).annotate({
    description: "The new value, in the form `list` says it can be. Only for `change`.",
  }),
})

const Listed = Schema.Struct({
  kind: Schema.Literals(["engine", "window"]).annotate({
    description: "`engine` is a setting this tool reads and changes; `window` is one the person changes in Settings.",
  }),
  name: Schema.String,
  does: Schema.String.annotate({ description: "What it does, in one sentence." }),
  now: Schema.optionalKey(Schema.String).annotate({
    description: "What it is now, in words. Absent for a setting of the window.",
  }),
  can: Schema.String.annotate({ description: "What it can be." }),
  from: Schema.optionalKey(Schema.String).annotate({
    description: "Where the value stands: the general settings, this project's settings, or the default.",
  }),
  where: Schema.String.annotate({ description: "The place in the window that shows it." }),
  link: Schema.optionalKey(Schema.String).annotate({
    description: "The address of the page of Settings a setting of the window lives on.",
  }),
})

const Changed = Schema.Struct({
  name: Schema.String,
  before: Schema.String.annotate({ description: "What it was before this change, in words." }),
  after: Schema.String.annotate({ description: "What it is now, in words." }),
  from: Schema.String.annotate({ description: "Where the old value stood." }),
})

const Output = Schema.Struct({
  settings: Schema.optionalKey(Schema.Array(Listed)),
  changed: Schema.optionalKey(Changed),
})

/** The value a settings file holds at a path, or undefined when it holds none. */
const valueAt = (info: unknown, path: readonly string[]) =>
  path.reduce<unknown>((value, key) => (isRecord(value) ? value[key] : undefined), info)

/** The settings file the value stands in, from the highest that sets it; the person's own file wins over the general one. */
const standing = (entries: readonly Entry[], setting: OpenRhoSettingsList.Setting) =>
  entries
    .filter((entry): entry is Document => entry.type === "document")
    .findLast((entry) => valueAt(entry.info, setting.path) !== undefined)

const inProject = (document: Document, directory: string) =>
  document.path !== undefined && FSUtil.contains(directory, document.path)

/** Where a value is: the general settings (the one file a change is written to), this project's own, another, or none. */
const whereItStands = (document: Document | undefined, directory: string) => {
  if (!document) return "the default"
  if (document.writable) return "the general settings"
  if (inProject(document, directory) || document.path === undefined) return "this project's settings"
  // A folder above the chat's, or a second file beside the general one.
  return `the settings file ${document.path}`
}

/**
 * The settings tool of OpenRho itself: it reads and changes the settings the engine holds, and for the settings of the
 * window it answers with the page of Settings where the person changes them. Every change asks the person first, and
 * the answer says what it was, so putting it back is one more change.
 */
export const SettingsTool = (input: {
  readonly config: Config.Interface
  readonly permission: Permission.Interface
  /** The folder of the chat, which tells this project's settings from the general ones. */
  readonly directory: string
  /** What this computer offers now: the models, the agents and the search providers. */
  readonly known: () => Effect.Effect<OpenRhoSettingsList.Known, unknown>
}) => ({
  name: "settings",
  description: [
    "Read and change the settings of OpenRho itself.",
    "`list` shows each setting, what it does, what it is now and what it can be; `change` changes one, and the person is asked first.",
    "OpenRho is the chat app you run in: Marketplace, Computers, Memory and Automations are parts of it.",
  ].join(" "),
  input: Input,
  output: Output,
  options: { namespace: "openrho", codemode: true },
  execute: (request: typeof Input.Type, context: Tool.Context) =>
    Effect.gen(function* () {
      const entries = yield* input.config.entries()
      const knownNow = () =>
        input
          .known()
          .pipe(
            Effect.mapError((error) => new ToolFailure({ message: "Unable to read what this computer offers", error })),
          )
      // A name with a value is a change, whether or not it says so: a list instead would look like an answer to it.
      const action = request.action ?? (request.name !== undefined && request.value !== undefined ? "change" : "list")
      if (action === "list") {
        const known = yield* knownNow()
        const settings = OpenRhoSettingsList.settings()
        return { output: { settings: list(settings, known, entries, input.directory, request.about) } }
      }

      if (request.name === undefined) return yield* new ToolFailure({ message: "Name a setting from `list`." })
      // A setting of the window is answered before the engine's lists are read: it needs none of them.
      const window = OpenRhoSettingsList.WINDOW_SETTINGS.find((item) => item.name === request.name)
      if (window)
        return yield* new ToolFailure({
          message:
            window.says ??
            `Only the person changes ${window.name}, in ${window.where}.${window.link ? ` Give them this link: ${window.link}` : ""}`,
        })
      const known = yield* knownNow()
      const settings = OpenRhoSettingsList.settings()
      const setting = settings.find((item) => item.name === request.name)
      if (!setting)
        return yield* new ToolFailure({
          message:
            "There is no setting of that name here. `list` shows them; everything else only the person changes, in Settings.",
        })

      const shown = (value: unknown) => setting.show(value, known)
      const title = setting.title ?? setting.name
      const document = standing(entries, setting)
      const before = document ? setting.read(valueAt(document.info, setting.path)) : undefined
      // Writing the general setting would change nothing here: the value in the other file keeps winning.
      if (document && !document.writable)
        return yield* new ToolFailure({
          message:
            document.path === undefined || inProject(document, input.directory)
              ? `This project's own settings set ${setting.name} to ${shown(before)}. That wins over the general settings, so change it in the project's settings file.`
              : `The settings file ${document.path} sets ${setting.name} to ${shown(before)}. That wins over the general settings, so change it there.`,
        })

      const decoded = Schema.decodeUnknownOption(setting.check)(request.value)
      if (Option.isNone(decoded))
        return yield* new ToolFailure({ message: `${setting.name} takes ${setting.can}. ${setting.does}` })
      const after = decoded.value
      const refused = setting.refuse?.(after, known)
      if (refused !== undefined) return yield* new ToolFailure({ message: refused })
      const from = whereItStands(document, input.directory)
      if (document && isDeepStrictEqual(before, after))
        return {
          output: { changed: { name: setting.name, before: shown(before), after: shown(after), from } },
          content: `${title} is already ${shown(after)}.`,
        }

      yield* input.permission.assert({
        action: "openrho_settings",
        resources: [setting.name],
        metadata: { setting: setting.name },
        facts: {
          setting: { name: title, before: shown(before), after: shown(after) },
        },
        ...Permission.invocation(context),
      })
      if (!input.config.update)
        return yield* new ToolFailure({ message: "These settings cannot be changed from here." })
      yield* input.config
        .update(setting.patch(after))
        .pipe(Effect.mapError((error) => new ToolFailure({ message: `Unable to change ${setting.name}`, error })))

      return {
        output: { changed: { name: setting.name, before: shown(before), after: shown(after), from } },
        content: `Changed ${title} from ${shown(before)} to ${shown(after)} in the general settings.`,
      }
    }).pipe(
      Effect.mapError((error) =>
        error instanceof ToolFailure
          ? error
          : new ToolFailure({ message: "Unable to read or change a setting", error }),
      ),
    ),
})

/** Every setting, or the ones whose name or words match; the window's come after the engine's. */
function list(
  settings: readonly OpenRhoSettingsList.Setting[],
  known: OpenRhoSettingsList.Known,
  entries: readonly Entry[],
  directory: string,
  about: string | undefined,
) {
  const terms = about?.toLowerCase().split(/\s+/).filter(Boolean) ?? []
  const engine = settings.map((setting) => {
    const document = standing(entries, setting)
    const before = document ? setting.read(valueAt(document.info, setting.path)) : undefined
    return {
      kind: "engine" as const,
      name: setting.name,
      does: setting.does,
      now: setting.show(before, known),
      can: setting.can,
      from: whereItStands(document, directory),
      where: setting.where,
    }
  })
  const window = OpenRhoSettingsList.WINDOW_SETTINGS.map((setting) => ({
    kind: "window" as const,
    name: setting.name,
    does: setting.does,
    can: setting.can ?? "only the person changes it, in Settings",
    where: setting.where,
    // A key that stands there with nothing in it is no answer the tool may give.
    ...(setting.link === undefined ? {} : { link: setting.link }),
  }))
  return [...engine, ...window].filter((item) =>
    terms.every((term) => `${item.name} ${item.does}`.toLowerCase().includes(term)),
  )
}
