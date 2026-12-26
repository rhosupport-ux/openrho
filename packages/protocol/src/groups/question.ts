import { QuestionList } from "@openrho/schema/question-list"
import { NonNegativeInt } from "@openrho/schema/schema"
import { Schema, SchemaGetter } from "effect"
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api"
import { ForbiddenError, InvalidRequestError, QuestionChangedError, QuestionNotFoundError } from "../errors.js"

const Done = Schema.Literals(["true", "false"]).pipe(
  Schema.decodeTo(Schema.Boolean, {
    decode: SchemaGetter.transform((value) => value === "true"),
    encode: SchemaGetter.transform((value): "true" | "false" => (value ? "true" : "false")),
  }),
)

const about = (name: string, summary: string, description: string) =>
  OpenApi.annotations({ identifier: `question.${name}`, summary, description })

/** Every question that waits for the person, and the person's own to the agents, kept until they are answered. */
export const QuestionGroup = HttpApiGroup.make("server.question")
  .add(
    HttpApiEndpoint.get("question.list", "/api/question", {
      query: Schema.Struct({
        done: Schema.optional(Done).annotate({ description: "Also the ones that are done, after the others." }),
      }),
      success: Schema.Struct({ data: Schema.Array(QuestionList.Row) }),
    }).annotateMerge(
      about(
        "list",
        "List questions",
        "What the chats ask the person and what the person asks the agents, on every folder: open ones first, then the newest. A question with `here` false is answered in its chat.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.post("question.save", "/api/question", {
      payload: Schema.Struct({ questions: Schema.Array(Schema.String).check(Schema.isMinLength(1)) }),
      success: Schema.Struct({ data: Schema.Array(QuestionList.Row) }),
      error: InvalidRequestError,
    }).annotateMerge(
      about(
        "save",
        "Save the person's own questions",
        "Keep questions for the agents, many at once. An agent reads them and writes its answer beside each one.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.post("question.answer", "/api/question/:questionID/answer", {
      params: { questionID: QuestionList.ID },
      payload: Schema.Struct({
        revision: NonNegativeInt.annotate({ description: "The revision the person saw" }),
        answer: QuestionList.Answer,
      }),
      success: Schema.Struct({ data: QuestionList.Row }),
      error: [QuestionNotFoundError, QuestionChangedError, ForbiddenError, InvalidRequestError],
    }).annotateMerge(
      about(
        "answer",
        "Answer a question, or change the answer",
        "The answer goes to the chat that asks: into its card while that waits, else as a message, also after a restart. A second answer goes there as a message.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.delete("question.remove", "/api/question/:questionID", {
      params: { questionID: QuestionList.ID },
      success: HttpApiSchema.NoContent,
      error: [QuestionNotFoundError, ForbiddenError],
    }).annotateMerge(
      about(
        "remove",
        "Take a question away",
        "A chat that waits for it goes on as if the person had dismissed the card.",
      ),
    ),
  )
  .annotateMerge(
    OpenApi.annotations({
      title: "question",
      description: "The questions that wait, for the person and for the agents.",
    }),
  )
