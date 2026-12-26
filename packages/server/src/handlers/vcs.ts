import { PullRequests } from "@openrho/core/rho/pull-requests"
import { KV } from "@openrho/core/kv"
import { PullRequestNotes } from "@openrho/core/plugin/pull-request-notes"
import { PushedNotes } from "@openrho/core/plugin/pushed-notes"
import { GitHubAccount } from "@openrho/core/rho/github"
import { PushedBranches } from "@openrho/core/rho/pushed"
import { which } from "@openrho/core/util/which"
import { PairedDevices } from "../paired-devices"
import { Vcs } from "@openrho/core/vcs"
import { Project } from "@openrho/core/project"
import { Worktree } from "@openrho/core/worktree"
import { Bus } from "@openrho/core/bus"
import { Session } from "@openrho/core/session"
import { Location } from "@openrho/core/location"
import { LocationServiceMap } from "@openrho/core/location-service-map"
import { ConflictError, ForbiddenError, InvalidRequestError, ServiceUnavailableError } from "@openrho/protocol/errors"
import { VcsInitNotSupportedError } from "@openrho/protocol/groups/vcs"
import { Effect, Option } from "effect"
import { HttpApiBuilder, HttpApiSchema } from "effect/http-api"
import { Api } from "../api"
import { response } from "../location"

