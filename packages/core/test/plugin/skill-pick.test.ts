import { expect } from "bun:test"
import path from "node:path"
import { Agent } from "@openrho/core/agent"
import { Config } from "@openrho/core/config"
import { Plugin } from "@openrho/core/plugin"
import { PluginHooks } from "@openrho/core/plugin/hooks"
import { PluginHost } from "@openrho/core/plugin/host"
import { SkillPickPlugin } from "@openrho/core/plugin/skill-pick"
import { AbsolutePath } from "@openrho/core/schema"
import { Session } from "@openrho/core/session"
import { SessionMessage } from "@openrho/core/session/message"
import { Skill } from "@openrho/core/skill"
import { Document, Info } from "@openrho/schema/config"
import type { SessionHooks } from "@openrho/plugin/effect/session"
import { Effect } from "effect"
import { testEffect } from "../lib/effect"
import { PluginTestLayer } from "./fixture"

const it = testEffect(PluginTestLayer)
const skill = (id: string, signals: Skill.Signals, extra: Partial<Skill.Info> = {}) =>
  Skill.Info.make({
    id: Skill.ID.make(id),
    name: Skill.Name.make(id),
    description: id,
    path: AbsolutePath.make(path.resolve(`/skills/${id}/SKILL.md`)),
    content: id,
    signals,
    ...extra,
  })
const all = [
  skill("felt", { category: "look", triggers: ["fuzzy"], subjects: ["socks"], requires: ["type"] }),
  skill("water", { category: "look", triggers: ["ripples"], subjects: ["boat"], requires: ["type"] }),
  skill("type", { category: "craft", triggers: ["font"], subjects: [], requires: [] }),
  skill("motion", { category: "craft", triggers: ["animation"], subjects: [], requires: [] }),
  skill("off", { category: "craft", triggers: ["font"], subjects: [], requires: [] }, { autoinvoke: false }),
  skill("deck", { category: "look", triggers: ["poster"], subjects: [], requires: ["slides"] }),
  skill("slides", { category: "kind", triggers: ["slides"], subjects: [], requires: ["deck"] }),
  skill("check", { category: "check", triggers: [], subjects: [], requires: [] }),
]

const start = Effect.fn(function* (session: { parentID?: Session.ID; permissions?: Agent.Info["permissions"] } = {}) {
  const hooks = yield* PluginHooks.Service
  const host = yield* PluginHost.make(yield* Plugin.Service, "test")
  const service = yield* Skill.Service
  yield* service.transform((editor) => all.forEach((item) => editor.add(item)))
  yield* SkillPickPlugin.Plugin.effect({
    ...host,
    session: { ...host.session, get: () => Effect.succeed({ agent: Agent.ID.make("build"), ...session } as never) },
  })
  return (text: string, skills?: SessionHooks["prompt"]["prompt"]["skills"]) =>
    Effect.gen(function* () {
      const event: SessionHooks["prompt"] = {
        sessionID: Session.ID.make("ses_pick"),
        messageID: SessionMessage.ID.make("msg_pick"),
        prompt: { text, ...(skills ? { skills } : {}) },
        delivery: "steer",
      }
      yield* hooks.trigger("session", "prompt", event)
      return event
    })
})
const ids = (event: SessionHooks["prompt"]) => event.prompt.skills?.map((item) => String(item.id))

it.effect("puts the skills in the first message and says why", () =>
  Effect.gen(function* () {
    const say = yield* start()
    const event = yield* say("i sell socks, make me a website")
    expect(ids(event)).toEqual(["felt", "type", "check"])
    expect(event.metadata).toEqual({
      [SkillPickPlugin.metadataKey]: { felt: "socks", type: "for the look", check: "every page" },
    })
  }),
)

it.effect("sends nothing twice and keeps the look the page started with", () =>
  Effect.gen(function* () {
    const say = yield* start()
    yield* say("i sell socks, make me a website")
    expect(ids(yield* say("make the website say boat somewhere"))).toBeUndefined()
    expect(ids(yield* say("add some animation to the button"))).toEqual(["motion"])
  }),
)

it.effect("leaves a subagent alone: the model that briefed it already has the skills", () =>
  Effect.gen(function* () {
    const say = yield* start({ parentID: Session.ID.make("ses_parent") })
    expect(ids(yield* say("make me a website for boats"))).toBeUndefined()
  }),
)

it.effect("leaves ordinary work and a person's own choice alone", () =>
  Effect.gen(function* () {
    const say = yield* start()
    expect(ids(yield* say("fix the null pointer in parser.go"))).toBeUndefined()
    expect(ids(yield* say("make me a website", [{ id: Skill.ID.make("motion") }]))).toEqual(["motion"])
  }),
)

it.effect("a look the person chose is not joined by another later in the session", () =>
  Effect.gen(function* () {
    const say = yield* start()
    yield* say("make me a website", [{ id: Skill.ID.make("water") }])
    expect(ids(yield* say("now make a website page about socks"))).toEqual(["type", "check"])
  }),
)

it.effect("never brings a skill that is turned off or denied", () =>
  Effect.gen(function* () {
    const say = yield* start({ permissions: [{ action: "skill", resource: "type", effect: "deny" }] })
    expect(ids(yield* say("the font on this screen is ugly"))).toBeUndefined()
  }),
)

it.effect("chooses nothing when the person turned it off, and starts again when it is on", () =>
  Effect.gen(function* () {
    let pick = false
    const config = yield* Config.Service
    const say = yield* start().pipe(
      Effect.provideService(Config.Service, {
        ...config,
        entries: () => Effect.succeed([new Document({ type: "document", info: Info.make({ pick_skills: pick }) })]),
      }),
    )
    const off = yield* say("i sell socks, make me a website")
    expect(off.prompt.skills).toBeUndefined()
    expect(off.metadata).toBeUndefined()
    pick = true
    expect(ids(yield* say("i sell socks, make me a website"))).toEqual(["felt", "type", "check"])
  }),
)

it.effect("slides asked for after a website get their own look", () =>
  Effect.gen(function* () {
    const say = yield* start()
    yield* say("i sell socks, make me a website")
    expect(ids(yield* say("now make slides about it"))).toEqual(["slides", "deck"])
    expect(ids(yield* say("make the slides more like a poster"))).toBeUndefined()
  }),
)
