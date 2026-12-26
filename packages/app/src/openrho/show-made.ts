import { createEffect, on, untrack } from "solid-js"
import type { MountedSession } from "@openrho/plugin/gui"
import { usePluginHost } from "@/runtime/plugin/host"
import { usePlatform } from "@/runtime/platform/platform"
import type { SessionModel } from "@/session/model"
import { useSettings } from "@/settings/model"
import { useOpenRhoFrame } from "./frame"
import { inFolder, madeInLastTurn } from "./made"
import { madeFiles } from "./made-files"

/**
 * Opens the page, picture or document a turn made beside the chat, once, when the turn ends in front of the person. Opening an
 * old chat shows nothing by itself, and a page they closed stays closed until a turn makes a new one.
 */
export function useShowMade(session: SessionModel, view: () => MountedSession) {
  const host = usePluginHost()
  const openrho = useOpenRhoFrame()
  const settings = useSettings()
  const desktop = usePlatform().platform === "desktop"

  createEffect(
    on([session.identity.sessionID, session.data.working], ([id, working], before) => {
      if (!before || !id || id !== before[0] || working || !before[1]) return

      if (!openrho() || session.data.isChild()) return

      if (!settings.general.openMadeFiles()) return
      const chat = untrack(view)
      const messages = session.history.messages()

      const show = (href: string) => {
        if (desktop && !inFolder(href, chat.directory)) return
        // `background`: on a narrow window the chat stays in front.
        host.links.open({ href, exact: true, background: true, session: chat })
      }

      const made = madeInLastTurn(messages)

      if (made) return show(made)
      const first = madeFiles(messages)[0]

      if (!first) return
      // Named in the answer after a program ran: it counts once it is really there, and the chat still in front.
      void Promise.resolve(host.links.exists({ href: first, session: chat })).then((there) => {
        if (there && session.identity.sessionID() === id && !session.data.working()) show(first)
      })
    }),
  )
}
