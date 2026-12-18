import { createSignal, onCleanup } from "solid-js"
import { DialogLabRuntime, LAB_SERVER } from "@/lab/dialog-runtime"
import { ServerConnection } from "@/runtime/server/registry"
import type { InboxEntry } from "@/shell/titlebar/inbox-model"
import { OpenRhoChatTop, OpenRhoFrame, type OpenRhoInbox } from "./frame"
import { OpenRhoSidebar } from "./sidebar"

// SAFETY: the frame reads of an entry only key, conn, session.title and status; it never reads the server context.
const chat = (key: string, title: string, status: InboxEntry["status"]) =>
  ({
    key,
    conn: LAB_SERVER,
    server: ServerConnection.key(LAB_SERVER),
    session: { id: key, title, time: { created: 0, updated: 0 } },
    status,
    since: undefined,
  }) as InboxEntry

/** The sidebar and the chat's top bar over one inbox of two chats; the lab's commands show in "ran". */
function Frame() {
  const [selected, setSelected] = createSignal("s-login")
  const [ran, setRan] = createSignal("nothing")
  // SAFETY: the lab's command mock dispatches "lab:command" only as a CustomEvent whose detail is the command id.
  const record = (event: Event) => setRan(String((event as CustomEvent<string>).detail))

  document.addEventListener("lab:command", record)
  onCleanup(() => document.removeEventListener("lab:command", record))

  const entries = [
    chat("s-login", "Fix the login page", "working"),
    chat("s-email", "Draft the launch email", "approval"),
  ]

  const inbox: OpenRhoInbox = {
    entries: () => entries,
    selected: (entry) => entry.key === selected(),
    open: (entry) => setSelected(entry.key),
    loading: () => false,
  }

  return (
    <OpenRhoFrame.Provider value={() => true}>
      <div style={{ display: "flex", height: "100vh" }}>
        <OpenRhoSidebar
          inbox={inbox}
          macInset={false}
          navigate={(panel) => setRan(`panel ${panel}`)}
          closePanel={() => setRan("panel closed")}
        />
        <main style={{ flex: "1" }}>
          <OpenRhoChatTop inbox={inbox} macInset={false} />
          <p data-testid="ran">{ran()}</p>
        </main>
      </div>
    </OpenRhoFrame.Provider>
  )
}

export default {
  title: "App/OpenRho/Frame",
  id: "app-openrho-frame",
  parameters: { layout: "fullscreen" },
  render: () => (
    <DialogLabRuntime account="signed-in">
      <Frame />
    </DialogLabRuntime>
  ),
}

export const SidebarAndTopBar = {}
