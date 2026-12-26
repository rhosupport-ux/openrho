import { createSignal, onCleanup } from "solid-js"
import type { ExperimentalGithubPullsOutput } from "@openrho/client/promise"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { ServerConnection } from "@/runtime/server/registry"
import { reach } from "@/runtime/server/reach"
import { formatServerError } from "@/runtime/server/errors"
import { useGlobal } from "@/runtime/server/runtime"
import { useSettings } from "@/settings/model"
import { playSoundById } from "@/shell/notifications/sound"
import { showToast } from "@/shell/notifications/toast"
import { pullNews, seenBefore } from "./pull-news"
import type { Pull } from "./pull-words"
import { lookAtPushed } from "./pushed"

type Found = ExperimentalGithubPullsOutput

// GitHub takes seconds to answer: what it said last stands there while it is asked again.
const FRESH_MS = 60_000

const kept = new Map<string, { found: Found; at: number }>()

let latest: Found | undefined

const [said, setSaid] = createSignal(0)

/** How many wait for the person, on whichever server the window looks at. */
export const waitingPulls = () => {
  said()

  return latest?.items.filter((item) => item.needsYou).length ?? 0
}

/** What GitHub said last of the pull requests on one server. */
export const pullsAt = (scope: string): Found["items"] => {
  said()

  return kept.get(scope)?.found.items ?? []
}

// Each server's pull requests as last seen, kept when the side bar is drawn again, so one change is told once.
const seen = new Map<string, Map<string, Pull>>()

/**
 * Looks now and then, so the side bar's number is right without opening the page, and says when one of them goes in
 * or gets stuck. It looks every minute, in front or not: the sound is for when the person is looking elsewhere.
 */
export function PullWatch() {
  const pulls = usePulls()
  const sdk = useServerSDK()
  const global = useGlobal()
  const settings = useSettings()
  const language = useLanguage()

  // A computer opened through the account's door has no pull requests to read.
  const readable = () => reach(ServerConnection.key(sdk.server)).changes

  const pushed = () => {
    if (readable()) void lookAtPushed(sdk)
  }

  const look = async () => {
    if (!readable()) return
    // What another part of the app already fetched, before this look replaces it.
    const fetched = pulls.found()?.items
    await pulls.look(true)
    const items = pulls.found()?.items

    if (!items) return
    const before = seenBefore(seen.get(sdk.scope), fetched)
    seen.set(sdk.scope, new Map([...before, ...items.map((pull) => [pull.url, pull] as const)]))

    for (const { pull, news } of pullNews(before, items)) {
      const sound = news === "merged" ? settings.sounds.merged() : settings.sounds.stuck()
      const on = news === "merged" ? settings.sounds.mergedEnabled() : settings.sounds.stuckEnabled()

      // Claimed once for every window, however many are open.
      if (on)
        void global.notifications.sound(`openrho.pull\0${news}\0${pull.url}\0${pull.updatedAt}`, () =>
          playSoundById(sound),
        )
      showToast({
        variant: news === "merged" ? "success" : "error",
        title: language.t(news === "merged" ? "openrho.pulls.news.merged" : "openrho.pulls.news.stuck"),
        description: `${pull.repo} #${pull.number}: ${pull.title}`,
      })
    }
  }

  const first = setTimeout(() => {
    void look()
    pushed()
  }, 8_000)

  const often = setInterval(() => void look(), 60_000)
  const timer = setInterval(() => document.hasFocus() && pushed(), 5 * 60_000)
  onCleanup(() => {
    clearTimeout(first)
    clearInterval(often)
    clearInterval(timer)
  })

  return null
}

/** The person's pull requests, kept for the side bar's number and for the next time the page opens. */
export function usePulls() {
  const sdk = useServerSDK()
  const language = useLanguage()
  const [failed, setFailed] = createSignal<string>()

  const look = async (now = false) => {
    const last = kept.get(sdk.scope)

    if (!now && last && Date.now() - last.at < FRESH_MS) return
    setFailed(undefined)
    await sdk.api.experimental.github.pulls().then(
      (found) => {
        kept.set(sdk.scope, { found, at: Date.now() })
        latest = found
        setSaid(said() + 1)
      },
      (error) => setFailed(formatServerError(error, language.t)),
    )
  }

  return {
    look,
    failed,
    found: () => {
      said()

      return kept.get(sdk.scope)?.found
    },
  }
}
