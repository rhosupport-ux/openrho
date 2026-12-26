export * as Config from "./config.js"

import { makeLocationNode } from "@openrho/util/effect/app-node"
import path from "path"
import { isDeepStrictEqual } from "node:util"
import { isRecord } from "@openrho/util/record"
import {
  applyEdits,
  findNodeAtLocation,
  modify,
  type ParseError,
  parse,
  parseTree,
  printParseErrorCode,
} from "jsonc-parser"
import {
  Clock,
  Context,
  Effect,
  FiberHandle,
  FiberMap,
  Layer,
  Option,
  PubSub,
  Ref,
  Schema,
  Semaphore,
  Stream,
} from "effect"
import {
  Directory,
  Document,
  Info,
  type Patch,
  type Problem,
  type Entry,
  Event,
  type Save,
  type TakenOut,
  type FoundProvider,
  type TakeOut,
} from "@openrho/schema/config"
import { App } from "./app.js"
import { Credential } from "./credential.js"
import { FlagResolve } from "./flag/resolve.js"
import { Bus } from "./bus.js"
import { Watcher } from "./filesystem/watcher.js"
import { FSUtil } from "@openrho/util/fs-util"
import { Global } from "@openrho/util/global"
import { Location } from "./location.js"
import { AbsolutePath } from "./schema.js"
import { ConfigVariable } from "./config/variable.js"
import { ConfigNormalize } from "./config/normalize.js"
import { ConfigDiscovery } from "./config/discovery.js"
import { ConfigWatch } from "./config/watch.js"
import { ConfigIntegration } from "./config/integration.js"
import { ManagedPolicy } from "./managed-policy.js"
import { Connection } from "@openrho/schema/connection"
import { Guard } from "@openrho/schema/guard"
import type { Provider } from "@openrho/schema/provider"
import { ConfigFound } from "./config/found.js"
import { ConfigMigrateV1 } from "./v1/config/migrate.js"
import { GuardFolder } from "./guard/folder.js"
import { WellKnown } from "./wellknown.js"
import { AppProcess } from "@openrho/util/process"
import { ChildProcess } from "effect/process"

const decodeOptions = { errors: "all", onExcessProperty: "ignore" } as const
const decodeInfo = Schema.decodeUnknownOption(Info, decodeOptions)

export function latest<K extends keyof Info>(entries: readonly Entry[], key: K): Info[K] | undefined {
  return entries.findLast((entry): entry is Document => entry.type === "document" && entry.info[key] !== undefined)
    ?.info[key]
}

/**
 * The line of a settings file's first syntax mistake, or undefined when the text has none. A missing comma is
 * reported where the parser expected it, at the next token, so that one points back to the line that lacks it.
 */
const mistakeLine = (text: string) => {
  const errors: ParseError[] = []
  parse(text, errors, { allowTrailingComma: true })
  const first = errors[0]
  // A file with nothing in it takes nothing away either.
  if (first === undefined || text.trim() === "") return undefined
  const offset =
    printParseErrorCode(first.error) === "CommaExpected" ? previousContentEnd(text, first.offset) : first.offset
  return text.slice(0, offset).split("\n").length
}

/** The offset just after the last non-whitespace character before `offset`. */
const previousContentEnd = (text: string, offset: number) => {
  for (let index = offset - 1; index >= 0; index--) if (!/\s/.test(text[index]!)) return index + 1
  return 0
}

/** Parses an inline JSON/JSONC config string into a Document without filesystem or Location services. */
export function parseInline(text: string): Option.Option<Document> {
  const errors: ParseError[] = []
  const input: unknown = parse(ConfigVariable.substituteEnv(text), errors, { allowTrailingComma: true })
  if (errors.length) return Option.none()
  const result = ConfigNormalize.normalize(input)
  if (result.type === "rejected") return Option.none()
  return Option.map(decodeInfo(result.encoded), (info) => new Document({ type: "document", info }))
}

export type IntegrationResult = ConfigIntegration.IntegrationResult

export class UnknownEntryError extends Schema.TaggedError<UnknownEntryError>()("Config.UnknownEntryError", {
  message: Schema.String,
}) {}

export interface Interface {
  /** Returns location config documents and discovery sources from lowest to highest priority. */
  readonly entries: () => Effect.Effect<Entry[]>
  /** Compatibility roots consumed by internal compatibility plugins. */
  readonly compatibility?: () => Effect.Effect<{
    readonly claude: readonly AbsolutePath[]
    readonly agents: readonly AbsolutePath[]
  }>
  /**
   * Streams raw filesystem updates under config roots. Config owns root
   * topology and watch reconciliation; domain owners filter this feed for the
   * source files they parse and rebuild their own state.
   */
  readonly changes: () => Stream.Stream<Watcher.Update>
  /** Updates supported global config fields while preserving unrelated JSONC content. */
  readonly update?: (patch: Patch) => Effect.Effect<void, FSUtil.Error>
  /** Takes one entry out of any settings file `entries` names, and keeps the file as it was beside it. */
  readonly takeOut?: (input: TakeOut) => Effect.Effect<TakenOut, FSUtil.Error | UnknownEntryError>
  /** Settings files that could not be read, by path and line. Empty while every one of them is readable. */
  readonly problems?: () => Effect.Effect<Problem[]>
  /** Providers OpenRho has on this computer, and keys in the environment; by name, never with a key. */
  readonly found?: () => Effect.Effect<FoundProvider[]>
  /** Copies one of OpenRho's providers to the global config. Answers with its stored key, for the key store. */
  readonly bring?: (id: string) => Effect.Effect<{ readonly key?: string }, FSUtil.Error | UnknownEntryError>
  /** Writes a connector or plugin of the person's own to the global config. */
  readonly save?: (input: Save) => Effect.Effect<void, FSUtil.Error>
  /**
   * The add-on folders named in the global config's `plugins`, and turning one on or off there. Not part of `update`:
   * a folder in `plugins` is code that runs, so only the add-on installer writes one.
   */
  readonly addons?: {
    readonly enabled: () => Effect.Effect<string[], FSUtil.Error>
    readonly set: (directory: string, on: boolean) => Effect.Effect<void, FSUtil.Error>
  }
  /**
   * Replaces, or clears with `undefined`, the document an integration connection contributes. It loads right after
   * managed policies: its settings layer below remote, user, and project config, while its policies outrank theirs.
   * Changing it reloads config like any other source.
   */
  readonly integration?: (
    integrationID: ConfigIntegration.Document["integrationID"],
    document: ConfigIntegration.Document | undefined,
  ) => Effect.Effect<IntegrationResult>
}

