import { arrived } from "@/openrho/arrived"
import { createResource, createSignal, Show } from "solid-js"
import { onAccountChange, useRhobearSignIn } from "./account"
import { Button, Picture, Sheet } from "./kit"
import { goTo } from "./go"
import { useRhobear } from "./shared"
import { useT } from "./use-t"
import machines from "../../vendor/rhobear-design/parts/place-signs/rb-sign-machines.svg"

/**
 * Asked once for each computer that is signed in: whether the phone may reach it. Where it was on before we asked, the
 * person is told once (screens reach-ask, reach-told). The engine keeps the answer, and Machines has the switch.
 */
export function ReachQuestion() {
  const t = useT()
  const rhobear = useRhobear()
  const [remote, actions] = createResource(() => rhobear.remote.get().catch(() => null))
  onAccountChange(() => void actions.refetch())
  const [later, setLater] = createSignal(false)
  const [old, oldActions] = createResource(() => rhobear.remote.old.get().catch(() => ({ gone: false })))
  // One card at a time: who hears that the old way is gone is not asked the other question on top.
  const ask = () => (later() || arrived(old)?.gone !== false ? undefined : arrived(remote)?.ask)

  const answer = (enabled: boolean) => {
    setLater(true)
    // An answer that did not arrive is asked for again at the next start.
    void rhobear.remote.update({ enabled }).then(actions.mutate, () => undefined)
  }

  const signIn = useRhobearSignIn()

  // Pressed while signed out. Only until the next answer: after "Not now" a sign-in for something else lets no phone in.
  const [wanted, setWanted] = createSignal(false)

  const told = () => {
    setWanted(false)
    setLater(true)
    // Said again at the next start when this does not arrive.
    void rhobear.remote.old.told().then(oldActions.mutate, () => undefined)
  }

  const use = () =>
    rhobear.remote.update({ enabled: true }).then(
      (now) => {
        // Signed out there is nothing to switch on yet: the same press goes on once the person is signed in.
        if (now === null) {
          // "Not now" was faster than this answer.
          if (later()) return
          setWanted(true)
          signIn.open()

          return
        }

        actions.mutate(now)
        told()
        goTo("machines", "pair")
      },
      // Pair a Phone says that the account does not answer, and has the same press. The card comes again next time.
      () => {
        setWanted(false)
        setLater(true)
        goTo("machines", "pair")
      },
    )

  onAccountChange(() => wanted() && void use())

  return (
    <Show
      when={later() || !arrived(old)?.gone}
      fallback={
        <Sheet label={t("openrho.reach.old")} onClose={told}>
          <Picture src={machines} />
          <h2>{t("openrho.reach.old")}</h2>
          <p>{t("openrho.reach.old.text")}</p>
          <div class="or-half">
            <Button kind="primary" onClick={() => void use()}>
              {t(arrived(remote) === null ? "openrho.pair.signIn" : "openrho.reach.old.use")}
            </Button>
            <Button onClick={told}>{t("openrho.reach.later")}</Button>
          </div>
        </Sheet>
      }
    >
      <Show when={ask()}>
        {(kind) => (
          <Sheet
            label={t(kind() === "first" ? "openrho.reach.ask" : "openrho.reach.told")}
            onClose={() => setLater(true)}
          >
            <Picture src={machines} />
            <h2>{t(kind() === "first" ? "openrho.reach.ask" : "openrho.reach.told")}</h2>
            <p>{t(kind() === "first" ? "openrho.reach.ask.text" : "openrho.reach.told.text")}</p>
            <div class="or-half">
              <Button onClick={() => answer(true)}>
                {t(kind() === "first" ? "openrho.reach.on" : "openrho.reach.keep")}
              </Button>
              <Button onClick={() => answer(false)}>
                {t(kind() === "first" ? "openrho.reach.later" : "openrho.reach.off")}
              </Button>
            </div>
          </Sheet>
        )}
      </Show>
    </Show>
  )
}
