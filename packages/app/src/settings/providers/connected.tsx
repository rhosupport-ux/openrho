import { Button } from "@openrho/ui/button"
import { Badge } from "@openrho/ui/badge"
import { useDialog } from "@openrho/ui/context/dialog"
import { Dialog, DialogFooter, DialogHeader, DialogTitleGroup } from "@openrho/ui/dialog"
import { Icon } from "@openrho/ui/icon"
import { IconButton } from "@openrho/ui/icon-button"
import { Menu } from "@openrho/ui/menu"
import { showToast } from "@/shell/notifications/toast"
import { RHOBEAR } from "@/openrho/account"
import { useBuy } from "@/openrho/buy"
import { locked } from "@/providers/catalog/locked"
import { useProviders } from "@/providers/catalog/providers"
import { useIntegrations } from "@/providers/catalog/integrations"
import { createEffect, createMemo, createSignal, untrack, For, Show } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { useData, useServer } from "@/runtime/server/current"
import { saidGone } from "@/openrho/market/kept"
import { usePlatform } from "@/runtime/platform/platform"
import { useRefused } from "@/providers/models/refused"
import { PasteKey } from "@/openrho/paste-key"
import { formatServerError } from "@/runtime/server/errors"
import { DialogConnectProvider, useProviderConnectController } from "@/providers/connect/dialog"
import { ProviderModelIcon } from "@/providers/models/provider-group"
import { activeProviderAccount, identityAccount, providerAccounts, runsOnKey, type ProviderAccount } from "./accounts"
import { AccountNameInput } from "./account-name"
import { providerPlace, providersOff, addedModels, namesOnly } from "./place"
import { useProviderAccountActions } from "./account-actions"
import {
  availableProviders,
  createSettingsProvidersState,
  providerAccountView,
  transitionSettingsProviders,
  type SettingsProvidersEffect,
  type SettingsProvidersEvent,
} from "./machine"
import "@/settings/settings.css"

type ProviderSource = "env" | "api" | "account" | "config" | "custom"

export type ConnectedProvider = { readonly id: string; readonly name: string; readonly integrationID?: string }

type ProviderItem = ConnectedProvider

/**
 * The person's providers with everything one can do to them: switch, rename, change the key, turn off, remove. One
 * list for Settings and for API keys, so neither can do less than the other.
 */
