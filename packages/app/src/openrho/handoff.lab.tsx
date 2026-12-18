import { HandoffScreen } from "./handoff-screen"

export default {
  title: "OpenRho / Handoff",
  render: () => (
    <div class="rb-app" style={{ padding: "16px", "max-width": "640px", margin: "auto" }}>
      <HandoffScreen
        job={{ folder: "/workspace/rho", branch: "feature/account", commit: "a1b2c3d", summary: "Finish the account screen and run its regression tests." }}
        models={[{ providerID: "rhobear", id: "preview", name: "OpenRho coding model", enabled: true, type: "chat" }]}
        onStart={async () => {}}
        onCancel={() => {}}
      />
    </div>
  ),
}

export const Ready = {}
