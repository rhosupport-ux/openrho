import { createMemo, createResource, createSignal, onCleanup, onMount, Show, type JSX } from "solid-js"
import { goesTo } from "@/openrho/goes-to"
import { addSheet } from "@/marketplace/plugins-model"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { formatServerError } from "@/runtime/server/errors"
import { showToast } from "@/shell/notifications/toast"
import { Back, Button, Failed, Page, Sheet, Tag } from "../kit"
import type { Panel } from "../panel-model"
import { useNewChat } from "../use-folder"
import { useT } from "../use-t"
import { AppCard } from "./app-card"
import type { Plugins } from "./connectors"
import { ThingMark } from "./jobs"
import type { Parts } from "./parts"
import { readPrices } from "../model-prices"
import { actOf, composio, factsOf, isAdded, saysAdded, stateOf, yourAppOf } from "./plugin-facts"
import { tabKey, type MarketTab, type Thing } from "./tabs"

type Question = {
  readonly title: string
  readonly text: string
  readonly confirm: string
  readonly run: () => void
  readonly danger?: boolean
}

/**
 * A thing's own page: what it does in plain words, what it can reach, what it costs, and the one thing a person can do
 * with it here. Every fact comes from the data; what the data does not hold is left out.
 */
export function PluginPage(props: {
  item: Thing
  /** The place Back returns to, for its words. */
  from: MarketTab
  header: JSX.Element
  plugins: Plugins
  parts: Parts
  navigate: (panel: Panel) => void
  close: () => void
  back: () => void
}) {
  const t = useT()
  const language = useLanguage()
  const platform = usePlatform()
  const chat = useNewChat(() => props.close())
  const runtime = props.plugins.runtime
  const [prices] = createResource(() => readPrices(platform.fetch ?? fetch))
  // Read only once it is there: a price list still loading, or refused, must not hold or break the page.
  const listed = () => (prices.state === "ready" && !prices.error ? prices.latest : undefined)
  const facts = createMemo(() => factsOf(props.item, t, listed()))
  const act = createMemo(() => actOf(props.item))
  const state = () => stateOf(props.item, runtime)
  const [busy, setBusy] = createSignal(false)
  const [asked, setAsked] = createSignal<Question>()

  // The things the runtime can add and take away here; an app is connected through its account instead.
  const managed = () => act().type === "family" || act().type === "hosted" || act().type === "local"
  const added = () => managed() && isAdded(state())
  const taken = () => (managed() || act().type === "app") && state() === "taken"
  const app = createMemo(() => (props.item.kind === "app" ? yourAppOf(props.item.id) : undefined))

  // A failed change is this page's, not the next page's: it goes when the page does.
  let again: (() => Promise<void>) | undefined

  onMount(() => runtime.clearError())
  onCleanup(() => runtime.clearError())

  const work = async (run: () => Promise<void>) => {
    setBusy(true)

    try {
      await run()
      again = runtime.error() ? run : undefined
    } catch (error) {
      again = undefined
      showToast({ title: language.t("common.requestFailed"), description: formatServerError(error, language.t) })
    } finally {
      setBusy(false)
    }
  }

  const add = () => {
    const action = act()

    if (action.type === "family")
      return setAsked({
        title: t("openrho.conn.add", { name: action.family.name }),
        text: `${runtime.signedIn() ? "" : t("openrho.conn.rhobear")}${action.family.cost} ${t("openrho.conn.asks")}`,
        confirm: t("openrho.conn.add.yes"),
        run: () => void work(() => runtime.addFamily(action.family)),
      })

    if (action.type === "hosted" || action.type === "local") {
      const sheet = addSheet(action.listing)

      return setAsked({
        title: sheet.title,
        text: sheet.text,
        confirm: t("openrho.conn.add.yes"),
        run: () =>
          void work(() => (action.type === "hosted" ? runtime.connect(action.app) : runtime.addLocal(action.listing))),
      })
    }
  }

  const remove = () => {
    const action = act()

    if (action.type !== "family" && action.type !== "hosted" && action.type !== "local") return

    setAsked({
      title: t("openrho.market.plugin.remove", { name: facts().name }),
      text: t("openrho.market.plugin.removeText"),
      confirm: t("openrho.door.remove"),
      danger: true,
      run: () =>
        void work(() => {
          if (action.type === "family") return runtime.removeFamily(action.family)

          if (action.type === "hosted") return runtime.remove(action.app)

          return runtime.removeLocal(action.listing)
        }),
    })
  }

  const use = () => chat({ prompt: t("openrho.conn.app.ask", { name: facts().name }) })

  const openAt = (at: string) => void platform.openExternal(at)

  const only = (type: "see" | "steps" | "locked") => {
    const action = act()

    return action.type === type ? action.at : undefined
  }

  return (
    <Page wide>
      {props.header}
      <Back to={t("openrho.market.plugin.back", { tab: t(tabKey(props.from)) })} onClick={() => props.back()} />
      {/* A change that did not save says so here; Try again runs that same change, not only a fresh read. */}
      <Show when={runtime.error()}>
        {(text) => <Failed text={text()} onRetry={() => (again ? void work(again) : runtime.retry())} />}
      </Show>
      <div class="or-row or-nowrap">
        <ThingMark item={props.item} />
        <div class="rb-grow">
          <h2 class="or-title">{facts().name}</h2>
          <p class="or-lead">{facts().does}</p>
        </div>
      </div>
      <Show when={facts().reach || facts().price || facts().note}>
        <div class="or-card">
          <Show when={facts().reach}>
            {(reach) => (
              <div class="rb-kv">
                <span>{t("openrho.market.plugin.reaches")}</span>
                <b>{reach()}</b>
              </div>
            )}
          </Show>
          <Show when={facts().price}>
            {(price) => (
              <div class="rb-kv">
                <span>{t("openrho.market.plugin.price")}</span>
                <b class="or-num">{price()}</b>
              </div>
            )}
          </Show>
          <Show when={facts().note}>{(note) => <p class="rb-note">{note()}</p>}</Show>
        </div>
      </Show>
      <Show when={!taken() && app()}>
        {(mine) => (
          <>
            <Show when={runtime.apps.error()}>
              {(text) => (
                <p class="or-bad" role="alert">
                  {text()}
                </p>
              )}
            </Show>
            <AppCard
              app={mine()}
              state={runtime.apps.state(mine())}
              signedIn={runtime.state(composio) === "connected"}
              busy={!runtime.ready() || !!runtime.busy()}
              connect={() => runtime.apps.connect(mine())}
              reopen={() => runtime.apps.reopen(mine())}
              cancel={() => runtime.apps.cancel(mine())}
              disconnect={() => runtime.apps.disconnect(mine())}
              use={use}
            />
          </>
        )}
      </Show>
      <div class="or-row">
        <Show when={added()}>
          <Show when={saysAdded(state())}>
            <Tag tone="green">{t("openrho.conn.added")}</Tag>
          </Show>
          <Button kind="plain-danger" small busy={busy()} onClick={remove}>
            {t("openrho.door.remove")}
          </Button>
        </Show>
        <Show when={managed() && !added() && !taken()}>
          <Button kind="primary" busy={busy()} disabled={!runtime.ready()} onClick={add}>
            {t("openrho.market.plugin.add", { name: facts().name })}
          </Button>
        </Show>
        <Show when={taken()}>
          <Tag tone="amber">{t("openrho.market.plugin.taken")}</Tag>
          <Button kind="plain" onClick={() => props.navigate("connectors")}>
            {t("openrho.market.plugin.manage")}
          </Button>
        </Show>
        <Show when={managed() && state() === "sign-in"}>
          <Button small onClick={add}>
            {t("openrho.signIn.short")}
          </Button>
        </Show>
        <Show when={managed() && state() === "failed"}>
          <Button small busy={busy()} onClick={add}>
            {t("openrho.conn.again")}
          </Button>
        </Show>
        <Show when={only("see")}>
          {(at) => (
            <Button kind="primary" onClick={() => openAt(at())}>
              {goesTo(t("openrho.market.plugin.see", { name: facts().name }), at())}
            </Button>
          )}
        </Show>
        <Show when={only("steps")}>
          {(at) => (
            <>
              <Tag tone="amber">{t("openrho.market.plugin.byHand")}</Tag>
              <Button kind="primary" onClick={() => openAt(at())}>
                {goesTo(t("openrho.market.plugin.steps"), at())}
              </Button>
            </>
          )}
        </Show>
        <Show when={only("locked")}>
          {(at) => (
            <>
              <Tag tone="amber">{t("openrho.market.plugin.notYet")}</Tag>
              <Button kind="plain" onClick={() => openAt(at())}>
                {goesTo(t("openrho.market.plugin.source"), at())}
              </Button>
            </>
          )}
        </Show>
        <Show when={act().type === "drive"}>
          <Button kind="primary" onClick={() => props.parts.openDriveRho(props.navigate)}>
            {t("openrho.market.plugin.open", { name: facts().name })}
          </Button>
        </Show>
      </div>
      <Show when={state() === "failed"}>
        <p class="rb-note or-bad">{t("openrho.market.plugin.failed", { name: facts().name })}</p>
      </Show>
      <Show when={taken()}>
        <p class="rb-note">{t("openrho.market.plugin.takenNote")}</p>
      </Show>
      <Show when={(managed() || act().type === "app") && !runtime.ready()}>
        <p class="rb-note">{t("openrho.market.plugin.waiting")}</p>
      </Show>
      <Show when={act().type === "locked"}>
        <p class="rb-note">{t("openrho.market.plugin.notYetNote")}</p>
      </Show>
      <Show when={act().type === "steps"}>
        <p class="rb-note">{t("openrho.market.plugin.byHandNote")}</p>
      </Show>
      <Show when={act().type === "see"}>
        <p class="rb-note">{t("openrho.market.plugin.ownPage")}</p>
      </Show>
      <Show when={act().type === "drive"}>
        <p class="rb-note">{t("openrho.market.plugin.part")}</p>
      </Show>
      <Show when={asked()} keyed>
        {(question) => (
          <Sheet title={question.title} onClose={() => setAsked(undefined)}>
            <p>{question.text}</p>
            <div class="or-row">
              <span class="rb-grow" />
              <Button onClick={() => setAsked(undefined)}>{t("openrho.moment.cancel")}</Button>
              <Button
                kind={question.danger ? "danger" : "primary"}
                onClick={() => {
                  setAsked(undefined)
                  question.run()
                }}
              >
                {question.confirm}
              </Button>
            </div>
          </Sheet>
        )}
      </Show>
    </Page>
  )
}
