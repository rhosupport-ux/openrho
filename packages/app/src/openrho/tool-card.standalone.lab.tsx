import { OpenRhoErrorCard } from "./credit-card"
import { OpenRhoFrame } from "./frame"
import { OpenRhoToolCard } from "./tool-card"

/** Steps as OpenRho draws them: one card per tool, out of credit as amber. A script keeps OpenCode's row (e2e). */
function Steps() {
  return (
    <OpenRhoFrame.Provider value={() => true}>
      <div style={{ display: "grid", gap: "8px", padding: "24px", "max-width": "640px" }}>
        <OpenRhoToolCard
          tool="bash"
          status="completed"
          input={{ command: "ls", description: "List the files" }}
          metadata={{}}
          output="README.md\nsrc\n"
        />
        <OpenRhoToolCard
          tool="write"
          status="error"
          input={{ filePath: "src/page.tsx", content: "x" }}
          metadata={{}}
          error="Permission denied: src/page.tsx"
        />
        <OpenRhoToolCard tool="read" status="completed" input={{ filePath: "src/app.ts" }} metadata={{}} />
        <OpenRhoErrorCard message="Your RHOBEAR balance has run out. Add credit to continue." />
      </div>
    </OpenRhoFrame.Provider>
  )
}

export default {
  title: "App/OpenRho/Steps",
  id: "app-openrho-steps",
  render: () => <Steps />,
}

export const InTheFrame = {}
