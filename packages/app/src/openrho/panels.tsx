import {
  createEffect,
  createMemo,
  createResource,
  createSignal,
  For,
  Match,
  on,
  onCleanup,
  Show,
  Switch,
  type JSX,
  type ParentProps,
} from "solid-js"
import { Option, Schema } from "effect"
import { usePlatform } from "@/runtime/platform/platform"
import { showToast } from "@/shell/notifications/toast"
import { keyRevoked, keysRevoked } from "./key-changes"
import { toaster } from "@opencode/ui/toast"
import { Switch as Toggle } from "@opencode/ui/switch"
import { useLanguage } from "@/runtime/i18n/language"
import { useCommand } from "@/shell/commands/command"
import { useDialog } from "@opencode/ui/context/dialog"
import { DialogServer } from "@/servers/connect/dialog"
import { useServers, ServerConnection } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { ServerProvider, useData } from "@/runtime/server/current"
import { useServerSDK } from "@/runtime/server/client"
import { useProviders } from "@/providers/catalog/providers"
import { useMcpController } from "@/providers/connect/mcp"
import { sessionTitle } from "@/session/title"
import type { SessionInbox } from "@/shell/titlebar/inbox-model"
import type { Provider } from "@/runtime/server/types"
import { API_URL, SERVERS_URL } from "./model"
import { onAccountChange, RHOBEAR, SignInButton, useConnect } from "./account"
import { useIntegrations } from "@/providers/catalog/integrations"
import { useRefused } from "@/providers/models/refused"
import { LocalModels, PasteKey } from "./paste-key"
import { modelPage, readPrices, TOP_UPS, type PricedModel } from "./model-prices"
import { useServerMarketplace } from "@/servers/marketplace/command"
import { canBuy, catalogOffers, decodeCatalog, gigabytes } from "@/servers/marketplace/catalog"
import {
  agentStatus,
  MARKET_PANELS,
  panelPlace,
  KEY_LIMIT,
  keyDetail,
  machineStatus,
  MCP_PLANS_URL,
  mcpBucket,
  mcpProducts,
  mcpStatus,
  money,
  serverStatus,
  shortDate,
  usagePercent,
  type Panel,
  type Status,
  remoteStatus,
  type Remote,
} from "./panel-model"
import keyIcon from "../../vendor/rhobear-design/icons/key.png"
import plugIcon from "../../vendor/rhobear-design/icons/plug.png"
import serverIcon from "../../vendor/rhobear-design/icons/spaces.png"
import machineIcon from "../../vendor/rhobear-design/icons/machines.png"
import shellIcon from "../../vendor/rhobear-design/icons/shell.png"
import forgeIcon from "../../vendor/rhobear-design/icons/forge.png"
import imagineIcon from "../../vendor/rhobear-design/icons/imagine.png"
import searchIcon from "../../vendor/rhobear-design/icons/search.png"
import visionIcon from "../../vendor/rhobear-design/icons/vision.png"
import worldIcon from "../../vendor/rhobear-design/icons/world.png"
import teamsIcon from "../../vendor/rhobear-design/icons/teams.png"
import reviewsIcon from "../../vendor/rhobear-design/icons/reviews.png"
import voiceIcon from "../../vendor/rhobear-design/icons/voice.png"
import "./panels.css"
import { product } from "./product-names"

const decodeString = Schema.decodeUnknownOption(Schema.String)

type Key = Parameters<ReturnType<typeof useLanguage>["t"]>[0]

type T = ((key: string, params?: Record<string, string | number>) => string) & {
  count: (key: string, count: number) => string
}

function useT(): T {
  const language = useLanguage()
  // SAFETY: every key these panels pass is an openrho.* key in en.ts, and the language shows a missing key as itself.
  const t = (key: string, params?: Record<string, string | number>) => language.t(key as Key, params)
  // "1 chat", "2 chats": the key's .one or .other form, by the language's plural rules.

  const count = (key: string, value: number) =>
    t(`${key}.${new Intl.PluralRules(language.intl()).select(value) === "one" ? "one" : "other"}`, { count: value })

  return Object.assign(t, { count })
}

function Tag(props: { status: Status }) {
  const t = useT()

  return (
    <span class="rb-tag" classList={{ ["rb-" + props.status.tone]: true }}>
      {t(props.status.key, props.status.params)}
    </span>
  )
}

function Chevron() {
  return (
    <svg
      class="openrho-chev"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M9 6l6 6-6 6" />
    </svg>
  )
}

/** One row of a card (rb-li). With onClick it is a button that opens something, with the chevron on its right. */
function Row(
  props: ParentProps<{
    icon?: string
    letter?: string
    title: string
    detail?: string
    onClick?: () => void
    label?: string
  }>,
) {
  const body = () => (
    <>
      <Show when={props.icon}>{(icon) => <img class="rb-ic" src={icon()} alt="" />}</Show>
      <Show when={props.letter}>
        {(letter) => (
          <span class="rb-avatar openrho-avatar" aria-hidden="true">
            {letter()}
          </span>
        )}
      </Show>
      <div class="rb-grow openrho-row-copy">
        <b>{props.title}</b>
        <Show when={props.detail}>
          <small>{props.detail}</small>
        </Show>
      </div>
      {props.children}
    </>
  )

  return (
    <Show when={props.onClick} fallback={<div class="rb-li openrho-panel-row">{body()}</div>}>
      <button
        type="button"
        class="rb-li openrho-panel-row openrho-row-link"
        aria-label={props.label}
        onClick={() => props.onClick?.()}
      >
        {body()}
        <Chevron />
      </button>
    </Show>
  )
}

function Group(props: ParentProps<{ title?: string; right?: string }>) {
  return (
    <section class="openrho-panel-group">
      <Show when={props.title}>
        <div class="openrho-group-head">
          <span class="rb-label">{props.title}</span>
          <Show when={props.right}>
            <small class="rb-muted">{props.right}</small>
          </Show>
        </div>
      </Show>
      <div class="rb-card">{props.children}</div>
    </section>
  )
}

function Notice(props: { text: string; retry?: () => void }) {
  const t = useT()

  return (
    <div class="rb-card rb-pad openrho-panel-actions" role="alert">
      <span class="rb-grow">{props.text}</span>
      <Show when={props.retry}>
        <button class="rb-btn rb-small" type="button" onClick={() => props.retry?.()}>
          {t("openrho.panel.retry")}
        </button>
      </Show>
    </div>
  )
}

/** Asks for the RHOBEAR sign-in with the button that does it; `text` says what signing in is for here. */
function SignedOut(props: { text: string }) {
  return (
    <div class="rb-card rb-pad openrho-panel-actions" data-component="openrho-signed-out">
      <span class="rb-grow">{props.text}</span>
      <SignInButton />
    </div>
  )
}

function Loading() {
  const t = useT()

  return (
    <p class="rb-note" role="status">
      {t("openrho.panel.loading")}
    </p>
  )
}

function Outbound() {
  return <span aria-hidden="true"> ↗</span>
}

function useCopy() {
  const platform = usePlatform()
  const t = useT()
  const [message, setMessage] = createSignal("")

  const copy = async (value: string) => {
    try {
      if (platform.writeClipboardText) await platform.writeClipboardText(value)
      else await navigator.clipboard.writeText(value)
      setMessage(t("openrho.panel.copied"))
    } catch {
      setMessage(t("openrho.panel.copyFailed"))
    }
  }

  return { copy, message }
}

