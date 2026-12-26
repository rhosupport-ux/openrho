import { createSignal, onCleanup, onMount, Show } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useServerSDK } from "@/runtime/server/client"
import { formatServerError } from "@/runtime/server/errors"
import { Button, Glyph, Sheet, useCopied } from "./kit"
import { useT } from "./use-t"

/** GitHub's own program signs in: it gives a code, the person types it on GitHub's page, and we notice by ourselves. */
export function GitHubSignIn(props: { onClose: () => void; onDone: () => void }) {
  const t = useT()
  const language = useLanguage()
  const platform = usePlatform()
  const github = useServerSDK().api.experimental.github
  const [now, setNow] = createSignal<{ code?: string; url?: string }>({})
  const [problem, setProblem] = createSignal<string>()

  const clip = useCopied((value) =>
    platform.writeClipboardText ? platform.writeClipboardText(value) : navigator.clipboard.writeText(value),
  )

  let gone = false
  let timer: ReturnType<typeof setTimeout> | undefined

  const watch = async () => {
    const state = await github.signInState().catch(() => undefined)

    if (gone) return

    if (state?.state === "done") return props.onDone()

    if (state?.state === "failed") return setProblem(state.message || t("openrho.pulls.signIn.failed"))
    timer = setTimeout(() => void watch(), 1_500)
  }

  const begin = async () => {
    setProblem(undefined)
    setNow({})

    try {
      const state = await github.signIn()

      if (gone) return void github.stopSignIn().catch(() => undefined)
      setNow(state)
      void watch()
    } catch (error) {
      setProblem(formatServerError(error, language.t))
    }
  }

  onMount(() => void begin())
  onCleanup(() => {
    gone = true
    clearTimeout(timer)
    void github.stopSignIn().catch(() => undefined)
  })

  return (
    <Sheet title={t("openrho.pulls.signIn.title")} onClose={props.onClose}>
      <p>{t("openrho.pulls.signIn.text")}</p>
      <Show
        when={!problem()}
        fallback={
          <p class="or-bad" role="alert">
            {problem()}
          </p>
        }
      >
        <button
          type="button"
          class="or-code"
          disabled={!now().code}
          aria-label={t("openrho.pulls.signIn.copy")}
          onClick={() => void clip.copy(now().code ?? "")}
        >
          <b>{now().code ?? "····-····"}</b>
          <Glyph name={clip.copied() ? "check" : "copy2"} small />
        </button>
      </Show>
      <div class="or-row">
        <span class="rb-grow" />
        <Button onClick={props.onClose}>{t("common.cancel")}</Button>
        <Show
          when={!problem()}
          fallback={
            <Button kind="primary" onClick={() => void begin()}>
              {t("openrho.panel.retry")}
            </Button>
          }
        >
          <Button
            kind="primary"
            disabled={!now().url}
            onClick={() => {
              void clip.copy(now().code ?? "")
              platform.openExternal(now().url ?? "")
            }}
          >
            {t("openrho.pulls.signIn.open")}
          </Button>
        </Show>
      </div>
    </Sheet>
  )
}
