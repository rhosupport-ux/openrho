import { createEffect, createSignal, onCleanup, Show } from "solid-js"
import type { Fields } from "@openrho/schema/rho-profile"
import { useAboutYou } from "./about-you-context"
import { missingSteps } from "./about-you-model"
import { curtain } from "./first-minute/curtain"
import { FirstMinute } from "./first-minute/first-minute"
import { markOpeningSeen, openingSeen } from "./first-minute/opening"

const STORE_WAIT_MS = 20_000

export function AboutYouWelcome() {
  const profile = useAboutYou()
  const [dismissed, setDismissed] = createSignal<string | null>()
  const [wizard, setWizard] = createSignal(false)
  // The desktop's shell plays the film itself while the app starts (OpeningCurtain). A browser plays it for a newcomer.
  const [opening, setOpening] = createSignal(false)
  const [waited, setWaited] = createSignal(false)
  const waiting = () => !profile.snapshot() && !profile.unavailable() && !profile.error() && !waited()
  // The answers' store may still be starting behind the film's last picture. It is never waited on for long.
  const timer = window.setTimeout(() => setWaited(true), STORE_WAIT_MS)
  onCleanup(() => clearTimeout(timer))

  createEffect(() => {
    const current = profile.snapshot()

    if (profile.replaying() && !wizard()) {
      setOpening(true)
      setWizard(true)

      return
    }

    // Signing in halfway changes the account; the slides already up stay up.
    if (!current || wizard()) return

    const needsWalkthrough =
      missingSteps(current.profile).length &&
      !profile.hasSeen(current.account) &&
      dismissed() !== current.account &&
      !profile.device()

    if (!needsWalkthrough) return

    if (!openingSeen() && !curtain.up()) setOpening(true)
    setWizard(true)
  })

  // Nothing to ask: the curtain goes up on the app.
  createEffect(() => {
    if (curtain.ready() && !wizard() && !waiting()) curtain.lower()
  })

  const close = (saved: boolean, lookAround: boolean) => {
    const account = profile.snapshot()?.account ?? null

    if (saved) profile.markSeen(account)
    profile.setLooking(lookAround)
    setDismissed(account)
    profile.setReplaying(false)
    setWizard(false)
  }

  const save = async (fields: Fields) => {
    const current = profile.snapshot()

    if (!current) throw new Error("The answers have nowhere to go yet.")
    await profile.save(current, fields)
  }

  return (
    <Show when={wizard() && (!curtain.up() || curtain.ready())}>
      <FirstMinute
        opening={opening()}
        landing={curtain.up() ? curtain.filmed() : undefined}
        role={profile.snapshot()?.profile?.role}
        roleOther={profile.snapshot()?.profile?.role_other}
        onOpened={() => {
          markOpeningSeen()
          setOpening(false)
          curtain.lower()
        }}
        onSave={save}
        onClose={close}
      />
    </Show>
  )
}