/** This computer's service: it holds the RHOBEAR sign-in and makes every account call. */
function LocalAccount(props: ParentProps) {
  const servers = useServers()
  const global = useGlobal()
  const t = useT()
  const local = () => servers.list.find((conn) => servers.current(conn))

  return (
    <Show when={local()} keyed fallback={<Notice text={t("openrho.panel.offline")} />}>
      {(conn) => (
        <Show
          when={global.serverCtx(ServerConnection.key(conn))}
          fallback={
            <Show when={global.serverSignedOut(ServerConnection.key(conn))} fallback={<Loading />}>
              <Notice text={t("openrho.panel.locked")} />
            </Show>
          }
        >
          <ServerProvider conn={conn} signedOut={<Notice text={t("openrho.panel.locked")} />}>
            {props.children}
          </ServerProvider>
        </Show>
      )}
    </Show>
  )
}

function useRhobear() {
  return useServerSDK().api.experimental.rhobear
}

/** A read of the account, where null means signed out. */
function Account<V>(props: {
  read: V | null | undefined
  error: unknown
  failed: string
  retry: () => void
  /** What this part of the account shows with nobody signed in. */
  signedOut: JSX.Element
  children: (value: V) => JSX.Element
}) {
  return (
    <Show when={!props.error} fallback={<Notice text={props.failed} retry={props.retry} />}>
      <Show when={props.read !== undefined} fallback={<Loading />}>
        <Show when={props.read} fallback={props.signedOut}>
          {(value) => <>{props.children(value())}</>}
        </Show>
      </Show>
    </Show>
  )
}

// API keys: the person's own keys and the models that run here. Nothing on this page needs an account.
function YourKeys() {
  const t = useT()
  const language = useLanguage()
  const command = useCommand()
  const connect = useConnect()
  const integrations = useIntegrations(() => undefined)
  const refused = useRefused()

  const connected = () =>
    integrations
      .list()
      .filter((row) => row.metadata?.source !== "mcp" && row.id !== RHOBEAR && row.connections.length > 0)

  const how = (row: ReturnType<typeof connected>[number]) =>
    row.connections
      .map((item) =>
        item.type === "env" ? t("openrho.keys.yours.env", { name: item.name }) : t(`openrho.keys.yours.${item.method}`),
      )
      .filter((text, at, all) => all.indexOf(text) === at)
      .join(" · ")

  return (
    <>
      <p class="rb-note">{t("openrho.keys.yours.intro")}</p>
      <PasteKey class="rb-card rb-pad" onBusy={(busy) => (busy ? undefined : void refused.refetch())} />
      <Group title={t("openrho.keys.yours")}>
        <For each={connected()} fallback={<p class="rb-pad rb-note">{t("openrho.keys.yours.none")}</p>}>
          {(row) => (
            <Row icon={keyIcon} title={row.name} detail={how(row)}>
              <Show when={refused.reason(row.id)}>
                {(reason) => <span class="rb-tag">{language.t(`openrho.refused.${reason()}`)}</span>}
              </Show>
            </Row>
          )}
        </For>
      </Group>
      <Show when={connect.failed()}>
        <Notice text={t("openrho.signIn.failed")} />
      </Show>
      <div class="openrho-panel-actions">
        <button class="rb-btn" type="button" onClick={() => connect.open()}>
          {t("openrho.signIn.other")}
        </button>
        <button class="rb-btn" type="button" onClick={() => command.trigger("settings.open")}>
          {t("openrho.keys.yours.manage")}
        </button>
      </div>
      <LocalModels />
    </>
  )
}

// Models (builds-3): credit, then keys, the catalog's models, and usage.
type Model = Provider["models"][string]

type Rhobear = ReturnType<typeof useRhobear>

// Keys whose secret nobody saw, by id, until a revoke of each goes through. They outlive the panel: one notice names
// them, and its Revoke again retries every one. Two keys may share a name, so the id is what keeps them apart. Each
// keeps the account that made it, which alone can revoke it or show it gone; `elsewhere` while another is signed in.
type UnseenKey = { readonly label: string; readonly account: string; readonly elsewhere: boolean }

const unseenKeys = new Map<string, UnseenKey>()

const revoking = new Set<string>()

let unseenNotice: number | undefined

// Whether the key is gone: its own account revoked it now, or that account's whole list no longer has it (a revoke
// whose answer was lost, or one made by hand since). Another account's answer, a signed-out or failed list, or a list
// that is not the whole account (a key core could not read) proves nothing.
async function revokeUnseen(rhobear: Rhobear, keyID: string, account: string) {
  const result = await rhobear.keys.revoke({ keyID, account }).catch(() => undefined)

  if (result?.revoked) return "gone"

  if (result?.otherAccount) return "elsewhere"
  const list = await rhobear.keys.list().catch(() => undefined)

  if (list && list.account !== account) return "elsewhere"

  return list?.complete && list.keys.every((key) => key.id !== keyID) ? "gone" : "kept"
}

function discardUnseen(rhobear: Rhobear, t: T, keyID: string, key: Omit<UnseenKey, "elsewhere">) {
  unseenKeys.set(keyID, { ...key, elsewhere: false })

  if (revoking.has(keyID)) return
  revoking.add(keyID)
  void revokeUnseen(rhobear, keyID, key.account).then((outcome) => {
    revoking.delete(keyID)

    if (outcome === "gone") {
      unseenKeys.delete(keyID)
      keyRevoked()
    }

    if (outcome === "elsewhere") unseenKeys.set(keyID, { ...key, elsewhere: true })

    if (revoking.size === 0) showUnseen(rhobear, t)
  })
}

function showUnseen(rhobear: Rhobear, t: T) {
  if (unseenNotice !== undefined) toaster.dismiss(unseenNotice)
  unseenNotice = undefined
  const keys = [...unseenKeys.values()]
  const labels = keys.map((key) => key.label)

  if (labels.length === 0) return
  unseenNotice = showToast({
    variant: "error",
    persistent: true,
    title:
      labels.length === 1
        ? t("openrho.keys.unseen.failed", { label: labels[0] })
        : t("openrho.keys.unseen.failedMany", { count: labels.length }),
    description: t(keys.some((key) => key.elsewhere) ? "openrho.keys.unseen.elsewhere" : "openrho.keys.unseen.detail"),
    actions: [
      {
        label: t("openrho.keys.unseen.retry"),
        onClick: () => [...unseenKeys].forEach(([id, key]) => discardUnseen(rhobear, t, id, key)),
      },
    ],
  })
}