export const Options = Schema.Struct({
  project: Schema.optional(Schema.Boolean),
  // false skips the system and global config dirs, ~/.claude, and ~/.agents;
  // wellknown, file, and content entries still load.
  global: Schema.optional(Schema.Boolean),
  system: Schema.optional(Schema.Union([Schema.Boolean, Schema.String])),
  // false skips ~/.claude and project .claude dirs.
  claude: Schema.optional(Schema.Boolean),
  file: Schema.optional(Schema.String),
  content: Schema.optional(Schema.String),
  debounce: Schema.optional(Schema.DurationFromString),
})
export type Options = typeof Options.Type

export class Service extends Context.Service<Service, Interface>()("@openrho/Config") {}

export interface TestInterface extends Interface {
  /** Replaces the entries returned by subsequent entries() calls. */
  readonly setEntries: (entries: Entry[]) => Effect.Effect<void>
  /** Emits one filesystem update to every changes() subscriber. */
  readonly emitChange: (update: Watcher.Update) => Effect.Effect<void>
}

export class Test extends Context.Service<Test, TestInterface>()("@openrho/Config/Test") {}

/** In-memory config for tests: static entries with replaceable state and a test-driven change feed. */
export const testLayer = (
  initial: Entry[] = [],
  compatibility: { readonly claude: readonly AbsolutePath[]; readonly agents: readonly AbsolutePath[] } = {
    claude: [],
    agents: [],
  },
) =>
  Layer.effectContext(
    Effect.gen(function* () {
      const entries = yield* Ref.make(initial)
      const integrations = yield* Ref.make(new Map<string, ConfigIntegration.Document>())
      const updates = yield* PubSub.unbounded<Watcher.Update>()
      const service = Test.of({
        entries: () =>
          Effect.all([Ref.get(integrations), Ref.get(entries)]).pipe(
            Effect.map(([documents, entries]) => [...documents.values(), ...entries]),
          ),
        compatibility: () => Effect.succeed(compatibility),
        changes: () => Stream.fromPubSub(updates),
        setEntries: (next) => Ref.set(entries, next),
        emitChange: (update) => PubSub.publish(updates, update).pipe(Effect.asVoid),
        integration: (integrationID, document) =>
          Ref.update(integrations, (current) => {
            // Like config, keeps the document it holds when handed a deep-equal one.
            if (isDeepStrictEqual(current.get(integrationID), document)) return current
            const next = new Map(current)
            next.delete(integrationID)
            return document ? next.set(integrationID, document) : next
          }).pipe(
            Effect.andThen(Ref.get(integrations)),
            Effect.map((documents): IntegrationResult => {
              const document = documents.get(integrationID)
              return document ? { _tag: "Applied", document } : { _tag: "Cleared" }
            }),
          ),
      })
      return Context.empty().pipe(Context.add(Service, service), Context.add(Test, service))
    }),
  )

