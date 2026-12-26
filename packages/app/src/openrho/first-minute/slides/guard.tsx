import { createSignal } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { GuardModes, JustGo, type Go } from "../../guard/choice"
import { useGuard, type GuardChoice } from "../../guard/state"
import { IntroSlide } from "./shared"

/** How freely the AI may work: answered once, before the first chat. The recommended one is picked already. */
export function GuardSlide(props: { onDone: () => void }) {
  const language = useLanguage()
  const sdk = useServerSDK()

  const guard = useGuard(
    () => sdk,
    () => undefined,
  )

  const [mode, setMode] = createSignal<GuardChoice["mode"]>()
  const [state, setState] = createSignal<"idle" | "busy" | "failed">("idle")
  const picked = () => mode() ?? guard.state()?.now.mode ?? "big"

  const choose = (go: Go) => {
    if (state() === "busy") return
    setState("busy")
    void guard.choose(go).then(
      () => {
        setState("idle")
        props.onDone()
      },
      () => setState("failed"),
    )
  }

  return (
    <IntroSlide
      class="first-guard"
      title={language.t("openrho.guard.title")}
      busy={state() === "busy" || picked() === "go"}
      onNext={() => choose({ choice: { mode: picked() }, everywhere: true })}
    >
      <GuardModes mode={picked()} disabled={state() === "busy"} onPick={setMode} />
      {picked() === "go" && <JustGo inChat={false} busy={state() === "busy"} onGo={choose} />}
      <p class="or-guard-note">{language.t("openrho.guard.belt")}</p>
      <p class="or-guard-note" role={state() === "failed" ? "alert" : undefined}>
        {language.t(state() === "failed" ? "openrho.guard.failed" : "openrho.guard.only")}
      </p>
    </IntroSlide>
  )
}
