import { createContext, Show, useContext, type Accessor } from "solid-js"
import type { InboxEntry, SessionInbox } from "@/shell/titlebar/inbox-model"
import { useCommand } from "@/shell/commands/command"
import { useLanguage } from "@/runtime/i18n/language"
import { ServerConnection, serverName } from "@/runtime/server/registry"
import { sessionTitle } from "@/session/title"
import { taskDescription, timelineChildTitle } from "@/session/timeline/controller-projection"
import { inboxState, STATE_KEY, thisComputer } from "./model"

/** What the frame reads of the session inbox. */
export type OpenRhoInbox = Pick<SessionInbox, "entries" | "selected" | "open" | "loading">

/** Whether the window shows OpenRho's frame (its own sidebar and chat strip) in place of OpenCode's headers. */
export const OpenRhoFrame = createContext<Accessor<boolean>>(() => false)

export const useOpenRhoFrame = () => useContext(OpenRhoFrame)

/** The composer's empty text under OpenRho's frame; the composer also mounts where the app's language is not. */
export const OpenRhoPlaceholder = createContext<Accessor<string | undefined>>(() => undefined)

/**
 * Where the chat's own tools mount on the chat top bar: the session screen renders OpenCode's session header slot (the
 * context usage and Session details) there, since the frame hides that header.
 */
export const OpenRhoChatTools = createContext<Accessor<HTMLElement | undefined>>(() => undefined)

/** The machine a chat runs on: this computer for the app's own server, else the server's name. */
export function useMachineName() {
  const language = useLanguage()

  return (conn: ServerConnection.Any) => {
    if (thisComputer(conn, ServerConnection.http(conn)?.url)) return language.t("openrho.machine.this")

    return serverName(conn)
  }
}

/**
 * The chat's title, who runs it on which machine, its state, and the account (builds-2 top strip). The inbox lists root
 * chats, so a subagent's chat shows under its parent's entry but keeps its own title once its session has loaded.
 */
export function OpenRhoChatTop(props: {
  inbox: OpenRhoInbox
  macInset: boolean
  sessionID?: string
  tools?: (element: HTMLElement) => void
}) {
  const language = useLanguage()
  const command = useCommand()
  const machine = useMachineName()
  const current = () => props.inbox.entries().find((entry: InboxEntry) => props.inbox.selected(entry))

  return (
    <header data-component="openrho-chat-top" class="rb-chat-status" data-tauri-drag-region>
      <Show when={current()}>
        {(entry) => {
          const state = () => inboxState(entry().status)

          const viewed = () => {
            const id = props.sessionID

            if (!id || id === entry().session.id) return entry().session

            return entry().ctx.data.session.get(id)
          }

          return (
            <>
              <Show when={viewed()}>
                {(session) => {
                  // A subagent's chat is named by the task that started it, as OpenCode's header names it.
                  const title = () => {
                    const parentID = session().parentID

                    const task = parentID
                      ? entry()
                          .ctx.data.session.message.list(parentID)
                          .map((message) => taskDescription(message, session().id))
                          .findLast((value): value is string => !!value)
                      : undefined

                    return timelineChildTitle({
                      parentID,
                      taskDescription: task,
                      title: sessionTitle(session().title),
                      fallback: language.t("openrho.untitled"),
                    })
                  }

                  return <h1 class="openrho-chat-title">{title() || language.t("openrho.untitled")}</h1>
                }}
              </Show>
              <small class="rb-muted">
                {language.t("openrho.agentOn", {
                  agent: language.t("openrho.agent.rho"),
                  machine: machine(entry().conn),
                })}
              </small>
              <span class="rb-chat-state" data-state={state()}>
                {language.t(STATE_KEY[state()])}
              </span>
            </>
          )
        }}
      </Show>
      <span class="rb-grow" />
      <div ref={props.tools} data-slot="openrho-chat-tools" class="openrho-chat-tools" />
      <button
        type="button"
        class="rb-acct openrho-acct"
        aria-label={language.t("openrho.account")}
        onClick={() => command.trigger("settings.open")}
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
          <circle cx="12" cy="8.5" r="3.5" />
          <path d="M5 19.5c1.4-3.2 4-4.8 7-4.8s5.6 1.6 7 4.8" />
        </svg>
      </button>
    </header>
  )
}
