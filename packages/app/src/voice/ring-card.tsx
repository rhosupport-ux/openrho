import { useNavigate } from "@solidjs/router"
import { createSignal, Show } from "solid-js"
import { useAgentName } from "@/openrho/agent-name"
import { Button, Glyph } from "@/openrho/kit"
import { useT } from "@/openrho/use-t"
import { usePlatform } from "@/runtime/platform/platform"
import { ServerConnection } from "@/runtime/server/registry"
import { showToast } from "@/shell/notifications/toast"
import { tabHref, useTabs } from "@/shell/tabs/tabs"
import { Ring } from "@openrho/schema/ring"
import { canTalk, pickUp, talkTo } from "./dial"
import { answerRing, rings, type Ringing } from "./ring"
import "./ring-card.css"

/** An agent rings: a card in the corner, never over the message box, one at a time. */
export function RingOverlay() {
  return (
    <Show when={rings()[0]} keyed>
      {(ring) => <RingCard ring={ring} />}
    </Show>
  )
}

function RingCard(props: { ring: Ringing }) {
  const t = useT()
  const name = useAgentName()
  const platform = usePlatform()
  const tabs = useTabs()
  const navigate = useNavigate()
  const [text, setText] = createSignal("")
  const send = (answer: string) =>
    answerRing(props.ring, answer).then((sent) => {
      if (!sent) showToast({ title: t("openrho.ring.unsent") })
    })

  const answer = () => {
    const server = ServerConnection.Key.make(props.ring.server)
    const tab = tabs.addSessionTab({ server, sessionId: props.ring.sessionID })
    const talks = canTalk(platform)
    // Before the chat is shown: a talk that is open moves with it, and has to know why.
    if (talks) talkTo(props.ring.sessionID)
    navigate(tabHref(tab))
    void send(pickUp(talks))
  }

  return (
    <section class="rb-app or-ring" data-component="openrho-ring" role="alertdialog" aria-label={t("openrho.ring")}>
      <p class="or-ring-who">
        <span class="or-ring-sign" aria-hidden="true">
          <Glyph name="handset" />
        </span>
        {t("openrho.ring.who", { name: name(props.ring.who) })}
      </p>
      <p class="or-ring-why">{props.ring.why}</p>
      <div class="or-ring-bar">
        <Button kind="primary" small onClick={answer}>
          {t("openrho.ring.answer")}
        </Button>
        <Button small onClick={() => void send(Ring.LATER)}>
          {t("openrho.ring.later")}
        </Button>
      </div>
      <form
        class="or-ring-write"
        onSubmit={(event) => {
          event.preventDefault()
          if (text().trim()) void send(text().trim())
        }}
      >
        <input
          value={text()}
          placeholder={t("openrho.ring.write")}
          aria-label={t("openrho.ring.write")}
          onInput={(event) => setText(event.currentTarget.value)}
        />
      </form>
    </section>
  )
}
