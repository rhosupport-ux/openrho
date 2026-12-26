export * as SessionContext from "./context.js"

import { Model } from "../model.js"
import { Permission } from "../permission.js"
import { Context, Effect, Layer } from "effect"
import { Agent } from "../agent.js"
import type { SessionRequestKind } from "@openrho/plugin/effect/session"
import { CodeModeAgents } from "../codemode/agents.js"
import { CodeModeApi } from "../codemode/api.js"
import { CodeModeInstructions } from "../codemode/instructions.js"
import { CodeModeRepl } from "../codemode/repl.js"
import { CodeModeTool } from "../codemode/tool.js"
import { Database } from "../database/database.js"
import { Environment } from "../environment/index.js"
import { FileAccess } from "../file-access.js"
import { FileMutation } from "../file-mutation.js"
import { FileWrite } from "../file-write.js"
import { Flag } from "../flag.js"
import { makeLocationNode } from "@openrho/util/effect/app-node"
import { InstructionDiscovery } from "../instruction-discovery.js"
import { Instructions } from "../instructions/index.js"
import { AgentInstructions } from "../instructions/agent.js"
import { InstructionBuiltIns } from "../instructions/builtins.js"
import { Location } from "../location.js"
import { MachineInstructions } from "../machine/instructions.js"
import { Environments } from "../environments.js"
import { McpInstructions } from "../mcp/instructions.js"
import { McpTool } from "../tool/mcp.js"
import { EnvSecretInstructions } from "../env-secret/instructions.js"
import { ReferenceInstructions } from "../reference/instructions.js"
import { SkillInstructions } from "../skill/instructions.js"
import { Tool } from "../tool.js"
import { modelTools } from "../tool/model-policy.js"
import { effectiveName } from "../tool/runtime.js"
import { Config } from "../config.js"
import { Mcp } from "../mcp/index.js"
import { RhoChat } from "../rho/chat.js"
import { ChatConnectors } from "../rho/chat-connectors.js"
import { SessionMemory } from "../rho/memory.js"
import { Skill } from "../skill.js"
import { WebSearch } from "../websearch.js"
import { SessionCanDo } from "./can-do.js"
import { SessionCwd } from "./cwd.js"
import { SessionCwdInstructions } from "./cwd-instructions.js"
import { AgentNotFoundError } from "./error.js"
import { SessionHistory } from "./history.js"
import { InstructionEntry } from "./instruction-entry.js"
import { SessionMessage } from "./message.js"
import { SessionModelRequest } from "./model-request.js"
import { SessionRunnerModel } from "./runner/model.js"
import { SessionSchema } from "./schema.js"
import { SessionStore } from "./store.js"
import { ThinkingSignature } from "./thinking-signature.js"

export interface Selection {
  readonly session: SessionSchema.Info
  readonly agent: Agent.Selection & { readonly info: Agent.Info }
  readonly instructions: Instructions.List
  readonly tools: Tool.Snapshot
  readonly replModeKey?: string
}

export interface Loaded {
  readonly session: SessionSchema.Info
  readonly agent: Agent.Selection & { readonly info: Agent.Info }
  readonly model: SessionRunnerModel.Resolved
  readonly initial: ReadonlyArray<Instructions.Rendered>
  readonly messages: ReadonlyArray<SessionMessage.Info>
  readonly tools: Tool.Snapshot
}

/**
 * Resolves model-request state in two phases: `select` fixes the Session,
 * agent, instruction sources, and tool snapshot; `load` adds the model and
 * active history for that selection. Auxiliary operations resolve only the
 * capabilities they need; request preparation stays separate from selection.
 */
