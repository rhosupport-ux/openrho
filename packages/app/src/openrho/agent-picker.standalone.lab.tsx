import { createSignal, onCleanup } from "solid-js"
import { DialogLabRuntime, LAB_LOCKED_SERVER, LAB_SERVER } from "@/lab/dialog-runtime"
import { OpenRhoAgentPicker } from "./agent-picker"

/** The picker with two machines. The lab's command registry runs nothing; the story shows the last command asked for. */
function Picker() {
  const [ran, setRan] = createSignal("nothing")
  // SAFETY: the lab's command mock dispatches "lab:command" only as a CustomEvent whose detail is the command id.
  const record = (event: Event) => setRan(String((event as CustomEvent<string>).detail))
  document.addEventListener("lab:command", record)
  onCleanup(() => document.removeEventListener("lab:command", record))

  return (
    <div style={{ padding: "320px 24px 24px" }}>
      <OpenRhoAgentPicker />
      <p data-testid="ran">{ran()}</p>
    </div>
  )
}

export default {
  title: "App/OpenRho/Agent picker",
  id: "app-openrho-agent-picker",
  render: () => (
    <DialogLabRuntime servers={[LAB_SERVER, LAB_LOCKED_SERVER]}>
      <Picker />
    </DialogLabRuntime>
  ),
}

export const TwoMachines = {}
