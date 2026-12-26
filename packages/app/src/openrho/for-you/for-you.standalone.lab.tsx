import { useTheme } from "@openrho/ui/theme/context"
import type { SessionMetadata } from "@openrho/client/promise"
import { createSignal, onMount } from "solid-js"
import {
  createLabFetch,
  createMemoryStorage,
  DialogLabRuntime,
  LAB_DIRECTORY,
  LAB_SERVER,
} from "@/lab/dialog-runtime"
import type { Platform } from "@/runtime/platform/platform"
import { ServerConnection } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import type { InboxEntry } from "@/shell/titlebar/inbox-model"
import { ToastRegion } from "@/shell/notifications/toast"
import { createUpdate } from "../update"
import { OpenRhoFrame, type OpenRhoInbox } from "../frame"
import { OpenRhoSidebar } from "../sidebar"
import { ForYouPlace } from "./place"
import type { ReadCardFile } from "./media"
import driverho from "../driverho.png"

const AT = Date.UTC(2026, 11, 24, 9, 0, 0)

const cards = {
  doors: {
    id: "call_doors",
    sessionID: "ses_doors",
    time: AT + 2,
    title: "Which door?",
    text: "Both fit the wall. The red one is the one the plans were drawn with.",
    asks: true,
    choices: [
      { label: "The red one", detail: "Costs nothing and is already in the plans." },
      { label: "The blue one", detail: "Arrives in a week." },
    ],
  },
  wall: {
    id: "call_wall",
    sessionID: "ses_wall",
    time: AT + 1,
    title: "The wall is up",
    text: "Here it is from the street.",
    asks: false,
    files: [{ path: `${LAB_DIRECTORY}/wall.png`, mime: "image/png" }],
  },
  note: {
    id: "call_note",
    sessionID: "ses_note",
    time: AT,
    title: "A shorter week",
    text: "The plan for next week is written. Nothing needs you until Monday.",
    asks: false,
  },
}

function ForYouStory() {
  const theme = useTheme()
  const ctx = useGlobal().serverCtx(ServerConnection.key(LAB_SERVER))!

  const chat = (id: string, title: string, card: SessionMetadata[string], asking = false): InboxEntry => ({
    key: `${ServerConnection.key(LAB_SERVER)}\u0000${id}`,
    conn: LAB_SERVER,
    server: ServerConnection.key(LAB_SERVER),
    ctx,
    session: {
      id,
      projectID: "prj_openrho",
      cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      time: { created: AT, updated: AT },
      title,
      location: { directory: LAB_DIRECTORY },
      metadata: { forYou: card },
      state: asking ? { name: "needs-you", reason: "question" } : { name: "done" },
    },
    status: asking ? "input" : "ready",
    since: undefined,
  })

  const entries = [
    chat("ses_doors", "The garden wall", cards.doors, true),
    chat("ses_wall", "Build the wall", cards.wall),
    chat("ses_note", "Plan next week", cards.note),
  ]

  const inbox: OpenRhoInbox = {
    entries: () => entries,
    selected: () => false,
    open: () => {},
    loading: () => false,
    answered: () => true,
    rename: async () => {},
    archive: async () => false,
    unarchive: async () => false,
    remove: async () => {},
  }

  // The picture comes from the app's own files, as a real card's file comes from the chat's machine.
  const readFile: ReadCardFile = async () =>
    new Blob([await (await fetch(driverho)).arrayBuffer()], { type: "image/png" })

  return (
    // The app renders a panel outside the frame, so its page's own box is the standard composer. The story must show
    // that box, not the frame's round button.
    <OpenRhoFrame.Provider value={() => false}>
      <div
        class="rb-app"
        data-theme={theme.mode() === "dark" ? "night" : "light"}
        style={{ display: "flex", position: "relative", height: "100vh" }}
      >
        <ToastRegion />
        <OpenRhoSidebar
          inbox={inbox}
          macInset={false}
          panel="for-you"
          navigate={() => {}}
          closePanel={() => {}}
          update={createUpdate({ updater: () => undefined, working: () => false })}
          items={{ ids: () => [], item: () => undefined }}
        />
        <div style={{ position: "relative", flex: 1 }}>
          <section data-component="openrho-panel" aria-labelledby="for-you-lab-title">
            <header class="rb-chat-status openrho-panel-header">
              <h1 id="for-you-lab-title" class="openrho-panel-title">
                For You
              </h1>
            </header>
            <div class="or-body">
              <ForYouPlace inbox={inbox} close={() => {}} readFile={readFile} />
            </div>
          </section>
        </div>
      </div>
    </OpenRhoFrame.Provider>
  )
}

export default {
  title: "App/OpenRho/For You",
  id: "app-openrho-for-you",
  parameters: { layout: "fullscreen" },
  render: () => (
    <DialogLabRuntime account="signed-in">
      <ForYouStory />
    </DialogLabRuntime>
  ),
}

