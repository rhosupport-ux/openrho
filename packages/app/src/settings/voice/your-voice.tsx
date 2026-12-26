import { createEffect, createResource, createSignal, For, on, onCleanup, Show } from "solid-js"
import { onAccountChange, SignInButton } from "@/openrho/account"
import { Button, Sheet, Tabs } from "@/openrho/kit"
import { Logo } from "@/openrho/logo"
import { useRhobear } from "@/openrho/shared"
import { useT, type T } from "@/openrho/use-t"
import type { VoicePlatform, VoiceSettingsState } from "@/runtime/platform/voice"
import { openMicrophone, type Capture } from "@/dictation/capture"
import { microphone } from "@/dictation/one-microphone"
import {
  canGoNext,
  canSave,
  closed,
  drafting,
  made,
  making,
  transition,
  type Draft,
  type State,
} from "@/voice-read/clones-machine"
import {
  cloneBody,
  cloneVoice,
  named,
  NAME_MAX,
  OWNER_MAX,
  problem,
  READING,
  type Clones,
  type SavedVoice,
} from "@/voice-read/clones"
import { at24k, joined, loudest, MAX_SECONDS, MIN_SECONDS, mono, QUIET, RATE, seconds, wavBytes } from "@/voice-read/sound"
import type { Samples } from "./samples"

/** How often the microphone's sound is looked at, and how often the sheet's clock moves. */
const STEP_MS = 100

/**
 * Settings > Voice > Speaks, under the RHOBEAR voices: the person's own voice. A saved one can be read in, heard and
 * deleted; a new one is recorded here or brought as a file, read out from the words the service sends, and made only
 * once the consent is ticked. The recording stays in this window until Save, and is never written to disk.
 */