export const layer = (options?: Options) =>
  Layer.effect(
    Service,
    Effect.gen(function* () {
      const fs = yield* FSUtil.Service
      const location = yield* Location.Service
      const watcher = yield* Watcher.Service
      const bus = yield* Bus.Service
      const credentials = yield* Credential.Service
      const globalService = yield* Global.Service
      const wellknown = yield* WellKnown.Service
      const processes = yield* AppProcess.Service
      const app = yield* App.Service
      const overrides = yield* FlagResolve.Overrides
      const integrations = new Map<string, ConfigIntegration.Document>()
      // Integrations set their documents from outside this layer, so their reloads run with its services.
      const context = yield* Effect.context<FSUtil.Service | Global.Service | Location.Service>()
      const folders = yield* GuardFolder.Service
      const reloadLock = Semaphore.makeUnsafe(1)
      const updateLock = Semaphore.makeUnsafe(1)
      const parseInfo = Effect.fn("Config.parseInfo")(function* (text: string, source: string) {
        const errors: ParseError[] = []
        const input: unknown = parse(text, errors, { allowTrailingComma: true })
        if (errors.length) {
          yield* Effect.logWarning("configuration normalization diagnostic", {
            source,
            path: "$",
            kind: "invalid",
            action: "rejected malformed JSON or JSONC document",
          })
          return
        }
        const result = ConfigNormalize.normalize(input)
        // Every reload repeats routine notes. Rejected configs and dropped malformed or removed settings need a warning.
        yield* Effect.forEach(result.diagnostics, (diagnostic) => {
          const warn = result.type === "rejected" || diagnostic.kind === "invalid" || diagnostic.kind === "removed"
          const log = warn ? Effect.logWarning : Effect.logDebug
          return log("configuration normalization diagnostic", {
            source,
            path: diagnostic.path[0] === "$" ? "$" : `$.${diagnostic.path.join(".")}`,
            kind: diagnostic.kind,
            action: diagnostic.message,
          })
        })
        if (result.type === "rejected") return
        const info = Option.getOrUndefined(decodeInfo(result.encoded))
        if (info) return info
        yield* Effect.logWarning("configuration normalization diagnostic", {
          source,
          path: "$",
          kind: "invalid",
          action: "rejected canonical configuration after final validation",
        })
      })

      const loadFile = Effect.fnUntraced(function* (filepath: string, references: Set<string>, problems: Problem[]) {
        // A directory with a settings file's name is not a settings file, and reading it would fail the load.
        if (!(yield* fs.isFile(filepath))) return
        const text = yield* fs.readFileStringSafe(filepath)
        // A file we cannot read is not a settings file either.
        if (text === undefined) return
        references.add(filepath)
        const substituted = yield* ConfigVariable.substitute({ type: "path", path: filepath, text, references })
        const info = yield* parseInfo(substituted, filepath)
        if (!info) {
          // Only a syntax mistake has a line. A file that parses but is rejected later leaves no line to point at.
          const line = mistakeLine(substituted)
          if (line !== undefined) problems.push({ path: filepath, line })
          return
        }
        return new Document({ type: "document", path: AbsolutePath.make(filepath), info })
      })

      const loadWellknownEntry = Effect.fnUntraced(function* (entry: WellKnown.Entry, references: Set<string>) {
        const auth = entry.manifest.auth
        const credential = (yield* credentials.list(entry.integrationID)).at(-1)
        const variables = auth && credential?.value.type === "key" ? { [auth.env]: credential.value.key } : undefined
        // Logging out drops the saved remote config, so the source supplies nothing until a fresh fetch succeeds.
        if (!variables) return yield* wellknown.clearCached(entry.origin).pipe(Effect.as([]))
        // A failed refresh keeps the last resolved config so remote providers and allowlists do not disappear.
        const configs = yield* wellknown
          .resolve(entry, variables)
          .pipe(
            Effect.catch((error) =>
              Effect.logWarning("failed to load wellknown config", { source: entry.origin, error }).pipe(
                Effect.andThen(wellknown.cached(entry.origin)),
              ),
            ),
          )
        return yield* Effect.forEach(configs, (config) =>
          ConfigVariable.substitute({
            type: "virtual",
            source: entry.origin,
            dir: entry.origin,
            text: JSON.stringify(config),
            env: variables,
            references,
          }).pipe(
            Effect.flatMap((text) => parseInfo(text, entry.origin)),
            Effect.map((info) =>
              info
                ? new ConfigIntegration.WellKnownDocument({
                    type: "document",
                    info,
                    integrationID: entry.integrationID,
                  })
                : undefined,
            ),
          ),
        ).pipe(Effect.map((documents) => documents.filter((document) => document !== undefined)))
      })

      const loadWellknown = Effect.fn("Config.loadWellknown")(function* (references: Set<string>) {
        const entries = yield* wellknown
          .entries()
          .pipe(
            Effect.catch((error) =>
              Effect.logWarning("failed to discover wellknown config", { error }).pipe(Effect.as([] as const)),
            ),
          )
        return yield* Effect.forEach(entries, (entry) =>
          loadWellknownEntry(entry, references).pipe(
            Effect.map((documents) => ({ integrationID: entry.integrationID, documents })),
          ),
        )
      })

      // `integration.use` decides whether an integration may supply anything. Only managed policies can withhold the
      // documents an integration delivers, so a project file can never strip the Console document carrying org policy.
      // A withheld document keeps its policies, so denying an integration never lifts the restrictions it carries.
      const supplies = Effect.fnUntraced(function* (
        lockdown: ReturnType<typeof ManagedPolicy.statements>,
        integrationID: string,
        connection?: Connection.Info,
      ) {
        const stored =
          connection?.type === "credential" ? yield* credentials.get(Credential.ID.make(connection.id)) : undefined
        const resource = ManagedPolicy.integrationResource(
          integrationID,
          stored ? ManagedPolicy.account(stored.value) : undefined,
        )
        return ManagedPolicy.decision(lockdown, "integration.use", resource) !== "deny"
      })

      const loadPreferences = Effect.fn("Config.loadPreferences")(function* (
        plist: AbsolutePath,
        references: Set<string>,
      ) {
        const result = yield* processes
          .run(ChildProcess.make("/usr/bin/plutil", ["-convert", "json", "-o", "-", plist], { stdin: "ignore" }), {
            timeout: "10 seconds",
          })
          .pipe(Effect.flatMap(AppProcess.requireSuccess), Effect.option)
        if (Option.isNone(result)) {
          yield* Effect.logWarning("failed to convert managed preferences", { source: plist })
          return []
        }
        references.add(plist)
        const text = yield* ConfigVariable.substitute({
          type: "virtual",
          source: plist,
          dir: path.dirname(plist),
          text: ConfigDiscovery.stripPreferenceMetadata(result.value.stdout.toString()),
          references,
        })
        const info = yield* parseInfo(text, plist)
        return info ? [new Document({ type: "document", path: plist, info })] : []
      })

      const loadDirectory = Effect.fnUntraced(function* (
        directory: AbsolutePath,
        references: Set<string>,
        problems: Problem[],
      ) {
        return [
          ...(yield* Effect.forEach(ConfigDiscovery.names, (file) =>
            loadFile(path.join(directory, file), references, problems),
          ).pipe(Effect.map((configs) => configs.filter((config): config is Document => config !== undefined)))),
          new Directory({ type: "directory", path: directory }),
        ]
      })

      const load = Effect.fn("Config.load")(function* (sources: ConfigDiscovery.Sources) {
        const references = new Set<string>()
        const problems: Problem[] = []
        const direct = yield* Effect.forEach(sources.direct, (filepath) =>
          loadFile(filepath, references, problems),
        ).pipe(
          Effect.orDie,
          Effect.map((entries) => entries.filter((entry): entry is Document => entry !== undefined)),
        )

        const explicit = sources.explicit
          ? yield* loadFile(sources.explicit, references, problems).pipe(
              Effect.map((config) => (config ? [config] : [])),
              Effect.orDie,
            )
          : []
        const content =
          options?.content !== undefined
            ? yield* ConfigVariable.substitute({
                type: "virtual",
                source: "OPENRHO_CONFIG_CONTENT",
                dir: location.directory,
                text: options.content,
                references,
              }).pipe(
                Effect.flatMap((text) => parseInfo(text, "OPENRHO_CONFIG_CONTENT")),
                Effect.map((info) => (info ? [new Document({ type: "document", info })] : [])),
                Effect.orDie,
              )
            : []

        // Managed settings load last so they override everything, and MDM
        // preferences outrank the system directory as in V1. Policies evaluate
        // in reverse load order, so managed policies split off and load first
        // to keep final file-based authority.
        const managed = [
          ...(sources.system?.present
            ? yield* loadDirectory(sources.system.path, references, problems).pipe(Effect.orDie)
            : []),
          ...(sources.preferences ? yield* loadPreferences(sources.preferences, references).pipe(Effect.orDie) : []),
        ]
        const managedPolicies = managed
          .flatMap((entry) =>
            entry.type === "document" && entry.info.policies
              ? [
                  new Document({
                    type: "document",
                    path: entry.path,
                    info: new Info({ policies: entry.info.policies }),
                  }),
                ]
              : [],
          )
          .toReversed()
        const managedSettings = managed.map((entry) =>
          entry.type === "document"
            ? new Document({ ...entry, info: new Info({ ...entry.info, policies: undefined }) })
            : entry,
        )
        // Integration documents load right after managed policies: every remote, user, and project layer overrides
        // their settings, and since policies evaluate earliest-loaded first, only managed policies outrank theirs.
        // Global entries sit below explicit and direct files; project directories rank above them.
        const globalSupplementary = sources.global
          ? yield* loadDirectory(sources.global, references, problems).pipe(Effect.orDie)
          : []
        const projectSupplementary = yield* Effect.forEach(
          sources.project.filter((root) => root.present),
          (root) => loadDirectory(root.path, references, problems),
        ).pipe(
          Effect.orDie,
          Effect.map((entries) => entries.flat()),
        )
        // Whoever wrote these files need not be the person: what would start or send something waits for a yes.
        const theirs = yield* folders.hold({
          folder: location.directory,
          home: (yield* Global.Service).home,
          entries: [...direct, ...projectSupplementary],
        })
        const lockdown = ManagedPolicy.statements(managedPolicies)
        const integrated = yield* Effect.forEach(integrations.values(), (document) =>
          supplies(lockdown, document.integrationID, document.connection).pipe(
            Effect.map((allowed) => ConfigIntegration.result(document, allowed)),
          ),
        )
        const wellknownDocuments = yield* Effect.forEach(yield* loadWellknown(references).pipe(Effect.orDie), (entry) =>
          supplies(lockdown, entry.integrationID).pipe(
            Effect.map((allowed) =>
              allowed
                ? entry.documents
                : entry.documents.map(
                    (document) =>
                      new ConfigIntegration.WellKnownDocument({
                        ...document,
                        info: new Info({ policies: document.info.policies }),
                      }),
                  ),
            ),
          ),
        )
        const below = [
          ...managedPolicies,
          ...integrated.map((result) => result.document),
          ...wellknownDocuments.flat(),
          ...globalSupplementary,
          ...explicit,
          ...theirs,
        ]
        const above = [...content, ...managedSettings]
        // Config can't read the Flag service, which reads Config, so it resolves project_overlay from everything but
        // the overlay itself.
        const overlay = FlagResolve.resolve({ entries: [...below, ...above], channel: app.channel, overrides })
          .project_overlay.enabled
          ? yield* ConfigDiscovery.overlay(options)
          : undefined
        const effective = overlay ? { ...sources, project: [...sources.project, overlay] } : sources
        return {
          integrationResults: new Map(integrated.map((result) => [result.document.integrationID, result])),
          configs: [
            ...below,
            ...(overlay?.present ? yield* loadDirectory(overlay.path, references, problems).pipe(Effect.orDie) : []),
            ...above,
          ],
          problems,
          sources: effective,
          isInput: yield* ConfigWatch.inputs(effective, references),
        }
      })

      const initial = yield* ConfigDiscovery.discover(options)
      let { configs, isInput, sources, integrationResults, problems } = yield* load(initial)
      const updates = yield* PubSub.unbounded<Watcher.Update>()
      const reloads = yield* PubSub.sliding<void>(1)
      // Readiness rescans recover writes made before a watch attached.
      const requestReload = PubSub.publish(reloads, undefined).pipe(Effect.asVoid)
      const watched = yield* FiberMap.make<string>()
      const reconcile = Effect.fn("Config.reconcileWatches")(function* (sources: ConfigDiscovery.Sources) {
        const plan = ConfigWatch.plan(sources)
        for (const key of Array.from(watched, ([key]) => key)) {
          if (!plan.has(key)) yield* FiberMap.remove(watched, key)
        }
        for (const [key, target] of plan) {
          let real = target.path
          const ready = Effect.gen(function* () {
            real = yield* fs.resolve(target.path)
            yield* requestReload
          })
          yield* watcher.subscribe(target, ready).pipe(
            Effect.flatMap(
              Stream.runForEach((update) =>
                Effect.gen(function* () {
                  yield* PubSub.publish(updates, update)
                  if (isInput(update.path)) return yield* requestReload
                  // A new file in a folder's own plugins or commands is a new question.
                  if (/[\\/](?:plugins?|commands?)[\\/]/.test(update.path)) return yield* requestReload
                  // Native watches can report the canonical path even after the root was deleted.
                  if (real === target.path || !FSUtil.contains(real, update.path)) return
                  if (isInput(path.join(target.path, path.relative(real, update.path)))) yield* requestReload
                }),
              ),
            ),
            FiberMap.run(watched, key, { onlyIfMissing: true, startImmediately: true }),
          )
        }
      })

      const reloadUnlocked = Effect.fn("Config.reload")(function* () {
        const next = yield* load(yield* ConfigDiscovery.discover(options))
        isInput = next.isInput
        integrationResults = next.integrationResults
        yield* reconcile(next.sources)
        const compatibilityChanged =
          !isDeepStrictEqual(sources.claude, next.sources.claude) ||
          !isDeepStrictEqual(sources.agents, next.sources.agents)
        if (
          isDeepStrictEqual(configs, next.configs) &&
          isDeepStrictEqual(problems, next.problems) &&
          !compatibilityChanged
        )
          return
        sources = next.sources
        configs = next.configs
        problems = next.problems
        yield* bus.publish(Event.Updated, {})
      })

      const reload = () => reloadLock.withPermit(reloadUnlocked())

      // Subscribe eagerly so synchronous watch readiness isn't dropped.
      const pendingReloads = yield* PubSub.subscribe(reloads)
      yield* Stream.fromSubscription(pendingReloads).pipe(
        Stream.debounce(options?.debounce ?? "100 millis"),
        Stream.runForEach(() =>
          reload().pipe(Effect.catchCause((cause) => Effect.logError("failed to reload config", { cause }))),
        ),
        Effect.forkScoped({ startImmediately: true }),
      )
      yield* bus.subscribe(Guard.Event.Updated).pipe(
        Stream.runForEach(() => (folders.concerns(location.directory) ? requestReload : Effect.void)),
        Effect.forkScoped({ startImmediately: true }),
      )
      yield* bus.subscribe(Credential.Event.Switched).pipe(
        Stream.filterEffect((event) =>
          wellknown.entries().pipe(
            Effect.map((entries) => entries.some((entry) => entry.integrationID === event.data.integrationID)),
            Effect.orElseSucceed(() => false),
          ),
        ),
        Stream.runForEach(() =>
          reload().pipe(Effect.catchCause((cause) => Effect.logError("failed to reload wellknown config", { cause }))),
        ),
        Effect.forkScoped({ startImmediately: true }),
      )
      const wellknownPolling = yield* FiberHandle.make<void, never>()
      const wellknownLoop = Effect.gen(function* () {
        while (wellknown.snapshot().length > 0) {
          yield* Effect.sleep("10 minutes")
          if (!wellknown.snapshot().length) return
          yield* Effect.gen(function* () {
            const changed = yield* wellknown
              .refresh()
              .pipe(
                Effect.catch((error) =>
                  Effect.logWarning("failed to refresh wellknown manifests", { error }).pipe(Effect.as(false)),
                ),
              )
            if (!changed) yield* reload()
          }).pipe(Effect.catchCause((cause) => Effect.logWarning("failed to refresh wellknown config", { cause })))
        }
      })
      const syncWellknownPoll = Effect.suspend(() =>
        wellknown.snapshot().length > 0
          ? FiberHandle.run(wellknownPolling, wellknownLoop, { onlyIfMissing: true })
          : FiberHandle.clear(wellknownPolling),
      )
      yield* bus.subscribe(WellKnown.Event.Updated).pipe(
        Stream.runForEach(() =>
          reload().pipe(
            Effect.catchCause((cause) => Effect.logError("failed to reload wellknown sources", { cause })),
            Effect.andThen(syncWellknownPoll),
          ),
        ),
        Effect.forkScoped({ startImmediately: true }),
      )
      yield* syncWellknownPoll
      yield* reloadLock.withPermit(reconcile(sources))

      // The one file updates are written to.
      const target = Effect.suspend(() => {
        const directory = initial.global ?? AbsolutePath.make(globalService.config)
        const candidates = ConfigDiscovery.names.map((name) => path.join(directory, name))
        return Effect.map(
          Effect.filter(candidates, fs.isFile),
          (files) => files.at(-1) ?? path.join(directory, ConfigDiscovery.newName),
        )
      })

      const globalDocument = Effect.fnUntraced(function* () {
        const filepath = yield* target
        return { filepath, text: (yield* fs.readFileStringSafe(filepath)) ?? "{}\n" }
      })

      const write = Effect.fn("Config.update")(
        function* (change: (text: string) => string) {
          const { filepath, text } = yield* globalDocument()
          const updated = yield* Effect.try({
            try: () => change(text),
            catch: (cause) => new FSUtil.FileSystemError({ method: "config.update", cause }),
          })
          yield* fs.writeWithDirs(filepath, updated.endsWith("\n") ? updated : `${updated}\n`)
          yield* reload().pipe(
            Effect.provide(context),
            Effect.catchCause((cause) => Effect.logError("failed to reload config", { cause })),
          )
        },
        (effect) => updateLock.withPermit(effect),
      )

      const takeOut = Effect.fn("Config.takeOut")(
        function* (input: TakeOut) {
          const known = configs.some((entry) => entry.type === "document" && entry.path === input.path)
          const text = known ? yield* fs.readFileStringSafe(input.path) : undefined
          const updated = text === undefined ? text : dropEntry(text, input)
          if (text === undefined || updated === text)
            return yield* new UnknownEntryError({ message: `${input.id} is not in ${input.path}` })
          const stamp = new Date(yield* Clock.currentTimeMillis).toISOString().slice(0, 19).replace(/[T:]/g, "-")
          const copy = `${input.path}.${stamp}.bak`
          yield* fs.writeWithDirs(copy, text)
          yield* fs.writeWithDirs(input.path, updated!)
          yield* reload().pipe(
            Effect.provide(context),
            Effect.catchCause((cause) => Effect.logError("failed to reload config", { cause })),
          )
          return { copy }
        },
        (effect) => updateLock.withPermit(effect),
      )
      const elsewhere = ConfigFound.places(globalService)
      const beside = Effect.gen(function* () {
        const files = [...elsewhere.settings, elsewhere.keys]
        const texts = new Map<string, string | undefined>()
        for (const file of files)
          texts.set(file, yield* fs.readFileStringSafe(file).pipe(Effect.orElseSucceed(() => undefined)))
        return (file: string) => texts.get(file)
      })
      const update = (patch: Patch) => write((text) => applyPatch(text, patch))
      const addons = {
        enabled: () => globalDocument().pipe(Effect.map(({ text }) => pluginPackages(text))),
        set: (directory: string, on: boolean) => write((text) => setPluginFolder(text, directory, on)),
      }

      return Service.of({
        entries: Effect.fnUntraced(function* () {
          const filepath = yield* target.pipe(Effect.orElseSucceed(() => undefined))
          return configs.map((entry) =>
            entry.type === "document" && entry.path === filepath ? new Document({ ...entry, writable: true }) : entry,
          )
        }),
        problems: () => Effect.sync(() => [...problems]),
        compatibility: () =>
          Effect.all({
            claude: Effect.filter(sources.claude, fs.isDir),
            agents: Effect.filter(sources.agents, fs.isDir),
          }),
        changes: () => Stream.fromPubSub(updates),
        update,
        takeOut,
        found: () => beside.pipe(Effect.map((text) => ConfigFound.list(elsewhere, text, process.env))),
        bring: Effect.fn("Config.bring")(function* (id: string) {
          const found = ConfigFound.one(elsewhere, yield* beside, id)
          if (!found) return yield* new UnknownEntryError({ message: `${id} is not on this computer any more` })
          const { entry, key } = found
          if (entry)
            yield* write((text) =>
              editConfigJson(
                applyProviderPatch(applyProviderPatch(text, [id, true]), [id, null]),
                [entry.root, entry.name],
                entry.value,
              ),
            )
          return key ? { key } : {}
        }),
        save: (input) => write((text) => saveOwn(text, input)),
        addons,
        integration: Effect.fn("Config.integration")(
          function* (integrationID, document) {
            if (!isDeepStrictEqual(integrations.get(integrationID), document)) {
              const previous = integrations.get(integrationID)
              integrations.delete(integrationID)
              if (document) integrations.set(integrationID, document)
              const failed = yield* reloadUnlocked().pipe(
                Effect.provide(context),
                Effect.as(false),
                Effect.catchCause((cause) =>
                  Effect.logError("failed to reload integration config", { integrationID, cause }).pipe(
                    Effect.as(true),
                  ),
                ),
              )
              if (failed) {
                integrations.delete(integrationID)
                if (previous) integrations.set(integrationID, previous)
                // Fail closed with a stripped policies-only document so a failed reload never registers denied providers.
                return document ? ConfigIntegration.result(document, false) : { _tag: "Cleared" as const }
              }
            }
            return integrationResults.get(integrationID) ?? { _tag: "Cleared" as const }
          },
          (effect) => reloadLock.withPermit(effect),
        ),
      })
    }),
  )

