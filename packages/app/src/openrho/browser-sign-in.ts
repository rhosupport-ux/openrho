import { createStore } from "solid-js/store"
import { onCleanup } from "solid-js"
import { useData } from "@/runtime/server/current"
import { useServerSDK } from "@/runtime/server/client"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { formatServerError } from "@/runtime/server/errors"
import { opensPage } from "@/providers/connect/machine"

const EVERY_MS = 1_000

type State = { at: "idle" } | { at: "starting" } | { at: "waiting"; url?: string } | { at: "failed"; error: string }

/**
 * One sign-in that happens in the browser, for a page of our own: start it, open the maker's page, and know when it is
 * done. The dialog with every way to connect stays providers/connect; this is for a place that already knows which.
 */
export function useBrowserSignIn(onDone: () => void) {
  const { api } = useServerSDK()
  const data = useData()
  const language = useLanguage()
  const platform = usePlatform()
  const [state, setState] = createStore<{ now: State }>({ now: { at: "idle" } })
  let running: { integrationID: string; attemptID?: string; timer?: ReturnType<typeof setTimeout> } | undefined

  const stop = () => {
    const last = running
    running = undefined
    clearTimeout(last?.timer)

    // Told at once, so a page left open in the browser does not sign anybody in later.
    if (last?.attemptID)
      void api.integration.oauth
        .cancel({ integrationID: last.integrationID, attemptID: last.attemptID })
        .catch(() => undefined)
  }

  onCleanup(stop)

  const start = async (input: { integrationID: string; methodID: string; answer?: Record<string, string> }) => {
    stop()
    const mine: NonNullable<typeof running> = { integrationID: input.integrationID }
    running = mine
    setState("now", { at: "starting" })

    const failed = (error: string) => {
      if (running !== mine) return
      running = undefined
      setState("now", { at: "failed", error })
    }

    const done = async () => {
      if (running !== mine) return
      running = undefined
      const at = data.location.default()
      const lists = [data.location.integration, data.location.provider, data.location.model]
      lists.forEach((list) => list.invalidate(at))
      await Promise.all(lists.map((list) => list.sync(at))).catch(() => undefined)
      void platform.comeForward?.().catch(() => undefined)
      onDone()
    }

    const ask = (attemptID: string) =>
      api.integration.oauth.status({ integrationID: input.integrationID, attemptID }).then(
        ({ data: status }) => {
          if (status.status === "complete") return void done()

          if (status.status === "expired") return failed(language.t("provider.connect.oauth.expired"))

          if (status.status === "failed") return failed(status.message)
          again(attemptID)
        },
        // One question that got no answer is asked again: the sign-in goes on in the browser.
        () => again(attemptID),
      )

    const again = (attemptID: string) => {
      if (running === mine) mine.timer = setTimeout(() => void ask(attemptID), EVERY_MS)
    }

    try {
      const { data: opened } = await api.integration.oauth.connect(input)

      // Left while it was starting.
      if (running !== mine) {
        return void api.integration.oauth
          .cancel({ integrationID: input.integrationID, attemptID: opened.attemptID })
          .catch(() => undefined)
      }

      mine.attemptID = opened.attemptID
      const url = opensPage(opened.url) ? opened.url : undefined

      if (url) platform.openExternal(url)
      setState("now", { at: "waiting", url })
      again(opened.attemptID)
    } catch (error) {
      failed(formatServerError(error, language.t))
    }
  }

  return {
    state: () => state.now,
    start,
    stop: () => {
      stop()
      setState("now", { at: "idle" })
    },
  }
}
