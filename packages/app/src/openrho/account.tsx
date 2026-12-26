import { useDialog } from "@openrho/ui/context/dialog"
import { createEffect, createMemo, createSignal, on, onCleanup, Show, type ParentProps } from "solid-js"
import type { ModelSelection } from "@/providers/models/selection"
import { useIntegrations } from "@/providers/catalog/integrations"
import { useProviders } from "@/providers/catalog/providers"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { useBuy } from "./buy"
import { useFreshAccount } from "./account-fresh"
import { useChatSide } from "./chat-side"
import { signInDialog } from "./first-run"
import { amountAndWords } from "./balance-view"
import { showsCredit } from "./free-chat-model"
import { freeNow } from "./free-chat-now"
import { accountMeter } from "./model"
import { numberPop } from "../../vendor/rhobear-design/motion/motion.js"
import "../../vendor/rhobear-design/motion/motion.css"

/** The RHOBEAR integration: its sign-in methods (Apple, Google, GitHub, an emailed link, phone approval) live in core. */
export const RHOBEAR = "rhobear"

/**
 * Opens a provider's sign-in over whatever is on screen, so closing it is being back where you were; with no provider,
 * the whole list. `failed` is true while the last one did not open.
 */
export function useConnect() {
  const dialog = useDialog()
  const [failed, setFailed] = createSignal(false)

  // The controller is a plain store (no context), so it can be made here, as OpenRho's own unpaid and free-limit
  // panels do after the same lazy import.
  const open = (
    provider?: string,
    options: {
      directory?: string
      selection?: ModelSelection
      onConnected?: (provider: string) => void
      onDone?: () => void
    } = {},
  ) => {
    const view = signInDialog(provider, options.directory)
    setFailed(false)
    void import("@/providers/connect/dialog")
      .then(({ DialogConnectProvider, useProviderConnectController }) => {
        const controller = useProviderConnectController()
        controller.select(view.provider)
        void dialog.show(() => (
          <DialogConnectProvider
            directory={options.directory}
            defaultLocation={view.defaultLocation}
            controller={controller}
            standalone={view.standalone}
            selection={options.selection}
            onConnected={options.onConnected}
            onDone={options.onDone}
          />
        ))
      })
      .catch((error) => {
        console.error("OpenRho sign-in: the connect dialog did not open", error)
        setFailed(true)
      })
  }

  return { open, failed }
}

/** Sign in with RHOBEAR from anywhere: Apple, Google, GitHub or an emailed link. */
export function useRhobearSignIn() {
  const connect = useConnect()

  return { open: () => connect.open(RHOBEAR), failed: connect.failed }
}

/** Which RHOBEAR sign-in this computer has now, or undefined until that is known. */
export function useSignedInAs() {
  const integrations = useIntegrations(() => undefined)

  return () =>
    integrations.ready()
      ? JSON.stringify(
          integrations
            .list()
            .find((row) => row.id === RHOBEAR)
            ?.connections.map((row) => (row.type === "credential" ? row.id : row.name)) ?? [],
        )
      : undefined
}

/** Runs when this computer's RHOBEAR sign-in changes: signed in, signed out, or another account. */
export function onAccountChange(run: () => void) {
  const signedInAs = useSignedInAs()

  createEffect(
    on(signedInAs, (next, previous) => {
      if (next !== undefined && previous !== undefined && next !== previous) run()
    }),
  )
}

/** "Sign in" for a screen that needs the account, and what it says when the sign-in does not open. */
export function SignInButton(props: { class?: string; label?: string }) {
  const language = useLanguage()
  const signIn = useRhobearSignIn()

  return (
    <>
      <Show when={signIn.failed()}>
        <span class="rb-note" role="alert">
          {language.t("openrho.signIn.failed")}
        </span>
      </Show>
      <button type="button" class={props.class ?? "rb-btn rb-primary rb-small"} onClick={signIn.open}>
        {props.label ?? language.t("openrho.signIn.short")}
      </button>
    </>
  )
}