export function configured(options?: Options) {
  return makeLocationNode({
    service: Service,
    layer: layer(options),
    deps: [
      Watcher.node,
      Bus.node,
      FSUtil.node,
      Global.node,
      Location.node,
      Credential.node,
      WellKnown.node,
      AppProcess.node,
      App.node,
      GuardFolder.node,
    ],
  })
}

export const node = configured()

function pluginPackages(text: string) {
  const parsed: unknown = parse(text, [], { allowTrailingComma: true })
  if (!isRecord(parsed) || !Array.isArray(parsed.plugins)) return []
  // Keeps each entry's position, so an edit lands on the right one.
  return parsed.plugins.map((entry) =>
    typeof entry === "string" ? entry : isRecord(entry) && typeof entry.package === "string" ? entry.package : "",
  )
}

// Edits only this folder's own entry, so the person's other plugins and their comments stay.
function setPluginFolder(text: string, directory: string, on: boolean) {
  const found = pluginPackages(text).indexOf(directory)
  if (found !== -1) return on ? text : editArray(text, found, undefined)
  if (!on) return text
  const entry = { package: directory, options: { directory } }
  const parsed: unknown = parse(text, [], { allowTrailingComma: true })
  if (!isRecord(parsed) || !Array.isArray(parsed.plugins)) return editConfigJson(text, ["plugins"], [entry])
  return editArray(text, parsed.plugins.length, entry)
}

