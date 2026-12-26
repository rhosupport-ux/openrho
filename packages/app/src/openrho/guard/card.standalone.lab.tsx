import { createSignal, For } from "solid-js"
import type { JsonValue, PermissionRequest } from "@openrho/client/promise"
import type { Guard } from "@openrho/schema/guard"
import { useTheme } from "@openrho/ui/theme/context"
import { DialogLabRuntime } from "@/lab/dialog-runtime"
// The house tokens the guard card is drawn with, as the app loads them.
import "../openrho.css"
import { GuardCard } from "./card"

/** Made-up numbers only: the lab never reads an account or spends anything. */
const FACTS = {
  plan: { helpers: 8, model: "rhobear/glm-5.3-flash", purse: "plan", left: 3212, calls: 5000, unit: "calls" },
  credit: {
    helpers: 8,
    model: "rhobear/glm-5.3-flash",
    makes: "picture",
    pieces: 12,
    price: 0.6,
    atLeast: true,
    purse: "credit",
    left: 12.4,
    unit: "dollars",
  },
  key: { helpers: 12, model: "openai/gpt-5.4", purse: "key", provider: "openai" },
  unknown: { loop: true, makes: "video", purse: "credit" },
  mixed: {
    makes: "picture",
    pieces: 4,
    also: [{ makes: "video", pieces: 1 }],
    price: 1.66,
    purse: "credit",
    left: 10.2,
    unit: "dollars",
  },
} satisfies Record<string, Guard.Big>

type Story = keyof typeof FACTS

// SAFETY: the stories are exactly the keys of FACTS, whose type is the union of them.
const stories = Object.keys(FACTS) as Story[]

/** A card as the chat shows it, with the numbers this file made up. */
function Lab(props: { story?: Story }) {
  const theme = useTheme()
  const [story, setStory] = createSignal<Story>(props.story ?? "credit")

  return (
    <DialogLabRuntime account="signed-in">
      <div
        class="rb-app"
        data-theme={theme.mode() === "dark" ? "night" : "light"}
        style={{
          "min-height": "100vh",
          padding: "64px 48px",
          display: "flex",
          "justify-content": "center",
          "align-items": "flex-start",
        }}
      >
        <div style={{ width: "min(620px, 100%)" }}>
          <div style={{ display: "flex", gap: "8px", "margin-bottom": "24px" }}>
            <For each={stories}>
              {(name) => (
                <button type="button" data-fixture={name} onClick={() => setStory(name)}>
                  {name}
                </button>
              )}
            </For>
          </div>
          <GuardCard
            request={request(FACTS[story()])}
            responding={false}
            onReply={() => undefined}
            onChooseModel={() => undefined}
          />
        </div>
      </div>
    </DialogLabRuntime>
  )
}

/** The question the engine puts under `guard` in a permission request's metadata. */
function request(facts: Guard.Big): PermissionRequest {
  const question = {
    mode: "big",
    findings: [
      {
        kind: "big",
        say: "big",
        title: "start a big job",
        undo: "no",
        key: "big:lab",
        allows: "8 helpers and 12 pictures",
        always: [],
        big: facts,
      },
    ],
    always: [],
    folder: "/Users/alex/work/shop",
    asked: Date.now() - 4000,
  } satisfies Guard.Question

  return {
    id: "per_lab",
    sessionID: "ses_lab",
    action: "execute",
    resources: [],
    // SAFETY: the question is JSON by construction; the client's metadata carries JSON only.
    metadata: { guard: JSON.parse(JSON.stringify(question)) as JsonValue },
    source: { type: "tool", messageID: "msg_lab", id: "call_lab" },
  }
}

export default {
  title: "App/OpenRho/Guard/Big job",
  id: "app-openrho-guard-big",
  parameters: { layout: "fullscreen" },
  args: { story: "credit" },
  argTypes: { story: { control: "select", options: ["plan", "credit", "key", "unknown", "mixed"] } },
  render: (args: { story: Story }) => <Lab story={args.story} />,
}

export const Plan = { args: { story: "plan" } }

export const Credit = { args: { story: "credit" } }

export const OwnKey = { args: { story: "key" } }

export const Unknown = { args: { story: "unknown" } }

export const Mixed = { args: { story: "mixed" } }
