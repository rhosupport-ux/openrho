export * as SubagentTool from "./subagent.js"

import { ToolFailure } from "@openrho/ai/effect"
import type { Context } from "@openrho/plugin/effect/plugin"
import type { SessionHooks } from "@openrho/plugin/effect/session"
import { Effect, Option, Predicate, Schema, Semaphore } from "effect"
import { Agent } from "../../agent.js"
import { CodeModeExecution } from "../../codemode/execution.js"
import { Config } from "../../config.js"
import { GuardBig } from "../../guard/big.js"
import { Job } from "../../job.js"
import { MemoryLevel } from "../../rho/memory-level.js"
import { Model } from "../../model.js"
import { Permission } from "../../permission.js"
import { Session } from "../../session.js"
import { SessionSchema } from "../../session/schema.js"
import { SubagentDepth } from "../../session/subagent-depth.js"
import { SubagentJob } from "../../session/subagent-job.js"
import { Tool } from "../../tool.js"
import { Wildcard } from "../../util/wildcard.js"

export const name = "subagent"

const backgroundResult = (sessionID: SessionSchema.ID) => ({
  sessionID,
  status: "running" as const,
  output: [
    `The subagent is working in the background (sessionID: ${sessionID}). You will receive a <background-result kind="subagent"> message when it goes idle, and again after each later round of work.`,
    "DO NOT sleep, poll, proactively check on its progress, or duplicate this subagent's work.",
    "Work on non-overlapping tasks, or briefly tell the user what you launched and end your response.",
    "To send it follow-ups or change its instructions while it runs, call subagent again with this sessionID.",
  ].join("\n"),
})

export const Input = Schema.Struct({
  agent: Schema.String.annotate({
    description:
      "The type of specialized agent to use for this task. If the user asks for a subagent by a name that is not one of the available subagents, they most likely mean a model: pick a suitable agent and pass the name through the model parameter instead.",
  }),
  description: Schema.String.annotate({ description: "A short 3-5 word label for the task, displayed to the user" }),
  prompt: Schema.String.annotate({ description: "The task for the subagent to perform" }),
  model: Schema.optionalKey(Schema.String).annotate({
    description:
      'NEVER set this unless the user explicitly asks for a particular model or variant. It must be a chat model; image and decision models can\'t run subagents. The value is written as "providerID/modelID", or "providerID/modelID#variant" to include a variant. Do not guess the ID: look the model up with the models tool, filtering to your own provider first.',
  }),
  tools: Schema.optionalKey(Schema.Array(Schema.String)).annotate({
    description:
      'The only tools the subagent gets, by name, with * for a whole family: ["read", "grep", "glob"] to look something up, ["read", "edit", "shell"] to change code, ["github_*"] for one connector. Pick what the task needs. Leave it out only when the task may need anything its agent can use. It never gives a subagent more than its agent has.',
  }),
  sessionID: Schema.optionalKey(SessionSchema.ID).annotate({
    description: "Send a follow-up to an existing subagent, running or finished. Omit to start a new one.",
  }),
})

export const Output = Schema.Struct({
  sessionID: SessionSchema.ID,
  status: Schema.Literal("running"),
  output: Schema.String,
})
export const description = [
  "Spawns an agent in a child session to work on the specified task.",
  'Subagents always run in the background: the call returns immediately with a sessionID, and you receive a `<background-result kind="subagent">` message each time the child goes idle, including after later work.',
  "Keep working on non-overlapping tasks, or briefly tell the user what you launched and end your response. Do not sleep, poll, or proactively check on the child's progress.",
  "New child sessions start with fresh context, so include all relevant context and instructions when you don't pass a sessionID.",
  "Pass the returned sessionID to continue that specific child conversation. A follow-up to a running child joins its current run.",
].join("\n")