function editArray(text: string, index: number, value: unknown) {
  return applyEdits(
    text,
    modify(text, ["plugins", index], value, {
      formattingOptions: { tabSize: 2, insertSpaces: true },
      isArrayInsertion: value !== undefined,
    }),
  )
}

function applyPatch(text: string, patch: Patch) {
  const withShell = patch.shell !== undefined ? editConfigJson(text, ["shell"], patch.shell ?? undefined) : text
  // Each stands under one key, so writing it replaces the value the file had, whichever form that was.
  const withModel =
    patch.model !== undefined ? editConfigJson(withShell, ["model"], patch.model ?? undefined) : withShell
  const withAgent =
    patch.default_agent !== undefined
      ? editConfigJson(withModel, ["default_agent"], patch.default_agent ?? undefined)
      : withModel
  const withSearch =
    patch.websearch !== undefined ? editConfigJson(withAgent, ["websearch"], patch.websearch ?? undefined) : withAgent
  const withTime =
    patch.timezone !== undefined ? editConfigJson(withSearch, ["timezone"], patch.timezone ?? undefined) : withSearch
  const withAgents = patch.agents
    ? Object.entries(patch.agents).reduce(
        (current, [id, agent]) =>
          agent.model === undefined ? current : applyAgentModelPatch(current, id, agent.model),
        withTime,
      )
    : withTime
  const withConnectors = Object.entries(patch.mcp?.servers ?? {}).reduce(applyConnectorPatch, withAgents)
  const withPlugins = Object.entries(patch.plugins ?? {}).reduce(
    (current, [target, on]) => allow(current, "plugin.use", target, on),
    withConnectors,
  )
  const withProviders = Object.entries(patch.providers ?? {}).reduce(applyProviderPatch, withPlugins)
  const withPermissions = (patch.permissions ?? []).reduce(addPermissionRule, withProviders)
  // Skills after the plain rules: "off" must be the last matching rule.
  const withRules = Object.entries(patch.skills ?? {}).reduce(switchSkill, withPermissions)
  const withList =
    patch.model_list_updates === undefined
      ? withRules
      : editConfigJson(withRules, ["model_list_updates"], patch.model_list_updates ?? undefined)
  const withSkills =
    patch.pick_skills === undefined
      ? withList
      : editConfigJson(withList, ["pick_skills"], patch.pick_skills ?? undefined)
  const withNextAsks =
    patch.next_asks === undefined ? withSkills : editConfigJson(withSkills, ["next_asks"], patch.next_asks ?? undefined)
  const withSumUp = Object.entries(patch.compaction?.at ?? {}).reduce(
    (current, [model, tokens]) => editConfigJson(current, ["compaction", "at", model], tokens ?? undefined),
    withNextAsks,
  )
  const withMcpApps =
    patch.experimental?.mcp_apps === undefined
      ? withSumUp
      : editConfigJson(withSumUp, ["experimental", "mcp_apps"], patch.experimental.mcp_apps ?? undefined)
  if (patch.experimental?.env_secrets === undefined) return withMcpApps
  return editConfigJson(withMcpApps, ["experimental", "env_secrets"], patch.experimental.env_secrets ?? undefined)
}