/** An answer to pick, a picture, and words alone: the three cards a chat can put up. */
export const ThreeCards = {}

/** The writes a card makes: a prompt (an answer) and a session PATCH (Done). */
const held: { resolve: (response: Response) => void; reject: (error: Error) => void }[] = []

const patches: string[] = []

let promptMode: "ok" | "hang" | "fail" = "ok"

let patchMode: "ok" | "hang" | "fail" = "ok"

const labBase = createLabFetch()

/** The lab's own server, with an answer or Done held or refused when the test asks. */
// SAFETY: the platform's fetch is Bun's type, which also has a `preconnect` helper this lab never uses; the function
// answers a request as fetch does.
const failureFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const request = input instanceof Request ? input : new Request(input, init)

  if (request.url.includes("/prompt")) {
    if (promptMode === "fail") throw new TypeError("Failed to fetch")

    if (promptMode === "hang") return new Promise<Response>((resolve, reject) => held.push({ resolve, reject }))
  }

  if (request.url.includes("/api/session/") && request.method.toUpperCase() === "PATCH") {
    patches.push(await request.clone().text())

    if (patchMode === "fail") throw new TypeError("Failed to fetch")

    if (patchMode === "hang") return new Promise<Response>((resolve, reject) => held.push({ resolve, reject }))
  }

  return labBase(request)
}) as typeof fetch

const failurePlatform: Platform = {
  platform: "web",
  openExternal() {},
  restart: async () => {},
  notify: async () => {},
  storage: createMemoryStorage(),
  fetch: failureFetch,
}

type FailureCard = SessionMetadata[string]

/** A page a test can put cards on and take them down from, and whose writes it can hold or refuse. */
function FailureStory() {
  const theme = useTheme()
  const ctx = useGlobal().serverCtx(ServerConnection.key(LAB_SERVER))!
  const [entries, setEntries] = createSignal<InboxEntry[]>([])

  const chat = (id: string, title: string, card: FailureCard, asking: boolean): InboxEntry => ({
    key: `${ServerConnection.key(LAB_SERVER)}\u0000${id}`,
    conn: LAB_SERVER,
    server: ServerConnection.key(LAB_SERVER),
    ctx,
    session: {
      id,
      projectID: "prj_openrho",
      cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      time: { created: AT, updated: AT },
      title,
      location: { directory: LAB_DIRECTORY },
      metadata: { forYou: card },
      state: asking ? { name: "needs-you", reason: "question" } : { name: "done" },
    },
    status: asking ? "input" : "ready",
    since: undefined,
  })

  const add = (id: string, title: string, card: FailureCard, asking: boolean) =>
    setEntries((current) => [...current.filter((entry) => entry.session.id !== id), chat(id, title, card, asking)])

  const replace = (id: string, card: FailureCard | undefined) =>
    setEntries((current) =>
      current.map((entry) =>
        entry.session.id === id
          ? { ...entry, session: { ...entry.session, metadata: card === undefined ? undefined : { forYou: card } } }
          : entry,
      ),
    )

  const inbox: OpenRhoInbox = {
    entries,
    selected: () => false,
    open: () => {},
    loading: () => false,
    answered: () => true,
    rename: async () => {},
    archive: async () => false,
    unarchive: async () => false,
    remove: async () => {},
  }

  onMount(() =>
    Object.assign(window, {
      openrhoForYou: {
        add,
        replace,
        prompt: (mode: "ok" | "hang" | "fail") => (promptMode = mode),
        patch: (mode: "ok" | "hang" | "fail") => (patchMode = mode),
        resolve: () => held.splice(0).forEach((item) => item.resolve(new Response(null, { status: 204 }))),
        reject: () => held.splice(0).forEach((item) => item.reject(new TypeError("Failed to fetch"))),
        patches: () => patches.slice(),
      },
    }),
  )

  return (
    <div
      class="rb-app"
      data-theme={theme.mode() === "dark" ? "night" : "light"}
      style={{ position: "relative", height: "100vh" }}
    >
      <ToastRegion />
      <section data-component="openrho-panel" aria-labelledby="for-you-failures-title">
        <header class="rb-chat-status openrho-panel-header">
          <h1 id="for-you-failures-title" class="openrho-panel-title">
            For You
          </h1>
        </header>
        <div class="or-body">
          <ForYouPlace inbox={inbox} close={() => {}} />
        </div>
      </section>
    </div>
  )
}

/** Cards that arrive and fail while the page is open, driven from a component test through `window.openrhoForYou`. */
export const Failures = {
  render: () => (
    <DialogLabRuntime account="signed-in" platform={failurePlatform}>
      <FailureStory />
    </DialogLabRuntime>
  ),
}

