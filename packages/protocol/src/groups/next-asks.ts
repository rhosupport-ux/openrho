import { NextAsks } from "@openrho/schema/next-asks"
import { AbsolutePath } from "@openrho/schema/schema"
import { Schema, SchemaGetter } from "effect"
import { HttpApiEndpoint, HttpApiGroup, OpenApi } from "effect/http-api"

const Fresh = Schema.Literals(["true", "false"]).pipe(
  Schema.decodeTo(Schema.Boolean, {
    decode: SchemaGetter.transform((value) => value === "true"),
    encode: SchemaGetter.transform((value): "true" | "false" => (value ? "true" : "false")),
  }),
)

/** Lives under `/api/experimental/session`, in a group of its own. */
export const NextAsksGroup = HttpApiGroup.make("server.nextAsks")
  .add(
    HttpApiEndpoint.get("nextAsks.list", "/api/experimental/session/next-asks", {
      query: Schema.Struct({
        side: NextAsks.Side,
        fresh: Schema.optional(Fresh),
        // Every folder has its own Code chats. Chat is read across every folder, since each of its chats has one.
        directory: Schema.optional(AbsolutePath).annotate({
          description: "Only for the code side: the folder whose newest chat is read. Omit to read every folder.",
        }),
      }),
      success: Schema.Struct({ data: Schema.Array(NextAsks.Ask) }).annotate({ identifier: "NextAsksResponse" }),
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "experimental.nextAsks.list",
        summary: "Read what to ask next",
        description:
          "Return the suggestions kept for the newest chat of a side. With `fresh`, first make new ones if that chat changed since. Experimental: may change without compatibility guarantees.",
      }),
    ),
  )
  .annotateMerge(
    OpenApi.annotations({
      title: "nextAsks",
      description: "What to ask next on an empty page.",
    }),
  )