/** Off is one rule at the end of the list, where it wins. On takes only that rule away again. Rules are edited one at a
 * time, so what the person wrote between them stays. */
function switchSkill(text: string, [id, on]: readonly [string, boolean]) {
  const parsed: unknown = parse(text, [], { allowTrailingComma: true })
  const rules: unknown[] = isRecord(parsed) && Array.isArray(parsed.permissions) ? parsed.permissions : []
  const denies = (rule: unknown) =>
    isRecord(rule) && rule.action === "skill" && rule.resource === id && rule.effect === "deny"
  const without = dropFromList(text, "permissions", denies)
  if (on) return without
  const rule = { action: "skill", resource: id, effect: "deny" }
  const left = rules.filter((item) => !denies(item)).length
  return Array.isArray(isRecord(parsed) ? parsed.permissions : undefined)
    ? editConfigJson(without, ["permissions", left], rule)
    : editConfigJson(without, ["permissions"], [rule])
}

function applyConnectorPatch(
  text: string,
  [name, server]: readonly [string, { type: "remote"; url: string } | boolean | null],
) {
  if (typeof server === "boolean") {
    const switched = allow(text, "mcp.use", name, server)
    const parsed: unknown = parse(switched, [], { allowTrailingComma: true })
    const mcp = isRecord(parsed) ? ownRecord(parsed, "mcp") : undefined
    if (!server) return switched
    // One that its own entry keeps off is on again only without that word (`enabled: false` in the V1 form).
    if (ownRecord(ownRecord(mcp, "servers"), name)?.disabled)
      return editConfigJson(switched, ["mcp", "servers", name, "disabled"], undefined)
    return ownRecord(mcp, name)?.enabled === false
      ? editConfigJson(switched, ["mcp", name, "enabled"], undefined)
      : switched
  }
  if (server !== null) return addConnector(text, [name, server])
  const parsed: unknown = parse(text, [], { allowTrailingComma: true })
  if (!isRecord(parsed) || !isRecord(parsed.mcp) || !ownRecord(parsed.mcp.servers, name)) return text
  return editConfigJson(text, ["mcp", "servers", name], undefined)
}

