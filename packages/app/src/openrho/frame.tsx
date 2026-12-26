import { GuardSign } from "./guard/sign"
import { createContext, Show, useContext, type Accessor } from "solid-js"
import type { InboxEntry, SessionInbox } from "@/shell/titlebar/inbox-model"
import { useLanguage } from "@/runtime/i18n/language"
import { ServerConnection, serverName } from "@/runtime/server/registry"
import { sessionTitle } from "@/session/title"
import { startedInProgram } from "./started-in"
import { StartedInMark } from "./started-in-mark"
import { taskDescription, timelineChildTitle } from "@/session/timeline/controller-projection"
import { useAboutChat } from "./about-chat"
import { sideOf } from "./chat-side-model"
import { PlaceHead } from "./place-head"
import { OpenRhoChatMore } from "./chat-menu"
import { rentedName } from "./keep-running/names"
import { chatColor } from "./chat-row"
import { thisComputer } from "./model"
import { useOptionalJobSource } from "@/jobs/source"

/** What the frame reads of the session inbox. */
export type OpenRhoInbox = Pick<
  SessionInbox,
  "entries" | "selected" | "open" | "loading" | "answered" | "rename" | "archive" | "unarchive" | "remove"
>

/** Whether the window shows OpenRho's frame (its own sidebar and chat strip) in place of upstream's headers. */
export const OpenRhoFrame = createContext<Accessor<boolean>>(() => false)

export const useOpenRhoFrame = () => useContext(OpenRhoFrame)

/**
 * Where the chat's own tools mount on the chat top bar: the session screen renders OpenRho's session header slot (the
 * context usage and Session details) there, since the frame hides that header.
 */
export const OpenRhoChatTools = createContext<Accessor<HTMLElement | undefined>>(() => undefined)

/** The machine a chat runs on: this computer for the app's own server, else the server's name. */
export function useMachineName() {
  const language = useLanguage()

  return (conn: ServerConnection.Any) => {
    if (thisComputer(conn, ServerConnection.http(conn)?.url)) return language.t("openrho.machine.this")

    return rentedName(ServerConnection.key(conn), serverName(conn), language.t("openrho.keep.rented"))
  }
}

/**
 * The chat's title, who runs it on which machine, and what else can be done with it. The inbox lists root
 * chats, so a subagent's chat shows under its parent's entry but keeps its own title once its session has loaded.
 */
export function OpenRhoChatTop(props: {
  inbox: OpenRhoInbox
  macInset: boolean
  sessionID?: string
  tools?: (element: HTMLElement) => void
  openRunning?: () => void
}) {
  const language = useLanguage()
  const about = useAboutChat()
  const jobs = useOptionalJobSource()
  const current = () => props.inbox.entries().find((entry: InboxEntry) => props.inbox.selected(entry))

  const running = () => {
    const entry = current()

    return entry && jobs ? jobs.countFor(entry.server, entry.session.id) : 0
  }

  return (
    <header data-component="openrho-chat-top" class="rb-chat-status" data-tauri-drag-region>
      <Show when={current()}>
        {(entry) => {
          const viewed = () => {
            const id = props.sessionID

            if (!id || id === entry().session.id) return entry().session

            return entry().ctx.data.session.get(id)
          }

          return (
            <>
              <Show when={viewed()}>
                {(session) => {
                  // A subagent's chat is named by the task that started it, as OpenRho's header names it.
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

                  return (
                    <h1
                      class="openrho-chat-title"
                      data-deep={chatColor(entry().session.id).deep ? "" : undefined}
                      style={{ "--chat-hue": chatColor(entry().session.id).hue }}
                    >
                      {title() || language.t("openrho.untitled")}
                    </h1>
                  )
                }}
              </Show>
              <Show when={startedInProgram(viewed()?.metadata)}>
                {(program) => (
                  <small class="openrho-started-in">
                    <StartedInMark program={program()} />
                    {language.t("openrho.chat.startedIn", { name: program().name })}
                  </small>
                )}
              </Show>
              {/* A Chat chat keeps no folder. */}
              <Show when={sideOf(viewed()?.agent ?? entry().session.agent) !== "chat" && viewed()}>
                {(session) => <PlaceHead entry={entry()} session={session()} />}
              </Show>
              <small class="rb-muted">{about(entry(), viewed(), false, false)}</small>
            </>
          )
        }}
      </Show>
      <span class="rb-grow" />
      <div ref={props.tools} data-slot="openrho-chat-tools" class="openrho-chat-tools" />
      <Show when={running()}>
        {(count) => (
          <button
            type="button"
            class="rb-btn rb-small openrho-running-count"
            onClick={() => {
              const entry = current()

              if (!entry) return
              jobs?.showSession(entry.server, entry.session.id)
              props.openRunning?.()
            }}
          >
            {language.plural("openrho.jobs.runningCount", count(), { count: count() })}
          </button>
        )}
      </Show>
      <Show when={current()?.ctx.sdk} keyed>
        {(sdk) => (
          <GuardSign
            sdk={sdk}
            sessionID={props.sessionID ?? current()?.session.id}
            directory={current()?.session.location.directory}
          />
        )}
      </Show>
      <Show when={current()}>{(entry) => <OpenRhoChatMore inbox={props.inbox} entry={entry()} open />}</Show>
    </header>
  )
}
