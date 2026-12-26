import type { ConfigFoundProvider, ProviderBalance } from "@openrho/client/promise"
import { batch, createEffect, createMemo, createResource, createSignal, For, on, onCleanup, Show } from "solid-js"
import { useProviders } from "@/providers/catalog/providers"
import { isFreeModel, useModels } from "@/providers/models/models"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useServerSDK } from "@/runtime/server/client"
import { useData } from "@/runtime/server/current"
import { knownName } from "@/providers/known-names"
import { notHere } from "@/settings/providers/found"
import { formatServerError } from "@/runtime/server/errors"
import { createConnectedProviders, type ConnectedProvider } from "@/settings/providers/connected"
import { showToast } from "@/shell/notifications/toast"
import { onAccountChange, RHOBEAR, useConnect } from "../account"
import { arrived } from "../arrived"
import { takeWhat } from "../go"
import { AddModel, useNamedModels } from "../named-models"
import { Back, Button, Chevron, Glyph, Lead, Line, List, Page, Section, Tabs, Tag, Toggle } from "../kit"
import { Logo } from "../logo"
import { readPrices, soldCount } from "../model-prices"
import { ago, money } from "../panel-model"
import {
  balanceWords,
  leftSummary,
  rhobearInTotal,
  rhobearRow,
  usableReading,
  type WithoutReading,
} from "../balance-view"
import { accountMeter } from "../model"
import { PasteKey } from "../paste-key"
import { useFolder } from "../use-folder"
import { isOurs } from "../who-pays"
import { useRhobear } from "../shared"
import { useT } from "../use-t"
import { LocalPlace } from "./local"
import { OneKeyPlace } from "./one-key"
import { OwnAddressForm } from "./own-address"

const ANTHROPIC = "anthropic"

const CLAUDE_PLAN = "claude-agent"

/** Programs on this computer that run models: they have a tab of their own. */
const LOCAL = ["ollama", "lmstudio", "openrho"]

type View = { at: "list" } | { at: "all" } | { at: "one"; id: string } | { at: "own"; id?: string; env?: string }

/** The name a person knows it by. */
const called = (item: { id: string; name?: string }) =>
  item.id === ANTHROPIC ? "Claude" : knownName(item.id, item.name)

/** The person's own keys and the models that run here (screens keys, key-one, key-config, custom, claude, local). */
export function KeysPlace(props: { credit: () => void; close: () => void }) {
  const t = useT()
  const wanted = takeWhat()
  const [tab, setTab] = createSignal<"keys" | "local">(wanted === "local" ? "local" : "keys")

  const [view, setView] = createSignal<View>(
    wanted === "own" ? { at: "own" } : wanted && wanted !== "local" ? { at: "one", id: wanted } : { at: "list" },
  )

  // The chat's own folder may name providers too: every one that chats can use stands here.
  const folder = useFolder()
  const providers = createConnectedProviders({ directory: folder })
  const sdk = useServerSDK()

  const location = () => {
    const directory = folder()

    return directory ? { directory } : undefined
  }

  const [readings, readingActions] = createResource(
    () => ({ location: location() }),
    (at) => sdk.api.experimental.provider.balances(at),
  )

  onCleanup(sdk.event.on("integration.updated", () => void readingActions.refetch()))

  const balances: BalanceSource = {
    // A resource that failed throws what it failed with at whoever reads it, and that would take the whole app down.
    list: () => (readings.state === "errored" ? undefined : readings.latest),
    without: () => {
      if (readings.error) return "offline"

      return readings.latest ? "not told" : "loading"
    },
    again: async (id) => {
      await sdk.api.experimental.provider.balanceAgain({ providerID: id, location: location() }).catch(() => null)
      await readingActions.refetch()
    },
  }

  const tabs = () => (
    <div class="or-two-tabs">
      <Tabs
        label={t("openrho.panel.keys")}
        value={tab()}
        options={[
          { value: "keys", label: t("openrho.keys.tab.providers") },
          { value: "local", label: t("openrho.keys.tab.local") },
        ]}
        onChange={setTab}
      />
    </div>
  )

  const mine = () => {
    const current = view()

    return current.at === "own" ? current : undefined
  }

  const one = () => {
    const current = view()

    return current.at === "one" ? current.id : undefined
  }

  const back = () => setView({ at: "list" })

  return (
    <>
      <Show when={view().at === "list"}>
        <Page>
          {tabs()}
          <Show when={tab() === "keys"} fallback={<LocalPlace close={props.close} />}>
            <Providers
              providers={providers}
              balances={balances}
              credit={props.credit}
              open={(id) => setView({ at: "one", id })}
              own={(env) => setView({ at: "own", env })}
              all={() => setView({ at: "all" })}
              local={() => setTab("local")}
            />
          </Show>
        </Page>
      </Show>
      <Show when={one()} keyed>
        {(id) => (
          <Page>
            <Back to={t("openrho.panel.keys")} onClick={back} />
            <One
              id={id}
              providers={providers}
              balances={balances}
              gone={back}
              change={() => setView({ at: "own", id })}
            />
          </Page>
        )}
      </Show>
      <Show when={view().at === "all"}>
        <Page>
          <Back to={t("openrho.panel.keys")} onClick={back} />
          <OneKeyPlace
            location={location}
            others={(known) =>
              providers
                .connected()
                .filter((item) => item.id !== RHOBEAR && providers.onKey(item))
                .filter((item) => !known.includes(item.integrationID ?? item.id))
                .map(called)
            }
            keys={props.credit}
          />
        </Page>
      </Show>
      <Show when={view().at === "own"}>
        <Page>
          <Back to={t("openrho.panel.keys")} onClick={back} />
          <OwnAddressForm
            id={mine()?.id}
            env={mine()?.env}
            cancel={back}
            saved={() => {
              void providers.recheck()
              back()
            }}
          />
        </Page>
      </Show>
    </>
  )
}