export interface Interface {
  /** Selects the Session, agent, instructions, and tools used by subsequent work. */
  readonly select: (sessionID: SessionSchema.ID) => Effect.Effect<Selection, AgentNotFoundError>
  /** Resolves the model and active history for that selection. */
  readonly load: (selection: Selection) => Effect.Effect<Loaded, SessionRunnerModel.Error>
  readonly resolveModel: (
    session: SessionSchema.Info,
    request: { readonly kind: SessionRequestKind; readonly agent: Agent.ID },
  ) => Effect.Effect<SessionRunnerModel.Resolved, SessionRunnerModel.Error>
  /** Selects auxiliary title capabilities without instruction or tool preflight. */
  readonly selectTitle: (session: SessionSchema.Info) => Effect.Effect<
    | {
        readonly agent: Agent.Info
        readonly primary: SessionRunnerModel.Resolved | undefined
        readonly selected: SessionRunnerModel.Resolved
      }
    | undefined
  >
  readonly request: SessionModelRequest.Interface
}

/** Location-scoped model-context loader for durable Session Steps. */
export class Service extends Context.Service<Service, Interface>()("@openrho/SessionContext") {}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const agents = yield* Agent.Service
    const builtins = yield* InstructionBuiltIns.Service
    const model = yield* Model.Service
    const db = (yield* Database.Service).db
    const discovery = yield* InstructionDiscovery.Service
    const entries = yield* InstructionEntry.Service
    const flags = yield* Flag.Service
    const environment = yield* Environment.Service
    const location = yield* Location.Service
    const sessionCwd = yield* SessionCwd.make
    const cwdInstructions = yield* SessionCwdInstructions.Service
    const machineInstructions = yield* MachineInstructions.Service
    const mcpInstructions = yield* McpInstructions.Service
    const mcpTools = yield* McpTool.Service
    const models = yield* SessionRunnerModel.Service
    const request = yield* SessionModelRequest.Service
    const envSecretInstructions = yield* EnvSecretInstructions.Service
    const referenceInstructions = yield* ReferenceInstructions.Service
    const skillInstructions = yield* SkillInstructions.Service
    const store = yield* SessionStore.Service
    const registry = yield* Tool.Service
    const memory = yield* SessionMemory.Service
    const config = yield* Config.Service
    const mcp = yield* Mcp.Service
    const chatConnectors = yield* ChatConnectors.Service
    const skills = yield* Skill.Service
    const services = yield* CodeModeTool.services
    const api = yield* CodeModeApi.Service
    const agentRunner = yield* CodeModeAgents.Service
    const websearch = yield* WebSearch.Service
    const signatures = yield* ThinkingSignature.Service

    const resolveModel = (
      session: SessionSchema.Info,
      request: { readonly kind: SessionRequestKind; readonly agent: Agent.ID },
    ) => models.resolve(session, model.available, request).pipe(Effect.map(signatures.apply))

    const selectTitle = Effect.fn("SessionContext.selectTitle")(function* (session: SessionSchema.Info) {
      const agent = yield* agents.get(Agent.ID.make("title"))
      if (!agent) return
      const primary = yield* resolveModel(session, { kind: "title", agent: agent.id }).pipe(
        Effect.orElseSucceed(() => undefined),
      )
      const candidate = yield* Effect.gen(function* () {
        if (agent.model) {
          const info = yield* model.get(agent.model.providerID, agent.model.id)
          return info && { info, variant: agent.model.variant ?? minimalVariant(info) }
        }
        if (!primary) return
        const small = yield* model.small(primary.ref.providerID)
        if (small) return { info: small, variant: minimalVariant(small) }
        // Without a lower variant, the primary model at its selected variant is already the fallback.
        const info = yield* model.get(primary.ref.providerID, primary.ref.id)
        const variant = info && lowerVariant(info, primary.ref.variant)
        return variant && { info, variant }
      })
      const preferred =
        candidate &&
        (yield* resolveModel(
          {
            ...session,
            model: Model.Ref.make({
              providerID: candidate.info.providerID,
              id: candidate.info.id,
              ...(candidate.variant ? { variant: candidate.variant } : {}),
            }),
          },
          { kind: "title", agent: agent.id },
        ).pipe(Effect.orElseSucceed(() => undefined)))
      const selected = preferred ?? primary
      if (!selected) return
      return { agent, primary, selected }
    })

    const select = Effect.fn("SessionContext.select")(function* (sessionID: SessionSchema.ID) {
      const session = yield* store.get(sessionID)
      if (!session) return yield* Effect.die(new Error(`Session not found: ${sessionID}`))
      if (session.location.directory !== location.directory || session.location.workspaceID !== location.workspaceID)
        return yield* Effect.interrupt

      yield* mcpTools.flush
      const picked = yield* agents.select(session.agent)
      const own = picked.id === RhoChat.agentID ? RhoChat.talksTo(session.metadata) : undefined
      // An agent that is gone leaves the chat to Rho.
      const person = own && (yield* agents.get(own))
      const agent = person && picked.info ? { ...picked, info: RhoChat.asOwn(picked.info, person) } : picked
      if (!agent.info) return yield* new AgentNotFoundError({ sessionID: session.id, agent: session.agent ?? agent.id })
      // Session permissions narrow discovery the same way they narrow the tool snapshot.
      const chat = agent.id === RhoChat.agentID
      const policy = Permission.Policy.fromRules(
        agent.info.permissions,
        session.permissions ?? [],
        chat ? RhoChat.rules : [],
      )
      const [selected, hasWebSearch, fullCodeMode, replFlag, openrhoApi, agentsFlag, agentsImplementation] =
        yield* Effect.all(
          [
            models.select(session, model.available).pipe(Effect.orElseSucceed(() => undefined)),
            websearch.available(),
            flags.enabled("full_codemode"),
            flags.enabled("codemode_repl"),
            flags.enabled("openrho_api"),
            flags.enabled("codemode_agents"),
            agentRunner.current,
          ],
          { concurrency: "unbounded" },
        )
      // The flag alone isn't enough: the plugin that runs agent() and llm() registers only if it was on at startup.
      const codeModeAgents = agentsFlag && agentsImplementation !== undefined
      const fallbackRef = session.model ?? agent.info.model
      const policyModel = selected?.info ?? (fallbackRef && Model.Info.default(fallbackRef.providerID, fallbackRef.id))
      const full = fullCodeMode && Tool.codeModeAvailable(policy)
      const mode = {
        full,
        agents: codeModeAgents,
        ...(full && replFlag ? { repl: true, ...(session.parentID !== undefined ? { subagent: true } : {}) } : {}),
      }
      const toolPolicy = modelTools({ model: policyModel, websearch: hasWebSearch, fullCodeMode: mode.full })
      // Memory lives on this machine, so a confined workspace environment never sees it.
      const memoryOn =
        environment.id === Environment.localID && location.workspaceID === undefined && (yield* memory.enabled)
      if (!memoryOn) for (const name of SessionMemory.toolNames) toolPolicy.hidden.add(name)
      const brought = chat ? yield* mcp.tools() : []
      const connected = new Set(brought.map((tool) => McpTool.name(tool.server, tool.name)))
      const on = chat ? yield* chatConnectors.on(sessionID) : new Set<string>()
      if (!chat) toolPolicy.hidden.add(RhoChat.TURN_ON)
      if (chat) {
        // A connector is off in a chat until the person turns it on there.
        for (const tool of brought)
          if (!on.has(tool.server)) toolPolicy.hidden.add(McpTool.name(tool.server, tool.name))
        if (brought.every((tool) => on.has(tool.server))) toolPolicy.hidden.add(RhoChat.TURN_ON)
        for (const tool of ["write", "edit", "webfetch"]) toolPolicy.hidden.delete(tool)
        for (const tool of yield* registry.list()) {
          const name = effectiveName(tool)
          if (!connected.has(name) && RhoChat.hides(name)) toolPolicy.hidden.add(name)
        }
      }
      const tools = yield* registry.snapshot(policy, {
        mode,
        services,
        // `openrho://` reaches this server's own API, which a confined workspace environment must not.
        api: Context.make(
          CodeModeApi.Service,
          environment.id === Environment.localID ? (openrhoApi ? api : CodeModeApi.disabled) : CodeModeApi.unavailable,
        ).pipe(Context.add(Location.Service, location)),
        agents: agentRunner,
        // An agent that can't run `execute` (such as explore) keeps every tool direct, so give it the flag-off policy.
        tools: toolPolicy,
      })
      if (chat) {
        const documents = yield* config.entries()
        const rules = documents.flatMap((entry) => (entry.type === "document" ? (entry.info.permissions ?? []) : []))
        const servers = yield* mcp.servers()
        // What the connectors bring, as this chat's own tools: named while they fit in a step, found when they do not.
        const theirs = tools.definitions.filter((tool) => connected.has(tool.name))
        const hidden = RhoChat.tooMany(theirs)
        const here = RhoChat.connectors({ servers, rules })
          .filter((item) => item.state === "connected" && on.has(item.server))
          .map((item) => item.name)
        // Nothing of the coding side: no project instructions, no environment, no crew files.
        const [guidance, entered, have] = yield* Effect.all(
          [
            mcpInstructions.load(tools),
            entries.load(sessionID),
            RhoChat.instructions({
              model: selected?.info,
              timezone: Config.latest(documents, "timezone"),
              folder: location.directory,
              tools: tools.definitions.map((tool) => tool.name),
              servers,
              on,
              rules,
              skills: Skill.available(yield* skills.list(), policy).filter(
                (skill) =>
                  skill.autoinvoke !== false && skill.signals === undefined && !skill.id.startsWith("openrho"),
              ),
              hidden,
            }),
          ],
          { concurrency: "unbounded" },
        )
        // find_tool and use_tool are this request's own: they read and run the connectors' tools it may reach.
        const execute: Tool.Snapshot["execute"] = (input) => {
          if (input.call.name === RhoChat.FIND)
            return RhoChat.find({
              tools: theirs,
              connectors: here,
              lookingFor: RhoChat.asked(input.call.input),
            }).pipe(Effect.map((text) => ({ output: text, content: [{ type: "text" as const, text }] })))
          // Small models often call the tool they just found by its own name: the same thing, asked the short way.
          const direct = theirs.some((tool) => tool.name === input.call.name)
          if (input.call.name !== RhoChat.USE && !direct) return tools.execute(input)
          const used = direct ? { name: input.call.name, input: input.call.input } : RhoChat.using(input.call.input)
          const refusal = RhoChat.refuses(used.name, theirs)
          if (refusal) return Effect.fail(new Tool.Error({ message: refusal }))
          // The connector's own tool, run as a direct call of it: its question, its rules and its result on this call.
          return tools.execute({
            ...input,
            call: { type: "tool-call", id: input.call.id, name: used.name, input: used.input },
            definitions: undefined,
          })
        }
        return {
          session,
          agent: { ...agent, info: agent.info },
          instructions: Instructions.combine([guidance, entered, have]),
          tools: {
            ...tools,
            definitions: hidden
              ? [
                  ...tools.definitions.filter((tool) => !connected.has(tool.name)).map((tool) => RhoChat.brief(tool)),
                  RhoChat.findTool,
                  RhoChat.useTool,
                ]
              : tools.definitions.map((tool) => (connected.has(tool.name) ? tool : RhoChat.brief(tool))),
            ...(hidden && { execute }),
          },
        }
      }
      const cwd = yield* sessionCwd.current(session.id)
      const described = cwd && SessionCwd.describe(cwd, environment.id)
      // Only what is really here: a paired machine's or a confined workspace's programs are not ours to name.
      const canDo =
        selected?.info.capabilities.tools === false
          ? undefined
          : SessionCanDo.render({
              tools: tools.definitions.map((tool) => tool.name),
              scripted: SessionCanDo.paths(tools.codeModeCatalog),
              programs: environment.id === Environment.localID && !described?.machine ? SessionCanDo.programs() : [],
              timezone:
                Config.latest(yield* config.entries(), "timezone") ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
              platform: process.platform,
            })
      const loaded = yield* Effect.all(
        {
          builtins: builtins.load({ cwd: described }),
          cwd: cwdInstructions.load(cwd, session.id),
          secrets: envSecretInstructions.load(),
          discovery: discovery.load(),
          skills: skillInstructions.load(policy),
          references: referenceInstructions.load(),
          mcp: mcpInstructions.load(tools),
          machines: machineInstructions.load(),
          entries: entries.load(sessionID),
        },
        { concurrency: "unbounded" },
      )
      return {
        session,
        agent: { ...agent, info: agent.info },
        // Ordered from most to least shared across sessions so the baseline stays a reusable
        // prompt-cache prefix: user-level catalog and guidance, then project instructions, then
        // the date and environment, which vary by day and directory.
        instructions: Instructions.combine([
          CodeModeInstructions.make(tools.codeModeCatalog),
          CodeModeAgents.instructions(
            codeModeAgents && tools.codeModeCatalog !== undefined,
            !Permission.Policy.isActionDenied(policy, "subagent"),
          ),
          loaded.mcp,
          loaded.references,
          loaded.skills,
          SessionCanDo.make(canDo),
          loaded.machines,
          loaded.discovery,
          loaded.builtins,
          loaded.cwd,
          loaded.secrets,
          loaded.entries,
          // Last: it changes whenever the user switches agents, so the sources above stay cached.
          AgentInstructions.make(agent.info),
        ]),
        tools,
        ...(mode.repl === true ? { replModeKey: CodeModeRepl.modeKey(mode.agents) } : {}),
      }
    })

    const load = Effect.fn("SessionContext.load")(function* (selection: Selection) {
      const model = yield* resolveModel(selection.session, { kind: "primary", agent: selection.agent.id })
      const history = yield* SessionHistory.entriesForRunner(
        db,
        selection.session.id,
        selection.instructions,
        model.ref,
      )
      const recalled = selection.tools.definitions.some((tool) => tool.name === "vault_search")
        ? yield* memory.context({ ...selection.session, agent: selection.agent.id })
        : undefined
      return {
        session: selection.session,
        agent: selection.agent,
        model,
        initial: recalled
          ? [...history.initial, { key: Instructions.Key.make("core/local-memory"), text: recalled }]
          : history.initial,
        messages: history.entries.map((entry) => entry.message),
        tools: selection.tools,
      }
    })

    return Service.of({ select, load, resolveModel, selectTitle, request })
  }),
)