/** Takes out every item of the list at `key` that matches, one at a time, so what the person wrote between them stays. */
function dropFromList(text: string, key: string, drop: (item: unknown) => boolean) {
  const parsed: unknown = parse(text, [], { allowTrailingComma: true })
  const list: unknown[] = isRecord(parsed) && Array.isArray(parsed[key]) ? parsed[key] : []
  return list.reduceRight<string>(
    (current, item, index) => (drop(item) ? editConfigJson(current, [key, index], undefined) : current),
    text,
  )
}

/** A provider may be written in the V1 form too: `provider.<id>`, and off in `disabled_providers`. */
function applyProviderPatch(
  text: string,
  [id, change]: readonly [string, boolean | null | Provider.Named | Provider.Own],
): string {
  if (change !== null && typeof change === "object" && "model" in change) return writeNamedModel(text, id, change)
  if (change !== null && typeof change === "object")
    return writeOwnProvider(applyProviderPatch(text, [id, true]), id, change)
  const same = (name: unknown) => typeof name === "string" && ConfigMigrateV1.providerID(name) === id
  if (change === null) {
    const parsed: unknown = parse(text, [], { allowTrailingComma: true })
    return (["providers", "provider"] as const).reduce((current, root) => {
      const entries = isRecord(parsed) ? parsed[root] : undefined
      if (!isRecord(entries)) return current
      return Object.keys(entries)
        .filter((name) => (root === "provider" ? same(name) : name === id))
        .reduce((next, name) => editConfigJson(next, [root, name], undefined), current)
    }, text)
  }
  return allow(dropFromList(text, "disabled_providers", same), "provider.use", id, change)
}

/** Off is one policy that denies this and nothing else. On takes it away again. */
function allow(text: string, action: "provider.use" | "mcp.use" | "plugin.use", id: string, use: boolean) {
  const on = dropFromList(text, "policies", (rule) => isRecord(rule) && rule.action === action && rule.resource === id)
  if (use) return on
  const rule = { action, resource: id, effect: "deny" }
  const parsed: unknown = parse(on, [], { allowTrailingComma: true })
  // The last matching policy wins.
  return isRecord(parsed) && Array.isArray(parsed.policies)
    ? editConfigJson(on, ["policies", parsed.policies.length], rule)
    : editConfigJson(on, ["policies"], [rule])
}

/** The file without this entry, in whichever form it is written; the same text when it has none. */
function dropEntry(text: string, { kind, id }: TakeOut) {
  if (kind === "provider") return applyProviderPatch(text, [id, null])
  const parsed: unknown = parse(text, [], { allowTrailingComma: true })
  if (kind === "plugin")
    return ["plugins", "plugin"].reduce(
      (current, key) =>
        dropFromList(current, key, (item) => {
          const target = Array.isArray(item) ? item[0] : isRecord(item) ? item.package : item

          return target === id
        }),
      text,
    )
  const mcp = isRecord(parsed) ? ownRecord(parsed, "mcp") : undefined
  if (ownRecord(ownRecord(mcp, "servers"), id)) return editConfigJson(text, ["mcp", "servers", id], undefined)
  return ownRecord(mcp, id) ? editConfigJson(text, ["mcp", id], undefined) : text
}

function saveOwn(text: string, input: Save) {
  if (input.kind === "connector")
    return editConfigJson(allow(text, "mcp.use", input.id, true), ["mcp", "servers", input.id], input.config)
  const on = allow(text, "plugin.use", input.id, true)
  if (pluginPackages(on).includes(input.id)) return on
  const parsed: unknown = parse(on, [], { allowTrailingComma: true })
  return isRecord(parsed) && Array.isArray(parsed.plugins)
    ? editArray(on, parsed.plugins.length, input.id)
    : editConfigJson(on, ["plugins"], [input.id])
}

/**
 * Writes `providers.<id>.models.<name>` or takes it out, with what that leaves empty. An entry that stands in the V1 form
 * is written there: a `providers` entry beside it would replace it whole, not add to it. Only an empty model is taken
 * out, which is all this writes: a model the person says something about is theirs.
 */
function writeNamedModel(text: string, id: string, named: Provider.Named) {
  const parsed: unknown = parse(text, [], { allowTrailingComma: true })
  const root = isRecord(parsed) ? parsed : {}
  const old = ownRecord(root.providers, id)
    ? undefined
    : Object.keys(isRecord(root.provider) ? root.provider : {}).find((name) => ConfigMigrateV1.providerID(name) === id)
  const at = old === undefined ? ["providers", id] : ["provider", old]
  const entry = ownRecord(old === undefined ? root.providers : root.provider, old ?? id)
  const models = isRecord(entry?.models) ? entry.models : {}
  const there = Object.hasOwn(models, named.model)

  if (named.listed) return there ? text : editConfigJson(text, [...at, "models", named.model], {})
  const written = there ? models[named.model] : undefined

  if (!isRecord(written) || Object.keys(written).length) return text
  if (Object.keys(models).length > 1) return editConfigJson(text, [...at, "models", named.model], undefined)

  return editConfigJson(text, Object.keys(entry ?? {}).length === 1 ? at : [...at, "models"], undefined)
}

/** Only what the form knows is written; what else the person's entry says, by hand or for one model, stays. */
function writeOwnProvider(text: string, id: string, own: Provider.Own) {
  const parsed: unknown = parse(text, [], { allowTrailingComma: true })
  const before = isRecord(parsed) ? ownRecord(parsed.providers, id) : undefined
  const settings = { ...(isRecord(before?.settings) ? before.settings : {}), baseURL: own.address }
  const models = Object.fromEntries(
    own.models.map((model) => {
      const known = ownRecord(before?.models, model.id) ?? {}
      const input = model.images === undefined ? undefined : model.images ? ["text", "image"] : ["text"]
      const reasoning = model.levels?.length ? { supported: true, effort: [...model.levels] } : undefined
      return [
        model.id,
        {
          ...known,
          ...(model.responses ? { package: "@openrho/ai/providers/openai-compatible-responses" } : {}),
          ...(model.context
            ? { limit: { ...(isRecord(known.limit) ? known.limit : {}), context: model.context } }
            : {}),
          ...(input || reasoning
            ? {
                capabilities: {
                  ...(isRecord(known.capabilities) ? known.capabilities : {}),
                  ...(input ? { input } : {}),
                  ...(reasoning ? { reasoning } : {}),
                },
              }
            : {}),
        },
      ]
    }),
  )
  const { headers: _, ...rest } = before ?? {}
  return editConfigJson(text, ["providers", id], {
    ...rest,
    name: own.name,
    package: before?.package ?? "@openrho/ai/providers/openai-compatible",
    ...(own.env ? { env: [own.env] } : {}),
    settings,
    ...(own.headers && Object.keys(own.headers).length ? { headers: { ...own.headers } } : {}),
    models,
  })
}

