import type { Pull } from "./pull-words"

type News = { pull: Pull; news: "merged" | "stuck" }

/**
 * What changed since a pull request was last seen: it went in, or it got stuck (a check failed, or a change was asked
 * for). Only one seen open before is told of, so opening the app says nothing of what was already so.
 */
export function pullNews(before: ReadonlyMap<string, Pull> | undefined, after: readonly Pull[]) {
  return after.flatMap((pull): News[] => {
    const was = before?.get(pull.url)

    if (!was || was.state === "merged" || was.state === "closed") return []

    if (pull.state === "merged") return [{ pull, news: "merged" }]

    if (pull.state === "closed") return []

    const failed = !!pull.checks?.failed && !was.checks?.failed
    const asked = pull.review === "changes_requested" && was.review !== "changes_requested"

    return failed || asked ? [{ pull, news: "stuck" }] : []
  })
}

/**
 * What a look compares against: each pull request as the watcher last saw it, or as the app fetched it before this
 * look, so a merge between another look and the watcher's first one is still told.
 */
export function seenBefore(seen: ReadonlyMap<string, Pull> | undefined, fetched: readonly Pull[] | undefined) {
  return new Map([...(fetched ?? []).map((pull) => [pull.url, pull] as const), ...(seen ?? [])])
}