type Connected = ReturnType<typeof createConnectedProviders>

type BalanceSource = {
  list: () => readonly ProviderBalance[] | undefined
  /** What a key without a reading has to say. */
  without: () => WithoutReading
  again: (id: string) => Promise<void>
}

function useState(providers: Connected, balances?: BalanceSource) {
  const t = useT()

  /** What stands at the end of a row, and why. */
  const state = (item: ConnectedProvider) => {
    if (providers.at(item).type === "off") return { tone: undefined, text: t("openrho.keys.state.off") }
    const reading = balances?.list()?.find((row) => row.provider === (item.integrationID ?? item.id))

    if (reading?.state === "refused") return { tone: "red" as const, text: t("openrho.keys.state.refused") }

    if (reading?.state === "no credit")
      return {
        tone: "amber" as const,
        text: t(reading.kind === "key limit" ? "openrho.keys.state.keyLimit" : "openrho.keys.state.credit"),
      }

    const refused = providers.refusal(item.id)

    if (refused === "key") return { tone: "red" as const, text: t("openrho.keys.state.refused") }

    if (refused === "credit") return { tone: "amber" as const, text: t("openrho.keys.state.credit") }

    if (providers.waits(item)) return { tone: undefined, text: t("openrho.keys.state.waits") }

    if (providers.account(item)?.status) return { tone: "amber" as const, text: t("openrho.keys.state.signIn") }

    return { tone: "green" as const, text: t("openrho.keys.state.ready") }
  }

  /** Whose it is, in one line. */
  const detail = (item: ConnectedProvider) => {
    const place = providers.at(item)
    const account = providers.account(item)

    if (account?.method === "key")
      return account.label.startsWith(TAIL)
        ? t("openrho.keys.yours.tail", { tail: account.label.slice(TAIL.length) })
        : t("openrho.keys.yours.key")

    if (account) return t("openrho.keys.yours.account", { name: account.label })

    if (place.type === "env") return t("openrho.keys.yours.env", { name: place.name })

    if (place.type === "entry" || place.type === "file") {
      const models = providers.models(item.id)

      if (!models.length) return t("openrho.keys.yours.fileNone")

      return models.length === 1
        ? t("openrho.keys.yours.fileOne", { model: models[0] })
        : t("openrho.keys.yours.file", { count: models.length })
    }

    return place.type === "off" ? t("openrho.keys.yours.off") : t("openrho.keys.yours.found")
  }

  return { state, detail }
}

