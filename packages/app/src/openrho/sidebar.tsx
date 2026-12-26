import { comparablePath } from "@openrho/util/path"
import { createPressWatch } from "./new-chat-watch"
import { createMemo, createSignal, For, onCleanup, Show } from "solid-js"
import { makeEventListener } from "@solid-primitives/event-listener"
import { Menu } from "@openrho/ui/menu"
import { useCommand } from "@/shell/commands/command"
import { canTalk, ring } from "@/voice/dial"
import { showToast } from "@/shell/notifications/toast"
import { usePlatform } from "@/runtime/platform/platform"
import { useLanguage } from "@/runtime/i18n/language"
import { useTheme } from "@openrho/ui/theme/context"
import type { useTitlebarItems } from "@/runtime/plugin/titlebar-items"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { ServerProvider } from "@/runtime/server/current"
import { PullWatch } from "./pulls"
import { chatSign } from "./pushed"
import { sessionTitle } from "@/session/title"
import { inboxArchived, type InboxEntry } from "@/shell/titlebar/inbox-model"
import { OpenRhoChatMenu, OpenRhoChatMore, useChatChores } from "./chat-menu"
import { byComputer, families, startedBy } from "./chat-family"
import { placeName } from "./place"
import { choose, NONE, type Chosen } from "./chosen-chats"
import { ChatDoing, OpenRhoChatState } from "./chat-state"
import { CutOffCard } from "./cut-off-card"
import type { OpenRhoInbox } from "./frame"
import type { Panel } from "./panel-model"
import { OpenRhoUpdateButton, type OpenRhoUpdate } from "./update"
import { ForYouRow } from "./for-you/row"
import "./openrho.css"
import { OpenRhoLockup } from "./brand"
import { OpenRhoFoot } from "./account"
import { useChatComputer, useChatModel } from "./about-chat"
import { LiveAgentsBar } from "./live-agents"
import { hiddenCopy } from "./keep-running/model"
import { ComputerSwitch, useComputerSwitch } from "./keep-running/switch"
import { useMoves } from "./keep-running/use"
import { KeepWatch } from "./keep-running/watch"
import { Choose, Glyph } from "./kit"
import { useChatSide } from "./chat-side"
import { sideOf } from "./chat-side-model"
import { somethingOver } from "./drawer"
import { ChatOrCode } from "./chat-or-code"
import { OpenRhoPlacesMenu, PlaceRow } from "./places-menu"
import { usePlaces } from "./use-places"
import { useMachineName } from "./frame"
import { useSettings } from "@/settings/model"
import { effectiveGroupBy } from "@/shell/navigation/model"
import { chatColor, chatRowLine } from "./chat-row"
import { startedInProgram } from "./started-in"
import { StartedInMark } from "./started-in-mark"
import { useT } from "./use-t"

type ChatRow = { readonly entry: InboxEntry; readonly inside: boolean }

/**
 * The left bar: the OpenRho lockup, Chat or Code, New chat, the Marketplace, the button with all places, the chats with
 * their state, then the credit,
 * the account and Settings. The chats are the original's inbox, which already knows each one's status.
 */
