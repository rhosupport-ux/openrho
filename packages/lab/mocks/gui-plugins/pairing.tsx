import { useDialog } from "@openrho/ui/context/dialog"
import { QueryClient, QueryClientProvider } from "@tanstack/solid-query"
import { createSignal, type JSX } from "solid-js"
import { usePlugin, type IpcClient } from "../../../plugin/src/gui/index"
import { PluginContext } from "../../../plugin/src/gui/internal"
import type { Pairing } from "../../../gui-plugins/src/pairing/contract"
import { SCREEN_READ_RETRIES } from "../../../gui-plugins/src/pairing/machine"
import type { PairedDevices } from "../../../gui-plugins/src/pairing/devices"
import type { PairingAddressStore, PairingServer } from "../../../gui-plugins/src/pairing/page"
// The pairing page renders inside the app's settings page, which brings these styles.
import "@/settings/settings.css"

export const pairingResponses = [
  "Normal",
  "Screen read fails",
  "Screen change fails",
  "Code arrives slowly",
  "Code request fails",
  "Code refresh fails",
  "Copy fails",
  "Remove fails",
] as const

type Response = (typeof pairingResponses)[number]

async function slowResponse(signal?: AbortSignal) {
  await new Promise<void>((resolve) => setTimeout(resolve, 2000))
  signal?.throwIfAborted()
}

/** In-memory settings, codes and clipboard, scoped to one page instance. */
export function pairingFixture(input: {
  screenActive?: boolean
  response?: Response
  expiresIn?: number
  paired?: PairedDevices
}) {
  const state = {
    screen: input.screenActive ?? false,
    issued: 0,
    paired: input.paired ?? { devices: [] },
    // Exhaust the automatic read retries. A manual retry (or the next write, request or copy) can then succeed.
    failures: input.response === "Screen read fails" ? SCREEN_READ_RETRIES + 1 : 1,
  }

  const fail = (operation: Response) => {
    if (input.response !== operation || state.failures === 0) return

    state.failures -= 1
    throw new Error(operation)
  }

  const server: PairingServer = {
    client: {
      server: {
        info: async () => ({ urls: ["http://localhost:4096"] }),
        pair: async ({ signal }) => {
          if (input.response === "Code arrives slowly") await slowResponse(signal)
          if (state.issued > 0) fail("Code refresh fails")
          fail("Code request fails")
          state.issued += 1
          // As with server codes, encode 16 bytes. A new fixture replays the same sequence of QR codes.
          const code = btoa(`lab:${String(state.issued).padStart(10, "0")}`).replace(/=+$/, "")

          return { code, expires_in: input.expiresIn ?? 300 }
        },
        paired: async () => state.paired,
        unpair: async ({ deviceID }) => {
          if (input.response === "Remove fails") await slowResponse()
          fail("Remove fails")
          state.paired = {
            devices: state.paired.devices.filter((device) => device.id !== deviceID),
            older: deviceID === "older" ? undefined : state.paired.older,
          }
        },
      },
    },
  }

  const client: IpcClient<typeof Pairing.spec> = {
    resetPassword: async (options) => slowResponse(options?.signal),
    screenActive: async () => {
      fail("Screen read fails")

      return state.screen
    },
    setScreenActive: async (enabled) => {
      fail("Screen change fails")
      state.screen = enabled
    },
    // The computer has Tailscale and is signed in, so its own address comes at once.
    tailscale: async () => ({ status: "ready" }),
    tailscaleLogin: async () => ({ status: "ready" }),
    tailscaleServe: async () => ({ status: "served", address: "https://computer.example.ts.net" }),
    state: () => undefined,
    on: () => () => undefined,
  }

  return { server, client, copy: async () => fail("Copy fails") }
}

/** The remembered pairing address, kept in memory for one page instance. */
export function pairingAddress(initial?: string): PairingAddressStore {
  const [value, setValue] = createSignal(initial)

  return {
    get value() {
      return value()
    },
    set: (address) => void setValue(address),
  }
}

/**
 * Stands in for the HostApis the pairing page reads that plugin pages do not provide: dialogs through the app's
 * dialog stack, and a fixture clipboard.
 */
export function PairingHost(props: { children: JSX.Element; copy?: () => Promise<void> }) {
  const base = usePlugin()

  const dialog = useDialog()

  const client = new QueryClient()

  // Dialogs render in the app's dialog stack, outside this subtree, so they get the context again as the host does.
  const scoped = (render: () => JSX.Element) => (
    <QueryClientProvider client={client}>
      <PluginContext.Provider value={context}>{render()}</PluginContext.Provider>
    </QueryClientProvider>
  )
  const context: typeof base = Object.create(base, {
    dialogs: {
      value: {
        open: (render: () => JSX.Element) => {
          void dialog.show(() => scoped(render))
          return { close: () => dialog.close() }
        },
      },
    },
    system: { value: { copy: props.copy ?? (async () => undefined), openExternal: () => undefined } },
  })

  return scoped(() => (
    <div class="settings-screen" style={{ "max-width": "820px", padding: "32px", margin: "0 auto" }}>
      {props.children}
    </div>
  ))
}