function ApiPanel() {
  const t = useT()
  const platform = usePlatform()
  const rhobear = useRhobear()
  const [tab, setTab] = createSignal<"models" | "keys" | "usage">("models")
  const [browsing, setBrowsing] = createSignal(false)
  const [credit, creditActions] = createResource(() => rhobear.credit())
  const [keys, keyActions] = createResource(() => rhobear.keys.list())
  // Signing in or out under the open panel shows the new account.
  onAccountChange(() => {
    void creditActions.refetch()
    void keyActions.refetch()
  })
  // A key nobody saw that is revoked while the panel is open leaves its list.
  createEffect(on(keysRevoked, () => void keyActions.refetch(), { defer: true }))
  // A new key's secret is shown once, so it lives here: looking at another tab keeps it; closing the panel forgets it.
  const [created, setCreated] = createSignal<Created>()
  // Making a key is the panel's too, since the cloud may answer while another tab is open. Until the secret is put
  // away (Done), no other key is made over it.
  const [making, setMaking] = createSignal(false)
  const [makeError, setMakeError] = createSignal("")

  // The key whose secret the Keys tab has shown. A key nobody saw is revoked: one the cloud makes after the panel
  // closed, or one made while another tab was open and never looked at before the panel closed.
  let seen: string | undefined
  let open = true
  createEffect(() => {
    const key = created()

    if (key && tab() === "keys") seen = key.id
  })
  onCleanup(() => {
    open = false
    const key = created()

    if (key && seen !== key.id) discardUnseen(rhobear, t, key.id, key)
  })

  const make = async (label: string) => {
    if (making() || created()) return false
    setMaking(true)
    setMakeError("")

    try {
      const result = await rhobear.keys.create({ label })

      if (!open) {
        if (result) discardUnseen(rhobear, t, result.id, { label, account: result.account })

        return false
      }

      if (!result) {
        setMakeError(t("openrho.panel.signedOut"))

        return false
      }

      setCreated({ id: result.id, label, token: result.token, baseUrl: result.baseUrl, account: result.account })

      return true
    } catch {
      if (open) setMakeError(t("openrho.keys.failed.create"))

      return false
    } finally {
      if (open) {
        setMaking(false)
        void keyActions.refetch()
      }
    }
  }

  // A resource throws its error when read, so a failed credit read is no amount rather than a broken Usage tab.
  const amount = () => {
    const value = credit.error ? undefined : credit()

    return value ? money(value.balanceUsd) : undefined
  }

  const signedOut = () => !credit.error && credit.latest === null

  return (
    <Show when={!signedOut()} fallback={<ApiSignedOut browsing={browsing()} browse={() => setBrowsing(true)} />}>
      <section class="openrho-panel-group">
        <span class="rb-label">{t("openrho.api.credit")}</span>
        <Show when={!credit.error && !(credit.latest && !amount())}>
          <strong class="rb-big" role="status">
            {amount() ?? t("openrho.panel.loading")}
          </strong>
        </Show>
      </section>
      <Show when={credit.error || (credit.latest && !amount())}>
        <Notice text={t("openrho.api.creditFailed")} retry={() => void creditActions.refetch()} />
      </Show>
      <div class="openrho-panel-actions openrho-two">
        <button class="rb-btn rb-primary" type="button" onClick={() => platform.openExternal(API_URL)}>
          {t("openrho.api.add")}
          <Outbound />
        </button>
        <button class="rb-btn" type="button" onClick={() => setTab("usage")}>
          {t("openrho.api.usage")}
        </button>
      </div>
      <p class="rb-note">{t("openrho.api.bought")}</p>
      <nav class="rb-seg openrho-panel-segments" aria-label={t("openrho.api.tabs")}>
        <For each={["models", "keys", "usage"] as const}>
          {(item) => (
            <button
              type="button"
              aria-pressed={tab() === item}
              classList={{ "rb-on": tab() === item }}
              onClick={() => setTab(item)}
            >
              {t(`openrho.api.tab.${item}`)}
            </button>
          )}
        </For>
      </nav>
      <Switch>
        <Match when={tab() === "keys"}>
          <Keys
            keys={keys()}
            error={keys.error}
            refetch={() => void keyActions.refetch()}
            created={created()}
            setCreated={setCreated}
            make={make}
            making={making()}
            makeError={makeError()}
          />
        </Match>
        <Match when={tab() === "models"}>
          <Models />
        </Match>
        <Match when={tab() === "usage"}>
          <Account
            read={keys()}
            error={keys.error}
            failed={t("openrho.keys.failed.list")}
            retry={() => void keyActions.refetch()}
            signedOut={<SignedOut text={t("openrho.keys.signedOut")} />}
          >
            {(list) => <Usage keys={list.keys} credit={amount()} />}
          </Account>
        </Match>
      </Switch>
    </Show>
  )
}

/** Nobody signed in: the balance is nothing, credit can be bought, and every model and its price can be read. */
function ApiSignedOut(props: { browsing: boolean; browse: () => void }) {
  const t = useT()
  const platform = usePlatform()

  return (
    <>
      <section class="openrho-panel-group">
        <span class="rb-label">{t("openrho.api.credit")}</span>
        <strong class="rb-big" role="status">
          {money(0)}
        </strong>
      </section>
      <div class="openrho-panel-actions" role="group" aria-label={t("openrho.api.add")}>
        <For each={TOP_UPS}>
          {(amount) => (
            <button
              class="rb-btn"
              type="button"
              aria-label={t("openrho.api.addAmount", { amount: `$${amount}` })}
              onClick={() => platform.openExternal(`${API_URL}?amount=${amount}`)}
            >
              ${amount}
              <Outbound />
            </button>
          )}
        </For>
        <button class="rb-btn" type="button" onClick={() => platform.openExternal(API_URL)}>
          {t("openrho.api.other")}
          <Outbound />
        </button>
      </div>
      <p class="rb-note">{t("openrho.api.bought")}</p>
      <Show
        when={props.browsing}
        fallback={
          <button class="rb-btn rb-primary rb-wide" type="button" onClick={() => props.browse()}>
            {t("openrho.api.seeModels")}
          </button>
        }
      >
        <ModelPrices />
      </Show>
      <SignedOut text={t("openrho.api.signedOut")} />
    </>
  )
}

/** The public price list, for anyone. A row opens the model's page. */
function ModelPrices() {
  const t = useT()
  const platform = usePlatform()
  const [query, setQuery] = createSignal("")
  const [models, actions] = createResource(() => readPrices(platform.fetch ?? fetch))

  const filtered = () =>
    (models() ?? []).filter((model) =>
      `${model.name} ${model.maker} ${model.id}`.toLowerCase().includes(query().trim().toLowerCase()),
    )

  const tokens = (model: PricedModel) =>
    model.inputPerM !== null && model.outputPerM !== null
      ? `${money(model.inputPerM, 6)} · ${money(model.outputPerM, 6)}`
      : undefined

  const each = (model: PricedModel) => (model.unitPrice === null ? undefined : money(model.unitPrice, 6))

  return (
    <Show
      when={!models.error}
      fallback={
        <>
          <Notice text={t("openrho.models.failed")} retry={() => void actions.refetch()} />
          <button class="rb-btn" type="button" onClick={() => platform.openExternal(`${API_URL}?type=text`)}>
            {t("openrho.models.web")}
            <Outbound />
          </button>
        </>
      }
    >
      <Show when={models()} fallback={<Loading />}>
        <input
          class="rb-field"
          type="search"
          aria-label={t("openrho.models.find")}
          placeholder={t("openrho.models.find")}
          value={query()}
          onInput={(event) => setQuery(event.currentTarget.value)}
        />
        <Group title={t("openrho.models.all", { count: filtered().length })}>
          <For each={filtered()} fallback={<p class="rb-pad rb-note">{t("openrho.models.none")}</p>}>
            {(model) => (
              <Row
                letter={model.name.slice(0, 1)}
                title={model.name}
                detail={model.maker}
                onClick={() => platform.openExternal(modelPage(model.id))}
                label={t("openrho.panel.details", { name: model.name })}
              >
                <div class="openrho-price">
                  <b>{tokens(model) ?? each(model) ?? t("openrho.models.unpriced")}</b>
                  <Show when={tokens(model) ?? each(model)}>
                    <small>
                      {tokens(model) ? t("openrho.models.price") : t("openrho.models.each", { unit: model.unit ?? "" })}
                    </small>
                  </Show>
                </div>
              </Row>
            )}
          </For>
        </Group>
      </Show>
    </Show>
  )
}

