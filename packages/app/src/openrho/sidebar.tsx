import { createEffect, createSignal, For, onCleanup, Show } from "solid-js"
import { Icon } from "@opencode/ui/icon"
import { useCommand } from "@/shell/commands/command"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import type { useTitlebarItems } from "@/runtime/plugin/titlebar-items"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { ServerProvider } from "@/runtime/server/current"
import { sessionTitle } from "@/session/title"
import { useIntegrations } from "@/providers/catalog/integrations"
import { useProviders } from "@/providers/catalog/providers"
import { accountMeter, API_URL, inboxState, PLANS_URL, STATE_KEY } from "./model"
import { type OpenRhoInbox, useMachineName } from "./frame"
import { panelPlace, type Panel } from "./panel-model"
import "./openrho.css"
import { OpenRhoLockup } from "./brand"
import { OpenRhoAccountRow, RHOBEAR } from "./account"
import rho from "../../vendor/rhobear-design/icons/rho.png"
import machines from "../../vendor/rhobear-design/icons/machines.png"
import key from "../../vendor/rhobear-design/icons/key.png"
import world from "../../vendor/rhobear-design/icons/world.png"

/**
 * The OpenRho sidebar (builds-2 mockup): the OpenRho lockup, New chat, the chats with their state,
 * then Agents, Machines, API keys and the Marketplace, and at the foot the account and Settings. The chats are
 * OpenCode's inbox, which already knows each one's status.
 */
export function OpenRhoSidebar(props: {
  inbox: OpenRhoInbox
  macInset: boolean
  panel?: Panel
  navigate: (panel: Panel) => void
  closePanel: () => void
  /** What the add-ons put in the title bar, which this frame hides: the updater's Update button above all. */
  items: ReturnType<typeof useTitlebarItems>
}) {
  const language = useLanguage()
  const command = useCommand()
  const servers = useServers()
  const inbox = props.inbox
  const machine = useMachineName()
  const [counts, setCounts] = createSignal<Counts>({})

  return (
    <aside data-component="openrho-sidebar" class="rb-side">
      <div
        class="rb-titlebar openrho-side-top"
        classList={{ "openrho-mac-inset": props.macInset }}
        data-tauri-drag-region
      >
        <OpenRhoLockup />
        <button
          type="button"
          class="rb-iconbtn rb-clear"
          aria-label={language.t("openrho.search")}
          onClick={() => command.trigger("command.palette")}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
          >
            <circle cx="11" cy="11" r="6.5" />
            <path d="M16 16l4.5 4.5" />
          </svg>
        </button>
      </div>
      <button
        type="button"
        class="rb-btn openrho-new"
        onClick={() => {
          props.closePanel()
          command.trigger("tab.new")
        }}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M12 5H7a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-5" />
          <path d="M17.5 3.5l3 3L12 15l-3.5.5.5-3.5z" />
        </svg>
        {language.t("openrho.newChat")}
      </button>
      <span class="rb-label openrho-chats-label">{language.t("openrho.chats")}</span>
      <div class="rb-chat-list openrho-chats">
        <For each={inbox.entries()}>
          {(entry) => {
            const state = () => inboxState(entry.status)

            return (
              <button
                type="button"
                class="rb-thread-row"
                data-session-id={entry.session.id}
                aria-current={!props.panel && inbox.selected(entry) ? "true" : undefined}
                onClick={() => {
                  props.closePanel()
                  inbox.open(entry)
                }}
              >
                <span class="rb-thread-top">
                  <strong>{sessionTitle(entry.session.title) || language.t("openrho.untitled")}</strong>
                  <span class="rb-chat-state" data-state={state()}>
                    {language.t(STATE_KEY[state()])}
                  </span>
                </span>
                <small>
                  {language.t("openrho.agent.rho")} · {machine(entry.conn)}
                </small>
              </button>
            )
          }}
        </For>
        <Show when={!inbox.loading() && inbox.entries().length === 0}>
          <p class="rb-note openrho-empty">{language.t("openrho.chats.empty")}</p>
        </Show>
      </div>
      {/* The counts and the credit come from this computer's server, which holds the RHOBEAR sign-in. */}
      <OpenRhoPlaces panel={props.panel} navigate={props.navigate} counts={counts()} />
      <Show when={servers.list.find((conn) => servers.current(conn))} keyed>
        {(conn) => (
          <ServerProvider conn={conn}>
            <OpenRhoMeter panel={props.panel} onCounts={setCounts} />
          </ServerProvider>
        )}
      </Show>
      <For each={props.items.ids()}>
        {(id) => (
          <Show when={props.items.item(id)}>
            {(item) => (
              <button
                type="button"
                class="rb-btn openrho-item"
                data-item={id}
                disabled={!!item().busy}
                aria-busy={!!item().busy}
                aria-pressed={item().pressed}
                onClick={() => item().run?.()}
              >
                <b>{item().label}</b>
                <Show when={item().title}>{(title) => <small>{title()}</small>}</Show>
              </button>
            )}
          </Show>
        )}
      </For>
      <div class="openrho-account">
        <Show when={servers.list.find((conn) => servers.current(conn))} keyed fallback={<span class="rb-grow" />}>
          {(conn) => (
            <ServerProvider conn={conn} signedOut={<span class="rb-grow" />}>
              <OpenRhoAccountRow />
            </ServerProvider>
          )}
        </Show>
        <button
          type="button"
          class="rb-iconbtn rb-clear"
          aria-label={language.t("sidebar.settings")}
          title={language.t("sidebar.settings")}
          onClick={() => command.trigger("settings.open")}
        >
          <Icon name="settings-gear" />
        </button>
      </div>
    </aside>
  )
}

