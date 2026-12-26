import { QuestionList } from "@openrho/core/question-list"
import { QuestionDesk } from "@openrho/core/question-list/desk"
import {
  ForbiddenError,
  InvalidRequestError,
  QuestionChangedError,
  QuestionNotFoundError,
} from "@openrho/protocol/errors"
import { Effect } from "effect"
import { HttpApiBuilder, HttpApiSchema } from "effect/http-api"
import { Api } from "../api"

const missing = (error: QuestionList.NotFoundError) =>
  new QuestionNotFoundError({ id: error.id, message: "This question is not on the list any more." })
const refused = (error: QuestionDesk.RefusedError) => new ForbiddenError({ message: error.message })

export const QuestionHandler = HttpApiBuilder.group(Api, "server.question", (handlers) =>
  Effect.gen(function* () {
    const questions = yield* QuestionList.Service
    const desk = yield* QuestionDesk.Service
    return handlers
      .handle("question.list", (ctx) => desk.list({ done: ctx.query.done }).pipe(Effect.map((data) => ({ data }))))
      .handle("question.save", (ctx) =>
        questions.save(ctx.payload.questions).pipe(
          Effect.filterOrFail(
            (data) => data.length > 0,
            () => new InvalidRequestError({ message: "A question needs words.", field: "questions" }),
          ),
          Effect.map((data) => ({ data })),
        ),
      )
      .handle("question.answer", (ctx) =>
        desk.answer({ id: ctx.params.questionID, revision: ctx.payload.revision, answer: ctx.payload.answer }).pipe(
          Effect.map((data) => ({ data })),
          Effect.catchTags({
            "QuestionList.NotFoundError": (error) => Effect.fail(missing(error)),
            "QuestionList.ChangedError": (error) =>
              Effect.fail(
                new QuestionChangedError({
                  question: error.row,
                  message: "This question has changed since you saw it.",
                }),
              ),
            "QuestionDesk.RefusedError": (error) => Effect.fail(refused(error)),
            "QuestionDesk.InvalidError": (error) =>
              Effect.fail(new InvalidRequestError({ message: error.message, field: "answer" })),
          }),
        ),
      )
      .handle("question.remove", (ctx) =>
        desk.remove(ctx.params.questionID).pipe(
          Effect.as(HttpApiSchema.NoContent.make()),
          Effect.catchTags({
            "QuestionList.NotFoundError": (error) => Effect.fail(missing(error)),
            "QuestionDesk.RefusedError": (error) => Effect.fail(refused(error)),
          }),
        ),
      )
  }),
)