type KeyList = { keys: readonly { id: string; label: string; createdAt: string; lastUsedAt?: string; app: boolean }[] }

type Created = { id: string; label: string; token: string; baseUrl: string; account: string }

function Keys(props: {
  keys: KeyList | null | undefined
  error: unknown
  refetch: () => void
  created: Created | undefined
  setCreated: (key: Created | undefined) => void
  make: (label: string) => Promise<boolean>
  making: boolean
  makeError: string
}) {
  const t = useT()
  const language = useLanguage()
  const rhobear = useRhobear()
  const providers = useProviders(() => undefined)
  const clipboard = useCopy()
  const [naming, setNaming] = createSignal(false)
  const [name, setName] = createSignal("")
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal("")
  const [confirm, setConfirm] = createSignal<string>()
  const created = () => props.created
  const setCreated = props.setCreated
  let alive = true
  onCleanup(() => {
    alive = false
  })
  const provider = () => providers.all().get("rhobear")

  const base = () => created()?.baseUrl ?? Option.getOrUndefined(decodeString(provider()?.options.baseURL))
  // The first call uses whichever model the account's catalog lists first: nothing here names a model.

  const model = () => Object.values(provider()?.models ?? {})[0]?.api.id

  const create = async () => {
    const label = name().trim()

    if (busy() || !label) return
    setError("")

    if (!(await props.make(label)) || !alive) return
    setName("")
    setNaming(false)
  }

  const revoke = async (id: string) => {
    if (busy()) return
    setBusy(true)
    setError("")

    try {
      const result = await rhobear.keys.revoke({ keyID: id })

      if (!alive) return

      if (result === null) setError(t("openrho.panel.signedOut"))
      else if (!result.revoked) setError(t("openrho.keys.failed.revoke"))
      setConfirm(undefined)
      props.refetch()
    } catch {
      if (alive) setError(t("openrho.keys.failed.revoke"))
    } finally {
      if (alive) setBusy(false)
    }
  }

  const curl = (key: Created) =>
    [
      `curl ${key.baseUrl}/chat/completions \\`,
      `  -H "Authorization: Bearer $RHOBEAR_API_KEY" \\`,
      `  -H "Content-Type: application/json" \\`,
      `  -d '{"model": "${model() ?? "MODEL_ID"}",`,
      `       "messages": [{"role": "user", "content": "Hi"}]}'`,
    ].join("\n")

  return (
    <>
      <Show when={error() || props.makeError}>
        <Notice text={error() || props.makeError} />
      </Show>
      <Show when={created()}>
        {(key) => (
          <section class="rb-card rb-pad openrho-panel-group openrho-new-key" aria-label={t("openrho.keys.made")}>
            <div class="rb-row">
              <img class="rb-ic" src={keyIcon} alt="" />
              <div class="rb-grow openrho-row-copy">
                <b>{t("openrho.keys.made")}</b>
                <small>{key().label}</small>
              </div>
            </div>
            <p class="rb-note">{t("openrho.keys.once")}</p>
            <code class="rb-mono openrho-panel-code openrho-secret">{key().token}</code>
            <div class="openrho-panel-actions openrho-two">
              <button class="rb-btn rb-primary" type="button" onClick={() => void clipboard.copy(key().token)}>
                {t("openrho.keys.copy")}
              </button>
              <button class="rb-btn" type="button" onClick={() => setCreated(undefined)}>
                {t("openrho.keys.done")}
              </button>
            </div>
            <span class="rb-label">{t("openrho.keys.first")}</span>
            <pre class="rb-codeblock openrho-curl">{curl(key())}</pre>
          </section>
        )}
      </Show>
      <Account
        read={props.keys}
        error={props.error}
        failed={t("openrho.keys.failed.list")}
        retry={props.refetch}
        signedOut={<SignedOut text={t("openrho.keys.signedOut")} />}
      >
        {(list) => (
          <>
            <Group>
              <For each={list.keys} fallback={<p class="rb-pad rb-note">{t("openrho.keys.empty")}</p>}>
                {(key) => {
                  const detail = () => keyDetail(key, Date.now(), language.intl())

                  return (
                    <Row
                      icon={keyIcon}
                      title={key.label || t("openrho.keys.untitled")}
                      detail={t(detail().key, detail().params)}
                    >
                      <Show when={!key.app} fallback={<span class="rb-tag rb-violet">{t("openrho.keys.app")}</span>}>
                        <Show
                          when={confirm() === key.id}
                          fallback={
                            <button
                              class="rb-btn rb-small"
                              type="button"
                              disabled={busy()}
                              onClick={() => setConfirm(key.id)}
                            >
                              {t("openrho.keys.revoke")}
                            </button>
                          }
                        >
                          <button
                            class="rb-btn rb-small rb-danger"
                            type="button"
                            disabled={busy()}
                            onClick={() => void revoke(key.id)}
                          >
                            {t("openrho.keys.confirm")}
                          </button>
                          <button
                            class="rb-btn rb-small"
                            type="button"
                            disabled={busy()}
                            onClick={() => setConfirm(undefined)}
                          >
                            {t("openrho.keys.cancel")}
                          </button>
                        </Show>
                      </Show>
                    </Row>
                  )
                }}
              </For>
            </Group>
            <Show
              when={naming()}
              fallback={
                <div class="openrho-panel-actions">
                  <button
                    class="rb-btn rb-small openrho-new-btn"
                    type="button"
                    disabled={busy() || props.making || !!created() || list.keys.length >= KEY_LIMIT}
                    onClick={() => setNaming(true)}
                  >
                    + {t("openrho.keys.new")}
                  </button>
                  <small class="rb-note rb-grow">
                    {t("openrho.keys.count", { count: list.keys.length, limit: KEY_LIMIT })}
                  </small>
                </div>
              }
            >
              <form
                class="openrho-panel-actions"
                onSubmit={(event) => {
                  event.preventDefault()
                  void create()
                }}
              >
                <input
                  class="rb-field rb-grow"
                  aria-label={t("openrho.keys.name")}
                  placeholder={t("openrho.keys.name")}
                  maxLength={80}
                  disabled={props.making}
                  value={name()}
                  onInput={(event) => setName(event.currentTarget.value)}
                  ref={(el) => queueMicrotask(() => el.focus())}
                />
                <button
                  class="rb-btn rb-primary rb-small"
                  type="submit"
                  disabled={busy() || props.making || !name().trim()}
                >
                  {t("openrho.keys.create")}
                </button>
                <button
                  class="rb-btn rb-small"
                  type="button"
                  onClick={() => {
                    setNaming(false)
                    setName("")
                  }}
                >
                  {t("openrho.keys.cancel")}
                </button>
              </form>
            </Show>
          </>
        )}
      </Account>
      <Show when={base()}>
        {(url) => (
          <div class="rb-card rb-pad openrho-panel-actions">
            <div class="rb-grow openrho-row-copy">
              <small>{t("openrho.keys.base")}</small>
              <div class="rb-mono openrho-panel-code">{url()}</div>
            </div>
            <button class="rb-btn rb-small" type="button" onClick={() => void clipboard.copy(url())}>
              {t("openrho.keys.copyUrl")}
            </button>
          </div>
        )}
      </Show>
      <p role="status" class="rb-note">
        {clipboard.message()}
      </p>
    </>
  )
}

