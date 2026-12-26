import { CredentialSeal } from "@openrho/core/credential/seal"
import { Database } from "@openrho/core/database/database"
import { systemVault } from "@openrho/core/rho/credential-vault"
import { rhoHome } from "@openrho/core/rho/session"
import { V1Migration } from "@openrho/core/database/v1-migration"
import { App } from "@openrho/core/app"
import { CodeModeApi } from "@openrho/core/codemode/api"
import { ServerHandoff } from "@openrho/core/codemode/handoff-signal"
import { CodeModeSnapshotFile } from "@openrho/core/codemode/snapshot-file"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { Node } from "@openrho/util/effect/app-node"
import { fetchLayer, httpClient, httpFetch } from "@openrho/util/effect/app-node-platform"
import { AppNodeBuilder } from "@openrho/core/effect/app-node-builder"
import { Bus } from "@openrho/core/bus"
import { EventLogger } from "@openrho/core/event-logger"
import { FileSystemSearch } from "@openrho/core/filesystem/search"
import { Credential } from "@openrho/core/credential"
import { EnvSecret } from "@openrho/core/env-secret"
import { Config } from "@openrho/core/config"
import { Guard } from "@openrho/core/guard"
import { GuardFolder } from "@openrho/core/guard/folder"
import { NoticeRules } from "@openrho/core/notice-rules"
import { Room } from "@openrho/core/room"
import { PermissionSaved } from "@openrho/core/permission/saved"
import { BrowserTunnelGateway } from "@openrho/core/experimental/browser-tunnel"
import { PtyTicket } from "@openrho/core/pty/ticket"
import { PersistentPty } from "@openrho/core/persistent-pty"
import { ProviderStanding } from "@openrho/core/provider-standing"
import { Project } from "@openrho/core/project"
import { BlobStore } from "@openrho/core/blob-store"
import { VideoGeneration } from "@openrho/core/video-generation"
import { Worktree } from "@openrho/core/worktree"
import { FolderCopies } from "@openrho/core/rho/folder-copies"
import { MemoryDisk } from "@openrho/core/rho/memory-disk"
import { Session } from "@openrho/core/session"
import { NextAsks } from "@openrho/core/session/next-asks"
import { Instance } from "@openrho/core/instance/service"
import { SessionTransfer } from "@openrho/core/session/transfer"
import { SessionHarness } from "@openrho/core/session/harness/service"
import { InstructionEntry } from "@openrho/core/session/instruction-entry"
import { ShellSelect } from "@openrho/core/shell/select"
import { Shell } from "@openrho/core/shell"
import { Job } from "@openrho/core/job"
import { KV } from "@openrho/core/kv"
import { Mcp } from "@openrho/core/mcp/index"
import { Global } from "@openrho/util/global"
import { FSUtil } from "@openrho/util/fs-util"
import { InstructionDiscovery } from "@openrho/core/instruction-discovery"
import { LocationServiceMap } from "@openrho/core/location-service-map"
import { LocationActivity } from "@openrho/core/location-activity"
import { QuietCommands } from "@openrho/core/quiet-commands"
import { MemoryShort } from "@openrho/core/memory-short"
import { Identity } from "@openrho/core/machine/identity"
import { Machines } from "@openrho/core/machine/machines"
import { ChatConnectors } from "@openrho/core/rho/chat-connectors"
import { SessionMemory } from "@openrho/core/rho/memory"
import { SessionSearchBuild } from "@openrho/core/session/search-build"
import { ModelsDev } from "@openrho/core/models-dev"
import { SessionRestart } from "@openrho/core/session/execution/restart"
import { SessionExecution } from "@openrho/core/session/execution"
import { Automation } from "@openrho/core/automation"
import { PluginUpdate } from "@openrho/core/plugin/update"
import { SdkPlugins } from "@openrho/core/plugin/sdk"
import { WellKnown } from "@openrho/core/wellknown"
import { PushAgents } from "@openrho/core/push/agents"
import { PushList } from "@openrho/core/push/list"
import { PushSender } from "@openrho/core/push/sender"
import { PushWatcher } from "@openrho/core/push/watcher"
import { QuestionList } from "@openrho/core/question-list"
import { QuestionDesk } from "@openrho/core/question-list/desk"
import { TerminalService } from "@openrho/core/terminals"
import { Workspace } from "@openrho/core/workspace"
import { Environments } from "@openrho/core/environments"
import { WorkspaceConnector } from "@openrho/core/environment/workspace-connector"
import { Watcher } from "@openrho/core/filesystem/watcher"
import { FileWatch } from "@openrho/core/filesystem/file-watch"
import { HttpEffect, HttpRouter, UrlParams } from "effect/http"
import { HttpApiBuilder } from "effect/http-api"
import { Context, Effect, Layer, Option } from "effect"
import { Base64 } from "effect/encoding"
import { Api } from "./api"
import { ServerAuth } from "./auth"
import { SpaceStore } from "./space-store"
import { EventFeed } from "./event-feed"
import { IdleExit } from "./idle-exit"
import { ComputersRoute } from "./computers-route"
import { KeepRunningRoute } from "./keep-running-route"
import { KeepRunning } from "@openrho/core/keep-running/service"
import { CorsConfig } from "./cors"
import { handlers } from "./handlers"
import { MachinesFlag } from "./handlers/machine"
import { authorizationLayer } from "./middleware/authorization"
import { schemaErrorLayer } from "./middleware/schema-error"
import { defectResponseLayer } from "./middleware/defect-response"
import { PairedDevices } from "./paired-devices"
import { ServerPairing } from "./pairing"
import { RemoteAccess } from "./remote-access"
import { layer } from "./location"
import { formLocationLayer } from "./middleware/form-location"
import { sessionLocationLayer } from "./middleware/session-location"
import { ServerInfo } from "./server-info"
import { REDACTED_URL_PARAMS } from "./request-tracing"
import type { EmbeddedRoutesOptions, ServerOptions } from "./options"

