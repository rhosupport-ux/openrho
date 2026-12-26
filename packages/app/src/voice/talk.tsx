import { createEffect, createMemo, createSignal, on, onCleanup, onMount, Show, untrack } from "solid-js"
import { makeEventListener } from "@solid-primitives/event-listener"
import { useLocation } from "@solidjs/router"
import { Schema } from "effect"
import { mount } from "../../vendor/rhobear-design/parts/orb-at-work/orb-at-work.js"
import { createHand, handPace, handScale } from "../openrho/motion/hand"
import "../../vendor/rhobear-design/parts/orb-at-work/orb-at-work.css"
import { openMicrophone } from "@/dictation/capture"
import { microphone } from "@/dictation/one-microphone"
import { StatusLine } from "@/dictation/control"
import { createDictation } from "@/dictation/dictation"
import { useEars } from "@/dictation/ears"
import { Button, Glyph } from "@/openrho/kit"
import { Wave } from "@/openrho/look/pictures"
import { useT } from "@/openrho/use-t"
import { usePlatform } from "@/runtime/platform/platform"
import { Persistence } from "@/runtime/persistence/schema"
import { Persist, persisted } from "@/runtime/persistence/storage"
import { useSettings } from "@/settings/model"
import { useCommand } from "@/shell/commands/command"
import { useReader } from "@/voice-read/context"
import { useVoice } from "./context"
import { FirstTalk } from "./first-talk"
import { answering, away, barging, first, setAway, setSize, size, TALK_KEY } from "./live"
import {
  canGrabVoicePanel,
  fillVoicePanelBounds,
  HYDRATING_VOICE_PANEL_STATE,
  transitionVoicePanel,
  voicePanelOffset,
  voicePanelTransform,
  type MutablePanelBounds,
  type VoicePanelEvent,
} from "./panel-machine"
import { lastSentence, talkState, type TalkState } from "./talk-state"
import { filesFrom, firstPicture, pictureTroubleKey, pictureUrl, type PictureTrouble } from "./shown"
import { LookPanel } from "./look"
import { seen, stopLooking } from "./looking"
import "./voice.css"

const CUT_MS = 900

// Below this a line that carries its own sound is silent.
const QUIET = 0.005

// Less than this is a press on the orb, more is a drag.
const DRAG_PX = 6

const ORB = {
  stopped: "failed",
  connecting: "waiting",
  getting: "waiting",
  trouble: "failed",
  interrupted: "interrupted",
  speaking: "speaking",
  // The same movement: the ring and the balls' colour tell it apart (voice.css), and they stay with motion off.
  barging: "speaking",
  muted: "muted",
  listening: "listening",
  thinking: "thinking",
  hold: "waiting",
} as const satisfies Record<TalkState, string>

// Where the talk was dragged to, as an offset from its place above the question box.
const Place = Persistence.struct({ x: Schema.Number, y: Schema.Number })

/** A live talk: our orb over every screen, and its card. */
export function VoiceOverlay() {
  const voice = useVoice()

  return (
    <>
      <Show when={first()}>{(asked) => <FirstTalk {...asked()} />}</Show>
      <Show when={voice.view().panelOpen}>
        <Talk />
        <LookPanel />
      </Show>
    </>
  )
}