/** Variant IDs that minimize reasoning output, in preference order. */
const MINIMAL_REASONING_VARIANTS = ["none", "minimal", "low"].map((id) => Model.VariantID.make(id))

const minimalVariant = (info: Model.Info) =>
  MINIMAL_REASONING_VARIANTS.find((id) => info.variants.some((item) => item.id === id))

/**
 * `none` and `minimal` always reduce reasoning. `low` can enable reasoning on a model whose default
 * does not reason, so it is only used when it ranks below the variant the session selected.
 */
const lowerVariant = (info: Model.Info, selected: Model.VariantID | undefined) => {
  const rank = (id: Model.VariantID | undefined) => info.variants.findIndex((item) => item.id === id)
  return MINIMAL_REASONING_VARIANTS.find((id) => rank(id) !== -1 && (id !== "low" || rank(id) < rank(selected)))
}

export const node = makeLocationNode({
  service: Service,
  layer,
  deps: [
    Agent.node,
    CodeModeAgents.node,
    CodeModeApi.node,
    Config.node,
    Model.node,
    Database.node,
    Environment.node,
    FileAccess.node,
    FileMutation.node,
    FileWrite.node,
    Flag.node,
    InstructionBuiltIns.node,
    InstructionDiscovery.node,
    InstructionEntry.node,
    Location.node,
    MachineInstructions.node,
    Environments.node,
    McpInstructions.node,
    McpTool.node,
    Mcp.node,
    EnvSecretInstructions.node,
    ReferenceInstructions.node,
    SessionCwdInstructions.node,
    SessionRunnerModel.node,
    SessionModelRequest.node,
    SessionStore.node,
    SessionMemory.node,
    ChatConnectors.node,
    SkillInstructions.node,
    Skill.node,
    ThinkingSignature.node,
    Tool.node,
    WebSearch.node,
  ],
})
