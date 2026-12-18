import { Button } from "@opencode/ui/button"
import { Icon } from "@opencode/ui/icon"
import { createMemo, createSignal, Show } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import {
  INITIAL_HARNESS_OFFER_STATE,
  transitionHarnessOffer,
  type HarnessOfferEffect,
  type HarnessOfferEvent,
  type HarnessOfferState,
} from "./harness-machine"

/** Relative age of a found session's last write. */
const relativeTime = (at: number, now: number): string => {
  const seconds = Math.max(0, Math.floor((now - at) / 1000))

  if (seconds < 60) return `${seconds}s`

  const minutes = Math.floor(seconds / 60)

  if (minutes < 60) return `${minutes}m`

  const hours = Math.floor(minutes / 60)

  if (hours < 24) return `${hours}h`

  const days = Math.floor(hours / 24)

  if (days < 7) return `${days}d`

  return new Date(at).toISOString().slice(0, 10)
}

/** The first-run offer: import the sessions Claude Code and Codex left on this machine, or skip. */
export function HomeHarnessBanner() {
  const language = useLanguage()
  const sdk = useServerSDK()
  const [state, setState] = createSignal<HarnessOfferState>(INITIAL_HARNESS_OFFER_STATE)

  const dispatch = (event: HarnessOfferEvent) => {
    const step = transitionHarnessOffer(state(), event)
    setState(step.state)

    for (const effect of step.effects) void run(effect)
  }

  const run = async (effect: HarnessOfferEffect) => {
    try {
      if (effect.type === "import") {
        const report = await sdk.api.experimental.harness.import(
          effect.ids === undefined ? undefined : { ids: [...effect.ids] },
        )

        dispatch({
          type: "import.accepted",
          imported: report.imported.length,
          skipped: report.skipped.length,
          failed: report.failed.length,
          message:
            report.failed.length === 0
              ? undefined
              : language.t(
                  report.imported.length > 0 ? "home.harness.importPartialFailed" : "home.harness.importFailed",
                  { error: report.failed[0]!.error },
                ),
        })

        return
      }

      await sdk.api.experimental.harness.offer({ outcome: effect.outcome })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)

      const failure = language.t("home.harness.requestFailed", { error: message })

      if (effect.type === "import") dispatch({ type: "import.failed", message: failure })
      else dispatch({ type: "settle.failed", sessions: effect.sessions, message: failure })
    }
  }

  void sdk.api.experimental.harness
    .scan()
    .then((scan) =>
      scan.offer.pending && scan.sessions.length > 0
        ? dispatch({ type: "scan.found", sessions: scan.sessions })
        : dispatch({ type: "scan.empty" }),
    )
    .catch(() => dispatch({ type: "scan.error" }))

  const visible = createMemo(() => state().status === "ready" || state().status === "importing")

  const error = createMemo(() => {
    const current = state()

    return current.status === "ready" ? current.error : undefined
  })

  const sessions = createMemo(() => {
    const current = state()

    return current.status === "ready" || current.status === "importing" ? current.sessions : []
  })

  return (
    <Show when={visible()}>
      <div
        data-component="home-harness-banner"
        class="mx-3 mb-4 flex flex-col gap-3 rounded-[10px] border border-v2-border-border-base bg-v2-background-bg-raised px-4 py-3"
      >
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0">
            <div class="text-[13px] font-[530] leading-5 text-v2-text-text-base">{language.t("home.harness.title")}</div>
            <div class="mt-0.5 text-[12px] leading-4 text-v2-text-text-muted">
              {language.t("home.harness.description")}
            </div>
          </div>
          <button
            type="button"
            class="flex size-6 shrink-0 items-center justify-center rounded-[4px] text-v2-icon-icon-muted transition-[background-color,color] duration-150 ease-in-out hover:bg-v2-overlay-simple-overlay-hover hover:text-v2-icon-icon-base"
            aria-label={language.t("home.harness.skip")}
            onClick={() => dispatch({ type: "offer.dismiss" })}
          >
            <Icon name="close" size="small" />
          </button>
        </div>
        <Show when={error()}>
          {(message) => <div role="alert" class="text-[12px] leading-4 text-v2-text-text-base">{message()}</div>}
        </Show>
        <ul class="flex min-w-0 flex-col gap-1">
          {sessions()
            .slice(0, 5)
            .map((session) => (
              <li class="flex min-w-0 items-center gap-2 text-[12px] leading-4 text-v2-text-text-muted">
                <span class="shrink-0 font-[530] text-v2-text-text-base">{session.harness}</span>
                <span class="truncate">{session.title ?? session.project}</span>
                <span class="shrink-0">{relativeTime(session.updatedAt, Date.now())}</span>
                <Show when={session.live}>
                  <span class="shrink-0 rounded-[3px] bg-v2-overlay-simple-overlay px-1 font-[530] text-v2-text-text-base">
                    {language.t("home.harness.live")}
                  </span>
                </Show>
              </li>
            ))}
        </ul>
        <div class="flex items-center gap-2">
          <Button
            variant="contrast"
            size="small"
            disabled={state().status === "importing"}
            onClick={() => dispatch({ type: "offer.importAll" })}
          >
            {language.t("home.harness.importAll")}
          </Button>
          <Button
            variant="ghost-muted"
            size="small"
            disabled={state().status === "importing"}
            onClick={() => dispatch({ type: "offer.dismiss" })}
          >
            {language.t("home.harness.skip")}
          </Button>
        </div>
      </div>
    </Show>
  )
}