function Talk() {
  const t = useT()
  const voice = useVoice()
  const settings = useSettings()
  const platform = usePlatform()
  const reader = useReader().reader
  const ears = useEars()
  let panel!: HTMLElement
  const [draft, setDraft] = createSignal("")
  const [heard, setHeard] = createSignal(false)
  const [cut, setCut] = createSignal(false)
  const [pressed, setPressed] = createSignal(false)
  const [trouble, setTrouble] = createSignal<PictureTrouble>()
  const [dragging, setDragging] = createSignal(false)
  let cutTimer: ReturnType<typeof setTimeout> | undefined

  const view = voice.view
  const hold = () => !whole && settings.call.turns() === "hold"
  const sounds = () => reading() && !!reader?.sounding()
  const look = settings.look.now
  const loud = () => (whole ? view().level : reading() ? (reader?.level() ?? 0) : (dictation?.level() ?? 0))
  const reading = () => !!reader?.playing()?.startsWith(TALK_KEY)

  const send = () => {
    const text = draft().trim()
    setHeard(false)
    setDraft("")

    if (text) voice.say(text)
  }

  // Paste and drop both end here, so the same file is read the same way whichever way it came.
  const add = async (file: File | undefined) => {
    if (!file) return
    setTrouble(undefined)
    // A file the browser cannot read is the same to the person as one that is broken.
    const bad = await voice.showPicture(file).catch(() => "broken" as const)

    if (bad) setTrouble(bad)
  }

  const whole = untrack(() => view().whole)

  const dictation =
    !whole && ears && platform.platform === "desktop"
      ? createDictation({
          platform: ears,
          allowed: platform.requestMicrophone,
          open: openMicrophone,
          box: () => ({
            text: draft,
            attached: () => 0,
            cursor: () => draft().length,
            replace: (start, end, content) => setDraft(`${draft().slice(0, start)}${content}${draft().slice(end)}`),
          }),
          onSpeech(speaking) {
            setHeard(speaking)

            // Only while it is heard: a cough while it thinks must not take the answer away.
            if (!speaking || !answering(reader?.playing())) return
            voice.cut()
            setCut(true)
            clearTimeout(cutTimer)
            cutTimer = setTimeout(() => setCut(false), CUT_MS)
          },
          onFinished: send,
        })
      : undefined

  onCleanup(() => clearTimeout(cutTimer))

  // The microphone is open whenever it is the person's turn, and while it speaks if they may cut in.
  createEffect(() => {
    const open =
      view().canMute &&
      !view().muted &&
      !hold() &&
      dictation?.phase().type === "idle" &&
      (!reading() || settings.call.cutIn())

    if (!open) return
    untrack(() => dictation.start({ ...settings.call.turn(), done: send }))
  })

  createEffect(
    on([() => view().muted, hold, () => view().canMute], () => {
      dictation?.cancel()
      setDraft("")
      setHeard(false)
      setPressed(false)
    }),
  )

  // One talk hears at a time: begun or unmuted here, one in another window is muted, and the other way round.
  const [elsewhere, setElsewhere] = createSignal(false)

  createEffect(
    on(
      () => view().canMute && !view().muted,
      (hears) => {
        if (!hears) return
        setElsewhere(false)
        microphone.take()
      },
    ),
  )

  onCleanup(
    microphone.onTaken(() => {
      if (!view().canMute || view().muted) return
      setElsewhere(true)
      voice.mute()
    }),
  )

  const down = () => {
    if (pressed() || !hold() || !view().canMute || view().muted) return
    voice.cut()
    setPressed(true)
    dictation?.start()
  }

  const up = () => {
    if (!pressed()) return
    setPressed(false)
    dictation?.release()
  }

  makeEventListener(window, "pointerup", up)
  makeEventListener(window, "pointercancel", up)
  makeEventListener(window, "blur", up)
  makeEventListener(window, "keyup", (event) => event.key === " " && up())
  makeEventListener(window, "keydown", (event) => {
    if (event.key !== " " || event.repeat || !hold() || writes(event.target)) return
    event.preventDefault()
    down()
  })
  // A paste lands here when the talk has the person's attention; the chat's own box keeps its own.
  makeEventListener(window, "paste", (event) => {
    if (writes(event.target)) return
    const file = firstPicture(filesFrom(event.clipboardData))

    if (!file) return
    event.preventDefault()
    void add(file)
  })

  const state = () =>
    talkState({
      failed: !!view().failure,
      connecting: view().connecting,
      ears: whole ? "listening" : (dictation?.phase().type ?? "none"),
      cut: cut(),
      speaking: whole ? view().latestCaption?.speaker === "assistant" && view().level > QUIET : sounds(),
      barging: barging(reader?.playing()),
      heard: heard() || !!draft().trim() || pressed(),
      waiting: (view().latestCaption?.speaker === "user" && !voice.over()) || reading(),
      muted: view().muted,
      hold: hold(),
    })

  const said = () => {
    const words = draft().trim()

    if (words) return { who: "me", text: words }

    if (state() === "stopped") return { who: "it", text: t(`voice.failure.${view().failure}`) }

    if (state() === "muted" && elsewhere()) return { who: "me", text: t("openrho.talk.muted.elsewhere") }

    if (["muted", "hold", "interrupted"].includes(state()))
      return { who: "me", text: t(`openrho.talk.${state()}.text`) }
    const last = view().latestCaption

    return last ? { who: last.speaker === "user" ? "me" : "it", text: lastSentence(last.text) } : undefined
  }

  const timer = setInterval(() => voice.sounds(heard() || pressed(), sounds()), 250)

  onCleanup(() => clearInterval(timer))

  const [place, setPlace, , ready] = persisted(Persist.global("voice.talk"), Place, { x: 0, y: 0 })
  const beside = createMemo(() => (whole ? undefined : voice.beside()))

  // Settings is the real page. The talk goes on as the orb in its corner meanwhile, and the card is back with the app.
  const command = useCommand()
  const location = useLocation()

  const openSettings = () => {
    setSize("float")
    command.trigger("settings.voice")
    setAway(true)
  }

  // Follows the page only: the button sets `away` before the page has moved.
  createEffect(
    on(
      () => location.pathname.startsWith("/settings"),
      (inSettings) => {
        if (inSettings || !away()) return
        setAway(false)
        setSize("card")
      },
    ),
  )

  // The first question beside a working chat opens the card, so its side chat is seen. Made small again, it stays small.
  createEffect(
    on(
      () => !!beside()?.sideID,
      (seen) => seen && setSize("card"),
    ),
  )

  // A signal, not a store: a drag moves the dragging state in place.
  const [panelState, setPanelState] = createSignal(HYDRATING_VOICE_PANEL_STATE)
  const move = { type: "pointer.move" as const, pointerId: 0, clientX: 0, clientY: 0 }
  let from: { x: number; y: number; orb: boolean } | undefined

  // Measured against the offset painted now, so a saved place that has not painted yet cannot skew it.
  const bounds = (out: MutablePanelBounds = { minX: 0, maxX: 0, minY: 0, maxY: 0 }) =>
    fillVoicePanelBounds(
      out,
      panel.getBoundingClientRect(),
      voicePanelOffset(untrack(panelState)),
      window.innerWidth,
      window.innerHeight,
    )

  const dispatch = (event: VoicePanelEvent) => {
    const prev = untrack(panelState)
    const { x, y } = voicePanelOffset(prev)
    const next = transitionVoicePanel(prev, event)

    if (next === prev) {
      if (next.status === "dragging" && (next.x !== x || next.y !== y))
        panel.style.transform = voicePanelTransform(next)

      return
    }

    if (prev.status === "dragging" && panel.hasPointerCapture(prev.pointerId))
      panel.releasePointerCapture(prev.pointerId)

    if (next.status === "dragging") panel.setPointerCapture(next.pointerId)
    const settled = next.status === "idle" ? next : prev.status === "dragging" ? prev : undefined

    if (settled && settled.x !== place.x) setPlace("x", settled.x)

    if (settled && settled.y !== place.y) setPlace("y", settled.y)
    setPanelState(next)
  }

  const turn = () => setSize(size() === "float" ? "card" : "float")

  onMount(() => {
    const fit = () => dispatch({ type: "resize", bounds: bounds() })
    const observer = new ResizeObserver(fit)
    observer.observe(panel)
    makeEventListener(window, "resize", fit)
    onCleanup(() => observer.disconnect())

    // It breaks out of the wave that was pressed.
    const wave = document.querySelector(".or-go")?.getBoundingClientRect()

    if (!wave?.width || matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const orb = panel.querySelector(".or-talk-orb")
    const to = orb?.getBoundingClientRect()

    if (!to) return
    orb?.animate(
      [
        {
          transform: `translate(${wave.x + wave.width / 2 - to.x - to.width / 2}px, ${wave.y + wave.height / 2 - to.y - to.height / 2}px) scale(.4)`,
          opacity: 0.4,
        },
        { transform: "none", opacity: 1 },
      ],
      { duration: 560, easing: "cubic-bezier(.3,1.3,.5,1)" },
    )
  })
  makeEventListener(window, "blur", () => dispatch({ type: "blur" }))
  // Registered after `persisted`, so it runs before its cleanup and an unmount mid-drag still saves the place.
  onCleanup(() => dispatch({ type: "disposed" }))

  createEffect(() => {
    if (ready()) untrack(() => dispatch({ type: "hydrated", x: place.x, y: place.y, bounds: bounds() }))
  })

  return (
    <section
      ref={panel}
      class="rb-app or-talk"
      data-component="openrho-talk"
      data-size={size()}
      data-state={state()}
      data-muted={view().muted || undefined}
      data-drag={dragging() ? "on" : undefined}
      aria-label={t("openrho.talk")}
      style={{ transform: voicePanelTransform(panelState()) }}
      onPointerDown={(event) => {
        if (
          !canGrabVoicePanel(panelState()) ||
          event.button !== 0 ||
          !(event.target instanceof Element) ||
          event.target.closest(".or-talk-bar, .or-talk-beside, .or-talk-pic, .or-talk-looking, .dictation-status")
        )
          return
        event.preventDefault()
        from = { x: event.clientX, y: event.clientY, orb: !!event.target.closest(".or-talk-orb") }
        dispatch({
          type: "pointer.down",
          pointerId: event.pointerId,
          clientX: event.clientX,
          clientY: event.clientY,
          bounds: bounds(),
        })
      }}
      onPointerMove={(event) => {
        move.pointerId = event.pointerId
        move.clientX = event.clientX
        move.clientY = event.clientY
        dispatch(move)
      }}
      onPointerUp={(event) => {
        const press = from
        from = undefined
        dispatch({ type: "pointer.up", pointerId: event.pointerId })

        if (press?.orb && Math.hypot(event.clientX - press.x, event.clientY - press.y) <= DRAG_PX) turn()
      }}
      onPointerCancel={(event) => dispatch({ type: "pointer.up", pointerId: event.pointerId })}
      onLostPointerCapture={(event) => dispatch({ type: "pointer.up", pointerId: event.pointerId })}
      onDragOver={(event) => {
        if (!event.dataTransfer?.types.includes("Files")) return
        event.preventDefault()
        event.stopPropagation()
        setDragging(true)
      }}
      onDragLeave={(event) => {
        const next = event.relatedTarget

        if (next instanceof Node && event.currentTarget.contains(next)) return
        setDragging(false)
      }}
      onDrop={(event) => {
        if (!event.dataTransfer) return
        event.preventDefault()
        event.stopPropagation()
        setDragging(false)
        void add(firstPicture(filesFrom(event.dataTransfer)))
      }}
      // A press never takes the caret out of the question box.
      onMouseDown={(event) => event.preventDefault()}
    >
      <div class="or-talk-head">
        <button
          type="button"
          class="or-talk-orb"
          aria-label={t(size() === "float" ? "openrho.talk.open" : "openrho.talk.small")}
          aria-expanded={size() === "card"}
          // A pointer already did its work; this is Enter, Space or a screen reader.
          onClick={(event) => event.detail === 0 && turn()}
        >
          <Show when={size()} keyed>
            {(now) => (
              <TalkOrb size={now === "float" ? 64 : 192} state={ORB[state()]} level={loud} muted={view().muted} />
            )}
          </Show>
          <Show when={state() === "muted"}>
            <span class="or-talk-off">
              <Glyph name="micoff" small />
            </span>
          </Show>
        </button>
        <Show when={size() === "card"}>
          {/* One word: what it is doing now. */}
          <b class="or-talk-word" role="status">
            {t(seen() && state() === "thinking" ? "openrho.talk.looking" : `openrho.talk.${state()}`)}
          </b>
          <Show when={beside()}>
            {(chat) => (
              <small class="rb-ell" data-slot="talk-beside" title={chat().title}>
                {t("openrho.talk.beside", { name: chat().title })}
              </small>
            )}
          </Show>
        </Show>
        {/* What he sees, small at the orb: one press stops it. */}
        <Show when={seen()}>
          {(window) => (
            <button type="button" class="or-talk-looking" title={t("openrho.talk.look.stop")} onClick={stopLooking}>
              <span class="rb-ell">{t("openrho.talk.look.on", { name: window().name })}</span>
              <Glyph name="x" small />
            </button>
          )}
        </Show>
      </div>
      <Show when={size() === "card"}>
        <Show when={voice.picture()}>
          {(picture) => (
            <div class="or-talk-pic">
              <img src={pictureUrl(picture())} alt={t("openrho.talk.picture.alt")} />
              <button
                type="button"
                class="or-talk-pic-x"
                aria-label={t("openrho.talk.picture.remove")}
                onClick={() => voice.removePicture()}
              >
                <Glyph name="x" small />
              </button>
            </div>
          )}
        </Show>
        <Show when={trouble()}>{(bad) => <p class="rb-note">{t(pictureTroubleKey(bad()))}</p>}</Show>
        <Show
          when={dictation && ["downloading", "downloaded", "failed"].includes(dictation.phase().type) && dictation}
          fallback={
            <Show
              when={settings.call.captions() || state() === "stopped"}
              fallback={
                <div class="or-talk-wave">
                  <Wave level={loud} wave={look().wave} colour="grey" lively={look().lively} />
                </div>
              }
            >
              <p class="or-talk-said" data-who={said()?.who} data-scrollable>
                {said()?.text ?? "\u00a0"}
              </p>
            </Show>
          }
        >
          {(control) => <StatusLine dictation={control()} />}
        </Show>
        <Show when={beside()}>
          {(chat) => (
            <div class="or-talk-beside">
              <Button kind="plain" small onClick={() => voice.stopMain()}>
                {t("openrho.talk.beside.stop")}
              </Button>
              <Show when={chat().last}>
                {(words) => (
                  <Button
                    kind="plain"
                    small
                    label={t("openrho.talk.beside.pass.text", { words: words() })}
                    onClick={() => voice.passOn()}
                  >
                    {t("openrho.talk.beside.pass")}
                  </Button>
                )}
              </Show>
              <Show when={chat().sideID}>
                <Button kind="plain" small label={t("openrho.talk.beside.open.text")} onClick={() => voice.openSide()}>
                  {t("openrho.talk.beside.open")}
                </Button>
              </Show>
            </div>
          )}
        </Show>
        <Show when={view().talkOnly}>
          <p class="rb-note">{t("voice.talkOnly")}</p>
        </Show>
        <div class="or-talk-bar">
          <Show
            when={state() !== "stopped" && state() !== "trouble"}
            fallback={
              <Button
                small
                // Letting go of the microphone that failed opens it once more.
                onClick={() => (state() === "trouble" ? dictation?.cancel() : voice.rejoin())}
              >
                {t("openrho.talk.again")}
              </Button>
            }
          >
            <Show
              when={hold() && !view().muted}
              fallback={
                <Tool
                  glyph={view().muted ? "micoff" : "mic"}
                  label={t(view().muted ? "voice.unmute" : "voice.mute")}
                  on={view().muted}
                  disabled={!view().canMute}
                  kind="mute"
                  onPress={() => voice.mute()}
                />
              }
            >
              <Tool
                glyph="mic"
                label={t("openrho.talk.holding")}
                on={pressed()}
                kind="hold"
                disabled={!view().canMute}
                onDown={down}
              />
            </Show>
          </Show>
          <Tool glyph="hangup" label={t("voice.end")} kind="end" onPress={voice.end} />
          <Tool glyph="gear" label={t("openrho.talk.settings")} kind="settings" onPress={openSettings} />
        </div>
      </Show>
    </section>
  )
}

function Tool(props: {
  glyph: "mic" | "micoff" | "hangup" | "gear"
  label: string
  kind: "mute" | "hold" | "end" | "settings"
  on?: boolean
  disabled?: boolean
  onPress?: () => void
  onDown?: () => void
}) {
  return (
    <button
      type="button"
      data-kind={props.kind}
      // A sign alone; its word shows under the pointer and is what a screen reader says.
      aria-label={props.label}
      title={props.label}
      aria-pressed={props.on}
      disabled={props.disabled}
      onPointerDown={() => props.onDown?.()}
      onClick={() => props.onPress?.()}
    >
      {/* End is the day's red with a white sign at night too: a pink button does not say it ends anything. */}
      <span data-theme={props.kind === "end" ? "light" : undefined}>
        <Glyph name={props.glyph} />
      </span>
      {/* Holding to talk has the microphone's sign too, so it keeps its word. */}
      <Show when={props.kind === "hold"}>
        <small>{props.label}</small>
      </Show>
    </button>
  )
}

function TalkOrb(props: { size: number; state: (typeof ORB)[TalkState]; level: () => number; muted: boolean }) {
  let place!: HTMLSpanElement
  let orb: ReturnType<typeof mount> | undefined

  onMount(() => {
    orb = mount(place, { state: props.state, size: props.size, label: false })
    const hand = createHand((value) => {
      place.style.scale = String(handScale(value))
      orb?.update({ pace: handPace(value) })
    })
    const button = place.closest("button")
    const over = () => hand.set(true)
    const left = () => hand.set(false)
    button?.addEventListener("pointerenter", over)
    button?.addEventListener("pointerleave", left)
    onCleanup(() => {
      hand.destroy()
      button?.removeEventListener("pointerenter", over)
      button?.removeEventListener("pointerleave", left)
    })
    const timer = setInterval(() => orb?.update({ level: props.level() }), 50)
    onCleanup(() => {
      clearInterval(timer)
      orb?.destroy()
    })
  })
  createEffect(() => {
    const state = props.state
    orb?.update({ state })
  })

  // Muted, it takes the day's colors, for the same clear red as End.
  return <span ref={place} class="or-talk-hand" data-theme={props.muted ? "light" : undefined} aria-hidden="true" />
}

/** The space bar writes a space here, or presses the button it stands on. */
function writes(target: EventTarget | null) {
  return target instanceof Element && !!target.closest("input, textarea, select, button, a, [contenteditable]")
}