const applicationServiceNodes = [
  App.node,
  CodeModeApi.node,
  ServerHandoff.node,
  // Read by the persistent PTY handoff, which saves running Code Mode scripts before the server stops.
  CodeModeSnapshotFile.node,
  Global.node,
  FSUtil.node,
  Database.node,
  KV.node,
  Bus.node,
  // Read by "Ask again" on a provider's page.
  ModelsDev.node,
  ProviderStanding.node,
  // Before the jobs and sessions, so they are released after them: a shutdown's interrupted shell calls and jobs
  // still reach the daemon to stop their commands, and a command being created never falls back to spawning.
  PersistentPty.node,
  // Daemon-run shell commands belong to the server, so a Location closing never takes them down.
  Shell.daemonNode,
  EventLogger.node,
  httpClient,
  Job.node,
  Project.node,
  Project.sweepNode,
  Worktree.node,
  // The Memory and disk page, and the daily look at old folder copies it switches on.
  MemoryDisk.node,
  FolderCopies.node,
  Session.node,
  NextAsks.node,
  Instance.node,
  SessionTransfer.node,
  SessionHarness.node,
  InstructionEntry.node,
  SdkPlugins.node,
  PluginUpdate.node,
  PermissionSaved.node,
  Guard.node,
  GuardFolder.node,
  NoticeRules.node,
  Room.node,
  PtyTicket.node,
  BrowserTunnelGateway.node,
  Credential.node,
  CredentialSeal.node,
  EnvSecret.node,
  WellKnown.node,
  ServerPairing.node,
  PairedDevices.node,
  // A background service's release, shared by its route and its idle exit.
  IdleExit.releaseNode,
  SpaceStore.node,
  LocationServiceMap.node,
  LocationActivity.node,
  QuietCommands.node,
  MemoryShort.node,
  SessionRestart.node,
  // Read by a background service's idle exit, with Automation: it stays up while a session runs.
  SessionExecution.node,
  Automation.node,
  // A chat that works on another computer, or came from one: its move goes on after a restart.
  KeepRunning.node,
  // Read by the blob route.
  BlobStore.node,
  // Started with the server, so its leader election and polling resume jobs even before anyone calls the video API.
  VideoGeneration.node,
  SessionSearchBuild.node,
  SessionMemory.node,
  ChatConnectors.node,
  Workspace.node,
  // Where the machine file routes find a workspace's files.
  Environments.node,
  // The machine list: where a carrier hands over the workers dialing in from other computers.
  Machines.node,
  MachinesFlag.node,
  // The home's key, which the link's handshake signs with.
  Identity.node,
  FileWatch.node,
  PushList.node,
  PushSender.node,
  PushWatcher.node,
  QuestionList.node,
  QuestionDesk.node,
  PushAgents.node,
  TerminalService.node,
] as const
const applicationServices = LayerNode.group(applicationServiceNodes)

