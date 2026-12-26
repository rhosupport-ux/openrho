import type { SessionMessageUser } from "@openrho/client/promise"
import { createSignal } from "solid-js"
import { DialogLabRuntime, LAB_RHOBEAR } from "@/lab/dialog-runtime"
import { OpenSkill, UsedSkills } from "./used"

const say = (because: Record<string, string> | undefined): SessionMessageUser => ({
  type: "user",
  id: "msg_lab",
  time: { created: 0 },
  text: "my dad fixes boats, make him a website",
  metadata: because ? { "openrho/skills": because } : undefined,
})

function Used(props: { because?: Record<string, string>; page: boolean }) {
  const [opened, setOpened] = createSignal("nothing")

  return (
    <div style={{ padding: "24px", "max-width": "640px" }}>
      <p style={{ "text-align": "right" }}>my dad fixes boats, make him a website</p>
      <OpenSkill.Provider value={() => (props.page ? setOpened : undefined)}>
        <UsedSkills message={say(props.because)} />
      </OpenSkill.Provider>
      <p data-testid="opened">{opened()}</p>
    </div>
  )
}

export default {
  title: "App/OpenRho/Used skills",
  id: "app-openrho-used-skills",
  args: {
    page: true,
    because: {
      "background-water-ripples": "boat",
      "style-quiet": "for the look",
      typography: "every page",
      "show-the-thing": "fixes",
      "design-rules": "every page",
    },
  },
  render: (args: { because?: Record<string, string>; page: boolean }) => (
    <DialogLabRuntime account="signed-in" integrations={[LAB_RHOBEAR]}>
      <Used {...args} />
    </DialogLabRuntime>
  ),
}

export const Website = {}

/** A window with no Skills page: the names show, with nothing to press. */
export const Phone = { args: { page: false } }

export const Nothing = { args: { because: undefined } }
