import { createSignal, onCleanup } from "solid-js"
import type { UpdaterState } from "@openrho/plugin/gui/updater"
import { DialogLabRuntime, LAB_DIRECTORY, LAB_SERVER } from "@/lab/dialog-runtime"
import { ServerConnection } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import type { InboxEntry } from "@/shell/titlebar/inbox-model"
import { OpenRhoChatTop, OpenRhoFrame, type OpenRhoInbox } from "./frame"
import { OpenRhoSidebar } from "./sidebar"
import { createUpdate, OpenRhoUpdatePill, OpenRhoUpdating } from "./update"

type Update = "ready" | "busy" | "fails"

// SAFETY: the frame reads of a session only its id, title, place and times.
const chat = (key: string, title: string, status: InboxEntry["status"], ctx: InboxEntry["ctx"]) =>
  ({
    key,
    conn: LAB_SERVER,
    server: ServerConnection.key(LAB_SERVER),
    session: { id: key, title, location: { directory: LAB_DIRECTORY }, time: { created: 0, updated: 0 } },
    status,
    since: undefined,
    ctx,
  }) as InboxEntry

/** A chat the engine lists as cut off. */
const cut = (index: number, ctx: InboxEntry["ctx"]) => {
  const entry = chat(`s-cut-${index}`, `Old job ${index}`, "failed", ctx)

  // SAFETY: as above, with how it ended, as the engine lists it.
  return {
    ...entry,
    session: {
      ...entry.session,
      outcome: "failed",
      state: { name: "broke-off", reason: "cut-off" },
      time: { ...entry.session.time, idle: index },
    },
  } as InboxEntry
}

/** The sidebar and the chat's top bar over one inbox of two chats; the lab's commands show in "ran". */
function Frame(props: { update?: Update; cut?: number }) {
  const [selected, setSelected] = createSignal("s-login")
  const [ran, setRan] = createSignal("nothing")
  // SAFETY: the lab's command mock dispatches "lab:command" only as a CustomEvent whose detail is the command id.
  const record = (event: Event) => setRan(String((event as CustomEvent<string>).detail))

  document.addEventListener("lab:command", record)
  onCleanup(() => document.removeEventListener("lab:command", record))

  const ctx = useGlobal().serverCtx(ServerConnection.key(LAB_SERVER))!

  const entries = [
    chat("s-login", "Fix the login page", "working", ctx),
    chat("s-email", "Draft the launch email", "approval", ctx),
    ...Array.from({ length: props.cut ?? 0 }, (_, index) => cut(index + 1, ctx)),
  ]

  const inbox: OpenRhoInbox = {
    entries: () => entries,
    selected: (entry) => entry.key === selected(),
    rename: async () => {},
    archive: async () => false,
    unarchive: async () => false,
    remove: async () => {},
    open: (entry) => setSelected(entry.key),
    loading: () => false,
    answered: () => true,
  }

  const [state, setState] = createSignal<UpdaterState>(
    props.update ? { status: "ready", version: "2.6.1" } : { status: "up-to-date" },
  )

  const [working, setWorking] = createSignal(props.update === "busy")
  const [tries, setTries] = createSignal(0)

  const update = createUpdate({
    updater: () => ({
      state,
      install: async () => {
        if (props.update === "fails" && setTries(tries() + 1) === 1) throw new Error("no room on the disk")
        setState({ status: "installing", version: "2.6.1" })
      },
    }),
    working,
    calm: 100,
  })

  return (
    <OpenRhoFrame.Provider value={() => true}>
      <div style={{ display: "flex", height: "100vh" }}>
        <OpenRhoSidebar
          inbox={inbox}
          macInset={false}
          navigate={(panel) => setRan(`panel ${panel}`)}
          closePanel={() => setRan("panel closed")}
          update={update}
          items={{ ids: () => [], item: () => undefined }}
        />
        <main style={{ flex: "1" }}>
          <OpenRhoChatTop inbox={inbox} macInset={false} />
          <p data-testid="ran">{ran()}</p>
          <OpenRhoUpdatePill update={update} />
          <button type="button" onClick={() => setWorking(false)}>
            All chats done
          </button>
        </main>
      </div>
      <OpenRhoUpdating update={update} />
    </OpenRhoFrame.Provider>
  )
}

export default {
  title: "App/OpenRho/Frame",
  id: "app-openrho-frame",
  parameters: { layout: "fullscreen" },
  render: (args: { update?: Update; cut?: number }) => (
    <DialogLabRuntime account="signed-in">
      <Frame update={args.update} cut={args.cut} />
    </DialogLabRuntime>
  ),
}

export const SidebarAndTopBar = {}

/** After a start that found seven chats cut off. */
export const CutOff = { args: { cut: 7 } }

export const OneCutOff = { args: { cut: 1 } }

/** The updater has a new version downloaded and ready. */
export const UpdateReady = { args: { update: "ready" } }

/** The same while a chat works. */
export const UpdateBusy = { args: { update: "busy" } }

/** The first try fails. */
export const UpdateFails = { args: { update: "fails" } }
