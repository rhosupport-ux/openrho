import { Skill } from "@openrho/schema/skill"
import { Location } from "@openrho/schema/location"
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api"
import { ConflictError, InvalidRequestError, FileNotFoundError, SkillLoadError, SkillNotFoundError } from "../errors.js"
import { LocationQuery, locationQueryOpenApi } from "./location.js"

export const SkillGroup = HttpApiGroup.make("server.skill")
  .add(
    HttpApiEndpoint.get("skill.list", "/api/skill", {
      query: LocationQuery,
      success: Location.response(Schema.Array(Skill.Info)),
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "skill.list",
          summary: "List skills",
          description: "Retrieve currently registered skills, each with whether it is on here.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.get("skill.file", "/api/experimental/skill/:skillID/file/*", {
      params: { skillID: Skill.ID },
      query: LocationQuery,
      success: Schema.Uint8Array.pipe(HttpApiSchema.asUint8Array()),
      error: [SkillNotFoundError, FileNotFoundError, SkillLoadError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "experimental.skill.file",
          summary: "Read skill file",
          description:
            "Read one file of a skill, loading it when the skill serves it on demand. SKILL.md returns the body without frontmatter. Experimental: may change without compatibility guarantees.",
          transform: (operation) => ({ ...operation, tags: ["experimental"] }),
        }),
      ),
  )
  .add(
    HttpApiEndpoint.post("skill.turn", "/api/experimental/skill/:skillID/turn", {
      params: { skillID: Skill.ID },
      query: LocationQuery,
      payload: Schema.Struct({ on: Schema.Boolean }),
      success: HttpApiSchema.NoContent,
      error: SkillNotFoundError,
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "experimental.skill.turn",
          summary: "Turn a skill on or off",
          description:
            "Turn a skill that is already here on or off, for every project. Nothing is installed or removed. A project's own settings may still keep it off. Experimental: may change without compatibility guarantees.",
          transform: (operation) => ({ ...operation, tags: ["experimental"] }),
        }),
      ),
  )
  .add(
    HttpApiEndpoint.post("skill.save", "/api/experimental/skill", {
      payload: Skill.Draft,
      success: Schema.Struct({ id: Skill.ID }),
      error: [SkillNotFoundError, ConflictError],
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "experimental.skill.save",
        summary: "Save a skill",
        description:
          "Write a skill into the person's own skills folder. Only a skill saved here before can be saved over. Experimental: may change without compatibility guarantees.",
        transform: (operation) => ({ ...operation, tags: ["experimental"] }),
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("skill.look", "/api/experimental/skill/look", {
      payload: Schema.Struct({ from: Schema.String }),
      success: Skill.Found,
      error: InvalidRequestError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "experimental.skill.look",
        summary: "Look at skills elsewhere",
        description:
          "List the skills in a folder or a git repo, with what their files say would run, be read and be sent. Nothing is added or run. Experimental: may change without compatibility guarantees.",
        transform: (operation) => ({ ...operation, tags: ["experimental"] }),
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("skill.add", "/api/experimental/skill/add", {
      payload: Schema.Struct({
        from: Schema.String,
        mark: Schema.String.pipe(Schema.optional).annotate({
          description: "The mark of the look: refused when the files are no longer the ones that were read.",
        }),
      }),
      success: Schema.Struct({ ids: Schema.Array(Schema.String) }),
      error: InvalidRequestError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "experimental.skill.add",
        summary: "Add skills from elsewhere",
        description:
          "Copy the skills of a folder or a git repo into the person's own skills folder. Experimental: may change without compatibility guarantees.",
        transform: (operation) => ({ ...operation, tags: ["experimental"] }),
      }),
    ),
  )
  .annotateMerge(
    OpenApi.annotations({
      title: "skill",
      description: "Experimental skill routes.",
    }),
  )
