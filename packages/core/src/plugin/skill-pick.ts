/// <reference path="../markdown.d.ts" />

export * as SkillPickPlugin from "./skill-pick.js"

import { define } from "@openrho/plugin/effect/plugin"
import { Effect, Stream } from "effect"
import { Agent } from "../agent.js"
import { Bus } from "../bus.js"
import { Config } from "../config.js"
import { PermissionPolicy } from "../permission/policy.js"
import { SessionEvent } from "../session/event.js"
import { Skill } from "../skill.js"
import { SkillPick } from "../skill/pick.js"
import type { PluginInternal } from "./internal.js"

/** Where a message keeps which skills were chosen for it, and the words that chose them. */
export const metadataKey = "openrho/skills"

export const Plugin = define({
  id: "openrho.skill-pick",
  effect: Effect.fn("SkillPickPlugin")(function* (ctx) {
    const skills = yield* Skill.Service
    const agents = yield* Agent.Service
    const config = yield* Config.Service
    // What each session already has, so nothing is sent twice and a page keeps the look it started with.
    const given = new Map<string, Set<string>>()
    const bus = yield* Bus.Service
    yield* bus.subscribe(SessionEvent.Deleted).pipe(
      Stream.runForEach((event) => Effect.sync(() => void given.delete(event.data.sessionID))),
      Effect.forkScoped({ startImmediately: true }),
    )
    yield* ctx.session.hook("prompt", (event) =>
      Effect.gen(function* () {
        // The person's own choice wins, and it counts as given: a look they chose is not joined by another later.
        const chosen = event.prompt.skills?.map((skill) => skill.id) ?? []
        if (chosen.length > 0) {
          given.set(event.sessionID, new Set([...(given.get(event.sessionID) ?? []), ...chosen]))
          return
        }
        // Turned off, the model reads the full list and loads what it wants, so nothing is put in for it.
        if (Config.latest(yield* config.entries(), "pick_skills") === false) return
        // A subagent is briefed by the model, which already read the skills.
        const session = yield* ctx.session.get({ sessionID: event.sessionID })
        if (session.parentID !== undefined) return
        const agent = yield* agents.resolve(session.agent)
        const policy = PermissionPolicy.fromRules(agent?.permissions ?? [], session.permissions ?? [])
        const allowed = Skill.available(yield* skills.list(), policy).flatMap((skill) =>
          skill.signals === undefined || skill.autoinvoke === false ? [] : [{ id: skill.id, signals: skill.signals }],
        )
        const had = given.get(event.sessionID) ?? new Set<string>()
        const picked = SkillPick.pick(event.prompt.text, allowed, {
          files: event.prompt.files?.flatMap((file) => file.name ?? []),
          had,
        })
        // A session holds one look for each thing being made: a website keeps its own, and slides about it get theirs.
        const kinds = new Set(allowed.flatMap((skill) => (skill.signals.category === "kind" ? [String(skill.id)] : [])))
        const worn = new Map(
          allowed.flatMap((skill) =>
            skill.signals.category === "look"
              ? [[String(skill.id), skill.signals.requires.find((id) => kinds.has(id)) ?? "website"] as const]
              : [],
          ),
        )
        const dressed = new Set([...had].flatMap((id) => worn.get(id) ?? []))
        const fresh = picked.ids
          .map((id) => Skill.ID.make(id))
          .filter((id) => !had.has(id) && !dressed.has(worn.get(id) ?? ""))
        if (fresh.length === 0) return
        given.set(event.sessionID, new Set([...had, ...fresh]))
        event.prompt.skills = fresh.map((id) => ({ id }))
        event.metadata = {
          ...event.metadata,
          [metadataKey]: Object.fromEntries(fresh.map((id) => [id, picked.because[id]])),
        }
      }).pipe(Effect.catchCause((cause) => Effect.logWarning("could not choose skills", cause))),
    )
  }),
} satisfies PluginInternal.InternalPlugin)
