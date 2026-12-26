import { Page } from "../kit"
import type { ShownServerWalk, WalkStep } from "./server-walk"
import { ServerWalkPanel } from "./server-walk-panel"

const steps: WalkStep[] = [
  { id: "ordered", label: "Ordered", state: "done" },
  { id: "booting", label: "Booting", state: "done" },
  { id: "installing", label: "Installing OpenRho", state: "current" },
  { id: "ready", label: "Ready", state: "todo" },
]

const story = (walk: ShownServerWalk) => () => (
  <Page wide>
    <ServerWalkPanel walk={walk} onClose={() => undefined} onOpenHere={() => undefined} onServers={() => undefined} />
  </Page>
)

export default {
  title: "App/OpenRho/Market/Server walk",
  id: "app-openrho-server-walk",
  parameters: { layout: "fullscreen" },
}

export const SettingUp = {
  render: story({ kind: "setting_up", steps, note: "This can take a few minutes." }),
}

export const Ready = {
  render: story({
    kind: "ready",
    id: "sp-12345678-abcd",
    name: "Studio server",
    sizeGb: 8,
    place: "Helsinki, Finland",
    address: "203.0.113.7",
    monthlyUsd: 9,
    nextBillAt: "2027-01-01T00:00:00.000Z",
  }),
}

export const ReadyHere = {
  render: story({
    kind: "ready",
    id: "sp-12345678-abcd",
    name: "Studio server",
    sizeGb: 8,
    place: "Helsinki, Finland",
    address: "203.0.113.7",
    monthlyUsd: 9,
    nextBillAt: "2027-01-01T00:00:00.000Z",
    openHere: "computers:abc",
  }),
}

export const Unpaid = { render: story({ kind: "awaiting_payment" }) }

export const Refunded = { render: story({ kind: "refunded" }) }

export const RefundedNote = { render: story({ kind: "refunded", note: "Your money is back in three days." }) }

export const Failed = { render: story({ kind: "failed" }) }

export const Stopped = { render: story({ kind: "stopped" }) }

export const Ending = {
  render: story({ kind: "ending", endsAt: "2027-01-01T00:00:00.000Z" }),
}

export const Other = { render: story({ kind: "other", note: "The cloud is checking this order." }) }
