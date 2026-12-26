import type { ProviderAccount } from "./accounts"

/** The connect dialog is open, or closed and refreshing the catalog it may have changed. */
export type ProviderDialogHold = {
  readonly phase: "open" | "refreshing"
  readonly attempt: number
}

/** An account switch or removal that waits for the server and, for the Console, for the new workspace catalog. */
export type ProviderAccountBusy = {
  readonly phase: "activating" | "removing"
  readonly attempt: number
  readonly credentialID: string
}

type ProvidersBase = {
  readonly nextAttempt: number
}

/**
 * Settings › Providers.
 * - `live`: the list follows the catalog; an inline account rename may be open.
 * - `holding`: the connect dialog or an account action is running, so the Connected list stays on `held`, the list
 *   as it was when the first of them started. It goes live again only when both have finished.
 * An account action closes any rename and disables every account menu until it settles.
 */
export type SettingsProvidersState<T = unknown> =
  | (ProvidersBase & { readonly status: "live"; readonly account?: undefined; readonly renaming?: string })
  | (ProvidersBase & {
      readonly status: "holding"
      readonly held: readonly T[]
      readonly dialog: ProviderDialogHold
      readonly account?: undefined
      readonly renaming?: string
    })
  | (ProvidersBase & {
      readonly status: "holding"
      readonly held: readonly T[]
      readonly dialog?: ProviderDialogHold
      readonly account: ProviderAccountBusy
      readonly renaming?: undefined
    })

export type SettingsProvidersEvent<T = unknown> =
  /** `catalog` is the live Connected list, which the list holds if nothing holds it yet. */
  | {
      readonly type: "dialog.opened"
      readonly provider?: string
      /** Goes straight to the provider's sign-in, without asking how. */
      readonly signIn?: boolean
      readonly catalog: readonly T[]
    }
  | { readonly type: "dialog.closed"; readonly attempt: number }
  | { readonly type: "dialog.refresh.settled"; readonly attempt: number }
  | { readonly type: "account.rename.started"; readonly credentialID: string }
  | { readonly type: "account.rename.closed" }
  | {
      readonly type: "account.activate.requested"
      readonly integrationID: string
      readonly providerName: string
      readonly account: ProviderAccount
      readonly activeCredentialID: string | undefined
      readonly catalog: readonly T[]
    }
  | {
      readonly type: "account.remove.requested"
      readonly integrationID: string
      readonly providerName: string
      readonly account: ProviderAccount
      readonly final: boolean
      readonly catalog: readonly T[]
    }
  | { readonly type: "account.settled"; readonly attempt: number }

export type SettingsProvidersEffect =
  | { readonly type: "dialog.open"; readonly attempt: number; readonly provider?: string; readonly signIn?: boolean }
  | { readonly type: "catalog.refresh"; readonly attempt: number }
  | {
      readonly type: "account.activate.run"
      readonly attempt: number
      readonly integrationID: string
      readonly providerName: string
      readonly account: ProviderAccount
    }
  | {
      readonly type: "account.remove.run"
      readonly attempt: number
      readonly integrationID: string
      readonly providerName: string
      readonly account: ProviderAccount
      readonly final: boolean
    }

export type SettingsProvidersTransition<T = unknown> = {
  readonly state: SettingsProvidersState<T>
  readonly effects: readonly SettingsProvidersEffect[]
}

export function createSettingsProvidersState<T>(): SettingsProvidersState<T> {
  return { status: "live", nextAttempt: 1 }
}

export function transitionSettingsProviders<T>(
  state: SettingsProvidersState<T>,
  event: SettingsProvidersEvent<T>,
): SettingsProvidersTransition<T> {
  if (event.type === "dialog.opened") {
    const attempt = state.nextAttempt

    return {
      state: hold(
        { ...state, nextAttempt: attempt + 1 },
        state.status === "holding" ? state.held : event.catalog,
        { phase: "open", attempt },
        state.account,
        state.renaming,
      ),
      effects: [{ type: "dialog.open", attempt, provider: event.provider, signIn: event.signIn }],
    }
  }

  if (event.type === "dialog.closed") {
    if (state.status !== "holding" || state.dialog?.phase !== "open" || state.dialog.attempt !== event.attempt)
      return { state, effects: [] }

    return {
      state: hold(state, state.held, { phase: "refreshing", attempt: event.attempt }, state.account, state.renaming),
      effects: [{ type: "catalog.refresh", attempt: event.attempt }],
    }
  }

  if (event.type === "dialog.refresh.settled") {
    if (state.status !== "holding" || state.dialog?.phase !== "refreshing" || state.dialog.attempt !== event.attempt)
      return { state, effects: [] }

    return { state: hold(state, state.held, undefined, state.account, state.renaming), effects: [] }
  }

  if (event.type === "account.rename.started") {
    if (state.account || state.renaming === event.credentialID) return { state, effects: [] }

    return { state: { ...state, renaming: event.credentialID }, effects: [] }
  }

  if (event.type === "account.rename.closed") {
    if (state.account || state.renaming === undefined) return { state, effects: [] }

    return { state: { ...state, renaming: undefined }, effects: [] }
  }

  if (event.type === "account.activate.requested" || event.type === "account.remove.requested") {
    if (state.account) return { state, effects: [] }

    if (event.type === "account.activate.requested" && event.account.id === event.activeCredentialID)
      return { state, effects: [] }
    const attempt = state.nextAttempt
    const phase = event.type === "account.activate.requested" ? "activating" : "removing"

    return {
      state: hold(
        { ...state, nextAttempt: attempt + 1 },
        state.status === "holding" ? state.held : event.catalog,
        state.status === "holding" ? state.dialog : undefined,
        { phase, attempt, credentialID: event.account.id },
        undefined,
      ),
      effects: [
        event.type === "account.activate.requested"
          ? {
              type: "account.activate.run",
              attempt,
              integrationID: event.integrationID,
              providerName: event.providerName,
              account: event.account,
            }
          : {
              type: "account.remove.run",
              attempt,
              integrationID: event.integrationID,
              providerName: event.providerName,
              account: event.account,
              final: event.final,
            },
      ],
    }
  }

  if (state.account?.attempt !== event.attempt || state.status !== "holding") return { state, effects: [] }

  return { state: hold(state, state.held, state.dialog, undefined, undefined), effects: [] }
}

/** The Connected list to show: the held one while the dialog or an account action runs, otherwise the live one. */
export function availableProviders<T>(state: SettingsProvidersState<T>, live: readonly T[]) {
  return state.status === "holding" ? state.held : live
}

export function providerAccountView(state: SettingsProvidersState) {
  return { busy: state.account !== undefined, renaming: state.renaming }
}

function hold<T>(
  base: ProvidersBase,
  held: readonly T[],
  dialog: ProviderDialogHold | undefined,
  account: ProviderAccountBusy | undefined,
  renaming: string | undefined,
): SettingsProvidersState<T> {
  const nextAttempt = base.nextAttempt

  if (account) return { status: "holding", nextAttempt, held, dialog, account }

  if (dialog) return { status: "holding", nextAttempt, held, dialog, renaming }

  return { status: "live", nextAttempt, renaming }
}
