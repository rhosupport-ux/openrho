import { createEffect, createResource, createSignal, For, onCleanup, Show } from "solid-js"
import { openMicrophone } from "@/dictation/capture"
import { microphone } from "@/dictation/one-microphone"
import { createDictation } from "@/dictation/dictation"
import { StatusLine } from "@/dictation/control"
import { SignInButton } from "@/openrho/account"
import { Button, Glyph } from "@/openrho/kit"
import { Logo } from "@/openrho/logo"
import { dollars, readPrices } from "@/openrho/model-prices"
import { useT } from "@/openrho/use-t"
import { useEars } from "@/dictation/ears"
import type { DictationSource, DictationState } from "@/runtime/platform/dictation"
import { usePlatform } from "@/runtime/platform/platform"
import { useSettings } from "@/settings/model"
import { OwnEar, type Maker } from "./own-makers"
import { Pick, ThisComputer } from "./pick"

const LIVE = "rhobear-asr-live"

/** Who listens: this computer or RHOBEAR, and a place to try it. */
export function HearsPanel(props: {
  state?: DictationState
  makers: readonly Maker[]
  onState: (state: DictationState) => void
}) {
  const t = useT()
  const platform = usePlatform()
  const speech = useSettings().speech
  const ears = useEars()
  /** The desktop's own choice, which counts while no maker is chosen. */
  const on = (source: DictationSource) => !speech.ears() && props.state?.source === source
  const [prices] = createResource(() => readPrices(platform.fetch ?? fetch).catch(() => undefined))

  const hourly = () => {
    const price = prices.latest?.find((row) => row.id === LIVE)?.unitPrice

    return typeof price === "number"
      ? t("openrho.voice.hears.rhobear.price", { price: dollars(price * 60).replace(/(\.\d\d)0$/, "$1") })
      : ""
  }

  const local = () => {
    const state = props.state?.local

    if (state?.state === "unavailable" || state?.state === "error") return state.reason

    return t("openrho.voice.hears.here.detail")
  }

  const choose = (source: DictationSource) => !on(source) && void ears?.choose(source).then(props.onState)

  return (
    <>
      <p class="rb-note">{t("openrho.voice.hears.what")}</p>
      <div class="or-list" role="radiogroup" aria-label={t("openrho.voice.hears.who")}>
        <Pick
          icon={<ThisComputer />}
          title={t("openrho.voice.here")}
          detail={local()}
          on={on("local")}
          disabled={!props.state || props.state.local.state === "unavailable"}
          onPick={() => choose("local")}
        />
        <Pick
          icon={<Logo name="RHOBEAR" />}
          title={t("openrho.voice.rhobear")}
          detail={[t("openrho.voice.hears.rhobear.detail"), hourly()].filter(Boolean).join(" · ")}
          on={on("rhobear")}
          disabled={!props.state?.hostedReady}
          end={
            <Show when={props.state && !props.state.hostedReady}>
              <SignInButton />
            </Show>
          }
          onPick={() => choose("rhobear")}
        />
        <For each={props.makers.filter((maker) => maker.ready && maker.hears)}>
          {(maker) => <OwnEar maker={maker} />}
        </For>
      </div>
      <Show when={ears}>{(platform) => <Try platform={platform()} />}</Show>
      <p class="rb-note">{props.state?.credit}</p>
    </>
  )
}

/** Say something and read what was heard, through the same way a chat would hear it. */
function Try(props: { platform: Parameters<typeof createDictation>[0]["platform"] }) {
  const t = useT()
  const platform = usePlatform()
  const [words, setWords] = createSignal("")

  const dictation = createDictation({
    platform: props.platform,
    allowed: platform.requestMicrophone,
    open: openMicrophone,
    takes: microphone.take,
    box: () => ({
      text: words,
      cursor: () => words().length,
      attached: () => 0,
      replace: (start, end, content) => setWords((text) => text.slice(0, start) + content + text.slice(end)),
    }),
    onFinished: () => {},
  })

  const listening = () => dictation.phase().type === "listening"
  // What it is doing is said by the button and the wave; the line is for a download or a fault.
  const aside = () => ["downloading", "downloaded", "failed"].includes(dictation.phase().type)

  return (
    <div class="or-card or-voice-try">
      <div class="or-row or-nowrap">
        <Button
          kind="primary"
          busy={dictation.phase().type === "starting" || dictation.phase().type === "finishing"}
          onClick={() => {
            if (listening()) return dictation.finish()
            setWords("")
            dictation.start()
          }}
        >
          <Glyph name={listening() ? "pause" : "mic"} small />
          {t(listening() ? "openrho.voice.hears.stop" : "openrho.voice.hears.try")}
        </Button>
        <Wave level={dictation.level} on={listening()} />
      </div>
      <Show when={aside()}>
        <StatusLine dictation={dictation} />
      </Show>
      <p class="or-voice-said" aria-live="polite" data-blank={!words()}>
        {words() || t("openrho.voice.hears.empty")}
      </p>
    </div>
  )
}

/** How loud it is, moving on from the right. */
function Wave(props: { level: () => number; on: boolean }) {
  let canvas!: HTMLCanvasElement

  createEffect(() => {
    if (!props.on) return
    const heights: number[] = []
    const ratio = devicePixelRatio || 1
    const [width, height] = [canvas.clientWidth, canvas.clientHeight]
    canvas.width = width * ratio
    canvas.height = height * ratio
    const pen = canvas.getContext("2d")!
    pen.scale(ratio, ratio)
    pen.fillStyle = getComputedStyle(canvas).color

    const draw = () => {
      heights.push(props.level())

      if (heights.length > width / 5) heights.shift()
      pen.clearRect(0, 0, width, height)
      heights.forEach((level, index) => {
        const tall = Math.max(2, Math.min(1, level) * height)
        pen.beginPath()
        pen.roundRect(index * 5, (height - tall) / 2, 3, tall, 1.5)
        pen.fill()
      })
    }

    const timer = setInterval(draw, 33)
    onCleanup(() => clearInterval(timer))
  })

  return <canvas ref={canvas} class="or-voice-wave" aria-hidden="true" />
}