export function YourVoice(props: {
  state?: VoiceSettingsState
  samples: Samples
  choose: (change: Parameters<VoicePlatform["choose"]>[0]) => void
}) {
  const t = useT()
  const rhobear = useRhobear()
  // What the service last refused, or why it could not be asked: said under the voices, never swallowed.
  const [trouble, setTrouble] = createSignal<string>()

  const [voices, voicesActions] = createResource(() =>
    rhobear.voice.clones.list().catch((error) => void setTrouble(error instanceof Error ? error.message : "")),
  )

  const [sheet, setSheet] = createSignal<State>(closed)
  const [confirming, setConfirming] = createSignal<string>()
  const [deleting, setDeleting] = createSignal(false)

  const list = () => (voices.error ? undefined : voices.latest)

  // The web app has no desktop voice state: the account itself says when somebody else is signed in.
  onAccountChange(() => void voicesActions.refetch())

  // A sign-in made here reads the voices again, without leaving the page.
  createEffect(
    on(
      () => props.state?.signedIn,
      (signedIn, before) => {
        if (signedIn !== undefined && signedIn !== before) void voicesActions.refetch()
      },
      { defer: true },
    ),
  )

  const send = (event: Parameters<typeof transition>[1]) => setSheet((now) => transition(now, event))

  const chosen = (id: string) =>
    !!props.state && props.state.output === "rhobear" && props.state.hosted?.voice === cloneVoice(id).voice

  // Sound the sheet asked for goes through the panel's one player, so hearing a voice stops the one before it.
  let url: string | undefined

  const play = (bytes: Uint8Array, key: string) => {
    if (url) URL.revokeObjectURL(url)
    url = URL.createObjectURL(new Blob([bytes.slice().buffer], { type: "audio/wav" }))
    props.samples.play(key, url)
  }

  onCleanup(() => url && URL.revokeObjectURL(url))

  const hear = async (voice: SavedVoice) => {
    setTrouble(undefined)

    try {
      play(await rhobear.voice.clones.sample({ cloneID: voice.id }), `clone:${voice.id}`)
    } catch (error) {
      setTrouble(error instanceof Error ? error.message : "")
    }
  }

  const remove = async (voice: SavedVoice) => {
    setDeleting(true)
    setTrouble(undefined)
    const reading = chosen(voice.id)

    try {
      await rhobear.voice.clones.remove({ cloneID: voice.id })

      // A deleted voice can no longer read: the plain RHOBEAR voice takes over.
      if (reading && props.state) props.choose({ output: "rhobear", voice: props.state.voice })
    } catch (error) {
      setTrouble(error instanceof Error ? error.message : "")
    } finally {
      setDeleting(false)
      setConfirming(undefined)
      void voicesActions.refetch()
    }
  }

  return (
    <div class="or-voice-maker" data-component="openrho-your-voice">
      <div class="or-voice-who">
        <Logo name="RHOBEAR" />
        <span class="rb-grow or-words">
          <b>{t("openrho.voice.yours.title")}</b>
          <small>{detail(list(), t)}</small>
        </span>
        <span class="or-end">
          <Show when={voices.latest === null}>
            <SignInButton />
          </Show>
        </span>
      </div>

      <Show when={trouble() !== undefined}>
        <p class="rb-note" role="alert">
          {t(problem(trouble() ?? ""))}
        </p>

        <Show when={!list() && !voices.loading}>
          <div class="or-row">
            <Button
              small
              onClick={() => {
                setTrouble(undefined)
                void voicesActions.refetch()
              }}
            >
              {t("openrho.voice.yours.retry")}
            </Button>
          </div>
        </Show>
      </Show>

      <Show when={list()}>
        {(clones) => (
          <>
            <Show when={clones().clones.length > 0}>
              <div class="or-list">
                <For each={clones().clones}>
                  {(voice) => (
                    <div class="rb-li">
                      <button
                        type="button"
                        class="rb-grow or-words or-voice-pick"
                        aria-pressed={chosen(voice.id)}
                        disabled={!props.state?.hostedReady}
                        onClick={() => props.choose({ output: "rhobear", hosted: cloneVoice(voice.id) })}
                      >
                        <b>{voice.name}</b>
                        <small>{savedLine(voice, t)}</small>
                      </button>
                      <Show
                        when={confirming() === voice.id}
                        fallback={
                          <>
                            <Button small disabled={!clones().canHear} onClick={() => void hear(voice)}>
                              {t("openrho.voice.hear")}
                            </Button>
                            <Button small disabled={deleting()} onClick={() => setConfirming(voice.id)}>
                              {t("openrho.voice.yours.remove")}
                            </Button>
                          </>
                        }
                      >
                        <Button small kind="danger" disabled={deleting()} onClick={() => void remove(voice)}>
                          {t("openrho.voice.yours.remove.yes")}
                        </Button>
                        <Button small disabled={deleting()} onClick={() => setConfirming(undefined)}>
                          {t("openrho.voice.yours.remove.no")}
                        </Button>
                      </Show>
                    </div>
                  )}
                </For>
              </div>
            </Show>

            <Show when={canMake(clones())} fallback={<p class="rb-note">{t(problem(reason(clones())))}</p>}>
              <div class="or-row or-nowrap">
                <Button onClick={() => send({ type: "open" })}>{t("openrho.voice.yours.record")}</Button>
                <Button kind="plain" onClick={() => send({ type: "open" })}>
                  {t("openrho.voice.yours.bring")}
                </Button>
              </div>
            </Show>
          </>
        )}
      </Show>

      <Show when={sheet().type !== "closed" && list()}>
        {(clones) => (
          <Sheet title={title(sheet(), t)} onClose={() => send({ type: "close" })} wide>
            <MakeVoice
              state={sheet()}
              clones={clones()}
              ready={!!props.state?.hostedReady}
              send={send}
              play={play}
              choose={props.choose}
              onSaved={() => void voicesActions.refetch()}
              onFailed={setTrouble}
              onClose={() => send({ type: "close" })}
            />
          </Sheet>
        )}
      </Show>
    </div>
  )
}

/** Making is offered while the service says it may, and while there is room under its cap. */
const canMake = (clones: Clones) => clones.canMake && clones.clones.length < clones.max

/** Why there is no way to make one, in the service's own words. */
const reason = (clones: Clones) => (clones.canMake ? "too_many_clones" : "voice_clones_off")

