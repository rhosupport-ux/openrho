import type { FormInfo } from "@openrho/client/promise"
import { createSignal, Show } from "solid-js"
import { SignInButton } from "@/openrho/account"
import { useT } from "@/openrho/use-t"
import { useData } from "@/runtime/server/current"

/**
 * A search that waits for a sign-in: one press signs in over the chat, and the same question is then searched. The
 * search sees the sign-in by itself and takes this card away, so nobody has to say that they signed in.
 */
export function SessionSignInDock(props: { request: FormInfo }) {
  const t = useT()
  const data = useData()
  const [sending, setSending] = createSignal(false)
  const [failed, setFailed] = createSignal(false)

  const reply = (status: "skipped") => {
    if (sending()) return
    setSending(true)
    setFailed(false)
    const location = data.session.get(props.request.sessionID)?.location
    void data.session.form
      .reply({ sessionID: props.request.sessionID, formID: props.request.id, answer: { status } }, location)
      .catch(() => {
        setSending(false)
        setFailed(true)
      })
  }

  return (
    <section class="or-card" data-component="session-signin-dock" aria-label={t("openrho.search.signIn.title")}>
      <p>{t("openrho.search.signIn.title")}</p>
      <Show when={failed()}>
        <p class="or-bad" role="alert">
          {t("openrho.search.signIn.unsent")}
        </p>
      </Show>
      <div class="or-row">
        <SignInButton />
        <button type="button" class="rb-btn rb-small" disabled={sending()} onClick={() => reply("skipped")}>
          {t("openrho.search.signIn.skip")}
        </button>
      </div>
    </section>
  )
}