/** How a key is told from another one: its last four signs, put in its name when it is saved. */
export const TAIL = "…"

function BalanceLabel(props: { words: ReturnType<typeof balanceWords> }) {
  return (
    <span
      class="or-key-balance"
      classList={{ "rb-amber": props.words.tone === "amber", "rb-red": props.words.tone === "red" }}
    >
      {props.words.text}
    </span>
  )
}

function ProviderBalanceEnd(props: { item: ConnectedProvider; providers: Connected; balances: BalanceSource }) {
  const t = useT()

  // A provider that refused for credit has nothing usable left, whatever the balance endpoint still names.
  const reading = () =>
    usableReading(
      props.balances.list()?.find((row) => row.provider === (props.item.integrationID ?? props.item.id)),
      props.providers.refusal(props.item.id) === "credit",
    )

  return (
    <Show
      // A key written in the settings file is no account and no environment key: its reading says it is one.
      when={
        (props.providers.onKey(props.item) || !!reading()) &&
        reading()?.state !== "refused" &&
        reading()?.state !== "no credit"
      }
    >
      <BalanceLabel words={balanceWords(reading(), t, props.balances.without())} />
    </Show>
  )
}

function Providers(props: {
  providers: Connected
  balances: BalanceSource
  credit: () => void
  open: (id: string) => void
  own: (env?: string) => void
  /** One RHOBEAR key for all of them. */
  all: () => void
  local: () => void
}) {
  const t = useT()
  const language = useLanguage()
  const platform = usePlatform()
  const rhobear = useRhobear()
  const connect = useConnect()
  const { state, detail } = useState(props.providers, props.balances)
  const [credit, creditActions] = createResource(() => rhobear.credit().catch(() => undefined))
  onAccountChange(() => void creditActions.refetch())
  const catalog = useProviders(() => undefined)

  // The side bar's own reading, so both say the same.
  const mine = () =>
    rhobearRow(accountMeter(catalog.all().get(RHOBEAR)?.name), credit.latest, credit.state === "ready", t)

  const [sold] = createResource(() =>
    readPrices(platform.fetch ?? fetch)
      .then(soldCount)
      .catch(() => 0),
  )

  const signedIn = () => props.providers.connected().some((item) => item.id === RHOBEAR)

  const own = createMemo(() =>
    props.providers.connected().filter((item) => {
      if (LOCAL.includes(item.id)) return ["entry", "file"].includes(props.providers.at(item).type)

      return ![RHOBEAR, CLAUDE_PLAN].includes(item.id)
    }),
  )

  const claude = () => own().some((item) => item.id === ANTHROPIC)
  const isOff = (item: ConnectedProvider) => props.providers.at(item).type === "off"
  const off = createMemo(() => own().filter(isOff))
  const [offOpen, setOffOpen] = createSignal(false)

  const summary = () => {
    const ownCredit = signedIn()
      ? rhobearInTotal(accountMeter(catalog.all().get(RHOBEAR)?.name), credit.latest ?? {})
      : undefined
    // Only keys that stand in the list: a search key has no row here and never a balance.

    const listed = new Set(own().map((item) => item.integrationID ?? item.id))
    const read = props.balances.list()

    // Nothing read, nothing to add up.
    if (!read) return

    // A provider that refused for credit counts as empty, whatever its balance endpoint still names.
    const rows = read
      .filter((row) => listed.has(row.provider))
      .map((row) => usableReading(row, props.providers.refusal(row.provider) === "credit") ?? row)

    return leftSummary(ownCredit ? [ownCredit, ...rows] : rows, t)
  }

  const row = (item: ConnectedProvider) => (
    <Line
      icon={<Logo name={called(item)} />}
      title={called(item)}
      detail={[called(item) === item.name || item.id === ANTHROPIC ? "" : item.id, detail(item)]
        .filter(Boolean)
        .join(", ")}
      onOpen={() => props.open(item.id)}
      end={
        <>
          <ProviderBalanceEnd item={item} providers={props.providers} balances={props.balances} />
          <Tag tone={state(item).tone}>{state(item).text}</Tag>
          <Chevron />
        </>
      }
    />
  )

  return (
    <>
      <Show when={!own().length}>
        <Lead>{t("openrho.keys.yours.intro")}</Lead>
      </Show>
      <PasteKey
        class="or-card or-paste"
        moment
        onBusy={(busy) => (busy ? undefined : void props.providers.recheck())}
      />
      <Show when={summary()}>
        {(words) => (
          <p class="rb-note" role="status">
            {words()}
          </p>
        )}
      </Show>
      <Section label={t("openrho.keys.yours")}>
        <List>
          <Show
            when={signedIn()}
            fallback={
              <Line
                icon={<Logo name="RHOBEAR" />}
                title="RHOBEAR"
                detail={t("openrho.keys.rhobear.out", { count: sold.latest || "" })}
                end={
                  <Button small onClick={() => connect.open(RHOBEAR)}>
                    {t("openrho.signIn.short")}
                  </Button>
                }
              />
            }
          >
            <Line
              icon={<Logo name="RHOBEAR" />}
              title="RHOBEAR"
              detail={[
                t("openrho.keys.rhobear.in"),
                t.count("openrho.keys.models", props.providers.models(RHOBEAR).length),
              ]
                .filter(Boolean)
                .join(", ")}
              onOpen={() => props.credit()}
              end={
                <>
                  <Show when={mine().words}>{(words) => <BalanceLabel words={words()} />}</Show>
                  <Tag tone={mine().empty ? "amber" : "green"}>
                    {t(mine().empty ? "openrho.keys.state.credit" : "openrho.keys.state.ready")}
                  </Tag>
                  <Chevron />
                </>
              }
            />
          </Show>
          <For each={own().filter((item) => !isOff(item))}>{row}</For>
          <Show when={!claude()}>
            <Line
              icon={<Logo name="Claude" />}
              title="Claude"
              detail={t("openrho.keys.claude.with")}
              onOpen={() => props.open(ANTHROPIC)}
              end={
                <Button small onClick={() => props.open(ANTHROPIC)}>
                  {t("openrho.keys.claude.add")}
                </Button>
              }
            />
          </Show>
          <Show when={own().some((item) => props.providers.onKey(item))}>
            <Line
              icon={<Logo name="RHOBEAR" />}
              title={t("openrho.oneKey.title")}
              detail={t("openrho.oneKey.title.text")}
              onOpen={() => props.all()}
              end={<Chevron />}
            />
          </Show>
        </List>
        <Show when={off().length}>
          <div class="or-row">
            <Button kind="plain" small onClick={() => setOffOpen((open) => !open)}>
              {t(offOpen() ? "openrho.keys.hidden.close" : "openrho.keys.hidden", { count: off().length })}
            </Button>
          </div>
          <Show when={offOpen()}>
            <List label={t("openrho.keys.hidden", { count: off().length })}>
              <For each={off()}>{row}</For>
            </List>
          </Show>
        </Show>
      </Section>
      <Found providers={props.providers} own={props.own} />
      <Show when={connect.failed()}>
        <p class="rb-note or-bad" role="alert">
          {language.t("openrho.signIn.failed")}
        </p>
      </Show>
      <div class="or-row">
        <Button onClick={() => props.own()}>{t("openrho.own.title")}</Button>
        <Button onClick={() => connect.open()}>{t("openrho.keys.all")}</Button>
      </div>
    </>
  )
}

