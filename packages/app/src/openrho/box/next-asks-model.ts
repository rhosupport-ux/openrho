import type { Ask, Side } from "@openrho/schema/next-asks"
import { useServerSDK } from "@/runtime/server/client"
import { createEffect, createSignal, on, onCleanup } from "solid-js"

/** Whether somebody is about to press one: then they stay as they are until the page opens again. */
const inHand = () => document.querySelector(".openrho-first-ask:is(:hover, :focus-visible)") !== null

/**
 * What to ask next on a side of the app, from its last chat, for Code the last one in this folder. What is kept shows at once;
 * when that chat has changed since, new ones are made and take their place. An error leaves the page as it is.
 */
export function useNextAsks(side: () => Side | undefined, directory: () => string | undefined) {
  const sdk = useServerSDK()
  const [asks, setAsks] = createSignal<readonly Ask[]>([])

  createEffect(
    on([side, directory], ([side, directory]) => {
      let left = false
      onCleanup(() => (left = true))
      setAsks([])

      if (!side) return
      const list = sdk.api.experimental.nextAsks.list

      void list({ side, directory })
        .then((kept) => {
          if (!left) setAsks(kept)

          return list({ side, directory, fresh: true })
        })
        .then((made) => {
          if (!left && !inHand()) setAsks(made)
        })
        .catch(() => undefined)
    }),
  )

  return asks
}
