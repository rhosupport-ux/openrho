import { createEffect, createResource, on, onCleanup } from "solid-js"
import { useGlobal } from "@/runtime/server/runtime"
import { sessionTitle } from "@/session/title"
import { showToast } from "@/shell/notifications/toast"
import { arrived } from "../arrived"
import { useT } from "../use-t"
import { forgetWish, placeOf, toLookAt, wished, type Place } from "./model"
import { useKeepSheet } from "./sheet"
import { useMoves } from "./use"

const EVERY_MS = 60_000

/** Says once that a chat arrived, there or here, and asks again about the chat that waited for a server. */
export function KeepWatch() {
  const t = useT()
  const moves = useMoves()
  const global = useGlobal()
  const open = useKeepSheet()
  const title = (sessionID: string) => {
    const own = moves.own()
    const session = own && global.serverCtx(own)?.data.session.get(sessionID)

    return (session && sessionTitle(session.title)) || t("openrho.untitled")
  }

  const seen = new Map<string, Place>()
  createEffect(
    on(moves.moves, (all) => {
      for (const moved of all) {
        const now = placeOf(moved)
        const before = seen.get(moved.sessionID)
        seen.set(moved.sessionID, now)

        // What was so when the window opened is no news.
        if (before === undefined || before === now) continue
        const name = moved.machine.name

        if (now === "there" && before !== "coming")
          showToast({ title: t("openrho.keep.said.there", { title: title(moved.sessionID), name }) })

        if (now === "here" && (before === "coming" || before === "nobody")) {
          const look = toLookAt(moved.brought)
          showToast({
            title: t("openrho.keep.said.here", { title: title(moved.sessionID) }),
            description: look ? t("openrho.keep.said.look") : undefined,
            actions: look
              ? [
                  {
                    label: t("openrho.keep.said.see"),
                    onClick: () => open({ sessionID: moved.sessionID, title: title(moved.sessionID) }),
                  },
                ]
              : undefined,
          })
        }

        if (now === "here" && before === "going" && moved.error)
          showToast({
            variant: "error",
            title: t("openrho.keep.said.stayed", { title: title(moved.sessionID) }),
            description: moved.error,
          })
      }
    }),
  )

  // Only while a chat waits for a server is the account asked about servers here.
  const [servers, actions] = createResource(
    () => moves.can() && !!wished(),
    async () => (await moves.api()?.servers()) ?? [],
  )
  const timer = setInterval(() => document.hidden || (wished() && void actions.refetch()), EVERY_MS)
  onCleanup(() => clearInterval(timer))
  createEffect(() => {
    const sessionID = wished()
    const ready = arrived(servers)?.find((server) => server.state === "ready")

    if (!ready || !sessionID) return
    forgetWish()
    showToast({
      title: t("openrho.keep.wish", { name: ready.name }),
      description: t("openrho.keep.wish.text", { title: title(sessionID) }),
      actions: [{ label: t("openrho.keep.menu"), onClick: () => open({ sessionID, title: title(sessionID) }) }],
    })
  })

  return null
}