function Usage(props: { keys: KeyList["keys"]; credit?: string }) {
  const t = useT()
  const language = useLanguage()
  const platform = usePlatform()
  const when = (at?: string) => shortDate(at, language.intl(), true) ?? t("openrho.usage.never")

  return (
    <>
      <div class="rb-card rb-pad">
        {/* A credit that could not be read says so above, with Try again; here it is left out. */}
        <Show when={props.credit}>
          {(credit) => (
            <div class="rb-kv">
              <span>{t("openrho.usage.left")}</span>
              <b>{credit()}</b>
            </div>
          )}
        </Show>
        <div class="rb-kv">
          <span>{t("openrho.usage.keys")}</span>
          <b>{t("openrho.usage.keyCount", { count: props.keys.length, limit: KEY_LIMIT })}</b>
        </div>
      </div>
      <Group title={t("openrho.usage.lastUsed")}>
        <For each={props.keys}>
          {(key) => (
            <Row icon={keyIcon} title={key.label || t("openrho.keys.untitled")}>
              <small class="rb-muted">{when(key.lastUsedAt)}</small>
            </Row>
          )}
        </For>
      </Group>
      <div class="openrho-panel-actions">
        <p class="rb-note rb-grow">{t("openrho.usage.month")}</p>
        <button class="rb-btn rb-small" type="button" onClick={() => platform.openExternal(API_URL)}>
          {t("openrho.usage.open")}
          <Outbound />
        </button>
      </div>
    </>
  )
}

function Models() {
  const t = useT()
  const providers = useProviders(() => undefined)
  const sdk = useServerSDK()
  const clipboard = useCopy()
  const [query, setQuery] = createSignal("")
  // The live catalog says only whether a model sees pictures (core/src/rho/models.ts), so that is the one filter.
  const [filter, setFilter] = createSignal<"all" | "pictures">("all")
  const [selected, setSelected] = createSignal<string>()
  const models = () => Object.values(providers.all().get("rhobear")?.models ?? {})

  const match = (m: Model, kind: ReturnType<typeof filter>) => kind === "all" || m.capabilities.input.image

  const filtered = () =>
    models().filter(
      (m) => match(m, filter()) && (m.name + " " + m.api.id).toLowerCase().includes(query().trim().toLowerCase()),
    )

  const detail = () => models().find((m) => m.id === selected())
  const price = (amount: number) => money(amount, 6) ?? t("openrho.models.unpriced")
  // The app fills a price the catalog left out with zeros, so a model at zero both ways shows no price rather than
  // looking free.
  const priced = (m: Model) => m.cost.input > 0 || m.cost.output > 0
  const shown = (m: Model, amount: number) => (priced(m) ? price(amount) : t("openrho.models.unpriced"))

  return (
    <Show when={sdk.connection.status() === "connected"} fallback={<Notice text={t("openrho.models.offline")} />}>
      <Show when={providers.ready()} fallback={<Loading />}>
        <Show
          when={detail()}
          fallback={
            <>
              <input
                class="rb-field"
                type="search"
                aria-label={t("openrho.models.find")}
                placeholder={t("openrho.models.find")}
                value={query()}
                onInput={(e) => setQuery(e.currentTarget.value)}
              />
              <div class="openrho-panel-actions">
                <For each={["all", "pictures"] as const}>
                  {(kind) => (
                    <button
                      class="rb-chip"
                      type="button"
                      aria-pressed={filter() === kind}
                      classList={{ "rb-on": filter() === kind }}
                      onClick={() => setFilter(kind)}
                    >
                      {t(`openrho.models.${kind}`, { count: models().filter((m) => match(m, kind)).length })}
                    </button>
                  )}
                </For>
              </div>
              <Group>
                <For each={filtered()} fallback={<p class="rb-pad rb-note">{t("openrho.models.none")}</p>}>
                  {(m) => (
                    <Row
                      letter={m.name.slice(0, 1)}
                      title={m.name}
                      detail={m.api.id}
                      onClick={() => setSelected(m.id)}
                      label={t("openrho.panel.details", { name: m.name })}
                    >
                      <div class="openrho-price">
                        <b>
                          {priced(m)
                            ? `${price(m.cost.input)} · ${price(m.cost.output)}`
                            : t("openrho.models.unpriced")}
                        </b>
                        <Show when={priced(m)}>
                          <small>{t("openrho.models.price")}</small>
                        </Show>
                      </div>
                    </Row>
                  )}
                </For>
              </Group>
            </>
          }
        >
          {(m) => (
            <>
              <button
                class="rb-btn rb-plain rb-small openrho-back"
                type="button"
                onClick={() => setSelected(undefined)}
              >
                ‹ {t("openrho.models.back")}
              </button>
              <div class="rb-row openrho-model-head">
                <span class="rb-avatar" aria-hidden="true">
                  {m().name.slice(0, 1)}
                </span>
                <h2 class="rb-title">{m().name}</h2>
              </div>
              <div class="rb-card rb-pad openrho-prices">
                <div class="openrho-prices-row">
                  <div>
                    <small>{t("openrho.models.input")}</small>
                    <b>{shown(m(), m().cost.input)}</b>
                  </div>
                  <div>
                    <small>{t("openrho.models.output")}</small>
                    <b>{shown(m(), m().cost.output)}</b>
                  </div>
                </div>
                <small class="openrho-prices-note">{t("openrho.models.per")}</small>
              </div>
              <div class="rb-card rb-pad">
                <div class="rb-kv">
                  <span>{t("openrho.models.pictures.row")}</span>
                  <b>{t(m().capabilities.input.image ? "openrho.models.yes" : "openrho.models.no")}</b>
                </div>
                <div class="rb-kv">
                  <span>{t("openrho.models.tools.row")}</span>
                  <b>{t(m().capabilities.toolcall ? "openrho.models.yes" : "openrho.models.no")}</b>
                </div>
              </div>
              <div class="rb-card rb-pad openrho-panel-actions">
                <div class="rb-grow openrho-row-copy">
                  <small>{t("openrho.models.id")}</small>
                  <div class="rb-mono openrho-panel-code">{m().api.id}</div>
                </div>
                <button class="rb-btn rb-small" type="button" onClick={() => void clipboard.copy(m().api.id)}>
                  {t("openrho.models.copyId")}
                </button>
              </div>
              <p class="rb-note" role="status">
                {clipboard.message()}
              </p>
            </>
          )}
        </Show>
      </Show>
    </Show>
  )
}

const PRODUCT_ICONS = new Map(
  Object.entries({
    forge: forgeIcon,
    imagine: imagineIcon,
    search: searchIcon,
    sight: visionIcon,
    vision: visionIcon,
    world: worldIcon,
    teams: teamsIcon,
    reviews: reviewsIcon,
    voice: voiceIcon,
    spaces: serverIcon,
  }),
)