/** What upstream's settings and this computer's environment hold, and OpenRho does not use yet. */
function Found(props: { providers: Connected; own: (env: string) => void }) {
  const t = useT()
  const language = useLanguage()
  const sdk = useServerSDK()
  const data = useData()
  const [busy, setBusy] = createSignal<string>()

  // A phone that looks in is told nothing about this computer, and shows nothing.
  const [found] = createResource(() => sdk.api.experimental.config.found().catch(() => []))
  const list = () => notHere(arrived(found) ?? [], props.providers.connected(), data.location.integration.list() ?? [])

  const use = async (item: ConfigFoundProvider) => {
    if (item.env) return props.own(item.env)
    setBusy(item.id)
    await sdk.api.experimental.config
      .bring({ id: item.id })
      .then(() => props.providers.reload())
      .catch((error) =>
        showToast({ title: language.t("common.requestFailed"), description: formatServerError(error, language.t) }),
      )
    setBusy(undefined)
  }

  /** Its name in the file stands small below, when the line above says it better. */
  const from = (item: ConfigFoundProvider) =>
    [called(item) === item.id ? "" : item.id, place(item)].filter(Boolean).join(", ")

  const place = (item: ConfigFoundProvider) => {
    if (item.env) return t("openrho.keys.found.env")

    if (!item.models) return t("openrho.keys.found.opencode")

    return t.count("openrho.keys.found.opencode.models", item.models)
  }

  return (
    <Show when={list().length}>
      <Section label={t("openrho.keys.found")}>
        <List>
          <For each={list()}>
            {(item) => (
              <Line
                icon={<Logo name={called(item)} />}
                title={called(item)}
                detail={from(item)}
                end={
                  <>
                    <Button
                      small
                      kind="plain"
                      busy={props.providers.changing()}
                      onClick={() => void props.providers.change({ id: item.id, name: called(item) }, false)}
                    >
                      {t("openrho.keys.hide")}
                    </Button>
                    <Button small busy={busy() === item.id} onClick={() => void use(item)}>
                      {t("openrho.keys.found.use")}
                    </Button>
                  </>
                }
              />
            )}
          </For>
        </List>
        <p class="rb-note">{t("openrho.keys.found.note")}</p>
      </Section>
    </Show>
  )
}