// The last matching rule wins, so a patched rule always ends up last, even when it was already there.
function addPermissionRule(text: string, rule: { action: string; resource: string; effect: string }): string {
  const parsed: unknown = parse(text, [], { allowTrailingComma: true })
  const rules: unknown = isRecord(parsed) ? parsed.permissions : undefined
  if (!Array.isArray(rules)) return editConfigJson(text, ["permissions"], [rule])
  const at = rules.findIndex((item) => isDeepStrictEqual(item, { ...rule }))
  if (at >= 0 && at === rules.length - 1) return text
  if (at >= 0) {
    const without = modify(text, ["permissions", at], undefined, {
      formattingOptions: { tabSize: 2, insertSpaces: true },
    })
    return addPermissionRule(applyEdits(text, without), rule)
  }
  return applyEdits(
    text,
    modify(text, ["permissions", rules.length], rule, {
      isArrayInsertion: true,
      formattingOptions: { tabSize: 2, insertSpaces: true },
    }),
  )
}

function addConnector(text: string, [name, server]: readonly [string, { type: "remote"; url: string }]) {
  const parsed: unknown = parse(text, [], { allowTrailingComma: true })
  const mcp = isRecord(parsed) ? ownRecord(parsed, "mcp") : undefined
  // The person's own entry of that name wins, in either place a document may keep it (`mcp.<name>` is the V1 form).
  if (ownRecord(mcp, name) || ownRecord(ownRecord(mcp, "servers"), name)) return text
  return editConfigJson(text, ["mcp", "servers", name], { type: server.type, url: server.url })
}

function applyAgentModelPatch(text: string, id: string, model: string | null) {
  const parsed: unknown = parse(text, [], { allowTrailingComma: true })
  if (!isRecord(parsed)) return model !== null ? editConfigJson(text, ["agents", id, "model"], model) : text
  const nativeAgent = ownRecord(parsed.agents, id)
  const legacyRoots = legacyAgentRoots(parsed, id)

  // Edit legacy V1 `agent.<id>` / `mode.<id>` entries in place when no native `agents.<id>` exists,
  // avoiding a duplicate native block that would silently shadow later edits to the legacy entry.
  if (!nativeAgent && legacyRoots.length > 0) {
    if (model !== null) {
      const target = legacyRoots[0]!
      const entry = ownRecord(parsed[target], id)!
      const [base, variant] = splitModelVariant(model)
      const withModel = editConfigJson(text, [target, id, "model"], base)
      if (variant) return editConfigJson(withModel, [target, id, "variant"], variant)
      return Object.hasOwn(entry, "variant") ? editConfigJson(withModel, [target, id, "variant"], undefined) : withModel
    }

    const cleared = legacyRoots.reduce((current, root) => {
      const entry = ownRecord(parsed[root], id)
      const withoutModel =
        entry && Object.hasOwn(entry, "model") ? editConfigJson(current, [root, id, "model"], undefined) : current
      const withoutVariant =
        entry && Object.hasOwn(entry, "variant")
          ? editConfigJson(withoutModel, [root, id, "variant"], undefined)
          : withoutModel
      return pruneEmptyObjectPath(withoutVariant, [root, id])
    }, text)
    if (id === "title" && typeof parsed.small_model === "string")
      return editConfigJson(cleared, ["agents", "title"], {})
    return cleared
  }

  if (model !== null) return editConfigJson(text, ["agents", id, "model"], model)

  const withoutModel =
    nativeAgent && Object.hasOwn(nativeAgent, "model") ? editConfigJson(text, ["agents", id, "model"], undefined) : text
  // Keep an explicit native `agents.<id>` when legacy V1 keys still supply a model (such as `small_model`
  // for `title`, or a legacy block alongside a native one) without deleting the legacy keys.
  if (hasLegacyAgentModel(parsed, id))
    return nativeAgent ? withoutModel : editConfigJson(withoutModel, ["agents", id], {})
  return nativeAgent ? pruneEmptyObjectPath(withoutModel, ["agents", id]) : withoutModel
}

function ownRecord(parent: unknown, key: string) {
  if (!isRecord(parent) || !Object.hasOwn(parent, key)) return undefined
  const value = parent[key]
  return isRecord(value) ? value : undefined
}

function legacyAgentRoots(parsed: Record<string, unknown>, id: string): readonly ("mode" | "agent")[] {
  // `mode` outranks `agent` in ConfigNormalize, so list it first.
  const roots: ("mode" | "agent")[] = []
  if (ownRecord(parsed.mode, id)) roots.push("mode")
  if (ownRecord(parsed.agent, id)) roots.push("agent")
  return roots
}

function hasLegacyAgentModel(parsed: Record<string, unknown>, id: string) {
  if (id === "title" && typeof parsed.small_model === "string") return true
  return legacyAgentRoots(parsed, id).some((root) => ownRecord(parsed[root], id)?.model !== undefined)
}

function splitModelVariant(model: string): readonly [string, string | undefined] {
  const hash = model.indexOf("#")
  if (hash === -1) return [model, undefined]
  return [model.slice(0, hash), model.slice(hash + 1) || undefined]
}

function pruneEmptyObjectPath(text: string, [rootKey, childKey]: readonly [string, string]) {
  const parsed: unknown = parse(text, [], { allowTrailingComma: true })
  if (!isRecord(parsed)) return text
  const root = parsed[rootKey]
  if (!isRecord(root)) return text
  const child = root[childKey]
  const emptyChild = isRecord(child) && Object.keys(child).length === 0
  const withoutChild = emptyChild ? editConfigJson(text, [rootKey, childKey], undefined) : text
  const remaining = Object.keys(root).filter((key) => key !== childKey || !emptyChild)
  return remaining.length === 0 ? editConfigJson(withoutChild, [rootKey], undefined) : withoutChild
}

function editConfigJson(text: string, jsonPath: (string | number)[], value: unknown) {
  // Taking out what is not there is done already; jsonc-parser throws when there is nothing to take it out of.
  const tree = value === undefined ? parseTree(text) : undefined
  if (value === undefined && !(tree && findNodeAtLocation(tree, jsonPath))) return text
  return applyEdits(text, modify(text, jsonPath, value, { formattingOptions: { tabSize: 2, insertSpaces: true } }))
}