type Counts = { credit?: string; providers?: number }

function OpenRhoPlaces(props: { panel?: Panel; navigate: (panel: Panel) => void; counts: Counts }) {
  const language = useLanguage()
  const servers = useServers()
  const global = useGlobal()

  // SAFETY: every key passed here has .one and .other forms in en.ts (openrho.sidebar.*).
  const plural = (key: string, count: number) =>
    language.t(
      `${key}.${new Intl.PluralRules(language.intl()).select(count) === "one" ? "one" : "other"}` as Parameters<
        typeof language.t
      >[0],
      {
        count,
      },
    )

  const ready = () =>
    servers.list.filter((conn) => global.servers.health[ServerConnection.key(conn)]?.type === "healthy").length

  const providers = () => {
    const { providers } = props.counts

    return providers ? plural("openrho.nav.keys.count", providers) : ""
  }

  const current = (panel: Panel) => !!props.panel && panelPlace(props.panel) === panelPlace(panel)

  const places = () =>
    [
      {
        panel: "agents",
        icon: rho,
        title: language.t("openrho.nav.agents"),
        count: language.t("openrho.nav.agents.count", { count: ready() }),
      },
      {
        panel: "machines",
        icon: machines,
        title: language.t("openrho.nav.machines"),
        count: language.t("openrho.nav.machines.count", { count: ready() }),
      },
      { panel: "keys", icon: key, title: language.t("openrho.nav.keys"), count: providers() },
      {
        panel: "models",
        icon: world,
        title: language.t("openrho.nav.marketplace"),
        count: props.counts.credit ?? "",
      },
    ] as const

  return (
    <nav class="openrho-places" aria-label={language.t("openrho.places")}>
      <For each={places()}>
        {(place) => (
          <button
            type="button"
            class="rb-nv"
            classList={{ "rb-on": current(place.panel) }}
            aria-current={current(place.panel) ? "page" : undefined}
            onClick={() => props.navigate(place.panel)}
          >
            <img src={place.icon} alt="" class="rb-ic" />
            <span>{place.title}</span>
            <span class="rb-cnt">{place.count}</span>
          </button>
        )}
      </For>
    </nav>
  )
}

function OpenRhoMeter(props: { panel?: Panel; onCounts: (counts: Counts) => void }) {
  const language = useLanguage()
  const platform = usePlatform()
  const providers = useProviders(() => undefined)
  const integrations = useIntegrations(() => undefined)
  const meter = () => accountMeter(providers.all().get("rhobear")?.name)

  // The providers the person connected themselves; RHOBEAR's own sign-in is the account at the foot.
  const connected = () =>
    integrations
      .list()
      .filter((row) => row.metadata?.source !== "mcp" && row.id !== RHOBEAR && row.connections.length > 0).length

  const count = () => {
    const account = meter()

    if (!account) return undefined

    return language.t(account.kind === "plan" ? "openrho.nav.plan.count" : "openrho.nav.api.count", {
      credit: account.credit,
    })
  }

  createEffect(() => props.onCounts({ credit: count(), providers: connected() }))
  onCleanup(() => props.onCounts({}))

  return (
    <>
      <Show when={meter()}>
        {(account) => (
          <div class="openrho-meter">
            <div class="rb-row">
              <b class="rb-grow">
                {language.t(account().kind === "plan" ? "openrho.meter.plan" : "openrho.meter.credit")}
              </b>
              <small>{language.t("openrho.meter.left", { credit: count() ?? "" })}</small>
            </div>
            <button
              type="button"
              class="rb-link"
              onClick={() => platform.openExternal(account().kind === "plan" ? PLANS_URL : API_URL)}
            >
              {language.t(
                account().kind === "plan"
                  ? "openrho.credit.plans"
                  : account().empty
                    ? "openrho.meter.empty"
                    : "openrho.meter.add",
              )}
            </button>
          </div>
        )}
      </Show>
    </>
  )
}
