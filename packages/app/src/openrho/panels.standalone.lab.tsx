import { createSignal, onCleanup, Show } from "solid-js"
import { DialogLabRuntime, LAB_RHOBEAR, type LabAccount } from "@/lab/dialog-runtime"
import { createSessionInbox } from "@/shell/titlebar/inbox-model"
import { ToastRegion } from "@/shell/notifications/toast"
import type { Panel } from "./panel-model"
import { OpenRhoPanel } from "./panels"
import { OpenRhoFrame, type OpenRhoInbox } from "./frame"
import { OpenRhoSidebar } from "./sidebar"

type PanelArgs = { panel: Panel; account: LabAccount; failsOnce?: boolean; sidebar?: boolean }

/** One panel; the commands the lab's registry is asked for, and the panel it is sent to, show in "ran". Closing it
 * unmounts it, as the shell does, and "Open it again" brings it back. Toasts show as the shell shows them. */
function Panels(props: PanelArgs) {
  const [ran, setRan] = createSignal("nothing")
  const [open, setOpen] = createSignal(true)
  // SAFETY: the lab's command mock dispatches "lab:command" only as a CustomEvent whose detail is the command id.
  const record = (event: Event) => setRan(String((event as CustomEvent<string>).detail))

  document.addEventListener("lab:command", record)
  onCleanup(() => document.removeEventListener("lab:command", record))

  return (
    <div style={{ display: "flex", height: "100%" }}>
      <p data-testid="ran" style={{ position: "absolute", bottom: 0, right: 0 }}>
        {ran()}
      </p>
      <ToastRegion />
      <Show when={props.sidebar}>
        <OpenRhoFrame.Provider value={() => true}>
          <OpenRhoSidebar
            inbox={noChats}
            macInset={false}
            panel={open() ? props.panel : undefined}
            navigate={(panel) => setRan(`panel ${panel}`)}
            closePanel={() => setOpen(false)}
            items={{ ids: () => [], item: () => undefined }}
          />
        </OpenRhoFrame.Provider>
      </Show>
      <div style={{ position: "relative", flex: 1 }}>
        <Show
          when={open()}
          fallback={
            <button type="button" onClick={() => setOpen(true)}>
              Open it again
            </button>
          }
        >
          <OpenRhoPanel
            panel={props.panel}
            inbox={createSessionInbox()}
            close={() => {
              setOpen(false)
              setRan("closed")
            }}
            navigate={(panel) => setRan(`panel ${panel}`)}
            macInset={false}
          />
        </Show>
      </div>
    </div>
  )
}

const noChats: OpenRhoInbox = { entries: () => [], selected: () => false, open: () => {}, loading: () => false }

export default {
  title: "App/OpenRho/Panels",
  id: "app-openrho-panels",
  parameters: { layout: "fullscreen" },
  args: { panel: "models", account: "signed-in" },
  argTypes: {
    panel: { control: "select", options: ["keys", "models", "connectors", "servers", "agents", "machines"] },
    account: { control: "select", options: ["signed-in", "spent", "new-account", "signed-out"] },
    failsOnce: { control: "boolean" },
    sidebar: { control: "boolean" },
  },
  render: (args: PanelArgs) => (
    <DialogLabRuntime account={args.account} failsOnce={args.failsOnce} integrations={[LAB_RHOBEAR]}>
      <div style={{ position: "relative", height: "100vh" }}>
        <Panels {...args} />
      </div>
    </DialogLabRuntime>
  ),
}

/** API keys for a signed-in account: this app's key, one that revokes and one whose revoke fails. */
export const ApiKeys = {}

export const SignedOut = { args: { account: "signed-out" } }

export const SignedOutWithSidebar = { args: { account: "signed-out", sidebar: true } }

export const ServersSignedOut = { args: { panel: "servers", account: "signed-out" } }

export const McpSignedOut = { args: { panel: "connectors", account: "signed-out" } }

/** A new account: no keys yet, and no MCP servers on this computer. */
export const ApiNewAccount = { args: { account: "new-account" } }

/** Every account read fails once, the way the cloud does when it can't be reached, and works on Try again. */
export const ApiCloudDown = { args: { failsOnce: true } }

/** The person's own keys and the models on this computer. */
export const YourKeys = { args: { panel: "keys", account: "signed-out" } }

export const McpPlan = { args: { panel: "connectors" } }

export const McpNoPlan = { args: { panel: "connectors", account: "new-account" } }

/** The MCP plan's calls are used up and it doesn't renew. */
export const McpSpent = { args: { panel: "connectors", account: "spent" } }

export const McpCloudDown = { args: { panel: "connectors", failsOnce: true } }

export const Servers = { args: { panel: "servers" } }

export const NoServers = { args: { panel: "servers", account: "new-account" } }

export const ServersCloudDown = { args: { panel: "servers", failsOnce: true } }

export const Agents = { args: { panel: "agents" } }

export const Machines = { args: { panel: "machines" } }