function detail(list: Clones | null | undefined, t: T) {
  if (list === null) return t("openrho.voice.yours.signedOut")

  if (!list) return " "

  if (!list.clones.length) return t("openrho.voice.yours.none")

  return t("openrho.voice.yours.saved", { count: list.clones.length, max: list.max })
}

function savedLine(voice: SavedVoice, t: T) {
  return voice.consentBasis === "own" ? t("openrho.voice.yours.mine") : voice.ownerName
}

function title(state: State, t: T) {
  if (state.type === "made") return t("openrho.voice.yours.ready")

  if (state.type === "saving") return t("openrho.voice.yours.making")

  if (state.type === "draft") return t(`openrho.voice.yours.step.${state.step}`)

  return t("openrho.voice.yours.title")
}

/**
 * The steps of one voice, driven from here: the microphone, the file, the save and the sample are calls, and every
 * answer comes back as an event. Closing the sheet stops nothing that was already asked for.
 */
export function MakeVoice(props: {
  state: State
  clones: Clones
  /** The RHOBEAR voice can read, so a voice that was made can be used at once. */
  ready: boolean
  send: (event: Parameters<typeof transition>[1]) => void
  play: (bytes: Uint8Array, key: string) => void
  choose: (change: Parameters<VoicePlatform["choose"]>[0]) => void
  onSaved: () => void
  /** A save refused after the sheet was closed: the panel says it. */
  onFailed?: (code: string) => void
  onClose: () => void
}) {
  const t = useT()
  const rhobear = useRhobear()
  const [level, setLevel] = createSignal(0)
  let capture: Capture | undefined
  let picker: HTMLInputElement | undefined
  let timer: ReturnType<typeof setInterval> | undefined
  let pieces: Int16Array[] = []
  let heard = 0
  let alive = true

  // Counts the microphones asked for: one that opens after its turn is over is let go at once.
  let turn = 0

  const stopCapture = () => {
    turn++
    capture?.stop()
    capture = undefined
    clearInterval(timer)
    timer = undefined
  }

  onCleanup(() => {
    alive = false
    stopCapture()
  })

  /** The sound as the service takes it, or why it will not do. */
  const take = (channels: readonly Float32Array[], rate: number) => {
    const one = at24k(mono(channels), rate)
    const length = seconds(one)

    if (length < MIN_SECONDS || length > MAX_SECONDS) return props.send({ type: "clip.bad", code: "ref_audio_invalid" })

    if (loudest(one) < QUIET) return props.send({ type: "clip.bad", code: "nothing_heard" })

    props.send({ type: "clip.ready", wav: wavBytes(one), seconds: Math.round(length) })
  }

  const stop = () => {
    const sound = joined(pieces)

    pieces = []
    stopCapture()
    setLevel(0)
    props.send({ type: "record.stop" })
    take([sound], RATE)
  }

  const start = async () => {
    stopCapture()
    const mine = turn

    props.send({ type: "record.start" })
    pieces = []
    heard = 0
    setLevel(0)

    try {
      microphone.take()

      const opened = await openMicrophone((sound, loud) => {
        if (mine !== turn) return
        const piece = new Int16Array(sound.buffer.slice(sound.byteOffset, sound.byteOffset + sound.byteLength))

        pieces.push(piece)
        heard += piece.length
        setLevel(Math.round(Math.min(1, loud) * 100))
      }, RATE)

      if (mine !== turn) return opened.stop()
      capture = opened
    } catch {
      if (alive && mine === turn) props.send({ type: "record.failed", code: "microphone" })

      return
    }

    // The clock follows the sound itself, so it says how long the clip really is, and it stops at the service's limit.
    timer = setInterval(() => {
      props.send({ type: "record.tick", seconds: Math.round(heard / RATE) })

      if (heard / RATE >= MAX_SECONDS) stop()
    }, STEP_MS)
  }

  const bring = async (file: File) => {
    props.send({ type: "clip.reading" })

    try {
      const context = new OfflineAudioContext(1, 1, 24_000)
      const sound = await context.decodeAudioData(await file.arrayBuffer())
      const channels = Array.from({ length: sound.numberOfChannels }, (_, index) => sound.getChannelData(index))

      take(channels, sound.sampleRate)
    } catch {
      if (alive) props.send({ type: "clip.bad", code: "ref_audio_invalid" })
    }
  }

  const save = async (draft: Draft) => {
    // No voice goes to the service without the tick, however this was reached.
    if (!canSave(props.state) || draft.clip.type !== "ready") return
    const inFlight = drafting(props.state)?.attempt
    const audio = draft.clip.wav

    props.send({ type: "save" })

    if (inFlight === undefined) return

    try {
      const voice = await rhobear.voice.clones.create(
        cloneBody({
          name: draft.name,
          owner: draft.owner,
          basis: draft.basis,
          line: props.clones.consentLine ?? "",
          audio,
        }),
      )

      if (alive) props.send({ type: "saved", attempt: inFlight + 1, voice })
      props.onSaved()
    } catch (error) {
      const code = error instanceof Error ? error.message : ""

      if (alive) props.send({ type: "save.failed", attempt: inFlight + 1, code })
      else props.onFailed?.(code)
    }
  }

  const sample = async (id: string) => {
    props.send({ type: "sample.asking" })

    try {
      props.play(await rhobear.voice.clones.sample({ cloneID: id }), `clone:${id}`)
      props.send({ type: "sample.ready" })
    } catch {
      if (alive) props.send({ type: "sample.failed" })
    }
  }

  const now = () => drafting(props.state)

  const consent = () => {
    const basis = now()?.draft.basis ?? "own"

    return props.clones.consent[basis] ?? ""
  }

  const recording = () => {
    const at = now()

    return at?.record.type === "on" ? at.record : undefined
  }

  const clip = () => {
    const held = now()?.draft.clip

    return held?.type === "ready" ? held : undefined
  }

  return (
    <div class="or-voice-yours">
      <Show when={now()?.code}>
        {(code) => (
          <div class="rb-notice rb-red" role="alert">
            <span class="rb-grow">{t(problem(code()))}</span>
          </div>
        )}
      </Show>

      <Show when={making(props.state)}>
        <p class="rb-note" role="status">
          {t("openrho.voice.yours.making.note")}
        </p>
      </Show>

      <Show when={now()}>
        {(at) => (
          <>
            <Show when={at().step === "whose"}>
              <span class="rb-label">{t("openrho.voice.yours.whose")}</span>
              <Tabs
                label={t("openrho.voice.yours.whose")}
                value={at().draft.basis}
                options={[
                  { value: "own", label: t("openrho.voice.yours.whose.mine") },
                  { value: "permission", label: t("openrho.voice.yours.whose.agreed") },
                ]}
                onChange={(basis) => props.send({ type: "basis", basis })}
              />
              <label class="rb-label" for="openrho-voice-owner">
                {t(at().draft.basis === "own" ? "openrho.voice.yours.owner" : "openrho.voice.yours.owner.theirs")}
              </label>
              <input
                id="openrho-voice-owner"
                class="rb-field"
                autocomplete="name"
                maxlength={OWNER_MAX}
                value={at().draft.owner}
                onInput={(event) => props.send({ type: "owner", owner: event.currentTarget.value })}
              />
            </Show>

            <Show when={at().step === "read"}>
              <span class="rb-label">
                {t(at().draft.basis === "own" ? "openrho.voice.yours.read" : "openrho.voice.yours.read.theirs")}
              </span>
              <p class="or-voice-read" data-part="consent">
                {named(props.clones.consentLine ?? "", at().draft.owner)}
              </p>
              <p class="or-voice-read" data-part="reading">
                {READING}
              </p>
            </Show>

            <Show when={at().step === "read"}>
              <Show
                when={recording()}
                fallback={
                  <div class="or-row or-nowrap">
                    <Button disabled={at().draft.clip.type === "reading"} onClick={() => void start()}>
                      {t("openrho.voice.yours.record")}
                    </Button>
                    <Button disabled={at().draft.clip.type === "reading"} onClick={() => picker?.click()}>
                      {t("openrho.voice.yours.bring")}
                    </Button>
                    <input
                      ref={(element) => (picker = element)}
                      id="openrho-voice-file"
                      type="file"
                      accept="audio/wav,audio/mpeg,audio/mp4,.wav,.mp3,.m4a"
                      hidden
                      onChange={(event) => {
                        const file = event.currentTarget.files?.[0]
                        event.currentTarget.value = ""

                        if (file) void bring(file)
                      }}
                    />
                  </div>
                }
              >
                {(on) => (
                  <>
                    <div class="or-row or-nowrap">
                      <Button onClick={stop}>{t("openrho.voice.yours.stop")}</Button>
                      <span class="rb-note">{t.count("openrho.voice.yours.recording", on().seconds)}</span>
                    </div>
                    <div class="or-voice-bar" role="presentation">
                      <i style={{ width: `${level()}%` }} />
                    </div>
                  </>
                )}
              </Show>

              <Show when={at().draft.clip.type === "reading"}>
                <p class="rb-note" role="status">
                  {t("openrho.voice.yours.reading")}
                </p>
              </Show>

              <Show when={clip()}>
                {(held) => (
                  <div class="or-row or-nowrap">
                    <Button small onClick={() => props.play(held().wav, "clip")}>
                      {t("openrho.voice.yours.listen")}
                    </Button>
                    <Button small kind="plain" onClick={() => props.send({ type: "clip.drop" })}>
                      {t("openrho.voice.yours.again")}
                    </Button>
                  </div>
                )}
              </Show>
            </Show>

            <Show when={at().step === "save"}>
              <label class="or-voice-consent">
                <input
                  type="checkbox"
                  checked={at().draft.agree}
                  disabled={!consent()}
                  onChange={(event) => props.send({ type: "agree", agree: event.currentTarget.checked })}
                />
                <span class="rb-note">{named(consent(), at().draft.owner)}</span>
              </label>
              <label class="rb-label" for="openrho-voice-name">
                {t("openrho.voice.yours.name")}
              </label>
              <input
                id="openrho-voice-name"
                class="rb-field"
                maxlength={NAME_MAX}
                placeholder={t("openrho.voice.yours.name.hint")}
                value={at().draft.name}
                onInput={(event) => props.send({ type: "name", name: event.currentTarget.value })}
              />
              <p class="rb-note">{t("openrho.voice.yours.keeps")}</p>
            </Show>

            <div class="or-row or-nowrap">
              <Show when={at().step !== "whose"}>
                {/* The step stays while it records, so Back would do nothing. */}
                <Button kind="plain" disabled={at().record.type === "on"} onClick={() => props.send({ type: "back" })}>
                  {t("openrho.voice.yours.back")}
                </Button>
              </Show>
              <Show
                when={at().step === "save"}
                fallback={
                  <Button
                    kind="primary"
                    disabled={!canGoNext(props.state)}
                    onClick={() => props.send({ type: "next" })}
                  >
                    {t("openrho.voice.yours.next")}
                  </Button>
                }
              >
                <Button kind="primary" disabled={!canSave(props.state)} onClick={() => void save(at().draft)}>
                  {t("openrho.voice.yours.save")}
                </Button>
              </Show>
            </div>
          </>
        )}
      </Show>

      <Show when={made(props.state)}>
        {(voice) => (
          <>
            <p class="rb-note">{t("openrho.voice.yours.ready.note", { name: voice().voice.name })}</p>
            <Show when={voice().sample.type === "failed"}>
              <p class="rb-note" role="alert">
                {t("openrho.voice.yours.sample.failed")}
              </p>
            </Show>
            <div class="or-row or-nowrap">
              <Button small disabled={!props.clones.canHear} onClick={() => void sample(voice().voice.id)}>
                {t("openrho.voice.hear")}
              </Button>
              <Button
                kind="primary"
                disabled={!props.ready}
                onClick={() => {
                  props.choose({ output: "rhobear", hosted: cloneVoice(voice().voice.id) })
                  props.onClose()
                }}
              >
                {t("openrho.voice.use")}
              </Button>
              <Button kind="plain" onClick={props.onClose}>
                {t("openrho.voice.ok")}
              </Button>
            </div>
          </>
        )}
      </Show>
    </div>
  )
}
