import { createMemo, createResource, createSignal, onCleanup, Show } from "solid-js"
import type { MemoryDisk } from "@openrho/schema/memory-disk"
import { formatServerError } from "@/runtime/server/errors"
import { useServerSDK } from "@/runtime/server/client"
import { useGlobal } from "@/runtime/server/runtime"
import { ServerConnection } from "@/runtime/server/registry"
import { useTabs } from "@/shell/tabs/tabs"
import { useJobSource } from "@/jobs/source"
import { showToast } from "@/shell/notifications/toast"
import { useLanguage } from "@/runtime/i18n/language"
import { arrived } from "../../openrho/arrived"
import { useT } from "../../openrho/use-t"
import { order, PLACES, worth, type MemoryRow, type Worth } from "./memory-disk-model"
import { MemoryDiskView, StopSheet, type PlaceReading } from "./memory-disk-view"

/** How often the page reads the numbers again while it stands open; never faster, and nothing once it closes. */
const EVERY = 10_000

export function SettingsMemoryDisk() {
  const t = useT()
  const language = useLanguage()
  const sdk = useServerSDK()
  const global = useGlobal()
  const tabs = useTabs()
  const jobs = useJobSource()
  const serverKey = createMemo(() => ServerConnection.key(sdk.server))
  const [stopping, setStopping] = createSignal<Extract<MemoryRow, { kind: "chat" }>>()
  const [places, setPlaces] = createSignal<Partial<Record<MemoryDisk.PlaceID, PlaceReading>>>(
    Object.fromEntries(PLACES.map((id) => [id, "counting" as const])),
  )
  const [held, setHeld] = createSignal<readonly MemoryDisk.Process[]>([])

  const fail = (error: unknown) =>
    showToast({
      variant: "error",
      title: t("openrho.memoryDisk.failed"),
      description: formatServerError(error, language.t),
    })

  const [asked, numbers] = createResource(() => sdk.api.experimental.memoryDisk.state().then((value) => value))
  const [sweeps, report] = createResource(() => sdk.api.experimental.memoryDisk.copies.read().then((value) => value))

  // Read through `arrived`: a resource that is asked again takes the page off the screen, and one that failed breaks it.
  const state = () => arrived(asked)
  const copies = () => arrived(sweeps)

  /** Each place answers when it has counted, so a big folder never holds the page. */
  const measure = (id: MemoryDisk.PlaceID) =>
    void sdk.api.experimental.memoryDisk
      .place({ id })
      .then((value) => setPlaces((all) => ({ ...all, [id]: value })))
      .catch(() => setPlaces((all) => ({ ...all, [id]: { id, bytes: 0, unreadable: 1 } })))

  PLACES.forEach(measure)

  // Its own terminals are the memory a chat can be said to hold; the engine reads them.
  const askHeld = () => {
    const pids = jobs.terminals().map((entry) => entry.row.pid)
    if (!pids.length) return setHeld([])
    void sdk.api.experimental.memoryDisk
      .processes({ pids })
      .then(setHeld)
      .catch(() => setHeld([]))
  }

  askHeld()

  const clock = setInterval(() => {
    void numbers.refetch()
    void report.refetch()
    askHeld()
  }, EVERY)

  onCleanup(() => clearInterval(clock))

  const bytesOf = (pids: readonly number[]) => {
    const found = held().filter((item) => pids.includes(item.pid))
    if (!found.length) return undefined
    return found.reduce((all, item) => all + item.bytes, 0)
  }

  const rows = createMemo<MemoryRow[]>(() => {
    const current = state()
    if (!current) return []
    const chats = new Map<string, { tools: number; terminals: number[] }>()
    for (const entry of jobs.running()) {
      if (entry.server !== serverKey()) continue
      const row = chats.get(entry.row.sessionID) ?? { tools: 0, terminals: [] }
      chats.set(entry.row.sessionID, { ...row, tools: row.tools + 1 })
    }
    for (const entry of jobs.terminals()) {
      if (entry.server !== serverKey()) continue
      const row = chats.get(entry.row.sessionID) ?? { tools: 0, terminals: [] }
      chats.set(entry.row.sessionID, { ...row, terminals: [...row.terminals, entry.row.pid] })
    }
    return order([
      { id: "app", kind: "app", bytes: current.app },
      ...current.loaded.map((model) => ({
        id: `model:${model.id}`,
        kind: "model" as const,
        name: model.name,
        bytes: model.bytes,
      })),
      ...[...chats].map(([sessionID, chat]) => ({
        id: `chat:${sessionID}`,
        kind: "chat" as const,
        sessionID,
        title: global.serverCtx(serverKey())?.data.session.get(sessionID as never)?.title,
        tools: chat.tools,
        terminals: chat.terminals.length,
        bytes: bytesOf(chat.terminals),
      })),
    ])
  })

  const clearing = createMemo(() =>
    worth({
      caches: state()?.caches ?? 0,
      stale: state()?.stale ?? [],
      copies: {
        bytes: (places().copies as MemoryDisk.Place | undefined)?.bytes ?? 0,
        enabled: copies()?.enabled === true,
      },
    }),
  )

  /** The folders chats have open in this window, which the engine cannot see for itself. */
  const inUse = () =>
    tabs.store.flatMap((tab) => {
      if (tab.type === "draft") return tab.server === serverKey() ? [tab.directory] : []
      if (tab.type !== "session") return []
      const directory = global.serverCtx(tab.server)?.data.session.get(tab.sessionId)?.location.directory
      return directory ? [directory] : []
    })

  const toggle = (on: boolean) => {
    void sdk.api.experimental.memoryDisk.copies
      .update({ enabled: on })
      .then(() => void report.refetch())
      .catch(fail)
  }

  const run = () => {
    void sdk.api.experimental.memoryDisk.copies
      // The person asked for this look, so it does not wait for the day's own.
      .run({ inUse: inUse(), force: true })
      .then(() => {
        void report.refetch()
        measure("copies")
      })
      .catch(fail)
  }

  const clear = (item: Worth) => {
    void sdk.api.experimental.memoryDisk
      .clear(item.what === "caches" ? { what: "caches" } : { what: "model", id: item.id })
      .then(() => {
        void numbers.refetch()
        if (item.what === "model") measure("models")
        else measure("downloads")
      })
      .catch(fail)
  }

  const stop = () => {
    const row = stopping()
    setStopping(undefined)
    if (!row) return
    void sdk.api.session
      .interrupt({ sessionID: row.sessionID as never })
      .then(() => void numbers.refetch())
      .catch(fail)
  }

  return (
    <>
      <div class="settings-tab-header">
        <div class="settings-tab-header-row">
          <div class="flex min-w-0 flex-col gap-1">
            <h2 class="settings-tab-title">{t("openrho.memoryDisk.title")}</h2>
            <p class="settings-tab-description">{t("openrho.memoryDisk.lead")}</p>
          </div>
        </div>
      </div>
      <MemoryDiskView
        state={state()}
        failed={!!asked.error}
        places={places()}
        copies={copies()}
        rows={rows()}
        worth={clearing()}
        onRetry={() => void numbers.refetch()}
        onToggle={toggle}
        onClear={clear}
        onRun={run}
        onStop={setStopping}
      />
      <Show when={stopping()}>
        {(row) => <StopSheet title={row().title} onCancel={() => setStopping(undefined)} onStop={stop} />}
      </Show>
    </>
  )
}
