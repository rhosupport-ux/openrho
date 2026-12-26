import { Show } from "solid-js"
import { createStore } from "solid-js/store"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { Glyph } from "../../kit"
import { found } from "../model"
import { CenterSlide } from "./shared"

export function HarnessScan(props: { onFound: (rows: ReturnType<typeof found>) => void }) {
  const sdk = useServerSDK()
  void sdk.api.experimental.harness.scan().then(
    (scan) => props.onFound(found(scan.sessions)),
    () => props.onFound([]),
  )

  return null
}

export function BringSlide(props: { found: ReturnType<typeof found>; onDone: () => void }) {
  const language = useLanguage()
  const sdk = useServerSDK()
  // "From now on" is its own yes, and nobody is signed up for it who did not tick it.
  const [state, setState] = createStore({ busy: false, failed: false, later: false })
  const number = (value: number) => new Intl.NumberFormat(language.intl()).format(value)
  const claude = () => props.found.find((row) => row.harness === "claude")?.ids.length ?? 0
  const codex = () => props.found.find((row) => row.harness === "codex")?.ids.length ?? 0

  const title = () => {
    if (claude() && codex())
      return language.plural("openrho.first.bring.titleBoth", claude() + codex(), {
        claude: number(claude()),
        codex: number(codex()),
      })

    if (claude()) return language.plural("openrho.first.bring.titleClaude", claude(), { count: number(claude()) })

    return language.plural("openrho.first.bring.titleCodex", codex(), { count: number(codex()) })
  }

  const bring = async () => {
    if (state.busy) return
    setState({ busy: true, failed: false })

    const report = await sdk.api.experimental.harness
      .import({ ids: props.found.flatMap((row) => row.ids) })
      .catch(() => undefined)

    if (!report || report.failed.length) return setState({ busy: false, failed: true })
    await sdk.api.experimental.harness.offer({ outcome: "imported" }).catch(() => undefined)
    if (state.later) await sdk.api.experimental.harness.intake({ on: true }).catch(() => undefined)
    props.onDone()
  }

  return (
    <>
      <CenterSlide title={title()} lead={language.t("openrho.first.bring.question")}>
        <button
          type="button"
          class="first-tick"
          aria-pressed={state.later}
          disabled={state.busy}
          onClick={() => setState("later", (later) => !later)}
        >
          <i class="first-checkbox" aria-hidden="true">
            <Show when={state.later}>
              <Glyph name="check" small />
            </Show>
          </i>
          {language.t("openrho.first.bring.later")}
        </button>
        <div class="first-vertical-actions">
          <button type="button" class="first-main rb-metal" disabled={state.busy} onClick={() => void bring()}>
            {language.t("openrho.first.bring.yes")}
          </button>
          <button type="button" class="first-secondary" disabled={state.busy} onClick={props.onDone}>
            {language.t("openrho.first.bring.no")}
          </button>
        </div>
        <Show when={state.failed}>
          <p class="first-caption first-error" role="alert">
            {language.t("openrho.first.bring.failed")}
          </p>
        </Show>
      </CenterSlide>
    </>
  )
}
