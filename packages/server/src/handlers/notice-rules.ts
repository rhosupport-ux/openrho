import { NoticeRules } from "@openrho/core/notice-rules"
import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { Api } from "../api"

export const NoticeRulesHandler = HttpApiBuilder.group(Api, "server.noticeRules", (handlers) =>
  Effect.gen(function* () {
    const rules = yield* NoticeRules.Service

    return handlers
      .handle("noticeRules.get", () => rules.read())
      .handle("noticeRules.agent", (ctx) =>
        rules.agent(ctx.payload.agent, ctx.payload.ring).pipe(Effect.andThen(rules.read())),
      )
      .handle("noticeRules.kind", (ctx) => rules.kind(ctx.params.kind, ctx.payload).pipe(Effect.andThen(rules.read())))
      .handle("noticeRules.quiet", (ctx) => rules.quiet(ctx.payload).pipe(Effect.andThen(rules.read())))
  }),
)
