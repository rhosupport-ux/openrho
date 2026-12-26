import { stat } from "node:fs/promises"
import path from "node:path"
import { Config } from "@openrho/core/config"
import { Location } from "@openrho/core/location"
import { LocationServiceMap } from "@openrho/core/location-service-map"
import { PermissionPolicy } from "@openrho/core/permission/policy"
import { Plugin } from "@openrho/core/plugin"
import { AbsolutePath } from "@openrho/core/schema"
import { Skill } from "@openrho/core/skill"
import { SkillBring } from "@openrho/core/skill/bring"
import { SkillOwn } from "@openrho/core/skill/own"
import {
  ConflictError,
  FileNotFoundError,
  InvalidRequestError,
  SkillLoadError,
  SkillNotFoundError,
} from "@openrho/protocol/errors"
import { FSUtil } from "@openrho/util/fs-util"
import { Global } from "@openrho/util/global"
import { Effect } from "effect"
import { HttpApiBuilder, HttpApiSchema } from "effect/http-api"
import { Api } from "../api"
import { response } from "../location"

export const SkillHandler = HttpApiBuilder.group(Api, "server.skill", (handlers) =>
  Effect.gen(function* () {
    const global = yield* Global.Service
    const fs = yield* FSUtil.Service
    const locations = yield* LocationServiceMap.Service
    // The person's own skills folder is global, so the skill a copy starts from is looked up there too.
    const services = locations.get(Location.Ref.make({ directory: AbsolutePath.make(global.config) }))
    const bring = <A>(work: () => Promise<A>) =>
      Effect.tryPromise({ try: work, catch: (cause) => cause }).pipe(
        Effect.catch((cause) =>
          cause instanceof SkillBring.BringError
            ? Effect.fail(new InvalidRequestError({ message: cause.message }))
            : Effect.die(cause),
        ),
      )
    return handlers
      .handle("skill.list", () =>
        response(
          Effect.gen(function* () {
            const skills = yield* (yield* Skill.Service).list()
            const rules = (yield* (yield* Config.Service).entries()).flatMap((entry) =>
              entry.type === "document" ? (entry.info.permissions ?? []) : [],
            )
            const on = new Set(Skill.available(skills, PermissionPolicy.fromRules(rules)).map((skill) => skill.id))
            return yield* Effect.forEach(
              skills,
              (skill) =>
                Effect.promise(() =>
                  stat(skill.path)
                    .then((found) => Math.round(found.mtimeMs))
                    .catch(() => undefined),
                ).pipe(
                  Effect.map((changed) => ({
                    ...skill,
                    on: on.has(skill.id),
                    ...(changed === undefined ? {} : { changed }),
                  })),
                ),
              { concurrency: 32 },
            )
          }),
        ),
      )
      .handle("skill.turn", (ctx) =>
        Effect.gen(function* () {
          const { skillID } = ctx.params
          // Skills load in the background: one asked for right after the start is here too.
          yield* Plugin.awaitActivation
          // Only a skill that is here: a request names it, so the settings never fill with rules for others.
          if (!(yield* (yield* Skill.Service).list()).some((skill) => skill.id === skillID))
            return yield* new SkillNotFoundError({ skill: skillID, message: `Skill not found: ${skillID}` })
          const config = yield* Config.Service
          if (!config.update) return yield* Effect.die(new Error("Config updates are unavailable"))
          yield* config.update({ skills: { [skillID]: ctx.payload.on } }).pipe(Effect.orDie)
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle("skill.file", (ctx) =>
        Effect.gen(function* () {
          const skills = yield* Skill.Service
          // The path after /api/experimental/skill/<id>/file/.
          const raw = new URL(ctx.request.url, "http://localhost").pathname.split("/").slice(6).join("/")
          const notFound = new FileNotFoundError({ path: raw, message: `File not found: ${raw}` })
          const file = yield* Effect.try({
            try: () => Skill.parseFilePath(decodeURIComponent(raw)),
            catch: () => notFound,
          })
          if (!file) return yield* notFound
          return yield* skills.read(ctx.params.skillID, file).pipe(
            Effect.catchTags({
              "Skill.NotFoundError": (error) =>
                Effect.fail(
                  new SkillNotFoundError({ skill: ctx.params.skillID, message: `Skill not found: ${error.skill}` }),
                ),
              "Skill.FileNotFoundError": (error) =>
                Effect.fail(new FileNotFoundError({ path: error.file, message: `File not found: ${error.file}` })),
              "Skill.LoadError": (error) =>
                Effect.fail(new SkillLoadError({ skill: ctx.params.skillID, message: error.message })),
            }),
          )
        }),
      )
      .handle("skill.look", (ctx) => bring(() => SkillBring.look(ctx.payload.from, global.home)))
      .handle("skill.add", (ctx) =>
        bring(() =>
          SkillBring.add(ctx.payload.from, global.home, path.join(global.config, "skills"), ctx.payload.mark),
        ),
      )
      .handle("skill.save", (ctx) =>
        SkillOwn.save(ctx.payload).pipe(
          Effect.catchTags({
            "SkillOwn.NotOwnError": (error) =>
              Effect.fail(
                new ConflictError({ message: "Only a skill made here can be changed", resource: error.skill }),
              ),
            "Skill.NotFoundError": (error) =>
              Effect.fail(
                new SkillNotFoundError({
                  skill: Skill.ID.make(error.skill),
                  message: `Skill not found: ${error.skill}`,
                }),
              ),
          }),
          Effect.provideService(Global.Service, global),
          Effect.provideService(FSUtil.Service, fs),
          Effect.provide(services),
          // A disk that refuses the write is the server's trouble, not the request's.
          Effect.catch((error) =>
            error._tag === "ConflictError" || error._tag === "SkillNotFoundError"
              ? Effect.fail(error)
              : Effect.die(error),
          ),
        ),
      )
  }),
)
