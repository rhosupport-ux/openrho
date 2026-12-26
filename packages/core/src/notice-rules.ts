export * as NoticeRules from "./notice-rules.js"

import { makeGlobalNode } from "@openrho/util/effect/app-node"
import { NoticeRules } from "@openrho/schema/notice-rules"
import { Clock, Context, Effect, Layer, Option, Schema } from "effect"
import { Project } from "@openrho/schema/project"
import { Bus } from "./bus.js"
import { Database } from "./database/database.js"
import { GuardMemory } from "./guard/memory.js"
import { PermissionSaved } from "./permission/saved.js"
import { ProjectTable } from "./project/sql.js"

const AGENT = "guard:notice:agent:"
const KIND = "guard:notice:kind:"
const QUIET = "guard:notice:quiet"

const decodeLess = Schema.decodeUnknownOption(Schema.Literals(["notes", "off"]))
const decodeKind = Schema.decodeUnknownOption(NoticeRules.KindRule)
const decodeQuiet = Schema.decodeUnknownOption(NoticeRules.Quiet)

/**
 * How agents may reach the person: one place for the app's Settings, the orb, and the tools that ring or leave a note.
 * No tool changes it: only a person does, over the API. "call" is the saved yes of the permission card, which the call
 * tool is held to; the rest lies in the guard's sealed memory. So each answer is kept once.
 */
export interface Interface {
  readonly read: () => Effect.Effect<NoticeRules.Rules>
  /**
   * What an agent may do now, with the quiet hours and the switch for calls counted in: "notes" where a call has to
   * become a note. Undefined when nobody has answered for this agent yet and it could ring: ask first.
   */
  readonly may: (agent: string) => Effect.Effect<NoticeRules.Ring | undefined>
  /** Whether the quiet hours hold now, by this computer's clock. */
  readonly quietNow: Effect.Effect<boolean>
  /** The person's word for one agent. Without one it is asked about again. */
  readonly agent: (agent: string, ring?: NoticeRules.Ring) => Effect.Effect<void>
  readonly kind: (kind: NoticeRules.Kind, rule: NoticeRules.KindRule) => Effect.Effect<void>
  readonly quiet: (quiet: NoticeRules.Quiet) => Effect.Effect<void>
}

export class Service extends Context.Service<Service, Interface>()("@openrho/NoticeRules") {}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const memory = yield* GuardMemory.Service
    const bus = yield* Bus.Service
    const saved = yield* PermissionSaved.Service
    const db = (yield* Database.Service).db
    const told = bus.publish(NoticeRules.Event.Updated, {}).pipe(Effect.asVoid)
    const kind = (name: NoticeRules.Kind) => Option.getOrElse(decodeKind(memory.get(KIND + name)), () => ({ on: true }))
    const quiet = () =>
      Option.getOrElse(decodeQuiet(memory.get(QUIET)), () => ({ on: false, from: 22 * 60, to: 7 * 60 }))

    const quietNow = Effect.map(Clock.currentTimeMillis, (time) => {
      const now = new Date(time)

      return NoticeRules.quietAt(quiet(), now.getHours() * 60 + now.getMinutes())
    })

    const callers = Effect.map(saved.list(), (list) => list.filter((item) => item.action === "call"))
    const takeBack = Effect.fnUntraced(function* (agent: string) {
      for (const item of yield* callers) if (item.resource === agent) yield* saved.remove(item.id)
    })

    return Service.of({
      read: Effect.fn("NoticeRules.read")(function* () {
        const less = new Map<string, NoticeRules.Ring>(
          memory
            .list(AGENT)
            .flatMap((entry) =>
              Option.toArray(decodeLess(entry.value)).map((ring) => [entry.key.slice(AGENT.length), ring] as const),
            ),
        )
        const calls = (yield* callers).map((item) => [item.resource, "call"] as const)

        return {
          agents: [...new Map<string, NoticeRules.Ring>([...calls, ...less])]
            .map(([agent, ring]) => ({ agent, ring }))
            .toSorted((a, b) => a.agent.localeCompare(b.agent)),
          kinds: { call: kind("call"), note: kind("note") },
          quiet: quiet(),
        }
      }),
      may: Effect.fn("NoticeRules.may")(function* (agent) {
        const less = Option.getOrUndefined(decodeLess(memory.get(AGENT + agent)))
        const yes = (yield* callers).some((item) => item.resource === agent)
        const ring = less ?? (yes ? "call" : undefined)
        const calls = kind("call").on && !(yield* quietNow)
        const held = (ring ?? "call") === "call" && !calls ? "notes" : ring

        return held === "notes" && !kind("note").on ? "off" : held
      }),
      quietNow,
      agent: Effect.fn("NoticeRules.agent")(function* (agent, ring) {
        yield* takeBack(agent)
        yield* ring === "notes" || ring === "off" ? memory.set(AGENT + agent, ring) : memory.remove(AGENT + agent)

        if (ring === "call") {
          // A saved yes lies with a project, and one for ringing counts in all of them. The global one is never cleared
          // away. Without any project there is no chat yet, so no agent to say yes to.
          const projects = yield* db.select({ id: ProjectTable.id }).from(ProjectTable).all().pipe(Effect.orDie)
          const project = projects.find((item) => item.id === Project.ID.global) ?? projects[0]

          if (project) yield* saved.add({ projectID: project.id, action: "call", resources: [agent] })
        }

        yield* told
      }),
      kind: (name, rule) => memory.set(KIND + name, { ...rule }).pipe(Effect.andThen(told)),
      quiet: (value) => memory.set(QUIET, { ...value }).pipe(Effect.andThen(told)),
    })
  }),
)

export const node = makeGlobalNode({
  service: Service,
  layer,
  deps: [GuardMemory.node, Bus.node, PermissionSaved.node, Database.node],
})