export function OpenRhoSidebar(props: {
  inbox: OpenRhoInbox
  macInset: boolean
  /** Put away beside a narrow window: nothing in it can be pressed or reached. */
  hidden?: boolean
  panel?: Panel
  navigate: (panel: Panel) => void
  closePanel: () => void
  update: OpenRhoUpdate
  /** What the add-ons put in the title bar, which this frame hides. */
  items: ReturnType<typeof useTitlebarItems>
}) {
  const language = useLanguage()
  const command = useCommand()
  const platform = usePlatform()
  const theme = useTheme()

  const places = usePlaces({
    get panel() {
      return props.panel
    },
    navigate: (panel) => props.navigate(panel),
    close: () => props.closePanel(),
  })

  const servers = useServers()
  const inbox = props.inbox
  const side = useChatSide()
  const preferences = useSettings()
  const t = useT()
  const machine = useMachineName()
  const model = useChatModel()
  const computer = useChatComputer()

  // The list, or what was put away from it.
  const [away, setAway] = createSignal(false)

  // One computer or all; and a chat that moved is listed where it works, not twice.
  const only = useComputerSwitch()
  const moves = useMoves()
  const entries = createMemo(() => {
    const all = inbox.entries()
    const hidden = hiddenCopy(all, moves.moves())

    return all.filter((entry) => !hidden(entry) && only.shows(entry.server))
  })

  const listed = (archived: boolean) =>
    new Map(
      families(
        entries().filter((entry) => inboxArchived(entry) === archived && sideOf(entry.session.agent) === side.side()),
        (entry) => ({ id: entry.session.id, by: startedBy(entry.session.metadata)?.sessionID }),
      ).map((row) => [row.entry.key, row] as const),
    )

  const archived = createMemo(() => listed(true))
  const current = createMemo(() => listed(false))
  const chats = () => (away() ? archived() : current())

  // Group by computer, saved in the list's own Group by setting. One computer reads as no grouping.
  const computers = createMemo(() =>
    servers.visible.map((conn) => ({ key: ServerConnection.key(conn), name: machine(conn) })),
  )

  const grouping = () => effectiveGroupBy(preferences.navigation.get().groupBy, computers().length) === "server"

  const sections = createMemo(() => {
    const rows = [...chats().values()]

    const groups = grouping()
      ? byComputer(
          rows,
          (row) => ({ key: row.entry.key, inside: row.inside, computer: ServerConnection.key(row.entry.conn) }),
          computers(),
        )
      : [{ key: "", name: undefined, keys: rows.map((row) => row.entry.key) }]

    return {
      keys: groups.flatMap((group) => group.keys),
      headings: new Map(
        groups.flatMap((group) => (group.name && group.keys[0] ? [[group.keys[0], group.name] as const] : [])),
      ),
    }
  })

  const show = (value: boolean) => {
    setChoosing(undefined)
    setAway(value)
  }

  // Several at once: chosen from the menu, or with Ctrl, Command or Shift held.
  const chores = useChatChores(() => inbox)
  const [choosing, setChoosing] = createSignal<Chosen>()
  const chosen = () => [...(choosing()?.keys ?? [])].flatMap((key) => chats().get(key)?.entry ?? [])

  const pick = (key: string, range = false) => setChoosing((now) => choose(now ?? NONE, sections().keys, key, range))

  makeEventListener(
    window,
    "keydown",
    (event) => {
      if (event.key !== "Escape" || !choosing() || somethingOver()) return
      event.preventDefault()
      event.stopPropagation()
      setChoosing(undefined)
    },
    { capture: true },
  )
  onCleanup(() => setChoosing(undefined))

  const press = createPressWatch()
  const global = useGlobal()

  const chatsWork = (conn: ServerConnection.Any) =>
    !!global.serverCtx(ServerConnection.key(conn))?.data.session.active().length

  const other = () => (theme.mode() === "dark" ? "light" : "dark")

  // Light and night one press away, in every skin: some people have to change it during the day to be able to read.
  const settings = () => (
    <>
      <button
        type="button"
        class="rb-iconbtn rb-clear"
        data-action="openrho-mode"
        aria-label={language.t(`openrho.mode.${other()}`)}
        title={language.t(`openrho.mode.${other()}`)}
        onClick={() => theme.setColorScheme(other())}
      >
        <Glyph name={other() === "light" ? "sun" : "moon"} />
      </button>
      <button
        type="button"
        class="rb-iconbtn rb-clear"
        aria-label={language.t("sidebar.settings")}
        title={language.t("sidebar.settings")}
        onClick={() => command.trigger("settings.open")}
      >
        <Glyph name="gear" />
      </button>
    </>
  )

  return (
    <aside data-component="openrho-sidebar" class="rb-side" inert={props.hidden || undefined}>
      <div
        class="rb-titlebar openrho-side-top"
        classList={{ "openrho-mac-inset": props.macInset }}
        data-tauri-drag-region
      >
        <OpenRhoLockup />
        <Show when={canTalk(platform)}>
          <button
            type="button"
            class="rb-iconbtn rb-clear"
            data-action="openrho-call"
            aria-label={language.t("openrho.talk.call")}
            title={language.t("openrho.talk.call")}
            onClick={() => {
              props.closePanel()
              // With no model no box takes it: say so, as a call from a chat does.
              ring(
                () => command.trigger("tab.new"),
                () => showToast({ title: language.t("openrho.talk.noBrain") }),
              )
            }}
          >
            <Glyph name="handset" />
          </button>
        </Show>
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
      <ComputerSwitch />
      <KeepWatch />
      <ChatOrCode inbox={inbox} closePanel={props.closePanel} />
      <button
        type="button"
        class="rb-btn openrho-new"
        onPointerDown={press.down}
        onClick={() => {
          press.click()
          props.closePanel()
          if (!only.newChat()) command.trigger("tab.new")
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
      <OpenRhoUpdateButton update={props.update} />
      <nav class="openrho-front" aria-label={language.t("openrho.places")}>
        <Show when={places().find((place) => place.id === "front")}>{(place) => <PlaceRow place={place()} />}</Show>
        <OpenRhoPlacesMenu places={places()} />
      </nav>
      <ForYouRow inbox={inbox} panel={props.panel} navigate={props.navigate} />
      <Show
        when={choosing()}
        fallback={
          <Show
            when={away()}
            fallback={
              <div class="openrho-chats-head">
                <span class="rb-label openrho-chats-label">{language.t("openrho.chats")}</span>
                <Show when={computers().length > 1}>
                  <Choose
                    label={language.t("openrho.chats.group")}
                    value={grouping() ? "computer" : "none"}
                    options={[
                      { value: "none", label: language.t("openrho.chats.group.none") },
                      { value: "computer", label: language.t("openrho.chats.group.computer") },
                    ]}
                    onChange={(value) =>
                      preferences.navigation.set({ groupBy: value === "computer" ? "server" : "none" })
                    }
                  />
                </Show>
              </div>
            }
          >
            <button type="button" class="openrho-away-back" onClick={() => show(false)}>
              <Glyph name="left" />
              {language.t("openrho.chats.away")}
            </button>
          </Show>
        }
      >
        <div
          class="openrho-chosen"
          role="toolbar"
          aria-label={language.t("openrho.chats.chosen", { count: chosen().length })}
        >
          <b role="status">{language.t("openrho.chats.chosen", { count: chosen().length })}</b>
          <button
            type="button"
            class="rb-iconbtn rb-clear openrho-chosen-end"
            aria-label={language.t("openrho.chats.choose.end")}
            title={language.t("openrho.chats.choose.end")}
            onClick={() => setChoosing(undefined)}
          >
            <Glyph name="x" />
          </button>
          <button
            type="button"
            class="rb-btn rb-small"
            disabled={!chosen().length}
            onClick={() => {
              const entries = chosen()
              setChoosing(undefined)

              if (away()) return void chores.takeBack(entries)
              void chores.archive(entries)
            }}
          >
            {language.t(away() ? "openrho.chat.takeBack" : "common.archive")}
          </button>
          <button
            type="button"
            class="rb-btn rb-small openrho-chosen-delete"
            disabled={!chosen().length}
            onClick={() => chores.remove(chosen(), () => setChoosing(undefined))}
          >
            {language.t("common.delete")}
          </button>
        </div>
      </Show>
      <div class="rb-chat-list openrho-chats">
        <Show when={!away() && !choosing()}>
          <CutOffCard inbox={inbox} closePanel={props.closePanel} />
        </Show>
        {/* By key: an entry is new at every change of any chat, and a new row would close its open menu. */}
        <For each={sections().keys}>
          {(key) => {
            // Keeps the last entry while the row goes. `Show`'s own value throws then, and the row's orb may still ask
            // for it when a page finishes loading in the same moment: that ended the whole window.
            const row = createMemo((last: ChatRow) => chats().get(key) ?? last, chats().get(key)!)
            const entry = () => row().entry
            const opener = () => startedBy(entry().session.metadata)
            const program = createMemo(() => startedInProgram(entry().session.metadata))

            // A helper or a copy that runs in another folder than the chat it came from.
            const elsewhere = () => {
              const by = opener()?.sessionID
              const from = by ? entry().ctx.data.session.get(by)?.location.directory : undefined
              const here = entry().session.location.directory

              return from && comparablePath(from) !== comparablePath(here) ? placeName(here, [from]) : undefined
            }

            // Where when it is somewhere else, model, computer when it is another, then one sign. Started by keeps its
            // place in front.
            const line = createMemo(() =>
              chatRowLine(
                {
                  startedBy: row().inside ? undefined : opener()?.title,
                  startedIn: program()?.name,
                  elsewhere: elsewhere(),
                  model: model(entry()),
                  computer: computer(entry()),
                  sign: chatSign(entry().ctx.sdk.scope, entry().session.id),
                },
                t,
              ),
            )

            return (
              <>
                <Show when={sections().headings.get(key)}>
                  {(name) => <div class="rb-label openrho-chats-heading">{name()}</div>}
                </Show>
                <div
                  class="openrho-chat-row"
                  data-deep={chatColor(entry().session.id).deep ? "" : undefined}
                  style={{ "--chat-hue": chatColor(entry().session.id).hue }}
                  data-inside={row().inside ? "" : undefined}
                  data-choosing={choosing() ? "" : undefined}
                >
                  <Menu.Context modal={false}>
                    <Menu.Context.Trigger
                      as="button"
                      type="button"
                      class="rb-thread-row"
                      data-session-id={entry().session.id}
                      // Where it works, for the pointer: two chats of the same name are told apart by it.
                      title={sideOf(entry().session.agent) === "chat" ? undefined : entry().session.location.directory}
                      aria-current={!props.panel && inbox.selected(entry()) ? "true" : undefined}
                      aria-pressed={choosing() ? choosing()!.keys.has(key) : undefined}
                      onClick={(event: MouseEvent) => {
                        if (choosing() || event.shiftKey || event.ctrlKey || event.metaKey)
                          return pick(key, event.shiftKey)
                        props.closePanel()
                        inbox.open(entry())
                      }}
                    >
                      <span class="rb-thread-top">
                        <Show when={choosing()}>
                          <i class="openrho-tick" aria-hidden="true">
                            <Glyph name="check" />
                          </i>
                        </Show>
                        <strong>{sessionTitle(entry().session.title) || language.t("openrho.untitled")}</strong>
                        <OpenRhoChatState entry={entry()} waited />
                      </span>
                      <small class="openrho-chat-about">
                        <Show when={program()}>{(found) => <StartedInMark program={found()} />}</Show>
                        <ChatDoing entry={entry()}>
                          <span>{line().text}</span>
                        </ChatDoing>
                        <Show when={line().sign}>
                          {(found) => (
                            <>
                              <Show when={line().text}>{", "}</Show>
                              <span
                                class="or-pull-sign"
                                data-sign={found().sign}
                                role="img"
                                aria-label={language.t(`openrho.pulls.sign.${found().sign}`, {
                                  number: found().number ?? "",
                                })}
                                title={language.t(`openrho.pulls.sign.${found().sign}`, {
                                  number: found().number ?? "",
                                })}
                              >
                                <Glyph small name={found().sign === "pushed" ? "branch" : "pr"} />
                                <span class="openrho-chat-sign-words">{found().words}</span>
                              </span>
                            </>
                          )}
                        </Show>
                      </small>
                    </Menu.Context.Trigger>
                    <OpenRhoChatMenu inbox={inbox} entry={entry()} onSelect={() => pick(key)} />
                  </Menu.Context>
                  <Show when={!choosing()}>
                    <OpenRhoChatMore
                      class="openrho-chat-dots"
                      label={language.t("openrho.chat.more", {
                        name: sessionTitle(entry().session.title) || language.t("openrho.untitled"),
                      })}
                      inbox={inbox}
                      entry={entry()}
                      onSelect={() => pick(key)}
                    />
                  </Show>
                </div>
              </>
            )
          }}
        </For>
        <Show when={!inbox.loading() && chats().size === 0}>
          <p class="rb-note openrho-empty">{language.t(away() ? "openrho.chats.away.empty" : "openrho.chats.empty")}</p>
        </Show>
        <Show when={!away() && archived().size}>
          {(count) => (
            <button type="button" class="openrho-away" onClick={() => show(true)}>
              <span>{language.t("openrho.chats.away")}</span>
              <small>{count()}</small>
            </button>
          )}
        </Show>
      </div>
      <Show when={servers.list.find((conn) => servers.current(conn))} keyed>
        {(conn) => (
          <ServerProvider conn={conn} signedOut={null}>
            <LiveAgentsBar open={() => props.navigate("agents")} close={props.closePanel} />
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
      {/* The credit comes from this computer's server, which holds the RHOBEAR sign-in. */}
      <Show
        when={servers.list.find((conn) => servers.current(conn))}
        keyed
        fallback={
          <div class="openrho-account">
            <span class="rb-grow" />
            {settings()}
          </div>
        }
      >
        {(conn) => (
          <ServerProvider
            conn={conn}
            signedOut={
              <div class="openrho-account">
                <span class="rb-grow" />
                {settings()}
              </div>
            }
          >
            <PullWatch />
            <OpenRhoFoot credit={() => props.navigate("credit")} working={chatsWork(conn)}>
              {settings()}
            </OpenRhoFoot>
          </ServerProvider>
        )}
      </Show>
    </aside>
  )
}
