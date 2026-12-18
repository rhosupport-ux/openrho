import { createEffect, createResource, createSignal, For, on, onCleanup, Show } from "solid-js"
import { useCommand } from "@/shell/commands/command"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { useServerSDK } from "@/runtime/server/client"
import { ServerProvider } from "@/runtime/server/current"
import { sessionTitle } from "@/session/title"
import { useProviders } from "@/providers/catalog/providers"
import { accountMeter, API_URL, inboxState, STATE_KEY } from "./model"
import { type OpenRhoInbox, useMachineName } from "./frame"
import type { Panel } from "./panel-model"
import { keysRevoked } from "./key-changes"
import "./openrho.css"
import { openRhoMark as mark } from "./mark"
import rho from "../../vendor/rhobear-design/icons/rho.png"
import machines from "../../vendor/rhobear-design/icons/machines.png"
import plug from "../../vendor/rhobear-design/icons/plug.png"
import key from "../../vendor/rhobear-design/icons/key.png"
import spaces from "../../vendor/rhobear-design/icons/spaces.png"

/**
 * The OpenRho sidebar (builds-2 mockup): the claw-key mark and the wordmark, New chat, the chats with their state,
 * then Agents, Machines, MCPs, API and Servers. The chats are OpenCode's inbox, which already knows each one's status.
 */
export function OpenRhoSidebar(props: {
  inbox: OpenRhoInbox
  macInset: boolean
  panel?: Panel
  navigate: (panel: Panel) => void
  closePanel: () => void
}) {
  const language = useLanguage()
  const command = useCommand()
  const servers = useServers()
  const inbox = props.inbox
  const machine = useMachineName()
  const [counts, setCounts] = createSignal<Counts>({})

  return (
    <aside data-component="openrho-sidebar" class="rb-side">
      <div class="rb-titlebar openrho-side-top" classList={{ "openrho-mac-inset": props.macInset }} data-tauri-drag-region>
        <img src={mark} alt="" class="openrho-mark" />
        <span class="rb-wordmark rb-grow">{language.t("openrho.name")}</span>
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
    </aside>
  )
}

type Counts = { credit?: string; keys?: number; mcp?: { used: number; calls: number } | null; servers?: number }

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
        credit: props.counts.credit ?? "",
      },
    )

  const ready = () =>
    servers.list.filter((conn) => global.servers.health[ServerConnection.key(conn)]?.type === "healthy").length

  const number = (value: number) => value.toLocaleString(language.intl())

  const api = () => {
    const { credit, keys } = props.counts

    if (!credit) return ""

    return keys === undefined ? language.t("openrho.nav.api.count", { credit }) : plural("openrho.nav.api.keys", keys)
  }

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
      {
        panel: "mcps",
        icon: plug,
        title: language.t("openrho.nav.mcps"),
        count:
          props.counts.mcp === undefined
            ? ""
            : props.counts.mcp
              ? language.t("openrho.nav.mcps.count", {
                  used: number(props.counts.mcp.used),
                  calls: number(props.counts.mcp.calls),
                })
              : language.t("openrho.nav.mcps.none"),
      },
      { panel: "api", icon: key, title: language.t("openrho.nav.api"), count: api() },
      {
        panel: "servers",
        icon: spaces,
        title: language.t("openrho.nav.servers"),
        count:
          props.counts.servers === undefined
            ? ""
            : props.counts.servers
              ? plural("openrho.nav.servers.count", props.counts.servers)
              : language.t("openrho.nav.servers.none"),
      },
    ] as const

  return (
    <nav class="openrho-places" aria-label={language.t("openrho.places")}>
      <For each={places()}>
        {(place) => (
          <button
            type="button"
            class="rb-nv"
            classList={{ "rb-on": props.panel === place.panel }}
            aria-current={props.panel === place.panel ? "page" : undefined}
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
  const rhobear = useServerSDK().api.experimental.rhobear
  const meter = () => accountMeter(providers.all().get("rhobear")?.name)
  // The account's counts, read again whenever a panel closes, since a panel may have changed them. A failed read leaves
  // the count out rather than showing a wrong one.
  const read = <T,>(run: () => Promise<T>) => run().catch(() => undefined)

  const [account, { refetch }] = createResource(async () => {
    const [keys, mcp, servers] = await Promise.all([read(rhobear.keys.list), read(rhobear.mcp), read(rhobear.servers)])

    return {
      keys: keys?.keys.length,
      mcp: mcp ? (mcp.pack ? { used: mcp.pack.used, calls: mcp.pack.calls } : null) : undefined,
      servers: servers?.servers.length,
    }
  })

  createEffect(
    on(
      () => props.panel,
      (panel) => {
        if (!panel) void refetch()
      },
      { defer: true },
    ),
  )
  // A key nobody saw that is revoked later, with every panel closed, leaves the count.
  createEffect(on(keysRevoked, () => void refetch(), { defer: true }))
  createEffect(() => props.onCounts({ credit: meter()?.credit, ...account.latest }))
  onCleanup(() => props.onCounts({}))

  return (
    <>
      <Show when={meter()}>
        {(account) => (
          <div class="openrho-meter">
            <div class="rb-row">
              <b class="rb-grow">{language.t("openrho.meter.credit")}</b>
              <small>{language.t("openrho.meter.left", { credit: account().credit })}</small>
            </div>
            <button type="button" class="rb-link" onClick={() => platform.openExternal(API_URL)}>
              {language.t(account().empty ? "openrho.meter.empty" : "openrho.meter.add")}
            </button>
          </div>
        )}
      </Show>
    </>
  )
}
