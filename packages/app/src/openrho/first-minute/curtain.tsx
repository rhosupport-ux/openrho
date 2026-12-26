import { useTheme } from "@openrho/ui/theme/context"
import { createEffect, createSignal, Show } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { markOpeningSeen, Opening, openingSeen } from "./opening"
import { Sky } from "./sky"
import "../openrho.css"
import "./first-minute.css"

const [up, setUp] = createSignal(false)

const [ready, setReady] = createSignal(false)

const [filmed, setFilmed] = createSignal(false)

/** What the slides need to know of the desktop's curtain. A window has one, so it lives beside the component. */
export const curtain = {
  up,
  /** The film is over and the app is behind it: whatever comes next can lower it. */
  ready,
  filmed,
  lower: () => {
    setUp(false)
  },
}

/**
 * The desktop's opening. The shell shows it before the local server is up, which can take a while on a new computer,
 * so the film covers the wait and its last picture holds until the app can take over.
 */
export function OpeningCurtain(props: { ready: boolean }) {
  const language = useLanguage()
  const theme = useTheme()
  const [ended, setEnded] = createSignal(false)
  setUp(!openingSeen())
  setReady(false)
  createEffect(() => setReady(ended() && props.ready))

  return (
    <Show when={up()}>
      <div
        class="rb-app first-minute"
        data-component="opening-curtain"
        data-theme={theme.mode() === "dark" ? "night" : "light"}
        data-opening=""
      >
        <Sky />
        <Opening
          onEnd={(value) => {
            markOpeningSeen()
            setFilmed(value)
            setEnded(true)
          }}
        />
        <Show when={ended() && !props.ready}>
          <p class="first-waiting" role="status">
            {language.t("openrho.first.starting")}
          </p>
        </Show>
      </div>
    </Show>
  )
}