/** What is left, whose changed digits move when an agent has used some. */
function Moving(props: { text: string }) {
  let place!: HTMLSpanElement
  let moving: ReturnType<typeof numberPop> | undefined
  const parts = createMemo(() => amountAndWords(props.text))
  createEffect(
    on(
      () => props.text,
      (now, before) => {
        const old = amountAndWords(before ?? "")
        const { amount, words } = amountAndWords(now)

        // Only one amount after another of the same kind moves; the first one, and words, just stand there.
        if (/\d/.test(old.amount) && /\d/.test(amount) && old.words === words) {
          moving = numberPop(place, amount)

          return
        }

        place.textContent = amount

        // A number still on its way writes itself down at its end, also when it is cancelled: the words go over it.
        void moving?.finished.then(() => {
          if (props.text === now) place.textContent = amount
        })

        moving?.cancel()
        moving = undefined
      },
    ),
  )

  return (
    <span class="or-num">
      <span ref={place} />
      {parts().words}
    </span>
  )
}

/**
 * The foot of the side bar: the credit with the way to add some (in Chat only when Chat has no meter of its own), who is signed in (or the button that
 * signs in), and `children` beside it.
 */
export function OpenRhoFoot(props: ParentProps<{ credit: () => void; working: boolean }>) {
  const language = useLanguage()
  const buy = useBuy()
  const side = useChatSide()
  const rhobear = useServerSDK().api.experimental.rhobear
  const providers = useProviders(() => undefined)
  // A signal and not a resource, so the side bar never waits on it; a failed read keeps who was there.
  const [account, setAccount] = createSignal<Awaited<ReturnType<typeof rhobear.account>>>()
  const [failed, setFailed] = createSignal(false)
  const meter = () => accountMeter(providers.all().get(RHOBEAR)?.name)
  let timer: ReturnType<typeof setTimeout> | undefined

  // One slow answer right after a sign-in must not read as signed out, so it asks again until it knows.
  const read = (wait = 1000) => {
    clearTimeout(timer)
    void rhobear.account().then(
      (who) => {
        setFailed(false)
        setAccount(who)
      },
      () => {
        setFailed(true)
        timer = setTimeout(() => read(Math.min(wait * 2, 30_000)), wait)
      },
    )
  }

  useFreshAccount({
    signedIn: () => !!account(),
    empty: () => meter()?.empty ?? false,
    working: () => props.working,
    ask: () => {
      read()
      void rhobear.credit().catch(() => undefined)
    },
  })

  onCleanup(() => clearTimeout(timer))
  read()
  onAccountChange(() => read())
  const name = (email: string) => email.split("@")[0] || email
  const known = () => account() !== undefined && !(failed() && !account())

  const amount = () => {
    const now = meter()

    if (!now) return ""

    return now.kind === "plan" ? language.t("openrho.nav.plan.count", { credit: now.credit }) : now.credit
  }

  return (
    <>
      <Show when={showsCredit(side.side(), freeNow())}>
        <div class="openrho-meter">
          <b>{language.t(meter()?.kind === "plan" ? "openrho.meter.plan" : "openrho.meter.short")}</b>
          <Moving text={known() && !account() ? language.t("openrho.meter.out") : amount()} />
          <Show when={account()}>
            <button type="button" class="rb-link" onClick={() => buy()}>
              {language.t("openrho.meter.add")}
            </button>
          </Show>
        </div>
      </Show>
      <div class="openrho-account">
        <Show when={known()} fallback={<span class="rb-grow" />}>
          <Show
            when={account()}
            fallback={
              <div class="openrho-account-out rb-grow">
                <SignInButton class="rb-btn rb-primary rb-small rb-grow" />
              </div>
            }
          >
            {(who) => (
              <button
                type="button"
                class="rb-nv openrho-account-who"
                aria-label={language.t("openrho.account.signedIn", { email: who().email })}
                onClick={() => props.credit()}
              >
                <span class="rb-avatar openrho-avatar" aria-hidden="true">
                  {name(who().email).slice(0, 1).toUpperCase()}
                </span>
                <span class="openrho-row-copy">
                  <b>{name(who().email)}</b>
                  <small>{who().email}</small>
                </span>
              </button>
            )}
          </Show>
        </Show>
        {props.children}
      </div>
    </>
  )
}