// MCPs (builds-4-3/4/5): the account's plan and calls, then the MCP servers set up on this computer.
function Mcps() {
  const t = useT()
  const language = useLanguage()
  const platform = usePlatform()
  const rhobear = useRhobear()
  const [usage, actions] = createResource(() => rhobear.mcp())
  onAccountChange(() => void actions.refetch())
  const date = (at?: string) => shortDate(at, language.intl())

  return (
    <>
      <Account
        read={usage()}
        error={usage.error}
        failed={t("openrho.mcp.failed")}
        retry={() => void actions.refetch()}
        signedOut={<SignedOut text={t("openrho.mcp.signedOut")} />}
      >
        {(mcp) => (
          <>
            <Show when={!mcp.pack || mcp.pack.left <= 0}>
              <section class="rb-out rb-pad openrho-panel-group" data-component="openrho-mcp-out">
                <div class="rb-row">
                  <img class="rb-ic" src={plugIcon} alt="" />
                  <div class="rb-grow openrho-row-copy">
                    <b>{t(mcp.pack ? "openrho.mcp.out.title" : "openrho.mcp.none.title")}</b>
                    <small>{t(mcp.pack ? "openrho.mcp.out.body" : "openrho.mcp.none.body")}</small>
                  </div>
                </div>
                <div class="openrho-panel-actions openrho-two">
                  <button
                    class="rb-btn rb-primary rb-small"
                    type="button"
                    onClick={() => platform.openExternal(MCP_PLANS_URL)}
                  >
                    {t("openrho.mcp.plans")}
                    <Outbound />
                  </button>
                  <button class="rb-btn rb-small" type="button" onClick={() => void actions.refetch()}>
                    {t("openrho.panel.retry")}
                  </button>
                </div>
              </section>
            </Show>
            <Show when={mcp.pack}>
              {(pack) => (
                <section class="openrho-panel-group">
                  <div class="openrho-group-head">
                    <span class="rb-label">{pack().label}</span>
                    <Show when={date(mcp.periodEnd)}>
                      {(end) => (
                        <small class="rb-muted">
                          {t(pack().renews ? "openrho.mcp.renews" : "openrho.mcp.ends", { date: end() })}
                        </small>
                      )}
                    </Show>
                  </div>
                  <div class="openrho-panel-actions">
                    <strong class="rb-big">{pack().used.toLocaleString(language.intl())}</strong>
                    <span class="rb-muted">
                      {t("openrho.mcp.calls", { count: pack().calls.toLocaleString(language.intl()) })}
                    </span>
                  </div>
                  <div
                    class="rb-meter"
                    classList={{ "rb-amber": pack().left <= 0 }}
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={usagePercent(pack().used, pack().calls)}
                  >
                    <i style={{ width: usagePercent(pack().used, pack().calls) + "%" }} />
                  </div>
                </section>
              )}
            </Show>
            <Group title={t("openrho.mcp.account")}>
              <For each={mcpProducts(mcp.tools)} fallback={<p class="rb-pad rb-note">{t("openrho.mcp.noCalls")}</p>}>
                {(item) => (
                  <Row
                    icon={PRODUCT_ICONS.get(item.product) ?? plugIcon}
                    title={product(item.product)}
                    detail={t.count("openrho.mcp.tools", item.tools)}
                  >
                    <div class="openrho-price">
                      <b>{t.count("openrho.mcp.toolCalls", item.calls)}</b>
                      <small>{t(mcpBucket(item.bucket))}</small>
                    </div>
                  </Row>
                )}
              </For>
            </Group>
          </>
        )}
      </Account>
      <McpConnections />
    </>
  )
}

function McpConnections() {
  const t = useT()
  const data = useData()
  const sdk = useServerSDK()
  const controller = useMcpController()
  const ref = () => ({ directory: controller.directory() })
  const [error, setError] = createSignal("")
  const [busy, setBusy] = createSignal<string>()
  const [loading, setLoading] = createSignal(false)
  const list = () => data.location.mcp.server.list(ref())
  let generation = 0
  onCleanup(() => {
    generation++
  })

  const load = async () => {
    const id = ++generation
    setLoading(true)
    setError("")

    try {
      await data.location.mcp.server.sync(ref())
    } catch {
      if (generation === id) setError(t("openrho.mcp.local.failed"))
    } finally {
      if (generation === id) setLoading(false)
    }
  }

  createEffect(() => {
    if (sdk.connection.status() === "connected") void load()
  })

  const toggle = async (
    name: string,
    enabled: boolean,
    status: Parameters<ReturnType<typeof controller.controller>["toggle"]>[2],
  ) => {
    if (busy()) return
    setBusy(name)
    setError("")

    try {
      if (!(await controller.controller().toggle(name, enabled, status))) setError(t("openrho.mcp.local.toggleFailed"))
    } catch {
      setError(t("openrho.mcp.local.toggleFailed"))
    } finally {
      setBusy(undefined)
    }
  }

  return (
    <>
      <Show when={error()}>
        <Notice text={error()} retry={() => void load()} />
      </Show>
      <Show when={sdk.connection.status() === "connected"} fallback={<Notice text={t("openrho.panel.offline")} />}>
        <Show
          when={list() !== undefined}
          fallback={
            <Show when={loading()}>
              <Loading />
            </Show>
          }
        >
          <Group title={t("openrho.mcp.local")}>
            <For each={list()} fallback={<p class="rb-pad rb-note">{t("openrho.mcp.local.empty")}</p>}>
              {(item) => (
                <Row icon={plugIcon} title={item.name}>
                  <Tag status={mcpStatus(item.status.status)} />
                  <button
                    class="rb-btn rb-small"
                    type="button"
                    disabled={!!busy() || item.status.status === "pending"}
                    onClick={() => void toggle(item.name, item.status.status !== "connected", item.status.status)}
                  >
                    {busy() === item.name
                      ? t("openrho.mcp.working")
                      : t(item.status.status === "connected" ? "openrho.mcp.remove" : "openrho.mcp.add")}
                  </button>
                </Row>
              )}
            </For>
          </Group>
          <div class="openrho-panel-actions">
            <p class="rb-note rb-grow">{t("openrho.mcp.local.note")}</p>
            <button class="rb-btn rb-small" type="button" disabled={loading() || !!busy()} onClick={() => void load()}>
              {t("openrho.mcp.refresh")}
            </button>
          </div>
        </Show>
      </Show>
    </>
  )
}