/** One provider: its key, its models, and the way out. */
function One(props: {
  id: string
  providers: Connected
  balances: BalanceSource
  gone: () => void
  change: () => void
}) {
  const t = useT()
  const language = useLanguage()
  const platform = usePlatform()
  const sdk = useServerSDK()
  const data = useData()
  const folder = useFolder()
  const { state, detail } = useState(props.providers, props.balances)
  const item = createMemo(() => props.providers.connected().find((row) => row.id === props.id))
  const claude = () => props.id === ANTHROPIC
  const name = () => called(item() ?? { id: props.id, name: props.providers.name(props.id) })
  const [testing, setTesting] = createSignal(false)
  const [answer, setAnswer] = createSignal<{ good: boolean; text: string }>()

  // Taken out here or anywhere else: there is nothing left to show. Claude stays, to be added again.
  createEffect(on(item, (now, before) => before && !now && !claude() && props.gone()))

  const account = () => (item() ? props.providers.account(item()!) : undefined)
  const place = () => (item() ? props.providers.at(item()!) : undefined)
  const integrationID = () => item()?.integrationID ?? props.id

  // A provider that refused for credit has nothing usable left, whatever the balance endpoint still names.
  const reading = () =>
    usableReading(
      props.balances.list()?.find((row) => row.provider === integrationID()),
      props.providers.refusal(props.id) === "credit",
    )

  const hasKey = () => !!item() && (props.providers.onKey(item()!) || !!reading())

  const left = () => {
    const value = reading()?.left

    return value === undefined ? undefined : money(value, 2, reading()?.currency)
  }

  const spent = () => {
    const value = reading()?.spent

    return value === undefined ? undefined : money(value, 2, reading()?.currency)
  }

  /** Beside the amount a provider tells, the one it does not. */
  const untold = (row: "left" | "spent") =>
    reading()?.state === "ready" || (row === "spent" && reading()?.state === "no credit")
      ? t("openrho.keys.balance.notTold")
      : balanceWords(reading(), t, props.balances.without()).text

  const spentTitle = () => {
    if (reading()?.period === "today") return t("openrho.keys.balance.spentTodayTitle")

    if (reading()?.period === "month") return t("openrho.keys.balance.spentMonthTitle")

    return t("openrho.keys.balance.spentTitle")
  }

  const several = () => props.providers.accounts(item()).length > 1
  const logins = () => props.providers.accounts(item()).some((row) => row.method !== "key")

  const written = () => {
    const current = place()

    return current?.type === "entry" || current?.type === "file" ? current : undefined
  }

  const address = () => {
    const base = data.location.provider.list()?.find((row) => row.id === props.id)?.settings?.baseURL

    return base === undefined ? undefined : String(base)
  }

  /** One short message to its first model: the only proof that it works. */
  const test = async () => {
    const model = data.location.model.list()?.find((row) => row.providerID === props.id)

    if (!model) return setAnswer({ good: false, text: t("openrho.keys.test.none") })
    setTesting(true)
    setAnswer(undefined)
    const started = performance.now()
    await sdk.api.experimental.generate
      .text({ prompt: "Reply with the word OK.", model: { providerID: model.providerID, id: model.id } })
      .then(
        () =>
          setAnswer({
            good: true,
            text: t("openrho.keys.test.good", {
              model: model.name,
              seconds: ((performance.now() - started) / 1000).toLocaleString(language.intl(), {
                maximumFractionDigits: 1,
              }),
            }),
          }),
        (error) => setAnswer({ good: false, text: formatServerError(error, language.t) }),
      )
    setTesting(false)
    void props.providers.recheck()
  }

  return (
    <>
      <div class="or-head">
        <Logo name={name()} big />
        <span class="rb-grow">
          <h2>{name()}</h2>
          <small>{item() ? detail(item()!) : t("openrho.keys.claude.with")}</small>
        </span>
        <Show when={item()}>{(row) => <Tag tone={state(row()).tone}>{state(row()).text}</Tag>}</Show>
      </div>
      <Show when={hasKey()}>
        <div class="or-card">
          <div class="rb-kv">
            <span>
              {t(
                reading()?.kind === "key limit" && left()
                  ? "openrho.keys.balance.leftOnKeyTitle"
                  : "openrho.keys.balance.leftTitle",
              )}
            </span>
            <b class="or-key-balance">{left() ?? untold("left")}</b>
          </div>
          <div class="rb-kv">
            <span>{spentTitle()}</span>
            <b class="or-key-balance">{spent() ?? untold("spent")}</b>
          </div>
          <div class="or-row">
            <small class="rb-note">
              {reading()
                ? t("openrho.keys.balance.readAgo", { time: ago(reading()!.at, Date.now(), language.intl()) })
                : balanceWords(undefined, t, props.balances.without()).text}
            </small>
            <Button small onClick={() => void props.balances.again(integrationID())}>
              {t("openrho.keys.balance.checkAgain")}
            </Button>
          </div>
        </div>
      </Show>
      <Show when={props.providers.refusal(props.id) === "key" && account()}>
        <p class="rb-note or-bad" role="alert">
          {t("openrho.keys.refused", { name: name() })}
        </p>
      </Show>
      <Show
        when={place()?.type !== "off"}
        fallback={
          <div class="or-row">
            <Button
              kind="primary"
              busy={props.providers.changing()}
              onClick={() => void props.providers.change(item()!, true)}
            >
              {t("openrho.keys.on")}
            </Button>
          </div>
        }
      >
        <Show when={written()}>
          {(file) => (
            <div class="or-card">
              <Show when={address()}>
                {(url) => (
                  <div class="rb-kv">
                    <span>{t("openrho.own.address")}</span>
                    <b class="rb-mono rb-ell">{url()}</b>
                  </div>
                )}
              </Show>
              <div class="rb-kv">
                <span>{t("openrho.own.models")}</span>
                <b class="rb-ell">{props.providers.models(props.id).join(", ")}</b>
              </div>
              <div class="rb-kv">
                <span>{t("openrho.keys.setIn")}</span>
                <b>{t(file().type === "entry" ? "openrho.keys.setIn.yours" : "openrho.keys.setIn.other")}</b>
              </div>
            </div>
          )}
        </Show>
        <Show when={(account()?.method === "key" || claude() || (written() && !account())) && place()?.type !== "env"}>
          <Show when={!written() || account()}>
            <div class="or-card">
              <Show when={account() && !account()!.label.startsWith(TAIL)}>
                <form class="or-form" onSubmit={(event) => event.preventDefault()}>
                  <label>
                    {t("openrho.skills.name")}
                    <input
                      class="rb-input"
                      value={account()!.label}
                      onChange={(event) => {
                        const label = event.currentTarget.value.trim()

                        if (label) void props.providers.rename(account()!, label)
                      }}
                    />
                  </label>
                </form>
              </Show>
              <PasteKey
                class="or-paste"
                moment
                label={t(account() ? "openrho.keys.new.replace" : "openrho.keys.new.own", { name: name() })}
                placeholder={t(account() ? "openrho.keys.paste.replace" : "openrho.keys.paste.here")}
                for={account() ? undefined : { id: props.id, name: name() }}
                replaces={
                  account()
                    ? {
                        provider: { id: props.providers.integrationID(item()!), name: name() },
                        id: account()!.id,
                        label: account()!.label,
                      }
                    : undefined
                }
                onBusy={(busy) => (busy ? undefined : void props.providers.recheck())}
              />
            </div>
          </Show>
        </Show>
        <Show when={several() || logins()}>
          <Section label={t("openrho.keys.which")}>
            <List>
              <For each={props.providers.accounts(item())}>
                {(row) => (
                  <Line
                    title={
                      row.label.startsWith(TAIL) ? t("openrho.keys.ends", { tail: row.label.slice(1) }) : row.label
                    }
                    detail={row.status ? t("openrho.keys.login.ended") : undefined}
                    end={
                      <>
                        <Show when={row.status && row.method !== "key"}>
                          <Button
                            small
                            onClick={() => void props.providers.signIn(item()!, { name: name(), account: row })}
                          >
                            {t("openrho.keys.signInAgain")}
                          </Button>
                        </Show>
                        <Show
                          when={row.id === account()?.id}
                          fallback={
                            <Button small onClick={() => props.providers.activate(item()!, name(), row)}>
                              {t("openrho.keys.use")}
                            </Button>
                          }
                        >
                          <Tag tone="green">{t("openrho.keys.used.now")}</Tag>
                        </Show>
                        <Show when={several()}>
                          <Button
                            small
                            kind="plain-danger"
                            label={t("openrho.keys.remove", { name: row.label })}
                            onClick={() => props.providers.remove(item()!, name(), row)}
                          >
                            {t("openrho.keys.login.remove")}
                          </Button>
                        </Show>
                      </>
                    }
                  />
                )}
              </For>
            </List>
            <Show when={logins()}>
              <p class="rb-note">{t("openrho.keys.login.note")}</p>
            </Show>
          </Section>
        </Show>
        <Show when={answer()}>
          {(said) => (
            <div class="rb-notice" classList={{ "rb-green": said().good, "rb-red": !said().good }} role="status">
              {said().text}
            </div>
          )}
        </Show>
        <Show when={item()}>
          {(row) => (
            <div class="or-row">
              <Show when={place()?.type === "entry" && address()}>
                <Button kind="primary" onClick={() => props.change()}>
                  {t("openrho.keys.change")}
                </Button>
              </Show>
              <Show when={written() || place()?.type === "env"}>
                <Button busy={testing()} onClick={() => void test()}>
                  {t(testing() ? "openrho.key.testing" : "openrho.own.test")}
                </Button>
              </Show>
              <Show when={written()?.path && platform.openPath}>
                <Button
                  onClick={() =>
                    void platform.openPath?.(written()!.path!).catch((error) =>
                      showToast({
                        title: language.t("common.requestFailed"),
                        description: formatServerError(error, language.t),
                      }),
                    )
                  }
                >
                  {t("openrho.keys.file")} <Glyph name="out" small />
                </Button>
              </Show>
              {/* Signing in while the login in use has ended renews that one, which its own row says. */}
              <Show when={logins() && !account()?.status}>
                <Button onClick={() => void props.providers.signIn(row())}>{t("openrho.keys.login.add")}</Button>
              </Show>
              <Button busy={props.providers.changing()} onClick={() => void props.providers.change(row(), false)}>
                {t(place()?.type === "env" || place()?.type === "found" ? "openrho.keys.hide" : "openrho.keys.off")}
              </Button>
              <span class="rb-grow" />
              <Show when={!several() && (account() || written())}>
                <Button
                  kind="danger"
                  onClick={() =>
                    account() ? props.providers.remove(row(), name(), account()!) : props.providers.removeEntry(row())
                  }
                >
                  {t("openrho.keys.remove", { name: name() })}
                </Button>
              </Show>
            </div>
          )}
        </Show>
        <Show when={account()}>
          <p class="rb-note">{t("openrho.keys.gone")}</p>
        </Show>
        <Show when={place()?.type === "env"}>
          <p class="rb-note">{t("openrho.keys.hide.env", { name: name() })}</p>
        </Show>
        <Show when={place()?.type === "found"}>
          <p class="rb-note">{t("openrho.keys.hide.found")}</p>
        </Show>
        <Show when={written() && !account()}>
          <p class="rb-note">{t("openrho.keys.remove.file")}</p>
        </Show>
        <Show when={item()}>
          <ModelsSeen id={props.id} added={props.providers.added(props.id)} directory={folder} />
          {/* Our own service lists all it has. */}
          <Show when={!isOurs(props.id)}>
            <AddModel id={props.id} directory={folder} />
          </Show>
        </Show>
      </Show>
    </>
  )
}

