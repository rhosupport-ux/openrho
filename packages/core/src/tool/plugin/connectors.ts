export * as ConnectorTools from "./connectors.js"

import { ToolFailure } from "@openrho/ai/effect"
import type { Context } from "@openrho/plugin/effect/plugin"
import { ConnectorShop } from "@openrho/schema/connector-shop"
import { Effect, Option, Schema } from "effect"
import { Config } from "../../config.js"
import { Form } from "../../form.js"
import { Integration } from "../../integration.js"
import { Mcp } from "../../mcp/index.js"
import { McpMay } from "../../mcp/may.js"
import { Permission } from "../../permission.js"
import { RhoChat } from "../../rho/chat.js"
import { ChatConnectors } from "../../rho/chat-connectors.js"

const POLL = "500 millis"
/** A server that is there answers sooner; one that is not says so by itself. */
const START = "45 seconds"

const Listed = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  does: Schema.String,
  cost: Schema.optionalKey(Schema.String),
  privacy: Schema.optionalKey(Schema.String),
})

const ListOutput = Schema.Struct({
  here: Schema.Array(Schema.Struct({ name: Schema.String, state: Schema.String })),
  marketplace: Schema.Array(Listed),
})

const AddOutput = Schema.Struct({
  name: Schema.String,
  server: Schema.String,
  tools: Schema.optionalKey(Schema.Finite),
})

const STATE = {
  connected: "works",
  pending: "starting",
  disabled: "switched off by the person: add({ id }) with this name as the id asks them to switch it on",
  needs_auth: "waits for its sign-in: use add({ id }) with this name as the id",
  failed: "does not answer",
} as const

/** What an answer of the person means for the work: it goes on, and the end says what was left out. */
const without = (name: string) =>
  `The person said no to ${name}. Go on without it, don't ask for it again in this chat, and say at the end what you could not do.`

/** Chosen on the connector's row in the Marketplace: no agent uses it. */
const never = (server: string, names: ReadonlySet<string>, rules: Parameters<typeof McpMay.of>[2]) =>
  McpMay.of(server, [...names], rules) === "never"

