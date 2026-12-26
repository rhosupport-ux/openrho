import { createEffect, on, onCleanup, untrack } from "solid-js"
import type { Notice, Plugin } from "@openrho/plugin/gui"
import { Orb } from "./contract"
import { createOrbTalk } from "./talk"

// As many as the bubble keeps; closing it there takes them all away without a word here.
const MOST = 20

// The orb redraws its loudness this often; the drawing smooths between.
const LEVEL_MS = 60

/** Joins the orb to this window: its presses talk to the chat on screen, and it shows how that is going. */
export const setup: Plugin.Setup = (ctx) => {
  const orb = ctx.main(Orb)
  // What this window told, until it is opened, answered or read.
  const notices = new Map<string, Notice>()

  onCleanup(
    // An OpenRho from before 2.6.0 keeps its notices to itself.
    ctx.attention.present?.({
      async show(notice) {
        const { id, title, message = "", detail = "", asks } = notice
        // Before the answer, so that taking it back meanwhile takes it away here too.
        notices.delete(id)
        notices.set(id, notice)
        const [oldest] = notices.keys()

        if (notices.size > MOST && oldest !== undefined) notices.delete(oldest)
        const shown = await orb.tell({ id, title, message, detail, asks }).catch(() => false)

        if (!shown && notices.get(id) === notice) notices.delete(id)

        return shown
      },
      dismiss(id) {
        notices.delete(id)
        void orb.dismiss(id).catch(() => {})
      },
    }) ?? (() => {}),
  )

  void orb.fresh().catch(() => {})

  orb.on("show", (id) => {
    const notice = notices.get(id)
    notices.delete(id)
    notice?.open()
  })
  const voice = ctx.voice

  if (!voice) return
  // The orb is gone for a moment while the add-on is turned off: nothing to tell it then.
  const tell = (call: Promise<unknown>) => void call.catch(() => {})
  const talk = createOrbTalk({ voice, open: () => tell(orb.open()) })

  const look = () => {
    const phase = untrack(talk.phase)
    const level = phase === "speaking" ? voice.level() : untrack(() => voice.box()?.level() ?? 0)
    tell(orb.look({ phase, level, label: untrack(() => ctx.t(`phase.${phase}`)) }))
  }

  orb.on("talk", () => {
    talk.press()
    // Also when nothing came of it, so the orb is free for another window.
    look()
  })
  orb.on("quiet", talk.quiet)

  createEffect(
    on(talk.phase, (phase, before) => {
      // A window that never talked says nothing, so it does not speak over the one that is talking.
      if (phase === "idle" && !before) return
      look()

      if (phase !== "listening" && phase !== "speaking") return
      const timer = setInterval(look, LEVEL_MS)
      onCleanup(() => clearInterval(timer))
    }),
  )
}