/** Which of its models stand in the list of models. */
function ModelsSeen(props: { id: string; added: readonly string[]; directory: () => string | undefined }) {
  const t = useT()
  const models = useModels()
  const sdk = useServerSDK()
  const named = useNamedModels(props.directory)
  const [asking, setAsking] = createSignal<"asking" | "asked">()

  /** The provider's list is read anew, past what the engine kept from the last read. */
  const again = async () => {
    const directory = props.directory()
    setAsking("asking")
    await sdk.api.experimental.provider
      .modelsAgain({ providerID: props.id, location: directory ? { directory } : undefined })
      .then(
        () => setAsking("asked"),
        () => setAsking(undefined),
      )
  }

  const language = useLanguage()

  const takeOut = (name: string) =>
    named
      .takeOut(props.id, name)
      .catch((error) =>
        showToast({ title: language.t("common.requestFailed"), description: formatServerError(error, language.t) }),
      )

  const own = createMemo(() => models.listed().filter((row) => row.provider.id === props.id))
  const key = (id: string) => ({ providerID: props.id, modelID: id })
  const every = () => own().every((row) => models.visible(key(row.id)))
  const [picking, setPicking] = createSignal(!every() && own().some((row) => models.visible(key(row.id))))

  return (
    <Section
      label={t("openrho.keys.seen")}
      more={
        <Button small busy={asking() === "asking"} onClick={() => void again()}>
          {t("openrho.keys.seen.again")}
        </Button>
      }
    >
      <Show when={asking() === "asked"}>
        <p class="rb-note" role="status">
          {t("openrho.keys.seen.asked")}
        </p>
      </Show>
      <List>
        <For each={props.added}>
          {(name) => (
            <Line
              title={own().find((row) => row.id === name)?.name ?? name}
              detail={t("openrho.model.added")}
              end={
                <Button small onClick={() => void takeOut(name)}>
                  {t("openrho.model.takeOut")}
                </Button>
              }
            />
          )}
        </For>
        <Show when={own().length}>
          <Line
            title={t("openrho.keys.seen.all")}
            detail={t("openrho.keys.seen.note")}
            end={
              <Toggle
                on={!picking()}
                label={t("openrho.keys.seen.all")}
                onChange={(all) => {
                  setPicking(!all)

                  if (all) batch(() => own().forEach((row) => models.setVisibility(key(row.id), true)))
                }}
              />
            }
          />
        </Show>
        <Show when={picking()}>
          <For each={own()}>
            {(row) => (
              <Line
                title={row.name}
                detail={isFreeModel(row) ? t("openrho.keys.seen.free") : undefined}
                end={
                  <Toggle
                    on={models.visible(key(row.id))}
                    label={row.name}
                    onChange={(on) => models.setVisibility(key(row.id), on)}
                  />
                }
              />
            )}
          </For>
        </Show>
      </List>
    </Section>
  )
}