export const Plugin = {
  id: "openrho.tool.subagent",
  effect: Effect.fn("SubagentTool.Plugin")(function* (ctx: Context) {
    const sessions = yield* Session.Service
    const jobs = yield* Job.Service
    const agents = yield* Agent.Service
    const config = yield* Config.Service
    const permission = yield* Permission.Service
    const models = yield* Model.Service
    const subagents = yield* SubagentJob.Service
    const registry = yield* Tool.Service
    // Helpers a chat starts one by one are one big job once enough are at work together: the one that makes it so asks,
    // counting those already going, and the calls behind it wait for that one answer.
    const crowds = new Map<
      SessionSchema.ID,
      { readonly lock: Semaphore.Semaphore; starting: number; refused?: { message: string; failure: ToolFailure } }
    >()
    const crowdOf = (sessionID: SessionSchema.ID) => {
      const crowd = crowds.get(sessionID) ?? { lock: Semaphore.makeUnsafe(1), starting: 0 }
      crowds.set(sessionID, crowd)
      return crowd
    }
    const together = (context: Tool.Context, model: Model.Ref | undefined) => {
      const crowd = crowdOf(context.sessionID)
      return crowd.lock.withPermit(
        Effect.gen(function* () {
          // A "no, and do this instead" answers for the calls the model made with it, too.
          if (crowd.refused?.message === context.messageID) return yield* Effect.fail(crowd.refused.failure)
          const working = (yield* jobs.runningBackground).filter(
            (one) => one.kind === "subagent" && one.parentSessionID === context.sessionID,
          ).length
          const size = working + crowd.starting + 1
          const refuse = (failure: ToolFailure) => {
            crowd.refused = { message: context.messageID, failure }
          }
          if (size >= GuardBig.MANY)
            yield* permission
              .hold({
                action: name,
                resources: [],
                ...Permission.invocation(context),
                facts: {
                  big: {
                    job: {
                      helpers: {
                        size,
                        ...(model === undefined
                          ? {}
                          : {
                              model: {
                                id: `${model.providerID}/${model.id}`,
                                local: GuardBig.local(model.providerID),
                              },
                            }),
                      },
                    },
                    key: `helpers:${context.messageID}`,
                    direct: true,
                  },
                },
              })
              .pipe(
                Effect.mapError((error) => new ToolFailure({ message: error.message, error })),
                Effect.tapError((failure) => Effect.sync(() => refuse(failure))),
                // A plain "no" arrives as a defect that ends the turn; the calls still waiting must not ask again.
                Effect.tapDefect(() =>
                  Effect.sync(() => refuse(new ToolFailure({ message: "These helpers were not started" }))),
                ),
              )
          crowd.starting++
        }),
      )
    }

    /** Takes away every tool that was not picked. Only ever takes away, so nothing its agent may not do comes back. */
    const only = Effect.fnUntraced(function* (picked: readonly string[]) {
      const tools = (yield* registry.list()).map((tool) => ({
        name: tool.id,
        action: tool.options?.permission ?? tool.id,
      }))
      const picks = (tool: { name: string; action: string }) =>
        picked.some((pick) => Wildcard.match(tool.name, pick) || Wildcard.match(tool.action, pick))
      const unknown = picked.filter(
        (pick) => !tools.some((tool) => Wildcard.match(tool.name, pick) || Wildcard.match(tool.action, pick)),
      )
      if (unknown.length > 0)
        return yield* new ToolFailure({
          message: `No tool is called ${unknown.join(", ")}. There are: ${[...new Set(tools.map((tool) => tool.name))].toSorted().join(", ")}`,
        })
      // One permission may stand for several tools: it stays while one of them was picked.
      const kept = new Set(tools.filter(picks).map((tool) => tool.action))
      return [...new Set(tools.map((tool) => tool.action))]
        .filter((action) => !kept.has(action))
        .map((action) => ({ action, resource: "*", effect: "deny" as const }))
    })

    const resolveModel = (input: string) => resolveModelRef(models, input)

    yield* ctx.tool
      .transform((editor) =>
        editor.add({
          name,
          options: { codemode: false },
          description,
          input: Input,
          output: Output,
          execute: (input, context) => {
            // Set once this call is among the helpers about to start, until its helper is at work.
            let counted = false
            return Effect.gen(function* () {
              const parent = yield* sessions
                .get(context.sessionID)
                .pipe(
                  Effect.mapError(
                    (error) => new ToolFailure({ message: `Parent session not found: ${context.sessionID}`, error }),
                  ),
                )
              const limit = yield* SubagentDepth.reached(parent, sessions, config).pipe(
                Effect.mapError(
                  (error) => new ToolFailure({ message: `Parent session not found: ${error.sessionID}`, error }),
                ),
              )
              if (limit !== undefined)
                return yield* new ToolFailure({
                  message: `Subagent depth limit reached (${limit}). Increase "experimental.subagent_depth" to allow nested subagents.`,
                })
              const agent = yield* agents.resolve(input.agent)
              if (agent === undefined) return yield* new ToolFailure({ message: `Unknown agent: ${input.agent}` })
              if (agent.mode === "primary")
                return yield* new ToolFailure({ message: `Agent ${input.agent} cannot run as a subagent` })
              yield* permission
                .assert({
                  action: name,
                  resources: [agent.id],
                  save: [agent.id],
                  ...Permission.invocation(context),
                })
                .pipe(Effect.mapError((error) => new ToolFailure({ message: `Subagent denied: ${agent.id}`, error })))

              const existing =
                input.sessionID === undefined
                  ? undefined
                  : yield* sessions
                      .get(input.sessionID)
                      .pipe(
                        Effect.mapError(
                          (error) =>
                            new ToolFailure({ message: `Subagent session not found: ${input.sessionID}`, error }),
                        ),
                      )
              if (existing !== undefined && existing.parentID !== context.sessionID)
                return yield* new ToolFailure({
                  message: `Session ${existing.id} is not a child of the current session`,
                })
              const override = input.model === undefined ? undefined : yield* resolveModel(input.model)
              const permissions =
                input.tools === undefined ? undefined : [...(parent.permissions ?? []), ...(yield* only(input.tools))]
              if (existing !== undefined && permissions !== undefined)
                yield* sessions
                  .setPermissions({ sessionID: existing.id, permissions })
                  .pipe(
                    Effect.mapError(
                      (error) => new ToolFailure({ message: `Subagent session not found: ${existing.id}`, error }),
                    ),
                  )
              // Continuing with a different agent switches the child, mirroring create semantics
              // where an explicit model wins over the agent's configured model, which wins over the inherited one.
              if (existing !== undefined) {
                const switched = existing.agent !== agent.id
                const model = override ?? (switched ? agent.model : undefined)
                yield* Effect.all([
                  switched ? sessions.switchAgent({ sessionID: existing.id, agent: agent.id }) : Effect.void,
                  model === undefined ? Effect.void : sessions.switchModel({ sessionID: existing.id, model }),
                ]).pipe(
                  Effect.mapError(
                    (error) => new ToolFailure({ message: `Failed to switch subagent session: ${existing.id}`, error }),
                  ),
                )
              }

              const model = override ?? agent.model ?? parent.model
              // A follow-up to a helper at work adds none, and a script's helpers were counted on the script's card.
              const inScript = Option.isSome(yield* Effect.serviceOption(CodeModeExecution.Service))
              const starts = existing === undefined || (yield* jobs.get(existing.id))?.status !== "running"
              const memory = starts ? yield* MemoryLevel.full : undefined
              if (memory)
                return yield* new ToolFailure({
                  message: `This computer has ${(memory.available / 1024 ** 3).toFixed(1)} GB of memory left, so no new helper starts now. Do this part yourself, one step at a time, or start the helper later.`,
                })
              if (!inScript && starts) {
                yield* together(context, model)
                counted = true
              }
              const child =
                existing ??
                (yield* sessions
                  .create({
                    parentID: context.sessionID,
                    title: input.description,
                    agent: agent.id,
                    model,
                    ...(permissions === undefined ? {} : { permissions }),
                  })
                  .pipe(
                    Effect.mapError(
                      (error) => new ToolFailure({ message: `Parent session not found: ${context.sessionID}`, error }),
                    ),
                  ))

              // A child that is not draining yet must be admitted without waking: the job's resume
              // owns the start, so the period cannot run before its boundary is registered.
              const running =
                existing !== undefined &&
                ((yield* sessions.active).has(existing.id) || (yield* jobs.get(existing.id))?.status === "running")
              yield* context.progress({ sessionID: child.id, status: "running" })

              yield* sessions
                .prompt({
                  sessionID: child.id,
                  text:
                    existing === undefined
                      ? ["You are a subagent spawned by another session.", input.prompt].join("\n")
                      : input.prompt,
                  ...(running ? {} : { resume: false }),
                })
                .pipe(
                  Effect.mapError(
                    (error) => new ToolFailure({ message: `Failed to prompt subagent: ${child.id}`, error }),
                  ),
                )

              const recovery = {
                kind: "subagent" as const,
                parentSessionID: context.sessionID,
                childSessionID: child.id,
                agent: agent.name,
                description: input.description,
              }
              yield* subagents.start(recovery)
              return backgroundResult(child.id)
            }).pipe(
              Effect.ensuring(
                Effect.sync(() => {
                  if (!counted) return
                  counted = false
                  crowdOf(context.sessionID).starting--
                }),
              ),
              Effect.map((output) => ({
                output,
                content: output.output,
                metadata: { sessionID: output.sessionID, status: output.status },
              })),
            )
          },
        }),
      )
      .pipe(Effect.orDie)

    yield* ctx.tool.hook("execute.before", (event) =>
      Effect.sync(() => {
        if (event.tool !== name || !Predicate.isObject(event.input)) return
        if (event.input.model !== "" && event.input.sessionID !== "") return
        const input = { ...event.input }
        if (input.model === "") delete input.model
        if (input.sessionID === "") delete input.sessionID
        event.input = input
      }),
    )

    const hook = (event: SessionHooks["context"]) =>
      Effect.gen(function* () {
        const tool = event.tools[name]
        if (!tool) return
        const selected = yield* agents.resolve(event.agent)
        if (!selected) return
        const available = (yield* agents.list())
          .filter(
            (agent) =>
              agent.mode !== "primary" &&
              !agent.hidden &&
              Permission.evaluate(name, agent.id, selected.permissions).effect !== "deny",
          )
          .toSorted((a, b) => a.id.localeCompare(b.id))
        if (available.length === 0) return
        tool.description = [
          tool.description,
          "",
          "Available subagents:",
          ...available.map(
            (agent) =>
              `- ${agent.id}: ${agent.description ?? "This subagent should only be called when explicitly requested."}`,
          ),
        ].join("\n")
      })
    yield* ctx.session.hook("context", hook)
    yield* ctx.session.hook("compaction", hook)
    yield* ctx.session.hook("generate", hook)
  }),
}

/** A model a caller named as "providerID/modelID" or "providerID/modelID#variant", checked to be an available chat model. */
export const resolveModelRef = Effect.fn("SubagentTool.resolveModel")(function* (
  models: Model.Interface,
  input: string,
) {
  return yield* Model.resolveRef(models, input).pipe(
    Effect.mapError((error) => new ToolFailure({ message: error.reason })),
  )
})