export function createConnectedProviders(input: {
  directory: () => string | undefined
  /** Providers the caller shows by itself. */
  skip?: readonly string[]
  /** What the list says with nobody in it. */
  empty?: () => string
}) {
  const dialog = useDialog()
  const language = useLanguage()
  const serverSdk = useServerSDK()
  const providers = useProviders(() => input.directory())
  const integrations = useIntegrations(() => input.directory())
  const buy = useBuy()
  const data = useData()
  const server = useServer()
  const platform = usePlatform()
  const refused = useRefused()
  const providerConnect = useProviderConnectController()
  const accountActions = useProviderAccountActions(() => input.directory())

  const [pageState, setPageState] = createSignal(createSettingsProvidersState<ProviderItem>())
  const accountView = createMemo(() => providerAccountView(pageState()))

  const dispatch = (event: SettingsProvidersEvent<ProviderItem>) => {
    const result = transitionSettingsProviders(untrack(pageState), event)
    setPageState(result.state)
    result.effects.forEach(
      (effect) => void Promise.try(() => run(effect)).catch((cause: unknown) => console.error(cause)),
    )
  }

  // Results that arrive after Settings closes still report through a toast, as the user asked for the change.
  const run = (effect: SettingsProvidersEffect) => {
    if (effect.type === "dialog.open") {
      providerConnect.select(effect.provider)
      void dialog.show(
        () => (
          <DialogConnectProvider
            directory={input.directory()}
            defaultLocation={input.directory() === undefined}
            controller={providerConnect}
            signIn={effect.signIn}
          />
        ),
        () => dispatch({ type: "dialog.closed", attempt: effect.attempt }),
      )

      return
    }

    if (effect.type === "catalog.refresh") {
      void accountActions
        .refresh()
        .then(putBack)
        .catch(() => undefined)
        .finally(() => dispatch({ type: "dialog.refresh.settled", attempt: effect.attempt }))

      return
    }

    // The actions toast their own request failures; anything else they throw still settles the menus.
    if (effect.type === "account.activate.run" || effect.type === "account.remove.run") {
      const input = { integrationID: effect.integrationID, provider: effect.providerName, account: effect.account }
      void Promise.try<unknown, []>(() =>
        effect.type === "account.activate.run"
          ? accountActions.activate(input)
          : accountActions.remove({ ...input, final: effect.final }),
      )
        .catch((error) =>
          showToast({ title: language.t("common.requestFailed"), description: formatServerError(error, language.t) }),
        )
        .finally(() => dispatch({ type: "account.settled", attempt: effect.attempt }))

      return
    }
  }

  // A provider can connect through another provider's integration, so the lookup follows `integrationID`.
  const integration = (item: Pick<ProviderItem, "id" | "integrationID">) => {
    const id = item.integrationID ?? item.id

    return integrations.list().find((entry) => entry.id === id)
  }

  // The list stays as it was while the dialog connects, so a new sign-in that briefly drops providers
  // from the catalog can't flash rows behind the dialog.
  const connect = (provider?: string) => dispatch({ type: "dialog.opened", provider, catalog: untrack(connected) })

  // The login that was in use before an ended one took its place to be signed in again.
  let before: { provider: ProviderItem; name: string; ended: string; account: ProviderAccount } | undefined

  /** After a sign-in window closed without a login: the ended one is still in use, so the one before it comes back. */
  const putBack = async () => {
    const state = untrack(pageState)

    if (!before || (state.status === "holding" && state.dialog?.phase === "open")) return
    const { provider, name, ended, account } = before
    before = undefined

    if (untrack(() => activeProviderAccount(integration(provider)))?.id !== ended) return
    await accountActions.activate({ integrationID: provider.integrationID ?? provider.id, provider: name, account })
  }

  /** Signs in to a provider: another login beside the others or, with `ended`, that one again, in its own row. */
  const signIn = async (provider: ProviderItem, ended?: { name: string; account: ProviderAccount }) => {
    // The server renews the login in use, so the ended one has to be that first.
    const used = activeProviderAccount(integration(provider))

    if (ended && used?.id !== ended.account.id) {
      const activated = await accountActions.activate({
        integrationID: provider.integrationID ?? provider.id,
        provider: ended.name,
        account: ended.account,
      })

      if (!activated) return

      if (used) before = { provider, name: ended.name, ended: ended.account.id, account: used }
    }

    dispatch({ type: "dialog.opened", provider: provider.id, signIn: true, catalog: untrack(connected) })
  }

  // Which files name a provider, and whether the person turned it off.
  const place = () => (input.directory() ? { directory: input.directory()! } : undefined)
  createEffect(() => {
    if (serverSdk.connection.status() !== "connected") return
    const ref = place()
    void (async () => {
      if (!ref) await data.location.syncInfo()
      await data.location.config.sync(ref ?? data.location.default())
    })().catch(() => undefined)
  })
  const entries = () => data.location.config.list(place()) ?? []

  // A stored key whose models never came, and a provider that is off, are not in the catalog; both must still be here to
  // be changed, removed or turned on.
  const liveAvailable = createMemo((): ProviderItem[] => {
    const known: ProviderItem[] = providers.connected()
    const covered = new Set(known.flatMap((item) => [item.id, item.integrationID ?? item.id]))

    const silent = integrations
      .list()
      .filter((row) => !["mcp", "websearch"].includes(row.metadata?.source) && row.connections.length > 0)
      .filter((row) => !covered.has(row.id))
      .map((row) => ({ id: row.id, name: row.name }))

    const shown = new Set([...covered, ...silent.map((row) => row.id)])

    // Written in a settings file, though the engine has nothing to say about it: a wrong address, no models.
    const written = new Map(
      entries().flatMap((entry) =>
        entry.type === "document"
          ? Object.entries(entry.info.providers ?? {}).flatMap(([id, item]) =>
              shown.has(id) || namesOnly(item) ? [] : [[id, { id, name: item.name ?? id }] as const],
            )
          : [],
      ),
    )

    const rows = [...known, ...silent, ...written.values()]

    const off = providersOff(entries())
      .filter((row) => !rows.some((item) => item.id === row.id))
      .map((row) => ({
        id: row.id,
        name: row.name ?? integrations.list().find((item) => item.id === row.id)?.name ?? row.id,
      }))

    return [...rows, ...off].filter((item) => !input.skip?.includes(item.id))
  })

  const connected = createMemo(() => availableProviders(pageState(), liveAvailable()))

  // Connection state comes from the integration list like the TUI: credential
  // connections mean an API key or an account login, env connections mean detected
  // environment variables, and a connectionless integration is config-provided.
  const source = (item: ProviderItem): ProviderSource | undefined => {
    const current = integration(item)
    const credential = current?.connections.find((connection) => connection.type === "credential")

    if (credential) return credential.method === "key" ? "api" : "account"

    if (current?.connections.some((connection) => connection.type === "env")) return "env"

    if (current) return "config"

    const value = "source" in item ? item.source : undefined

    if (value === "env" || value === "api" || value === "config" || value === "custom") return value

    return
  }

  const type = (item: ProviderItem) => {
    const current = source(item)

    if (current === "env") return language.t("settings.providers.tag.environment")

    if (current === "api") return language.t("provider.connect.method.apiKey")

    if (current === "account") return language.t("settings.providers.tag.account")

    if (current === "config") return language.t("settings.providers.tag.config")

    if (current === "custom") return language.t("settings.providers.tag.custom")

    return language.t("settings.providers.tag.other")
  }

  const waits = (item: Pick<ProviderItem, "id" | "integrationID">) => locked(integration(item))

  const at = (item: ProviderItem) => providerPlace(item.id, integration(item), entries())
  const [changing, setChanging] = createSignal(false)

  /** After the settings file got another entry. */
  const reload = async () => {
    data.location.config.invalidate(place())
    await Promise.all([data.location.config.sync(place() ?? data.location.default()), accountActions.refresh()]).catch(
      () => undefined,
    )
  }

  /** On, off, or null: its entry leaves the settings file. */
  const change = async (item: ProviderItem, value: boolean | null) => {
    setChanging(true)

    try {
      await serverSdk.api.experimental.config.update({ providers: { [item.id]: value } })
      data.location.config.invalidate(place())
      await Promise.all([
        data.location.config.sync(place() ?? data.location.default()),
        accountActions.refresh(),
      ]).catch(() => undefined)
    } catch (error) {
      showToast({ title: language.t("common.requestFailed"), description: formatServerError(error, language.t) })
    } finally {
      setChanging(false)
    }
  }

  /** Its entry leaves whichever settings file it stands in; the file as it was stays beside it. */
  const takeOut = async (item: ProviderItem, path: string) => {
    setChanging(true)

    try {
      const { copy } = await serverSdk.api.experimental.config.takeOut({
        location: place(),
        path,
        kind: "provider",
        id: item.id,
      })

      data.location.config.invalidate(place())
      await Promise.all([
        data.location.config.sync(place() ?? data.location.default()),
        accountActions.refresh(),
      ]).catch(() => undefined)
      saidGone(language, platform, item.name, copy)
    } catch (error) {
      showToast({ title: language.t("common.requestFailed"), description: formatServerError(error, language.t) })
    } finally {
      setChanging(false)
    }
  }

  const removeEntry = (item: ProviderItem) => {
    const current = at(item)
    const path = current.type === "entry" || current.type === "file" ? current.path : undefined

    void dialog.push(() => (
      <DialogConfirmProviderRemoval
        title={language.t("settings.providers.remove.title", { provider: item.name })}
        description={language.t(path ? "settings.providers.remove.file" : "settings.providers.remove.description")}
        action={language.t("dialog.provider.accounts.remove")}
        onConfirm={() => void (path ? takeOut(item, path) : change(item, null))}
      />
    ))
  }

  const changeKey = (item: ProviderItem, account: ProviderAccount) =>
    void dialog.push(() => (
      <Dialog fit>
        <DialogHeader>
          <DialogTitleGroup title={language.t("settings.providers.changeKey.title", { provider: item.name })} />
        </DialogHeader>
        <div class="settings-provider-change-key rb-app">
          <PasteKey
            directory={input.directory()}
            autofocus
            replaces={{
              provider: { id: item.integrationID ?? item.id, name: item.name },
              id: account.id,
              label: account.label,
            }}
            onDone={() => {
              dialog.close()
              showToast({
                variant: "success",
                icon: "circle-check",
                title: language.t("settings.providers.changeKey.done", { provider: item.name }),
              })
            }}
          />
        </div>
      </Dialog>
    ))

  const activate = (provider: ProviderItem, providerName: string, account: ProviderAccount) =>
    dispatch({
      type: "account.activate.requested",
      integrationID: provider.integrationID ?? provider.id,
      providerName,
      account,
      activeCredentialID: activeProviderAccount(integration(provider))?.id,
      catalog: untrack(connected),
    })

  const remove = (provider: ProviderItem, providerName: string, account: ProviderAccount) => {
    // What keeps the provider here once this account is gone, if anything does. Its entry in the settings file goes
    // with the last account: "remove" leaves nothing behind that the person has to remove again.
    const rest = () =>
      providerAccounts(integration(provider)).length > 1
        ? "account"
        : providerPlace(provider.id, undefined, entries()).type

    const env = () => integration(provider)?.connections.some((item) => item.type === "env")
    const final = () => rest() !== "account" && rest() !== "file" && !env()

    void dialog.push(() => (
      <DialogConfirmProviderRemoval
        title={language.t("settings.providers.account.remove.title", { account: account.label })}
        description={
          // An identity's sign-in is shared, so removing it signs out everything that uses the identity.
          account.experimental?.identity
            ? language.t("settings.providers.account.remove.identityDescription", {
                identity: account.experimental.identity,
              })
            : language.t(
                final()
                  ? "settings.providers.account.remove.finalDescription"
                  : "settings.providers.account.remove.description",
                { provider: providerName },
              )
        }
        action={language.t("dialog.provider.accounts.remove")}
        // The account list can change while the dialog is open, so whether this is the last one is read on confirm.
        onConfirm={() => {
          const last = final()
          const entry = rest() === "entry"
          dispatch({
            type: "account.remove.requested",
            integrationID: provider.integrationID ?? provider.id,
            providerName,
            account,
            final: last,
            catalog: untrack(connected),
          })

          if (last && entry) void change(provider, null)
        }}
      />
    ))
  }

  // The accounts belong to the integration, so the menu and its toasts name the integration.
  function AccountMenu(menuProps: { provider: ProviderItem }) {
    const accounts = () => providerAccounts(integration(menuProps.provider))
    const active = () => activeProviderAccount(integration(menuProps.provider))
    const name = () => integration(menuProps.provider)?.name ?? menuProps.provider.name
    const renaming = () => accounts().find((account) => account.id === accountView().renaming)

    return (
      <Show
        when={renaming()}
        fallback={
          <AccountMenuTrigger provider={menuProps.provider} name={name()} accounts={accounts()} active={active()} />
        }
      >
        {(account) => (
          <AccountNameInput
            value={account().label}
            class="settings-provider-account-input"
            onSave={(label) => accountActions.rename(account(), label)}
            onClose={() => dispatch({ type: "account.rename.closed" })}
          />
        )}
      </Show>
    )
  }

  function AccountMenuTrigger(menuProps: {
    provider: ProviderItem
    name: string
    accounts: ProviderAccount[]
    active: ProviderAccount | undefined
  }) {
    const accounts = () => menuProps.accounts
    const active = () => menuProps.active
    const name = () => menuProps.name

    return (
      <div class="settings-provider-account-actions">
        {/* Saved by a way of signing in we no longer offer: it works, and this leads to the new one. */}
        <Show when={active()?.experimental?.retired}>
          <Button size="normal" variant="neutral" onClick={() => connect(menuProps.provider.id)}>
            {language.t("settings.providers.account.signInNew")}
          </Button>
        </Show>
        <Menu placement="bottom-end" gutter={6}>
          <Menu.Trigger
            as={Button}
            size="normal"
            variant="ghost-muted"
            class="settings-provider-account-trigger"
            aria-label={language.t("settings.providers.account.manage", { provider: name() })}
          >
            <span>{active()?.label}</span>
            <Icon name="chevron-down" />
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Content class="settings-provider-account-menu" onEscapeKeyDown={(event) => event.stopPropagation()}>
              <Menu.Group>
                <Menu.GroupLabel>{language.t("settings.providers.account.group")}</Menu.GroupLabel>
                <Menu.RadioGroup
                  class="settings-provider-account-list"
                  value={active()?.id}
                  onChange={(credentialID) => {
                    const account = accounts().find((item) => item.id === credentialID)

                    if (account) activate(menuProps.provider, name(), account)
                  }}
                >
                  <For each={accounts()}>
                    {(account) => (
                      <Menu.RadioItem value={account.id} closeOnSelect disabled={accountView().busy}>
                        <span class="settings-provider-account-label">{account.label}</span>
                      </Menu.RadioItem>
                    )}
                  </For>
                </Menu.RadioGroup>
              </Menu.Group>
              {/* An identity has one sign-in, so there is no other account to add. */}
              <Show when={!identityAccount(accounts())}>
                <Menu.Separator />
                <Menu.Item disabled={accountView().busy} onSelect={() => connect(menuProps.provider.id)}>
                  <Icon name="plus" class="shrink-0" />
                  {language.t("settings.providers.account.add")}
                </Menu.Item>
              </Show>
            </Menu.Content>
          </Menu.Portal>
        </Menu>
        <Menu placement="bottom-end" gutter={6}>
          <Menu.Trigger
            as={IconButton}
            variant="ghost-muted"
            size="large"
            icon={<Icon name="outline-dots" />}
            disabled={accountView().busy || !active()}
            aria-label={language.t("dialog.provider.accounts.options", { account: active()?.label ?? "" })}
          />
          <Menu.Portal>
            <Menu.Content onCloseAutoFocus={(event) => accountView().renaming && event.preventDefault()}>
              <Show when={active()?.method === "key" && !waits(menuProps.provider)}>
                <Menu.Item
                  onSelect={() => {
                    const account = active()

                    if (account) changeKey({ ...menuProps.provider, name: name() }, account)
                  }}
                >
                  {language.t("settings.providers.changeKey")}
                </Menu.Item>
              </Show>
              {/* An identity's sign-in is shared, and its label with it. */}
              <Show when={!active()?.experimental?.identity}>
                <Menu.Item
                  onSelect={() => {
                    const account = active()

                    if (account) dispatch({ type: "account.rename.started", credentialID: account.id })
                  }}
                >
                  {language.t("common.rename")}
                </Menu.Item>
              </Show>
              <Show when={menuProps.provider.id !== RHOBEAR}>
                <Menu.Item disabled={changing()} onSelect={() => void change(menuProps.provider, false)}>
                  {language.t("settings.providers.turnOff")}
                </Menu.Item>
              </Show>
              <Menu.Item
                onSelect={() => {
                  const account = active()

                  if (account) remove(menuProps.provider, name(), account)
                }}
              >
                {language.t("dialog.provider.accounts.remove")}
              </Menu.Item>
            </Menu.Content>
          </Menu.Portal>
        </Menu>
      </div>
    )
  }

  // For a provider without a key of ours: what keeps it here, and the way out of it.
  function PlaceMenu(menuProps: { provider: ProviderItem }) {
    const here = createMemo(() => at(menuProps.provider))

    const file = () => {
      const current = here()

      return current.type === "entry" || current.type === "file" ? current.path : undefined
    }

    const canOpen = () => file() !== undefined && server.isLocal && platform.openPath !== undefined

    const words = () => {
      const current = here()

      if (current.type === "entry") return language.t("settings.providers.place.entry")

      if (current.type === "file") return language.t("settings.providers.place.file", { path: current.path ?? "" })

      if (current.type === "env") return language.t("openrho.keys.yours.env", { name: current.name })

      return language.t("settings.providers.place.found")
    }

    return (
      <Show
        when={here().type !== "off"}
        fallback={
          <Button
            size="normal"
            variant="neutral"
            disabled={changing()}
            onClick={() => void change(menuProps.provider, true)}
          >
            {language.t("settings.providers.turnOn")}
          </Button>
        }
      >
        <div class="settings-provider-account-actions">
          <span class="settings-provider-place">{words()}</span>
          <Menu placement="bottom-end" gutter={6}>
            <Menu.Trigger
              as={IconButton}
              variant="ghost-muted"
              size="large"
              icon={<Icon name="outline-dots" />}
              disabled={changing()}
              aria-label={language.t("dialog.provider.accounts.options", { account: menuProps.provider.name })}
            />
            <Menu.Portal>
              <Menu.Content onEscapeKeyDown={(event) => event.stopPropagation()}>
                <Show when={canOpen()}>
                  <Menu.Item
                    onSelect={() =>
                      void platform.openPath?.(file()!).catch((error) =>
                        showToast({
                          title: language.t("common.requestFailed"),
                          description: formatServerError(error, language.t),
                        }),
                      )
                    }
                  >
                    {language.t("settings.providers.openFile")}
                  </Menu.Item>
                </Show>
                <Menu.Item onSelect={() => void change(menuProps.provider, false)}>
                  {language.t("settings.providers.turnOff")}
                </Menu.Item>
                <Show when={here().type === "entry" || here().type === "file"}>
                  <Menu.Item onSelect={() => removeEntry(menuProps.provider)}>
                    {language.t("dialog.provider.accounts.remove")}
                  </Menu.Item>
                </Show>
              </Menu.Content>
            </Menu.Portal>
          </Menu>
        </div>
      </Show>
    )
  }

  const List = () => (
    <Show
      when={connected().length > 0}
      fallback={
        <div class="settings-provider-empty">{input.empty?.() ?? language.t("settings.providers.connected.empty")}</div>
      }
    >
      <For each={connected()}>
        {(item) => (
          <div class="settings-provider-row group">
            <div class="settings-provider-lead">
              <ProviderModelIcon provider={item} class="settings-provider-icon shrink-0" />

              <div class="settings-provider-main">
                <span class="settings-provider-name truncate">{item.name}</span>
                <Badge>{at(item).type === "off" ? language.t("settings.providers.off") : type(item)}</Badge>
              </div>
            </div>
            <Show when={item.id === RHOBEAR}>
              <Button size="normal" variant="neutral" onClick={() => buy()}>
                {language.t("openrho.meter.add")}
              </Button>
            </Show>
            <Show when={refused.reason(item.id)}>
              {(reason) => <Badge>{language.t(`openrho.refused.${reason()}`)}</Badge>}
            </Show>
            <Show when={at(item).type === "account"} fallback={<PlaceMenu provider={item} />}>
              <Show when={activeProviderAccount(integration(item))?.status}>
                {(status) => (
                  <Show
                    when={!waits(item)}
                    fallback={<Badge>{language.t("provider.connect.claudeAgent.locked.tag")}</Badge>}
                  >
                    <Button
                      size="normal"
                      variant="ghost-muted"
                      class="text-[var(--v2-state-fg-warning)]"
                      title={status().message}
                      onClick={() => connect(item.id)}
                    >
                      {language.t("dialog.provider.needsSignIn")}
                    </Button>
                  </Show>
                )}
              </Show>
              <AccountMenu provider={item} />
            </Show>
          </div>
        )}
      </For>
    </Show>
  )

  return {
    connected,
    connect,
    signIn,
    waits,
    List,
    recheck: refused.refetch,
    reload,
    refusal: refused.reason,
    at,
    added: (id: string) => addedModels(id, entries()),
    account: (item: ProviderItem) => activeProviderAccount(integration(item)),
    onKey: (item: ProviderItem) => runsOnKey(integration(item)),
    accounts: (item: ProviderItem | undefined) => providerAccounts(item && integration(item)),
    integrationID: (item: ProviderItem) => item.integrationID ?? item.id,
    name: (id: string) => integrations.list().find((row) => row.id === id)?.name ?? id,
    models: (id: string) => Object.values(providers.all().get(id)?.models ?? {}).map((model) => model.name),
    changing,
    change,
    activate,
    remove,
    removeEntry,
    rename: accountActions.rename,
  }
}

// The row leaves the list as soon as the removal starts, so the dialog closes before the request settles.
function DialogConfirmProviderRemoval(props: {
  title: string
  description: string
  action: string
  onConfirm: () => void
}) {
  const dialog = useDialog()
  const language = useLanguage()

  const confirm = () => {
    if (dialog.closing) return
    dialog.close()
    props.onConfirm()
  }

  return (
    <Dialog fit>
      <DialogHeader hideClose>
        <DialogTitleGroup title={props.title} description={props.description} />
      </DialogHeader>
      <DialogFooter>
        <Button variant="ghost" autofocus disabled={dialog.closing} onClick={() => dialog.close()}>
          {language.t("common.cancel")}
        </Button>
        <Button variant="danger" disabled={dialog.closing} onClick={confirm}>
          {props.action}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}
