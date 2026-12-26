import { Toast } from "@openrho/ui/toast"
import { createMemo, Show } from "solid-js"
import { PairingHost, pairingAddress, pairingFixture, pairingResponses } from "../../../lab/mocks/gui-plugins/pairing"
import type { PairedDevices } from "./devices"
import type { MainStatus } from "./machine"
import PairingPage from "./page"

const minute = 60_000

/** Two phones and a browser, and phones from before the list. */
const someDevices = (): PairedDevices => ({
  devices: [
    {
      id: "pixel",
      name: "Robin’s Pixel 9",
      time: { paired: Date.now() - 40 * 24 * 60 * minute, used: Date.now() - 3 * minute },
    },
    {
      id: "iphone",
      name: "iPhone",
      time: { paired: Date.now() - 2 * 24 * 60 * minute, used: Date.now() - 26 * 60 * minute },
    },
    { id: "edge", name: "Edge on Windows", time: { paired: Date.now() - 5 * minute } },
  ],
  older: { used: Date.now() - 5 * 60 * minute },
})

type Args = {
  devices: boolean
  mainProcess: MainStatus["status"]
  localServer: boolean
  keepScreenActive: boolean
  response: (typeof pairingResponses)[number]
}

function PairingLab(args: Args) {
  const fixture = createMemo(() =>
    pairingFixture({
      screenActive: args.keepScreenActive,
      response: args.response,
      paired: args.devices ? someDevices() : undefined,
    }),
  )

  return (
    <Show when={fixture()} keyed>
      {(mock) => (
        <PairingHost copy={mock.copy}>
          <PairingPage
            server={() => (args.localServer ? mock.server : undefined)}
            pairing={() => {
              if (args.mainProcess === "pending") return { status: "pending" }

              if (args.mainProcess === "inactive") return { status: "inactive", reason: "disabled" }

              return { status: "active", value: mock.client, generation: 1 }
            }}
            address={pairingAddress()}
          />
          <Toast.Region />
        </PairingHost>
      )}
    </Show>
  )
}

// Each preset starts a fresh page. Within it, losing main or the server also reaches an already-open dialog.
const state = (args: Partial<Args> = {}) => ({
  args,
  render: (props: Args) => <PairingLab {...props} />,
})

export default {
  title: "App/Plugins/Pairing",
  id: "plugins-pairing",
  args: {
    devices: false,
    mainProcess: "active",
    localServer: true,
    keepScreenActive: false,
    response: "Normal",
  } satisfies Args,
  argTypes: {
    mainProcess: { control: "select", options: ["active", "pending", "inactive"] satisfies Args["mainProcess"][] },
    response: { control: "select", options: pairingResponses },
  },
  parameters: {
    docs: {
      description: {
        component: "Desktop Pairing settings. The code itself stands in the app's Pair a Phone place.",
      },
    },
  },
}

function PairPlaceLab(props: { way: "tailscale" | "address"; address?: string }) {
  const mock = pairingFixture({})

  return (
    <PairingHost copy={mock.copy}>
      <div class="or-pair">
        <PairingPage
          pair={props.way}
          server={() => mock.server}
          pairing={() => ({ status: "active", value: mock.client, generation: 1 })}
          address={pairingAddress(props.address)}
        />
      </div>
    </PairingHost>
  )
}

/** The app's Pair a Phone place through an address of one's own, before there is one. */
export const PairAddress = { render: () => <PairPlaceLab way="address" /> }

/** With an address from an earlier pairing the place shows the code at once. */
export const PairKnownAddress = {
  render: () => <PairPlaceLab way="address" address="https://computer.example.com" />,
}

/** Tailscale is there and signed in, so its address and the code come without a word typed. */
export const PairTailscale = { render: () => <PairPlaceLab way="tailscale" /> }

export const Settings = state()

/** Pairing's main side is not running, so pairing is unavailable. */
export const WithoutMainProcess = state({ mainProcess: "inactive" })

/** The display sleep setting cannot be read at first; after the retries, Try again reads it and the switch stays enabled. */
export const ScreenSettingFails = state({ response: "Screen read fails" })

export const MainStarting = state({ mainProcess: "pending" })

export const WithoutLocalServer = state({ localServer: false })

export const ScreenAwake = state({ keepScreenActive: true })

export const ScreenChangeFails = state({ keepScreenActive: true, response: "Screen change fails" })

/** Remove opens a dialog that can change the password too. Older phones go together. */
export const Devices = state({ devices: true })

/** The first Remove fails and the device stays; trying again removes it. */
export const RemoveFails = state({ devices: true, response: "Remove fails" })
