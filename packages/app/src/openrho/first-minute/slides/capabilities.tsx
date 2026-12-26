import { For, Show } from "solid-js"
import { createStore } from "solid-js/store"
import { useLanguage } from "@/runtime/i18n/language"
import imagine from "../../../../vendor/rhobear-design/parts/place-signs/rb-sign-imagine.svg"
import search from "../../../../vendor/rhobear-design/parts/place-signs/rb-sign-search.svg"
import speech from "../../../../vendor/rhobear-design/parts/place-signs/rb-sign-voice.svg"
import alba from "../samples/alba.mp3"
import bakery from "../samples/bakery.webp"
import boat from "../samples/boat.webp"
import { Glyph } from "../../kit"
import { IntroSlide } from "./shared"

const TOOLS = [
  { id: "picture", icon: imagine, key: "openrho.first.capabilities.picture" },
  { id: "search", icon: search, key: "openrho.first.capabilities.search" },
  { id: "voice", icon: speech, key: "openrho.first.capabilities.voice" },
] as const

export function CapabilitiesSlide(props: { onNext: () => void }) {
  const language = useLanguage()

  const [state, setState] = createStore<{ tool: "picture" | "search" | "voice"; picture: number; playing: boolean }>({
    tool: "picture",
    picture: 0,
    playing: false,
  })

  let audio!: HTMLAudioElement

  const play = () => {
    if (state.playing) {
      audio.pause()
      setState("playing", false)

      return
    }

    void audio.play().then(
      () => setState("playing", true),
      () => setState("playing", false),
    )
  }

  const another = () => {
    if (state.tool === "picture") return setState("picture", (value) => 1 - value)
    setState("tool", state.tool === "search" ? "voice" : "picture")
  }

  return (
    <IntroSlide title={language.t("openrho.first.capabilities.title")} onNext={props.onNext} class="first-capabilities">
      <div class="first-tabs" role="group" aria-label={language.t("openrho.first.capabilities.title")}>
        <For each={TOOLS}>
          {(tool) => (
            <button
              type="button"
              aria-pressed={state.tool === tool.id}
              onClick={() => setState({ tool: tool.id, playing: false })}
            >
              <img src={tool.icon} alt="" />
              {language.t(tool.key)}
            </button>
          )}
        </For>
      </div>
      <div class="first-sample">
        <Show when={state.tool === "picture"}>
          <img
            class="first-sample-picture"
            src={state.picture ? boat : bakery}
            alt={language.t(state.picture ? "openrho.first.capabilities.boat" : "openrho.first.capabilities.bakery")}
          />
          <p class="first-caption">
            {language.t(state.picture ? "openrho.first.capabilities.boat" : "openrho.first.capabilities.bakery")}
          </p>
        </Show>
        <Show when={state.tool === "search"}>
          <div class="first-search-sample">
            <small>{language.t("openrho.first.capabilities.searchAsk")}</small>
            <p>{language.t("openrho.first.capabilities.searchAnswer")}</p>
            <div aria-hidden="true">
              <span>snapcart.app</span>
              <span>candlemath.com</span>
              <span>warmfable.com</span>
            </div>
          </div>
          <p class="first-caption">{language.t("openrho.first.capabilities.searchCaption")}</p>
        </Show>
        <Show when={state.tool === "voice"}>
          <div class="first-voice-sample">
            <div class="first-voice-player">
              <button
                type="button"
                class="first-play rb-metal"
                aria-label={language.t(
                  state.playing ? "openrho.first.capabilities.pause" : "openrho.first.capabilities.play",
                )}
                onClick={play}
              >
                <Glyph name={state.playing ? "pause" : "play"} small />
              </button>
              <span class="first-wave" data-playing={state.playing ? "" : undefined} aria-hidden="true">
                <For each={Array.from({ length: 24 })}>{(_, index) => <i style={{ "--bar": index() }} />}</For>
              </span>
              <small>{language.t("openrho.first.capabilities.voiceTime")}</small>
            </div>
            <p>{language.t("openrho.first.capabilities.voiceText")}</p>
            <audio ref={audio} src={alba} preload="none" onEnded={() => setState("playing", false)} />
          </div>
          <p class="first-caption">{language.t("openrho.first.capabilities.voiceCaption")}</p>
        </Show>
      </div>
      <button type="button" class="first-link first-another" onClick={another}>
        {language.t("openrho.first.capabilities.another")} <Glyph name="right" small />
      </button>
    </IntroSlide>
  )
}
