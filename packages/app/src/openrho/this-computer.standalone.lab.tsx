import { createSignal } from "solid-js"
import { useTheme } from "@openrho/ui/theme/context"
import { ThisComputerCard } from "./this-computer-card"
import type { ThisComputerMade } from "./this-computer-made"

const base: ThisComputerMade = {
  sessionID: "ses_lab",
  verdict: "no",
  needsGb: 24,
  hasGb: 8,
  graphics: true,
  ours: { state: "ready", priceUsd: 0.4 },
  creditUsd: 12.4,
  at: 0,
}

const CARDS = {
  no: { ...base, ownModel: { name: "Imagen 4" } },
  tight: { ...base, verdict: "tight", graphics: undefined, needsGb: 20, hasGb: 16, ours: { state: "models" } },
  "no-price": { ...base, ours: { state: "ready" } },
  "no-credit": { ...base, creditUsd: 0 },
  "signed-out": { ...base, ours: { state: "signed_out" }, creditUsd: undefined },
  "no-tool": { ...base, ours: { state: "no_tool" }, creditUsd: undefined },
} satisfies Record<string, ThisComputerMade>

type StoryArgs = { card: keyof typeof CARDS }

/** The card as the chat draws it, with made-up numbers; the lab has no computer and no account. */
function Story(args: StoryArgs) {
  const theme = useTheme()
  const [answer, setAnswer] = createSignal("")

  return (
    <div
      class="rb-app"
      data-theme={theme.mode() === "dark" ? "night" : "light"}
      style={{ "min-height": "100vh", background: "var(--rb-ground)" }}
    >
      <div style={{ width: "min(680px, 90%)", margin: "0 auto", padding: "80px 0" }}>
        <ThisComputerCard made={CARDS[args.card]} onAnswer={setAnswer} />
        <p data-testid="answer" style={{ "margin-top": "24px", color: "var(--rb-muted)" }}>
          {answer()}
        </p>
      </div>
    </div>
  )
}

export default {
  title: "App/OpenRho/This Computer",
  id: "app-openrho-this-computer",
  parameters: { layout: "fullscreen" },
  args: { card: "no" } satisfies StoryArgs,
  argTypes: { card: { control: "select", options: Object.keys(CARDS) } },
  render: (args: StoryArgs) => <Story {...args} />,
}

export const No = { args: { card: "no" } satisfies StoryArgs }

export const Tight = { args: { card: "tight" } satisfies StoryArgs }

export const NoPrice = { args: { card: "no-price" } satisfies StoryArgs }

export const NoCredit = { args: { card: "no-credit" } satisfies StoryArgs }

export const SignedOut = { args: { card: "signed-out" } satisfies StoryArgs }

export const NoTool = { args: { card: "no-tool" } satisfies StoryArgs }