// Servers (builds-4-1/2): what the account rents from RHOBEAR. Machines connected by hand are under Machines.
function Servers() {
  const t = useT()
  const language = useLanguage()
  const openMarketplace = useServerMarketplace()
  const rhobear = useRhobear()
  const [servers, actions] = createResource(() => rhobear.servers())
  onAccountChange(() => void actions.refetch())
  const date = (at?: string) => shortDate(at, language.intl())
  const title = (tier: string) => tier.slice(0, 1).toUpperCase() + tier.slice(1)

  return (
    <Account
      read={servers()}
      error={servers.error}
      failed={t("openrho.servers.failed")}
      retry={() => void actions.refetch()}
      signedOut={
        <>
          <ServerOffers />
          <SignedOut text={t("openrho.servers.signedOut")} />
        </>
      }
    >
      {(list) => (
        <Show
          when={list.servers.length}
          fallback={
            <div class="rb-empty openrho-empty-hero">
              <img class="rb-ic" src={serverIcon} alt="" />
              <h2>{t("openrho.servers.none.title")}</h2>
              <p>{t("openrho.servers.none.body")}</p>
              <button class="rb-btn rb-primary" type="button" onClick={openMarketplace}>
                {t("openrho.servers.see")}
              </button>
            </div>
          }
        >
          <Group title={t("openrho.servers.yours")}>
            <For each={list.servers}>
              {(server) => (
                <Row
                  icon={serverIcon}
                  title={title(server.tier)}
                  detail={date(server.createdAt) && t("openrho.servers.since", { date: date(server.createdAt)! })}
                >
                  <Tag status={serverStatus(server.status)} />
                </Row>
              )}
            </For>
          </Group>
          <p class="rb-note">{t("openrho.servers.note")}</p>
          <div class="openrho-panel-actions">
            <button class="rb-btn" type="button" onClick={openMarketplace}>
              {t("openrho.servers.rent")}
            </button>
          </div>
        </Show>
      )}
    </Account>
  )
}

const OFFERS = 6

/** The cheapest servers that can be ordered now, each with its price and Buy; no account needed to look or to buy. */
function ServerOffers() {
  const t = useT()
  const language = useLanguage()
  const platform = usePlatform()
  const openMarketplace = useServerMarketplace()

  const [offers, actions] = createResource(async () => {
    const response = await (platform.fetch ?? fetch)(new URL("/v1/servers/catalog", SERVERS_URL), {
      credentials: "omit",
      signal: AbortSignal.timeout(15_000),
    })

    const catalog = response.ok ? Option.getOrUndefined(decodeCatalog(await response.json())) : undefined

    if (!catalog) throw new Error("The server catalog could not be read")

    return catalogOffers(catalog)
      .filter(canBuy)
      .toSorted((a, b) => a.priceMonthly - b.priceMonthly)
      .slice(0, OFFERS)
  })

  return (
    <Show
      when={!offers.error}
      fallback={<Notice text={t("openrho.market.failed")} retry={() => void actions.refetch()} />}
    >
      <Show when={offers()} fallback={<Loading />}>
        {(rows) => (
          <Group title={t("openrho.servers.offers")}>
            <For each={rows()} fallback={<p class="rb-pad rb-note">{t("openrho.market.empty")}</p>}>
              {(row) => (
                <Row
                  icon={serverIcon}
                  title={`${row.vcpu.toLocaleString(language.intl())} vCPU · ${gigabytes(row.memoryGb)}`}
                  detail={`${row.city}, ${row.countryCode}`}
                >
                  <div class="openrho-price">
                    <b>{money(row.priceMonthly)}</b>
                    <small>{t("openrho.market.month")}</small>
                  </div>
                  <button
                    class="rb-btn rb-small"
                    type="button"
                    aria-label={t("openrho.servers.buyOne", { price: money(row.priceMonthly) ?? "" })}
                    onClick={() => platform.openExternal(`${SERVERS_URL}?server=${encodeURIComponent(row.id)}`)}
                  >
                    {t("openrho.market.buy")}
                    <Outbound />
                  </button>
                </Row>
              )}
            </For>
          </Group>
        )}
      </Show>
      <button class="rb-btn" type="button" onClick={openMarketplace}>
        {t("openrho.servers.all")}
      </button>
    </Show>
  )
}

