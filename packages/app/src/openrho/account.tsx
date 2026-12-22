import { useDialog } from "@opencode/ui/context/dialog"
import { createEffect, createSignal, on, onCleanup, Show } from "solid-js"
import type { ModelSelection } from "@/providers/models/selection"
import { useIntegrations } from "@/providers/catalog/integrations"
import { useProviders } from "@/providers/catalog/providers"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { useCommand } from "@/shell/commands/command"
import { useFreshAccount } from "./account-fresh"
import { signInDialog } from "./first-run"
import { accountMeter } from "./model"

/** The RHOBEAR integration: its sign-in methods (Apple, Google, GitHub, an emailed link, phone approval) live in core. */
export const RHOBEAR = "rhobear"

/**
 * Opens a provider's sign-in over whatever is on screen, so closing it is being back where you were; with no provider,
 * the whole list. `failed` is true while the last one did not open.
 */
export function useConnect() {
  const dialog = useDialog()
  const [failed, setFailed] = createSignal(false)

  // The controller is a plain store (no context), so it can be made here, as OpenCode's own unpaid and free-limit
  // panels do after the same lazy import.
  const open = (
    provider?: string,
    options: { directory?: string; selection?: ModelSelection; onDone?: () => void } = {},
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

/** Runs when this computer's RHOBEAR sign-in changes: signed in, signed out, or another account. */
export function onAccountChange(run: () => void) {
  const integrations = useIntegrations(() => undefined)

  const signedInAs = () =>
    integrations.ready()
      ? JSON.stringify(
          integrations
            .list()
            .find((row) => row.id === RHOBEAR)
            ?.connections.map((row) => (row.type === "credential" ? row.id : row.name)) ?? [],
        )
      : undefined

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

/** The foot of the side bar, on every screen: who is signed in, or the button that signs in. */
export function OpenRhoAccountRow() {
  const language = useLanguage()
  const command = useCommand()
  const rhobear = useServerSDK().api.experimental.rhobear
  const providers = useProviders(() => undefined)
  // A signal and not a resource, so the side bar never waits on it; a failed read keeps who was there.
  const [account, setAccount] = createSignal<Awaited<ReturnType<typeof rhobear.account>>>()
  const [failed, setFailed] = createSignal(false)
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
    empty: () => accountMeter(providers.all().get(RHOBEAR)?.name)?.empty ?? false,
    ask: () => {
      read()
      void rhobear.credit().catch(() => undefined)
    },
  })

  onCleanup(() => clearTimeout(timer))
  read()
  onAccountChange(() => read())
  const name = (email: string) => email.split("@")[0] || email

  return (
    <Show when={account() !== undefined && !(failed() && !account())} fallback={<span class="rb-grow" />}>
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
            onClick={() => command.trigger("settings.open")}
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
  )
}
