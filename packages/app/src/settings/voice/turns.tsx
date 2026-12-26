import { createSignal, For, onCleanup, onMount, Show } from "solid-js"
import { Button, Glyph, Line, Section, Toggle } from "@/openrho/kit"
import { useT } from "@/openrho/use-t"
import { microphoneReason } from "@/dictation/microphone"
import { useEar } from "@/voice/ear"
import { useSettings } from "@/settings/model"
import { createTurns, loudness } from "./model"
import june from "./samples/june.mp3"
import { Sign } from "./signs"

const WAYS = ["pause", "smart", "hold", "service"] as const

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`

/** How the AI knows it is its turn. */
export function TurnsPanel() {
  const t = useT()
  const settings = useSettings()

  return (
    <>
      <HeyRho />
      <div class="or-voice-ways" role="radiogroup" aria-label={t("openrho.voice.turns")}>
        <For each={WAYS}>
          {(way) => {
            const ready = way === "pause" || way === "hold" ? way : undefined

            return (
              <button
                type="button"
                role="radio"
                aria-checked={settings.call.turns() === way}
                disabled={!ready}
                onClick={() => ready && settings.call.setTurns(ready)}
              >
                <b>{t(`openrho.voice.turns.${way}`)}</b>
                <small>{t(`openrho.voice.turns.${way}.detail`)}</small>
                <Show when={settings.call.turns() === way || !ready}>
                  <Glyph name={ready ? "check" : "lock"} small />
                </Show>
              </button>
            )
          }}
        </For>
      </div>
      <Show when={settings.call.turns() === "pause"} fallback={<Hold />}>
        <Pause />
      </Show>
    </>
  )
}

/** "Hey Rho": the ear on this computer, and whether it is open now. */
function HeyRho() {
  const t = useT()
  const settings = useSettings()
  const ear = useEar()
  const state = () => ear.state()

  const sign = () => {
    if (ear.failure()) return microphoneReason(ear.failure(), t)

    const status = state()?.status

    if (!status) return undefined

    if (status.state === "listening") return t("openrho.voice.hey.listening")

    if (status.state === "loading") return t("openrho.voice.hey.loading")

    if (status.state === "downloading")
      return t("openrho.voice.hey.downloading", { percent: Math.floor((status.done / status.total) * 100) })

    if (status.state === "error") return microphoneReason(status.reason, t)

    if (status.state === "paused") return t(`openrho.voice.hey.paused.${status.reason}`)

    return undefined
  }

  return (
    <Show when={state() && state()!.status.state !== "unavailable"}>
      <Section>
        <div class="or-list">
          <Line
            title={t("openrho.voice.hey")}
            detail={t("openrho.voice.hey.detail")}
            under={<Show when={sign()}>{(words) => <small data-ear={state()?.status.state}>{words()}</small>}</Show>}
            end={
              <Toggle
                label={t("openrho.voice.hey")}
                on={settings.speech.heyRho()}
                onChange={(on) => settings.speech.setHeyRho(on)}
              />
            }
          />
        </div>
        <p class="rb-note">{state()?.credit}</p>
      </Section>
    </Show>
  )
}

function Pause() {
  const call = useSettings().call

  return (
    <div class="or-card or-voice-sliders">
      <Slide
        name="pause"
        value={call.pauseMs()}
        min={200}
        max={2000}
        step={100}
        shown={seconds}
        onInput={(pauseMs) => call.setTurn({ pauseMs })}
      />
      <Slide
        name="speech"
        value={Math.round(call.threshold() * 100)}
        min={30}
        max={90}
        step={5}
        shown={(value) => `${value}%`}
        note
        onInput={(value) => call.setTurn({ threshold: value / 100 })}
      />
      <Slide
        name="cut"
        value={call.interruptMs()}
        min={40}
        max={1200}
        step={40}
        shown={seconds}
        off={!call.cutIn()}
        onOff={(on) => call.setCutIn(on)}
        onInput={(interruptMs) => call.setTurn({ interruptMs })}
      />
      <Example />
    </div>
  )
}

function Slide(props: {
  name: "pause" | "speech" | "cut"
  value: number
  min: number
  max: number
  step: number
  shown: (value: number) => string
  note?: boolean
  off?: boolean
  onOff?: (on: boolean) => void
  onInput: (value: number) => void
}) {
  const t = useT()
  const label = () => t(`openrho.voice.turns.${props.name}.label`)

  return (
    <div class="or-voice-slide">
      <div class="or-row or-nowrap">
        <label class="rb-grow" for={`or-voice-${props.name}`}>
          {label()}
        </label>
        <Show when={!props.off}>
          <output class="or-num">{props.shown(props.value)}</output>
        </Show>
        <Show when={props.onOff}>
          {(change) => <Toggle label={label()} on={!props.off} onChange={(on) => change()(on)} />}
        </Show>
      </div>
      <Show when={!props.off}>
        <input
          id={`or-voice-${props.name}`}
          type="range"
          min={props.min}
          max={props.max}
          step={props.step}
          value={props.value}
          aria-valuetext={props.shown(props.value)}
          onInput={(event) => props.onInput(event.currentTarget.valueAsNumber)}
        />
        <div class="or-voice-ends">
          <small>{t(`openrho.voice.turns.${props.name}.low`)}</small>
          <small>{t(`openrho.voice.turns.${props.name}.high`)}</small>
        </div>
      </Show>
      <Show when={props.note}>
        <small>{t(`openrho.voice.turns.${props.name}.note`)}</small>
      </Show>
    </div>
  )
}

const GAP = 5

/** A recorded voice goes through the settings: the green line stands where the turn would end. */
function Example() {
  const t = useT()
  const call = useSettings().call
  const [state, setState] = createSignal<"over" | "pause" | "speech">("over")
  let canvas!: HTMLCanvasElement

  onMount(() => {
    const quit = new AbortController()
    onCleanup(() => quit.abort())
    void talk()
      .then((voice) => !quit.signal.aborted && run(voice, quit.signal))
      .catch(() => undefined)
  })

  const run = (voice: readonly number[], signal: AbortSignal) => {
    const pen = canvas.getContext("2d")!
    const ratio = devicePixelRatio || 1
    const [width, height] = [canvas.clientWidth, canvas.clientHeight]
    canvas.width = width * ratio
    canvas.height = height * ratio
    pen.scale(ratio, ratio)
    const style = getComputedStyle(canvas)
    const colour = (name: string) => style.getPropertyValue(name).trim()
    const [on, off, end] = [colour("--rb-fill"), colour("--rb-soft"), colour("--rb-green")]
    const next = createTurns({ threshold: call.threshold, pauseMs: call.pauseMs })
    const past: { loud: number; speech: boolean; ended: boolean }[] = []
    let at = 0

    const step = () => {
      const loud = voice[at++ % voice.length]!
      const now = next(loud)
      past.push({ loud, ...now })

      if (past.length > width / GAP) past.shift()
      setState(now.state)
    }

    const draw = () => {
      pen.clearRect(0, 0, width, height)
      past.forEach((bar, index) => {
        const tall = Math.max(2, (bar.loud / 100) * (height - 14))
        pen.globalAlpha = bar.speech ? 1 : 0.45
        pen.fillStyle = bar.speech ? on : off
        pen.beginPath()
        pen.roundRect(index * GAP, (height - tall) / 2, 3, tall, 1.5)
        pen.fill()

        if (!bar.ended) return
        pen.globalAlpha = 1
        pen.fillStyle = end
        pen.fillRect(index * GAP, 0, 2, height)
      })
    }

    // It opens with a whole turn on it, so it says something before it has moved.
    for (let count = 0; count < width / GAP; count++) step()
    draw()

    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return

    const timer = setInterval(() => {
      step()
      draw()
    }, 1000 / 30)

    signal.addEventListener("abort", () => clearInterval(timer))
  }

  return (
    <div class="or-voice-live">
      <canvas ref={canvas} aria-hidden="true" />
      <div class="or-row or-nowrap">
        <span class="rb-grow or-words">
          <b data-state={state()}>{t(`openrho.voice.turns.now.${state()}`)}</b>
          <small>{t("openrho.voice.turns.example")}</small>
        </span>
        <Button small onClick={() => call.resetTurns()}>
          {t("openrho.voice.turns.normal")}
        </Button>
      </div>
    </div>
  )
}

async function talk() {
  const context = new OfflineAudioContext(1, 1, 16_000)
  const sound = await context.decodeAudioData(await (await fetch(june)).arrayBuffer())
  const voice = loudness(sound.getChannelData(0), sound.sampleRate)

  // She says it, waits, starts again and thinks in the middle.
  return [...voice, ...Array<number>(70).fill(0), ...voice.slice(0, 60), ...Array<number>(75).fill(0)]
}

function Hold() {
  const t = useT()
  const [down, setDown] = createSignal<boolean>()

  return (
    <div class="or-card or-voice-hold">
      <button
        type="button"
        aria-label={t("openrho.voice.turns.hold")}
        data-down={!!down()}
        onPointerDown={() => setDown(true)}
        onPointerUp={() => setDown(false)}
        onPointerLeave={() => down() && setDown(false)}
      >
        <Sign name="hears" size={40} />
      </button>
      <b role="status">{t(`openrho.voice.turns.hold.${down() === undefined ? "how" : down() ? "down" : "up"}`)}</b>
      <small>{t("openrho.voice.turns.hold.note")}</small>
    </div>
  )
}
