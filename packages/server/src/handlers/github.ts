import { GitHubAccount } from "@openrho/core/rho/github"
import { KV } from "@openrho/core/kv"
import { Project } from "@openrho/core/project"
import { PullRequestNotes } from "@openrho/core/plugin/pull-request-notes"
import { PullChecks } from "@openrho/core/rho/pull-checks"
import { ForbiddenError, InvalidRequestError } from "@openrho/protocol/errors"
import { Global } from "@openrho/util/global"
import { Effect } from "effect"
import { HttpApiBuilder, HttpApiSchema } from "effect/http-api"
import { Api } from "../api"
import { PairedDevices } from "../paired-devices"

export const GitHubHandler = HttpApiBuilder.group(Api, "server.github", (handlers) =>
  Effect.gen(function* () {
    const kv = yield* KV.Service
    const projects = yield* Project.Service
    const global = yield* Global.Service
    const here = <A>(work: () => Promise<A> | A) =>
      Effect.gen(function* () {
        if (yield* PairedDevices.Current)
          return yield* new ForbiddenError({ message: "Only the computer itself can do this" })

        return yield* Effect.tryPromise({ try: async () => work(), catch: (cause) => cause }).pipe(
          Effect.catch((cause) =>
            cause instanceof GitHubAccount.GitHubError
              ? Effect.fail(new InvalidRequestError({ message: cause.message }))
              : Effect.die(cause),
          ),
        )
      })
    const nothing = Effect.as(HttpApiSchema.NoContent.make())
    // The chat here that opened a pull request, and the agent in it.
    const opened = <A extends { readonly url: string }>(item: A) =>
      PullRequestNotes.read(kv, item.url).pipe(Effect.map((openedBy) => (openedBy ? { ...item, openedBy } : item)))

    return handlers
      .handle("github.pulls", () =>
        here(() => GitHubAccount.pulls()).pipe(
          Effect.flatMap((found) =>
            Effect.forEach(found.items, opened).pipe(Effect.map((items) => ({ ...found, items }))),
          ),
        ),
      )
      .handle("github.pull", (ctx) =>
        here(() => GitHubAccount.detail(ctx.query.url)).pipe(
          Effect.flatMap((found) => opened(found.pull).pipe(Effect.map((pull) => ({ ...found, pull })))),
        ),
      )
      .handle("github.pullChecks", (ctx) => here(() => PullChecks.list({ url: ctx.query.url, directory: global.home })))
      .handle("github.checkLog", (ctx) =>
        here(() => PullChecks.log({ url: ctx.query.url, link: ctx.query.link, directory: global.home })),
      )
      .handle("github.comment", (ctx) => here(() => GitHubAccount.comment(ctx.payload)).pipe(nothing))
      .handle("github.repos", () =>
        projects
          .list()
          .pipe(Effect.flatMap((list) => here(() => GitHubAccount.repos(list.map((project) => project.canonical))))),
      )
      .handle("github.signInState", () => here(GitHubAccount.signInState))
      .handle("github.signIn", () => here(() => GitHubAccount.signIn()))
      .handle("github.stopSignIn", () => here(GitHubAccount.stopSignIn).pipe(nothing))
      .handle("github.clones", () => here(GitHubAccount.cloneList))
      .handle("github.clone", (ctx) => here(() => GitHubAccount.clone(ctx.payload, global.home)))
      .handle("github.stopClone", (ctx) => here(() => GitHubAccount.stopClone(ctx.params.id)).pipe(nothing))
  }),
)