export const VcsHandler = HttpApiBuilder.group(Api, "server.vcs", (handlers) =>
  Effect.gen(function* () {
    const project = yield* Project.Service
    const bus = yield* Bus.Service
    const locations = yield* LocationServiceMap.Service
    const kv = yield* KV.Service
    const sessions = yield* Session.Service
    return handlers
      .handle("vcs.pushed", (ctx) =>
        Effect.gen(function* () {
          if (!ctx.query.sessionID)
            return { access: "not_asked" as const, items: yield* PushedNotes.all(kv), here: null }
          const items = yield* PushedNotes.read(kv, ctx.query.sessionID)
          const chat = yield* sessions.get(Session.ID.make(ctx.query.sessionID)).pipe(Effect.option)
          const stands = Option.isSome(chat)
            ? yield* Effect.promise(() => PushedBranches.here(chat.value.location.directory).catch(() => undefined))
            : undefined
          const own = !stands || items.some((item) => item.repo === stands.repo && item.branch === stands.branch)
          const here = own ? null : { ...stands, sessionID: ctx.query.sessionID, agent: "" }
          if (![...items, here].some((item) => item?.page)) return { access: "no_remote" as const, items, here: null }
          if (!which("gh")) return { access: "no_gh" as const, items, here }
          // The branch everything goes into has no pull request of its own: GitHub would name other people's.
          const asked = here && here.base !== here.branch
          const seen = yield* Effect.promise(() =>
            Promise.all([
              Promise.all(items.map((item) => PushedBranches.look(item))),
              asked ? PushedBranches.look(here) : here,
            ]).catch((error: unknown) =>
              error instanceof GitHubAccount.SignedOut ? ("signed_out" as const) : ("not_asked" as const),
            ),
          )
          if (typeof seen === "string") return { access: seen, items, here }
          yield* PushedNotes.keep(kv, seen[0])

          return { access: "ready" as const, items: seen[0], here: seen[1] }
        }),
      )
      .handle("vcs.openPullRequest", (ctx) =>
        Effect.gen(function* () {
          if (yield* PairedDevices.Current)
            return yield* new ForbiddenError({ message: "Only the computer itself can do this" })
          const { sessionID, repo, branch, draft } = ctx.payload
          const item = (yield* PushedNotes.read(kv, sessionID)).find(
            (other) => other.repo === repo && other.branch === branch,
          )
          if (!item) return yield* new InvalidRequestError({ message: "This chat has not pushed that branch" })
          const opened = yield* Effect.tryPromise({
            try: async () => {
              const url = await PushedBranches.open(item, draft)

              return { url, item: await PushedBranches.look(item) }
            },
            catch: (error) =>
              new InvalidRequestError({
                message:
                  error instanceof GitHubAccount.SignedOut
                    ? "Sign in to GitHub first"
                    : error instanceof Error
                      ? error.message
                      : String(error),
              }),
          })
          if (opened.url) yield* PullRequestNotes.note(kv, opened.url, { sessionID, agent: item.agent })
          yield* PushedNotes.keep(kv, [opened.item])

          return opened.item
        }),
      )
      .handle("vcs.init", (ctx) =>
        Effect.gen(function* () {
          const location = yield* Location.Service
          const directory = location.project.directory
          const providerID = ctx.query.provider ?? "git"
          const vcs = yield* Vcs.Service
          yield* vcs.initialize(providerID).pipe(
            Effect.mapError((error) => {
              if (error.kind === "missing")
                return new InvalidRequestError({ message: "Project directory does not exist", field: "location" })
              if (error.kind === "conflict")
                return new ConflictError({ message: "Project already has version control", resource: directory })
              if (error.kind === "unknown")
                return new InvalidRequestError({
                  message: "Unknown VCS provider",
                  field: "provider",
                })
              if (error.kind === "unsupported")
                return new VcsInitNotSupportedError({
                  providerID,
                  message: "VCS provider does not support initialization",
                })
              return new ServiceUnavailableError({ service: providerID, message: "VCS initialization failed" })
            }),
          )
          const resolved = yield* project.resolve(directory, { local: location.workspaceID === undefined })
          if (!resolved.vcs)
            return yield* new ServiceUnavailableError({ service: providerID, message: "VCS initialization failed" })
          yield* locations.invalidate(
            Location.Ref.make({ directory: location.directory, workspaceID: location.workspaceID }),
          )
          yield* bus.publish(Worktree.Event.Updated, { projectID: resolved.id })
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle("vcs.get", () =>
        response(
          Effect.gen(function* () {
            const vcs = yield* Vcs.Service
            const info = yield* vcs.info()
            const counts = yield* vcs.counts()
            return counts ? { ...info, branch: { ...info.branch, ...counts } } : info
          }),
        ),
      )
      .handle("vcs.base", () =>
        response(
          Effect.gen(function* () {
            const vcs = yield* Vcs.Service
            return yield* vcs
              .base()
              .pipe(Effect.mapError((error) => new ServiceUnavailableError({ service: "vcs", message: error.message })))
          }),
        ),
      )
      .handle("vcs.status", () =>
        response(
          Effect.gen(function* () {
            const vcs = yield* Vcs.Service
            return yield* vcs.status()
          }),
        ),
      )
      .handle("vcs.branch.list", (ctx) =>
        response(
          Effect.gen(function* () {
            const vcs = yield* Vcs.Service
            return yield* vcs.branches({ search: ctx.query.search, limit: Math.min(ctx.query.limit ?? 50, 100) })
          }),
        ),
      )
      .handle("vcs.diff", (ctx) =>
        response(
          Effect.gen(function* () {
            const vcs = yield* Vcs.Service
            return yield* vcs
              .diff(ctx.query.mode, {
                context: ctx.query.context,
                base: ctx.query.base,
                untracked: ctx.query.untracked,
              })
              .pipe(Effect.mapError((error) => new ServiceUnavailableError({ service: "vcs", message: error.message })))
          }),
        ),
      )
      .handle("vcs.pullRequest.list", (ctx) =>
        response(
          Effect.gen(function* () {
            const location = yield* Location.Service
            const found = yield* Effect.tryPromise({
              try: () =>
                PullRequests.list({
                  directory: location.directory,
                  state: ctx.query.state,
                  limit: Math.min(ctx.query.limit ?? 30, 100),
                }),
              catch: (error) =>
                new ServiceUnavailableError({
                  service: "github",
                  message: error instanceof Error ? error.message : String(error),
                }),
            })
            const items = yield* Effect.forEach(found.items, (item) =>
              PullRequestNotes.read(kv, item.url).pipe(
                Effect.map((openedBy) => (openedBy ? { ...item, openedBy } : item)),
              ),
            )

            return { ...found, items }
          }),
        ),
      )
  }),
)
