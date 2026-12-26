import { createSignal, onMount } from "solid-js"
import { PairingHost, pairingAddress, pairingFixture } from "../../../lab/mocks/gui-plugins/pairing"
import PairingPage from "./page"

type Preset = Parameters<typeof pairingFixture>[0]

function PairingDialogLab(props: { preset: Preset; localServer: boolean }) {
  const mock = pairingFixture(props.preset)
  const [opened, setOpened] = createSignal(false)

  // The place needs the server to open. Once open, it follows the server's loss and return.
  onMount(() => setOpened(true))

  return (
    <PairingHost copy={mock.copy}>
      <div class="or-pair">
        <PairingPage
          pair="address"
          server={() => (!opened() || props.localServer ? mock.server : undefined)}
          pairing={() => ({ status: "active", value: mock.client, generation: 1 })}
          address={pairingAddress("https://computer.example.com")}
        />
      </div>
    </PairingHost>
  )
}

const state = (preset: Preset = {}, args?: { localServer: boolean }) => ({
  args,
  render: (props: { localServer: boolean }) => <PairingDialogLab preset={preset} localServer={props.localServer} />,
})

export default {
  title: "App/Dialogs/Pair Device",
  id: "app-dialog-pair-device",
  args: { localServer: true },
}

export const Ready = state()

export const Unavailable = state({}, { localServer: false })

/** The first request shows the code loader. Refresh keeps the previous QR visible until its replacement arrives. */
export const GeneratingCode = state({ response: "Code arrives slowly" })

export const CodeRequestFailed = state({ response: "Code request fails" })

/** Refresh fails once, then the same action fetches a replacement from the error state. */
export const RefreshFailsOnce = state({ response: "Code refresh fails" })

export const ExpiringCode = state({ expiresIn: 5 })

export const CopyFailsOnce = state({ response: "Copy fails" })