// This computer as one of the RHOBEAR account's computers, so the phone app can reach it through the relay.
function ThisComputer() {
  const t = useT()
  const rhobear = useRhobear()
  const [remote, actions] = createResource(() => rhobear.remote.get())
  const [busy, setBusy] = createSignal(false)
  const [failed, setFailed] = createSignal(false)

  const change = async (run: () => Promise<Remote | null>) => {
    if (busy()) return

    setBusy(true)
    setFailed(false)

    try {
      actions.mutate(await run())
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  // The relay takes a moment to answer after the switch is turned on, so a "checking" status is read again.
  createEffect(() => {
    const read = remote()

    if (!read || remoteStatus(read).key !== "openrho.status.checking") return

    const again = setTimeout(() => void actions.refetch(), 3000)
    onCleanup(() => clearTimeout(again))
  })

  const detail = (read: Remote) =>
    read.removed
      ? t("openrho.remote.removedDetail")
      : !read.enabled
        ? t("openrho.remote.offDetail")
        : read.machine
          ? t("openrho.remote.as", { name: read.machine.name })
          : t("openrho.remote.connecting")

  return (
    <Show when={!remote.error} fallback={<Notice text={t("openrho.remote.failed")} retry={() => void actions.refetch()} />}>
      <Show when={remote() === null}>
        <Group title={t("openrho.remote.title")}>
          <SignedOut text={t("openrho.remote.signedOut")} />
        </Group>
      </Show>
      <Show when={remote()}>
        {(read) => (
          <Group title={t("openrho.remote.title")}>
            <Row icon={machineIcon} title={t("openrho.remote.reachable")} detail={detail(read())}>
              <Tag status={remoteStatus(read())} />
            </Row>
            <div class="rb-pad openrho-panel-actions" data-action="openrho-remote-control">
              <span class="rb-grow">{t("openrho.remote.switch")}</span>
              <Toggle
                checked={read().enabled}
                disabled={busy()}
                onChange={(checked) => void change(() => rhobear.remote.update({ enabled: checked }))}
              />
            </div>
            <Show when={read().machine && read().enabled}>
              <div class="rb-pad openrho-panel-actions">
                <button
                  class="rb-btn rb-small"
                  type="button"
                  disabled={busy()}
                  onClick={() => void change(async () => {
                    const result = await rhobear.remote.remove()

                    // The cloud kept the computer (or could not answer): show the failure instead of quietly staying.
                    if (result && !result.removed) throw new Error("This computer was not removed")

                    return rhobear.remote.get()
                  })}
                >
                  {t("openrho.remote.remove")}
                </button>
              </div>
            </Show>
            <Show when={failed()}>
              <p class="rb-pad rb-note" role="alert">{t("openrho.remote.removeFailed")}</p>
            </Show>
          </Group>
        )}
      </Show>
      <Show when={remote()}>
        <p class="rb-note">{t("openrho.remote.note")}</p>
      </Show>
    </Show>
  )
}

// Agents and Machines (builds-5): the machines this app reaches, as agents (rho on each) or as machines.
function Machines(props: {
  inbox: SessionInbox
  agents: boolean
  navigate: (panel: Panel) => void
  close: () => void
}) {
  const t = useT()
  const registry = useServers()
  const global = useGlobal()
  const dialog = useDialog()
  const command = useCommand()
  const health = (conn: ServerConnection.Any) => global.servers.health[ServerConnection.key(conn)]

  const chats = (conn: ServerConnection.Any) =>
    props.inbox.entries().filter((entry) => entry.server === ServerConnection.key(conn))

  const connected = () => registry.list.filter((conn) => health(conn)?.type === "healthy").length
  const [retrying, setRetrying] = createSignal(false)
  const [failed, setFailed] = createSignal(false)

  const retry = async () => {
    if (retrying()) return
    setRetrying(true)
    setFailed(false)

    try {
      await global.servers.retry()
    } catch {
      setFailed(true)
    } finally {
      setRetrying(false)
    }
  }

  const [selected, setSelected] = createSignal<ServerConnection.Key>()
  const detail = () => registry.list.find((conn) => ServerConnection.key(conn) === selected())
  const add = () => void dialog.push(() => <DialogServer mode="add" />)

  const name = (conn: ServerConnection.Any) =>
    props.agents
      ? t("openrho.agentOn", { agent: t("openrho.agent.rho"), machine: registry.label(conn) })
      : registry.label(conn)

  const note = (conn: ServerConnection.Any) =>
    registry.current(conn) ? t("openrho.machines.this") : t.count("openrho.machines.chats", chats(conn).length)

  return (
    <>
      <Show when={failed()}>
        <Notice text={t("openrho.machines.failed")} retry={() => void retry()} />
      </Show>
      <Show when={registry.hydrated() && (!props.agents || !props.inbox.loading())} fallback={<Loading />}>
        <Show
          when={detail()}
          fallback={
            <>
              <Show when={props.agents}>
                <p class="rb-note">{t("openrho.agents.intro")}</p>
              </Show>
              <Show when={!props.agents}>
                <LocalAccount>
                  <ThisComputer />
                </LocalAccount>
              </Show>
              <Group
                title={props.agents ? t("openrho.agents.yours") : t("openrho.machines.yours", { count: connected() })}
              >
                <For
                  each={registry.list}
                  fallback={
                    <p class="rb-pad rb-note">{t(props.agents ? "openrho.agents.none" : "openrho.machines.none")}</p>
                  }
                >
                  {(conn) => (
                    <Row
                      icon={props.agents ? shellIcon : machineIcon}
                      title={name(conn)}
                      detail={props.agents ? t.count("openrho.agents.chats", chats(conn).length) : note(conn)}
                      label={t("openrho.panel.details", { name: name(conn) })}
                      onClick={() => setSelected(ServerConnection.key(conn))}
                    >
                      <Tag
                        status={
                          props.agents
                            ? agentStatus(
                                health(conn),
                                chats(conn).map((entry) => entry.status),
                              )
                            : machineStatus(health(conn))
                        }
                      />
                    </Row>
                  )}
                </For>
              </Group>
              <Show
                when={props.agents}
                fallback={
                  <div class="openrho-panel-actions">
                    <button class="rb-btn rb-primary rb-grow" type="button" onClick={add}>
                      + {t("openrho.machines.add")}
                    </button>
                    <button class="rb-btn" type="button" disabled={retrying()} onClick={() => void retry()}>
                      {t("openrho.machines.refresh")}
                    </button>
                  </div>
                }
              >
                <Group title={t("openrho.agents.add")}>
                  <Row
                    icon={machineIcon}
                    title={t("openrho.agents.connect")}
                    detail={t("openrho.agents.connect.note")}
                    onClick={add}
                  />
                  <Row
                    icon={serverIcon}
                    title={t("openrho.agents.server")}
                    detail={t("openrho.agents.server.note")}
                    onClick={() => props.navigate("servers")}
                  />
                </Group>
              </Show>
            </>
          }
        >
          {(conn) => (
            <>
              <button
                class="rb-btn rb-plain rb-small openrho-back"
                type="button"
                onClick={() => setSelected(undefined)}
              >
                ‹ {t(props.agents ? "openrho.machines.back.agents" : "openrho.machines.back.machines")}
              </button>
              <div class="rb-row openrho-model-head">
                <img class="rb-ic openrho-head-ic" src={props.agents ? shellIcon : machineIcon} alt="" />
                <div class="rb-grow openrho-row-copy">
                  <h2 class="rb-title">{name(conn())}</h2>
                  <small>{note(conn())}</small>
                </div>
                <Tag status={machineStatus(health(conn()))} />
              </div>
              <Group title={t("openrho.machines.itsChats")}>
                <For each={chats(conn())} fallback={<p class="rb-pad rb-note">{t("openrho.machines.noChats")}</p>}>
                  {(entry) => (
                    <Row
                      title={sessionTitle(entry.session.title) || t("openrho.untitled")}
                      onClick={() => {
                        props.close()
                        props.inbox.open(entry)
                      }}
                    />
                  )}
                </For>
              </Group>
              <Show when={props.agents && registry.current(conn())}>
                <div class="openrho-panel-actions openrho-two">
                  <button
                    class="rb-btn rb-primary"
                    type="button"
                    onClick={() => {
                      props.close()
                      command.trigger("tab.new")
                    }}
                  >
                    {t("openrho.agents.newChat")}
                  </button>
                </div>
              </Show>
              <p class="rb-note">{t("openrho.machines.preview")}</p>
              <div class="openrho-panel-actions">
                <button class="rb-btn" type="button" onClick={() => command.trigger("settings.open")}>
                  {t("openrho.machines.settings")}
                </button>
              </div>
            </>
          )}
        </Show>
      </Show>
    </>
  )
}

export function OpenRhoPanel(props: {
  panel: Panel
  inbox: SessionInbox
  close: () => void
  navigate: (panel: Panel) => void
  macInset: boolean
}) {
  const t = useT()
  let heading: HTMLHeadingElement | undefined
  const place = createMemo(() => panelPlace(props.panel))
  createEffect(on(place, () => heading?.focus()))

  return (
    <section data-component="openrho-panel" aria-labelledby="openrho-panel-title">
      <header
        class="rb-chat-status openrho-panel-header"
        classList={{ "openrho-mac-inset": props.macInset }}
        data-tauri-drag-region
      >
        <button
          class="rb-iconbtn rb-clear"
          type="button"
          aria-label={t("openrho.panel.back")}
          onClick={() => props.close()}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M15 6l-6 6 6 6" />
          </svg>
        </button>
        <h1 id="openrho-panel-title" class="openrho-panel-title" ref={heading} tabindex={-1}>
          {t(`openrho.panel.${place()}`)}
        </h1>
      </header>
      <div class="openrho-panel-body">
        <Show when={place() === "marketplace"}>
          <nav class="rb-seg openrho-panel-segments" aria-label={t("openrho.panel.marketplace")}>
            <For each={MARKET_PANELS}>
              {(item) => (
                <button
                  type="button"
                  aria-pressed={props.panel === item}
                  classList={{ "rb-on": props.panel === item }}
                  onClick={() => props.navigate(item)}
                >
                  {t(`openrho.market.tab.${item}`)}
                </button>
              )}
            </For>
          </nav>
        </Show>
        <Show when={props.panel} keyed>
          {(panel) => (
            <Switch>
              <Match when={panel === "keys"}>
                <LocalAccount>
                  <YourKeys />
                </LocalAccount>
              </Match>
              <Match when={panel === "models"}>
                <LocalAccount>
                  <ApiPanel />
                </LocalAccount>
              </Match>
              <Match when={panel === "connectors"}>
                <LocalAccount>
                  <Mcps />
                </LocalAccount>
              </Match>
              <Match when={panel === "servers"}>
                <LocalAccount>
                  <Servers />
                </LocalAccount>
              </Match>
              <Match when={panel === "agents" || panel === "machines"}>
                <Machines
                  inbox={props.inbox}
                  agents={panel === "agents"}
                  navigate={props.navigate}
                  close={props.close}
                />
              </Match>
            </Switch>
          )}
        </Show>
      </div>
    </section>
  )
}