export const Plugin = {
  id: "openrho.tools.connectors",
  effect: Effect.fn("ConnectorTools.Plugin")(function* (ctx: Context) {
    const mcp = yield* Mcp.Service
    const config = yield* Config.Service
    const permission = yield* Permission.Service
    const integrations = yield* Integration.Service
    const forms = yield* Form.Service
    const chats = yield* ChatConnectors.Service

    const present = Effect.fnUntraced(function* () {
      const rules = (yield* config.entries()).flatMap((entry) =>
        entry.type === "document" ? (entry.info.permissions ?? []) : [],
      )
      const servers = yield* mcp.servers()
      const names = new Set<string>(servers.map((server) => server.name))
      // One that is switched off in the settings is not among the servers at all.
      const written = (yield* config.entries()).flatMap((entry) =>
        entry.type === "document" ? Object.keys(entry.info.mcp?.servers ?? {}) : [],
      )
      const off = new Set([
        ...written.filter((name) => !names.has(name)),
        ...servers.filter((server) => server.status.status === "disabled").map((server) => server.name),
      ])

      return { rules, servers, names, off }
    })

    /** A No here is no reason to stop the work: the agent hears it and goes on. */
    const asked = (name: string, input: Permission.AssertInput) =>
      permission
        .assert(input)
        .pipe(
          Effect.catchDefect((defect) =>
            defect instanceof Permission.DeclinedError && !defect.ended
              ? Effect.fail(new ToolFailure({ message: without(name) }))
              : Effect.die(defect),
          ),
        )

    const settled = (server: string) =>
      Effect.gen(function* () {
        while (true) {
          const found = (yield* mcp.servers()).find((item) => item.name === server)
          if (found && found.status.status !== "pending") return found
          yield* Effect.sleep(POLL)
        }
      }).pipe(Effect.timeoutOption(START), Effect.map(Option.getOrUndefined))

    /** The person signs in with their browser: the chat, the phone and the terminal show the same card with the link. */
    const signIn = Effect.fnUntraced(function* (
      sessionID: string,
      offer: Pick<ConnectorShop.Offer, "name">,
      integrationID: Integration.ID,
    ) {
      const method = (yield* integrations.get(integrationID))?.methods.find(
        (item) => item.type === "oauth" && !item.form?.length,
      )
      if (method?.type !== "oauth")
        return yield* new ToolFailure({
          message: `${offer.name} is added. It asks for more than a sign-in: the person finishes it in Marketplace, Connectors.`,
        })
      const attempt = yield* integrations.oauth.connect({ integrationID, methodID: method.id })
      const ids = { integrationID, attemptID: attempt.attemptID }
      const done = Effect.gen(function* () {
        while (true) {
          const now = yield* integrations.oauth.status(ids)
          if (now.status !== "pending") return now.status
          yield* Effect.sleep(POLL)
        }
      })
      const said = yield* forms
        .ask({
          sessionID: sessionID as Form.Info["sessionID"],
          title: `Sign in to ${offer.name}`,
          metadata: {
            kind: "mcp-elicitation",
            server: offer.name,
            connector: offer.name,
            message: `Sign in to ${offer.name} in your browser. It goes on here by itself.`,
          },
          fields: [{ key: "elicitation", type: "external", url: attempt.url }],
        })
        .pipe(
          // Saying "done" before it is: the sign-in itself is what counts.
          Effect.flatMap((state) => (state.status === "answered" ? done : Effect.succeed("cancelled" as const))),
          Effect.raceFirst(done),
          Effect.onExit((exit) =>
            exit._tag === "Success" && exit.value === "complete"
              ? Effect.void
              : integrations.oauth.cancel(ids).pipe(Effect.ignore),
          ),
        )
      if (said !== "complete")
        return yield* new ToolFailure({
          message: `${offer.name} is added, but nobody signed in. The person can do it any time in Marketplace, Connectors.`,
        })
    })

    yield* ctx.tool
      .transform((editor) => {
        editor.namespace({
          name: "connectors",
          description:
            "The person's connectors (mail, calendar, files, issues and other apps and services) and the Marketplace's list of ones to add. Look here before you say that you cannot reach something.",
        })
        editor.add({
          name: "list",
          description:
            "What is connected here and works, what is here but switched off, and what the Marketplace has that is not here yet. Say in `query` what you are missing, such as mail or calendar.",
          input: Schema.Struct({ query: Schema.optionalKey(Schema.String) }),
          output: ListOutput,
          options: { namespace: "connectors", codemode: { idempotent: true } },
          execute: (input, context) =>
            Effect.gen(function* () {
              const now = yield* present()
              const on = context.agent === RhoChat.agentID ? yield* chats.on(context.sessionID) : undefined
              return {
                output: {
                  here: [
                    ...now.servers.map((server) => ({
                      name: server.name,
                      state:
                        on && server.status.status === "connected" && !on.has(server.name)
                          ? RhoChat.OFF_HERE
                          : STATE[server.status.status],
                    })),
                    ...[...now.off]
                      .filter((name) => !now.names.has(name))
                      .map((name) => ({ name, state: STATE.disabled })),
                  ].map((item) =>
                    never(item.name, now.names, now.rules)
                      ? {
                          ...item,
                          state:
                            "never to be used: the person chose that. Only they can change it, in the Marketplace under Connectors. Signing in again changes nothing",
                        }
                      : item,
                  ),
                  marketplace: (on &&
                  RhoChat.isHere(
                    input.query,
                    now.servers.filter((server) => server.status.status === "connected").map((server) => server.name),
                  )
                    ? []
                    : ConnectorShop.find(input.query)
                  )
                    .filter((offer) => !now.off.has(offer.server) && !ConnectorShop.has(offer, now.names, now.rules))
                    .map((offer) => ({
                      id: offer.id,
                      name: offer.name,
                      does: offer.line,
                      ...(offer.cost && { cost: offer.cost }),
                      ...(offer.privacy && { privacy: offer.privacy }),
                    })),
                },
              }
            }),
        })
        editor.add({
          name: "add",
          description:
            "Add a connector from the Marketplace's list by its id, or switch on one that is here but off by its name. The person is asked first and signs in with their browser; you wait for it here. Its tools are there in your next step, not in the same script.",
          input: Schema.Struct({
            id: Schema.String.annotate({
              description: "The id, or the name of one that is off, from `connectors.list`.",
            }),
          }),
          output: AddOutput,
          options: { namespace: "connectors", codemode: true },
          execute: (input, context) =>
            Effect.gen(function* () {
              const now = yield* present()
              const known = ConnectorShop.offers.find((item) => item.id === input.id || item.server === input.id)
              const offer =
                known ?? (now.off.has(input.id) ? { id: input.id, name: input.id, server: input.id } : undefined)
              if (!offer)
                return yield* new ToolFailure({
                  message: `The Marketplace has no "${input.id}". It has: ${ConnectorShop.offers.map((item) => item.id).join(", ")}.`,
                })
              if (never(offer.server, now.names, now.rules))
                return yield* new ToolFailure({
                  message: `The person chose that ${offer.name} is never used. Go on without it, and say at the end what you could not do.`,
                })
              if (now.off.has(offer.server)) {
                yield* asked(offer.name, {
                  action: "connectors_on",
                  resources: [offer.name],
                  metadata: { connector: offer.name },
                  ...(known && { facts: { why: known.line } }),
                  ...Permission.invocation(context),
                })
                if (!config.update)
                  return yield* new ToolFailure({ message: "These settings cannot be changed from here." })
                yield* config.update({ mcp: { servers: { [offer.server]: true } } })
                // Another program's settings may have left it off as well: here it starts for now.
                if ((yield* settled(offer.server))?.status.status === "disabled") yield* mcp.connect(offer.server)
              } else if (known && !ConnectorShop.has(known, now.names, now.rules)) {
                yield* asked(offer.name, {
                  action: "connectors_add",
                  resources: [offer.id],
                  metadata: { connector: offer.name },
                  facts: { why: [known.line, known.cost, known.privacy].filter(Boolean).join(" ") },
                  ...Permission.invocation(context),
                })
                if (!config.update)
                  return yield* new ToolFailure({ message: "These settings cannot be changed from here." })
                const rule = (tool: string, effect: "ask" | "deny") => ({
                  action: `${offer.server}_${tool}`,
                  resource: "*",
                  effect,
                })
                yield* config.update({
                  ...(now.names.has(offer.server)
                    ? {}
                    : { mcp: { servers: { [offer.server]: { type: "remote", url: known.url } } } }),
                  // One of several things a connector brings: the others stay hidden until they are added.
                  ...(known.tools && {
                    permissions: [
                      ...(now.names.has(offer.server) ? [] : [rule("*", "deny"), rule("mcp_usage", "ask")]),
                      ...known.tools.map((tool) => rule(tool, "ask")),
                    ],
                  }),
                })
              }
              const started = yield* settled(offer.server)
              if (started?.status.status === "needs_auth" && started.integrationID) {
                yield* signIn(context.sessionID, offer, started.integrationID)
                yield* mcp.connect(offer.server)
              }
              const ready = started?.status.status === "needs_auth" ? yield* settled(offer.server) : started
              if (ready?.status.status !== "connected")
                return yield* new ToolFailure({
                  message: `${offer.name} is added but does not answer yet. The person sees it in Marketplace, Connectors.`,
                })
              // They just said yes to it, so this chat has it at once.
              yield* chats.set(context.sessionID, offer.server, true)
              return {
                output: {
                  name: offer.name,
                  server: offer.server,
                  ...(ready.tools === undefined ? {} : { tools: ready.tools }),
                },
              }
            }).pipe(
              Effect.mapError((error) =>
                error instanceof ToolFailure ? error : new ToolFailure({ message: error.message, error }),
              ),
            ),
        })
        editor.add({
          name: "on",
          description:
            "Turn on one of the person's connectors for this chat. It asks the person once; its tools are there in your next step.",
          input: Schema.Struct({
            name: Schema.String.annotate({ description: "The connector's name, as it stands in your list." }),
          }),
          output: Schema.Struct({ name: Schema.String, state: Schema.Literals(["on", "off"]) }),
          options: { namespace: "connectors", codemode: false },
          execute: (input, context) =>
            Effect.gen(function* () {
              const now = yield* present()
              const wanted = input.name.trim().toLowerCase()
              const all = RhoChat.connectors({ servers: now.servers, rules: now.rules })
              const found = all.find((item) => [item.name, item.server].some((name) => name.toLowerCase() === wanted))
              if (found?.state !== "connected")
                return yield* new ToolFailure({
                  message: found
                    ? `${found.name} does not work right now. The person sees it in Marketplace, Connectors.`
                    : `No connector called ${input.name} is connected. connectors_list says what is there.`,
                })
              if ((yield* chats.on(context.sessionID)).has(found.server))
                return { output: { name: found.name, state: "on" as const } }
              const said = yield* forms.ask({
                sessionID: context.sessionID,
                title: `Use ${found.name} in this chat?`,
                metadata: {
                  kind: "question",
                  tool: { messageID: context.messageID, id: context.id },
                },
                fields: [
                  {
                    key: "use",
                    title: found.name,
                    description: `Use your ${found.name} in this chat? It stays on for this chat only, and you can turn it off under the box.`,
                    type: "string",
                    required: true,
                    custom: false,
                    options: [
                      { value: "yes", label: "Yes, in this chat" },
                      { value: "no", label: "No" },
                    ],
                  },
                ],
              })
              if (said.status !== "answered" || said.answer.use !== "yes")
                return yield* new ToolFailure({
                  message: `The person said no to ${found.name}. Go on without it and do not ask again in this chat.`,
                })
              yield* chats.set(context.sessionID, found.server, true)
              return { output: { name: found.name, state: "on" as const } }
            }).pipe(
              Effect.mapError((error) =>
                error instanceof ToolFailure ? error : new ToolFailure({ message: error.message, error }),
              ),
            ),
        })
      })
      .pipe(Effect.orDie)
  }),
}
