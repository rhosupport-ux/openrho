import type { MemoryDisk } from "@openrho/schema/memory-disk"
import { DialogLabRuntime, LAB_RHOBEAR } from "@/lab/dialog-runtime"
import { MemoryDiskView } from "./memory-disk-view"
// The app has these from its sidebar, which a Lab page does not mount.
import "@/openrho/openrho.css"

const state = (over: Partial<MemoryDisk.State> = {}): MemoryDisk.State => ({
  memory: { total: 32_000_000_000, free: 9_600_000_000 },
  disk: { total: 1_000_000_000_000, free: 412_000_000_000 },
  app: 640_000_000,
  loaded: [{ id: "qwen2.5:7b", name: "qwen2.5", bytes: 4_700_000_000, runner: "ollama" }],
  stale: [{ id: "llama3:8b", name: "llama3", bytes: 4_900_000_000, runner: "ollama" }],
  caches: 1_240_000_000,
  ...over,
})

const places = {
  copies: { id: "copies" as const, bytes: 8_400_000_000, unreadable: 0 },
  models: { id: "models" as const, bytes: 22_000_000_000, unreadable: 0 },
  downloads: { id: "downloads" as const, bytes: 1_240_000_000, unreadable: 0 },
  logs: { id: "logs" as const, bytes: 86_000_000, unreadable: 0 },
}

const report: MemoryDisk.CopyReport = {
  at: Date.now() - 3_600_000,
  went: [
    { name: "feat-login", bytes: 5_400_000_000 },
    { name: "fix-scroll", bytes: 3_000_000_000 },
  ],
  stayed: [
    { name: "feat-voice", reason: "notOnRemote", count: 2 },
    { name: "spike-crdt", reason: "changed" },
    { name: "old-api", reason: "keptFiles" },
  ],
}

function Page(props: { state: MemoryDisk.State; places?: Partial<Record<MemoryDisk.PlaceID, unknown>>; copies?: MemoryDisk.Copies; failed?: boolean }) {
  return (
    <div class="rb-app" data-theme="night" style={{ "min-height": "100vh" }}>
      <div style={{ "max-width": "680px", margin: "0 auto", padding: "24px" }}>
        <MemoryDiskView
          state={props.state}
          failed={props.failed ?? false}
          places={(props.places ?? places) as never}
          copies={props.copies}
          rows={[
            { id: "model:qwen", kind: "model", name: "qwen2.5", bytes: 4_700_000_000 },
            { id: "app", kind: "app", bytes: 640_000_000 },
            {
              id: "chat:ses_1",
              kind: "chat",
              sessionID: "ses_1",
              title: "Make the invoice page",
              tools: 2,
              terminals: 1,
              bytes: 310_000_000,
            },
          ]}
          worth={[
            ...(props.copies?.enabled ? [{ id: "copies", what: "copies" as const, bytes: 8_400_000_000 }] : []),
            { id: "llama3:8b", what: "model", bytes: 4_900_000_000, name: "llama3" },
            { id: "caches", what: "caches", bytes: 1_240_000_000 },
          ]}
          onRetry={() => undefined}
          onToggle={() => undefined}
          onClear={() => undefined}
          onRun={() => undefined}
          onStop={() => undefined}
        />
      </div>
    </div>
  )
}

export default {
  title: "App/Settings/Memory and disk",
  id: "app-settings-memory-disk",
  args: { state: state(), places, copies: { enabled: false } },
  render: (args: { state: MemoryDisk.State; places?: typeof places; copies?: MemoryDisk.Copies }) => (
    <DialogLabRuntime account="signed-in" integrations={[LAB_RHOBEAR]}>
      <Page {...args} />
    </DialogLabRuntime>
  ),
}

/** Each place still counting. */
export const Counting = { args: { state: state(), places: { copies: "counting", models: "counting", downloads: "counting", logs: "counting" } } }

/** No room left on the disk. */
export const FullDisk = { args: { state: state({ disk: { total: 1_000_000_000_000, free: 0 } }), places } }

/** Nothing worth clearing. */
export const NothingToClear = { args: { state: state({ caches: 0, stale: [] }), places: { ...places, copies: { ...places.copies, bytes: 0 } } } }

/** Folders that could not be read, and a disk that could not be read. */
export const Unreadable = {
  args: {
    state: state({ disk: { total: 0, free: 0 } }),
    places: { ...places, logs: { id: "logs" as const, bytes: 0, unreadable: 12 } },
  },
}

/** The switch on, after a look. */
export const SwitchOn = { args: { state: state(), places, copies: { enabled: true, report } } }

/** The numbers did not load. */
export const Failed = { args: { state: state(), places, failed: true } }