export function createRoutes(
  options: ServerOptions = {},
  serviceURLs: () => ReadonlyArray<string> = () => [],
  overrides: LayerNode.Replacements = [],
) {
  return makeRoutes(options.password ? Option.some(options.password) : Option.none(), options, serviceURLs, overrides)
}

type InstanceNode = LayerNode.Provider<Instance.Service, never, typeof Node.tags.values.global>

/**
 * The routes without a listener: no Basic auth, so the embedder owns access control. A per-Session `Instance`
 * provider goes in `overrides` as `Instance.node.replace(...)`.
 */
export function createEmbeddedRoutes(
  options: EmbeddedRoutesOptions = {},
  overrides: LayerNode.Replacements = [],
  /** @deprecated Pass `Instance.node.replace(instances)` first in `overrides`. Removed in the next minor. */
  instances?: InstanceNode,
) {
  return makeRoutes(
    Option.none(),
    options,
    () => [],
    instances ? [Instance.node.replace(instances), ...overrides] : overrides,
  )
}

function makeRoutes(
  password: Option.Option<string>,
  options: EmbeddedRoutesOptions,
  serviceURLs: () => ReadonlyArray<string>,
  // Runtime-profile replacements (e.g. workerd) applied after the standard set, so later entries win.
  overrides: LayerNode.Replacements,
) {
  const auth = ServerAuth.Config.configLayer({ password })
  // Code Mode `openrho://` fetches go straight to this router, set once the router below is built. They carry the
  // server's own credential, added here after the script handed the request over, so the script never sees it.
  const credential = Option.map(password, (value) => `Basic ${Base64.encode(`opencode:${value}`)}`)
  let internal: ((request: Request) => Promise<Response>) | undefined
  const standard: LayerNode.Replacements = [
    CodeModeApi.node.replace(
      Layer.succeed(
        CodeModeApi.Service,
        CodeModeApi.Service.of({
          fetch: (request) =>
            Effect.suspend(() => {
              const handle = internal
              if (!handle) return Effect.fail(new Error("The OpenRho API is not ready yet."))
              if (Option.isSome(credential)) request.headers.set("authorization", credential.value)
              return Effect.tryPromise({
                try: () => handle(request),
                catch: (error) => (error instanceof Error ? error : new Error(String(error))),
              })
            }),
        }),
      ),
    ),
    Database.node.replace(Database.configured(options.database)),
    PairedDevices.node.replace(PairedDevices.configured(password)),
    ...(options.credentials?.store === "system"
      ? [
          CredentialSeal.node.replace(
            CredentialSeal.configured({ vault: systemVault({ home: rhoHome() }), home: rhoHome() }),
          ),
        ]
      : []),
    WorkspaceConnector.node.replace(Workspace.connectorNode),
    PersistentPty.node.replace(PersistentPty.configured(options.pty)),
    Bus.node.replace(Bus.configured({ persist: options.events?.persist })),
    App.node.replace(App.configured(options.app)),
    ModelsDev.node.replace(ModelsDev.configured(options.models)),
    httpFetch.replace(fetchLayer(options.fetch)),
    Watcher.node.replace(Watcher.configured({ enabled: options.fs?.filewatcher })),
    FileWatch.node.replace(FileWatch.configured({ enabled: options.fs?.filewatcher })),
    FileSystemSearch.node.replace(FileSystemSearch.configured({ fff: options.fs?.fff })),
    Global.node.replace(Global.layerWith(options.config?.directory ? { config: options.config.directory } : {})),
    Config.node.replace(
      Config.configured({
        project: options.config?.project,
        claude: options.config?.claude,
        file: options.config?.file,
        content: options.config?.content,
      }),
    ),
    InstructionDiscovery.node.replace(
      InstructionDiscovery.configured({
        project: options.config?.project,
        claude: options.instructions?.claude,
      }),
    ),
    ShellSelect.node.replace(ShellSelect.configured({ gitbash: options.windows?.gitbash })),
    Mcp.node.replace(
      Mcp.configured({
        clientInfo: {
          name: "openrho",
          version: options.app?.version ?? "unknown",
        },
      }),
    ),
  ]
  const build = (overrides: LayerNode.Replacements) =>
    AppNodeBuilder.build(applicationServices, [...standard, ...overrides])
  const serviceLayer = options.simulation
    ? Layer.unwrap(
        Effect.gen(function* () {
          const { simulationReplacements } = yield* Effect.promise(() => import("@openrho/simulation/backend"))
          const simulation = yield* simulationReplacements({ version: App.make(options.app).version })
          return build([...overrides, ...simulation])
        }),
      )
    : build(overrides)
  return serviceLayer.pipe(
    Layer.flatMap((context) => {
      const services = Layer.succeedContext(context)
      const requestServices = Layer.merge(
        Layer.succeedContext(
          Context.pick(
            Database.Service,
            Credential.Service,
            PermissionSaved.Service,
            PluginUpdate.Service,
            Project.Service,
            WellKnown.Service,
          )(context),
        ),
        ServerInfo.layer(serviceURLs, Context.get(context, Global.Service).tmp, options.app),
      )
      // One event feed: the event stream serves it, and the server info and the idle exit count its open streams.
      const feed = EventFeed.layer(SpaceStore.extension).pipe(Layer.provide(services))
      const api = HttpApiBuilder.layer(Api, { openapiPath: "/openapi.json" }).pipe(
        Layer.provide(
          handlers.pipe(
            Layer.provide(feed),
            Layer.provide(services),
            Layer.provide(Layer.succeed(CorsConfig, options)),
          ),
        ),
        Layer.provide(formLocationLayer),
        Layer.provide(sessionLocationLayer),
        Layer.provide(layer),
        Layer.provide(authorizationLayer),
        Layer.provide(schemaErrorLayer),
        Layer.provide(auth),
        Layer.provide(PairedDevices.terminalGate),
        HttpRouter.provideRequest(requestServices),
        Layer.merge(defectResponseLayer),
        Layer.merge(RemoteAccess.layer.pipe(Layer.provide(auth))),
        Layer.merge(PairedDevices.layer.pipe(Layer.provide(auth))),
        Layer.merge(ComputersRoute.layer.pipe(Layer.provide(auth))),
        Layer.merge(KeepRunningRoute.layer.pipe(Layer.provide(auth))),
        Layer.provideMerge(services),
        Layer.provideMerge(feed),
        // MCP server names are path parameters, and clients name servers longer than find-my-way's default 100 characters.
        Layer.provideMerge(
          HttpRouter.layer.pipe(Layer.provide(Layer.succeed(HttpRouter.RouterConfig)({ maxParamLength: 512 }))),
        ),
        // In the built context, so handlers served from it (workerd, embedders) redact credentials in logged URLs.
        Layer.provideMerge(Layer.succeed(UrlParams.CurrentRedactedNames, REDACTED_URL_PARAMS)),
        Layer.tap((context) =>
          Effect.sync(() => {
            internal = Context.get(context, HttpRouter.HttpRouter)
              .asHttpEffect()
              .pipe(HttpEffect.toWebHandlerWith(context))
          }),
        ),
      )
      return Layer.merge(api, V1Migration.layer.pipe(Layer.provide(services)))
    }),
  )
}
