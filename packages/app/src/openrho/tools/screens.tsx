import TurningModel from "@openrho/session-ui/turning-model"
import { createResource, createSignal, For, Show, type JSX } from "solid-js"
import { usePlatform } from "@/runtime/platform/platform"
import { faceOf } from "@/settings/voice/faces"
import { Button, Chips, Glyph, Line, List } from "../kit"
import { useCopy, useRhobear } from "../shared"
import { useT } from "../use-t"
import { MARKS } from "./marks"
import {
  askedWord,
  hitsOf,
  modelOf,
  PICTURE_MAX,
  picturesOf,
  SOUND_MAX,
  soundOf,
  SPEAK_MAX,
  voicesOf,
  wordsOf,
  type Result,
  type Voice,
} from "./model"
import { Go, Outcome, PickFile, Room, Save, shown, type Desk, type Picked } from "./parts"
import { useRun, type Part } from "./run"

const PICTURES = "image/png,image/jpeg,image/webp"

const SIZES = ["square", "portrait", "landscape"] as const

// The cloud takes a smaller photo to go by for a model than it does to look at.
const MODEL_PHOTO_MAX = 8_000_000

/** What a part last made; it stands there until something new is made. */
const madeBy = (part: Part): Result => part.made()?.result ?? {}

/** The line a person writes in. Enter sends it, as in a chat; Shift and Enter starts a new line. */
function Say(props: { label: string; max: number; value: string; onInput: (value: string) => void }) {
  return (
    <textarea
      class="or-room-say"
      rows={2}
      maxLength={props.max}
      aria-label={props.label}
      placeholder={props.label}
      value={props.value}
      onInput={(event) => props.onInput(event.currentTarget.value)}
      onKeyDown={(event) => {
        if (event.key !== "Enter" || event.shiftKey || event.isComposing) return
        event.preventDefault()
        // The button is what sends, so too little credit or a tool that is off holds for Enter too.
        event.currentTarget.closest(".or-room-bar")?.querySelector<HTMLButtonElement>("button[type=submit]")?.click()
      }}
    />
  )
}

function Examples(props: { of: "imagine" | "make3d"; onPick: (words: string) => void }) {
  const t = useT()

  return (
    <div class="or-room-examples">
      <For each={[1, 2, 3]}>
        {(count) => {
          const words = t(`openrho.tools.${props.of}.example${count}`)

          return (
            <button type="button" class="rb-chip or-chip" onClick={() => props.onPick(words)}>
              {words}
            </button>
          )
        }}
      </For>
    </div>
  )
}

export function ImagineScreen(props: { desk: Desk }) {
  const t = useT()

  const part = useRun("imagine", () => {
    props.desk.refresh()

    // Only a finished picture takes the words and the choice away; after a refusal they are still wanted.
    if (part.run().at !== "done") return
    setChosen(0)
    setFresh(false)

    if (words().trim() === askedWord(part.asked(), "prompt")) setWords("")
  })

  const [words, setWords] = createSignal("")
  const [size, setSize] = createSignal<(typeof SIZES)[number]>("square")
  const [chosen, setChosen] = createSignal(0)
  const [fresh, setFresh] = createSignal(false)
  const made = () => picturesOf(madeBy(part))
  const picture = () => made()[chosen()] ?? made()[0]
  const edits = () => !!picture() && !fresh()

  const label = () => t(edits() ? "openrho.tools.imagine.changePrompt" : "openrho.tools.imagine.prompt")

  const go = () => {
    const prompt = words().trim()
    const from = picture()

    if (!prompt) return

    if (from && edits()) part.start("image.edit", { prompt, reference_image_id: from.id })
    else part.start("image.generate", { prompt, size: size() })
  }

  return (
    <Room
      desk={props.desk}
      name={t("openrho.tools.imagine")}
      line={t("openrho.tools.imagine.line")}
      idle={part.run().at === "idle"}
      actions={
        <Show when={picture()} keyed>
          {(shown) => (
            <Save url={shown.url} name={`imagine-${chosen() + 1}.png`}>
              {t("openrho.tools.save")}
            </Save>
          )}
        </Show>
      }
      stage={
        <Outcome desk={props.desk} part={part} mark={MARKS.imagine}>
          {(kept) => (
            <>
              <Show when={picture()}>
                {(now) => (
                  <>
                    <img class="or-room-back" src={now().url} alt="" />
                    <img
                      class="or-room-picture"
                      src={now().url}
                      width={now().width}
                      height={now().height}
                      alt={t("openrho.tools.imagine.made", {
                        count: chosen() + 1,
                        prompt: askedWord(kept.asked, "prompt"),
                      })}
                    />
                  </>
                )}
              </Show>
              <Show when={made().length > 1}>
                <div class="or-room-others">
                  <For each={made()}>
                    {(other, index) => (
                      <button type="button" aria-pressed={index() === chosen()} onClick={() => setChosen(index())}>
                        <img
                          src={other.url}
                          alt={t("openrho.tools.imagine.made", {
                            count: index() + 1,
                            prompt: askedWord(kept.asked, "prompt"),
                          })}
                        />
                      </button>
                    )}
                  </For>
                </div>
              </Show>
            </>
          )}
        </Outcome>
      }
    >
      <Say label={label()} max={2000} value={words()} onInput={setWords} />
      <Show when={part.run().at === "idle" && !words()}>
        <Examples of="imagine" onPick={setWords} />
      </Show>
      <div class="or-row">
        <Show when={picture()}>
          <Chips
            label={t("openrho.tools.imagine.what")}
            value={edits() ? "edit" : "fresh"}
            options={[
              { value: "edit", label: t("openrho.tools.imagine.edit") },
              { value: "fresh", label: t("openrho.tools.imagine.fresh") },
            ]}
            onChange={(value) => setFresh(value === "fresh")}
          />
        </Show>
        <Show when={!edits()}>
          <Chips
            label={t("openrho.tools.imagine.size")}
            value={size()}
            options={SIZES.map((value) => ({ value, label: t(`openrho.tools.imagine.${value}`) }))}
            onChange={setSize}
          />
        </Show>
      </div>
      <Go
        desk={props.desk}
        tool={edits() ? "image.edit" : "image.generate"}
        part={part}
        ready={!!words().trim()}
        onPress={go}
        name={t("openrho.tools.imagine")}
      >
        {t("openrho.tools.create")}
      </Go>
    </Room>
  )
}

type MakeInput = { prompt?: string; image_base64?: string; height_mm: number }

export function Make3dScreen(props: { desk: Desk }) {
  const t = useT()
  const part = useRun("make3d", () => props.desk.refresh())
  const [words, setWords] = createSignal(askedWord(part.asked(), "prompt"))
  const [photo, setPhoto] = createSignal<Picked>()
  const [height, setHeight] = createSignal(80)
  const fits = () => Number.isInteger(height()) && height() >= 10 && height() <= 400
  const model = () => modelOf(madeBy(part))

  const go = () => {
    const prompt = words().trim()
    const picture = photo()

    if (!fits() || (!prompt && !picture)) return
    const asked: MakeInput = { height_mm: height() }

    if (prompt) asked.prompt = prompt

    if (picture) asked.image_base64 = picture.data
    part.start("shaperho.make", asked)
  }

  return (
    <Room
      desk={props.desk}
      name={t("openrho.tools.make3d")}
      line={t("openrho.tools.make3d.line")}
      idle={part.run().at === "idle"}
      actions={
        <For each={model().files}>
          {(file) => (
            <Save url={file.url} name={file.kind === "color" ? "model-color.glb" : `model.${file.kind.toLowerCase()}`}>
              {t("openrho.tools.save")} {file.kind === "color" ? t("openrho.tools.make3d.color") : file.kind}
            </Save>
          )}
        </For>
      }
      stage={
        <Outcome desk={props.desk} part={part} mark={MARKS.make3d} wait={t("openrho.tools.make3d.wait")}>
          {({ result, asked }) => (
            <Turning result={result} label={askedWord(asked, "prompt") || t("openrho.tools.make3d")} />
          )}
        </Outcome>
      }
    >
      <Say label={t("openrho.tools.make3d.prompt")} max={400} value={words()} onInput={setWords} />
      <Show when={part.run().at === "idle" && !words() && !photo()}>
        <Examples of="make3d" onPick={setWords} />
      </Show>
      <div class="or-row">
        <PickFile
          busy={part.held()}
          label={t("openrho.tools.make3d.photo")}
          accept={PICTURES}
          max={MODEL_PHOTO_MAX}
          value={photo()}
          onPick={setPhoto}
        />
        <label class="or-room-height">
          {t("openrho.tools.make3d.height")}
          <input
            type="number"
            class="rb-input"
            min={10}
            max={400}
            step={1}
            value={height()}
            onInput={(event) => setHeight(event.currentTarget.valueAsNumber)}
          />
        </label>
      </div>
      <Go
        desk={props.desk}
        tool="shaperho.make"
        part={part}
        ready={fits() && (!!words().trim() || !!photo())}
        onPress={go}
        name={t("openrho.tools.make3d")}
      >
        {t("openrho.tools.create")}
      </Go>
    </Room>
  )
}

/** The model itself, turning, where it can be drawn; else the picture the maker took of it. */
function Turning(props: { result: Result; label: string }) {
  const model = modelOf(props.result)
  const stl = model.files.find((file) => file.kind === "STL")
  const [flat, setFlat] = createSignal(!stl)

  return (
    <Show
      when={!flat() && stl}
      fallback={
        <Show when={model.preview} fallback={<b>{props.label}</b>}>
          {(url) => <img class="or-room-picture" src={url()} alt={props.label} />}
        </Show>
      }
    >
      {(file) => (
        <TurningModel
          class="or-room-model"
          hands
          label={props.label}
          load={(signal) =>
            fetch(file().url, { signal }).then((answer) => (answer.ok ? answer.arrayBuffer() : undefined))
          }
          onFail={() => setFlat(true)}
        />
      )}
    </Show>
  )
}

type VoiceMode = "speak" | "listen"

export function VoiceScreen(props: { desk: Desk }) {
  const t = useT()
  const [mode, setMode] = createSignal<VoiceMode>("speak")

  const modes = () => (
    <Chips
      label={t("openrho.tools.voice.mode")}
      value={mode()}
      options={[
        { value: "speak", label: t("openrho.tools.voice.speak") },
        { value: "listen", label: t("openrho.tools.voice.listen") },
      ]}
      onChange={setMode}
    />
  )

  return (
    <Show when={mode() === "speak"} fallback={<Listen desk={props.desk} modes={modes} />}>
      <Speak desk={props.desk} modes={modes} />
    </Show>
  )
}

function Speak(props: { desk: Desk; modes: () => JSX.Element }) {
  const t = useT()
  const rhobear = useRhobear()
  const part = useRun("speak", () => props.desk.refresh())
  const [words, setWords] = createSignal(askedWord(part.asked(), "text"))
  const [chosen, setChosen] = createSignal(askedWord(part.asked(), "voice"))
  const [speaks, setSpeaks] = createSignal(false)

  const [voices] = createResource(async () => {
    const answer = await rhobear.tools
      .use({ tool: "voices.list", operation: crypto.randomUUID(), input: {} })
      .catch(() => undefined)

    return answer?.ok ? voicesOf(answer.result) : []
  })

  const voice = () => voices.latest?.find((item) => item.id === chosen()) ?? voices.latest?.[0]
  const sound = () => soundOf(madeBy(part))

  const go = () => {
    const who = voice()
    const text = words().trim()

    if (who && text) part.start("voices.sample", { voice: who.id, text })
  }

  return (
    <Room
      desk={props.desk}
      name={t("openrho.tools.voice")}
      line={t("openrho.tools.voice.line")}
      idle={false}
      actions={
        <Show when={sound()}>
          {(url) => (
            <Save url={url()} name="voice.mp3">
              {t("openrho.tools.save")}
            </Save>
          )}
        </Show>
      }
      stage={
        <>
          <Faces voices={voices.latest ?? []} chosen={voice()} speaks={speaks()} onChoose={setChosen} />
          <Show when={!voices.loading && !voice()}>
            <p class="or-lead" role="status">
              {t("openrho.tools.voice.none")}
            </p>
          </Show>
          <Show when={voice()?.notice}>{(notice) => <p class="or-lead">{notice()}</p>}</Show>
          <div class="or-room-heard">
            <Outcome desk={props.desk} part={part} mark={MARKS.voice}>
              {({ result }) => (
                <Show when={soundOf(result)}>
                  {(url) => (
                    <audio
                      controls
                      autoplay={part.run().at === "done"}
                      src={url()}
                      onPlay={() => setSpeaks(true)}
                      onPause={() => setSpeaks(false)}
                      onEnded={() => setSpeaks(false)}
                    />
                  )}
                </Show>
              )}
            </Outcome>
          </div>
        </>
      }
    >
      <Say
        label={t("openrho.tools.voice.words", { count: SPEAK_MAX })}
        max={SPEAK_MAX}
        value={words()}
        onInput={setWords}
      />
      <div class="or-row">{props.modes()}</div>
      <Go
        desk={props.desk}
        tool="voices.sample"
        part={part}
        ready={!!voice() && !!words().trim()}
        onPress={go}
        name={t("openrho.tools.voice")}
      >
        {t("openrho.tools.voice.speakGo")}
      </Go>
    </Room>
  )
}

/** The voices as round faces; the chosen one moves while it speaks. */
function Faces(props: {
  voices: readonly Voice[]
  chosen: Voice | undefined
  speaks: boolean
  onChoose: (id: string) => void
}) {
  const t = useT()

  return (
    <div class="or-room-faces" role="group" aria-label={t("openrho.tools.voice.voice")}>
      <For each={props.voices}>
        {(voice) => {
          const mine = () => props.chosen?.id === voice.id

          return (
            <button type="button" aria-pressed={mine()} onClick={() => props.onChoose(voice.id)}>
              <Face voice={voice} speaks={mine() && props.speaks} />
              {voice.name}
            </button>
          )
        }}
      </For>
    </div>
  )
}

/** The drawn face of a voice of ours, the same as in Settings; another voice shows its first letter. */
function Face(props: { voice: Voice; speaks: boolean }) {
  return (
    <Show
      when={faceOf(props.voice.id)}
      fallback={
        <span class="or-face" data-speaks={props.speaks || undefined} aria-hidden="true">
          {props.voice.name.slice(0, 1)}
        </span>
      }
    >
      {(face) => <img class="or-face" data-speaks={props.speaks || undefined} src={face()} alt="" />}
    </Show>
  )
}

function Listen(props: { desk: Desk; modes: () => JSX.Element }) {
  const t = useT()
  const part = useRun("listen", () => props.desk.refresh())
  const [sound, setSound] = createSignal<Picked>()

  const go = () => {
    const file = sound()

    if (file) part.start("speech.transcribe", { audio_base64: file.data, filename: file.name })
  }

  return (
    <Room
      desk={props.desk}
      name={t("openrho.tools.voice")}
      line={t("openrho.tools.voice.line")}
      idle={part.run().at === "idle"}
      stage={
        <Outcome desk={props.desk} part={part} mark={MARKS.voice}>
          {({ result }) => <Words text={wordsOf(result)} />}
        </Outcome>
      }
    >
      <PickFile
        busy={part.held()}
        label={t("openrho.tools.voice.recording")}
        accept="audio/*"
        max={SOUND_MAX}
        value={sound()}
        onPick={setSound}
      />
      <div class="or-row">{props.modes()}</div>
      <Go
        desk={props.desk}
        tool="speech.transcribe"
        part={part}
        ready={!!sound()}
        onPress={go}
        name={t("openrho.tools.voice")}
      >
        {t("openrho.tools.voice.listenGo")}
      </Go>
    </Room>
  )
}

export function SearchScreen(props: { desk: Desk }) {
  const t = useT()
  const platform = usePlatform()
  const part = useRun("search", () => props.desk.refresh())
  const [query, setQuery] = createSignal(askedWord(part.asked(), "query"))

  const go = () => {
    const words = query().trim()

    if (words) part.start("web.search", { query: words, max_results: 10 })
  }

  return (
    <Room
      desk={props.desk}
      name={t("openrho.tools.search")}
      line={t("openrho.tools.search.line")}
      idle={part.run().at === "idle"}
      stage={
        <Outcome desk={props.desk} part={part} mark={MARKS.search}>
          {({ result }) => (
            <Show when={hitsOf(result).length} fallback={<p class="or-lead">{t("openrho.tools.search.none")}</p>}>
              <div class="or-room-hits">
                <List>
                  <For each={hitsOf(result)}>
                    {(hit) => (
                      <Line
                        title={hit.title}
                        detail={hit.about || hit.host}
                        under={
                          <Show when={hit.about}>
                            <small>{hit.host}</small>
                          </Show>
                        }
                        onOpen={() => platform.openExternal(hit.url)}
                        end={<Glyph name="out" small />}
                      />
                    )}
                  </For>
                </List>
              </div>
            </Show>
          )}
        </Outcome>
      }
    >
      <Say label={t("openrho.tools.search.prompt")} max={500} value={query()} onInput={setQuery} />
      <Go
        desk={props.desk}
        tool="web.search"
        part={part}
        ready={!!query().trim()}
        onPress={go}
        name={t("openrho.tools.search")}
      >
        {t("openrho.tools.search")}
      </Go>
    </Room>
  )
}

export function VisionScreen(props: { desk: Desk }) {
  const t = useT()
  const part = useRun("vision", () => props.desk.refresh())
  const [mode, setMode] = createSignal<"sight.describe" | "sight.read">("sight.describe")
  const [picture, setPicture] = createSignal<Picked>()

  const go = () => {
    const file = picture()

    if (file) part.start(mode(), { image_base64: file.data })
  }

  const pick = (file: Picked | undefined) => {
    // Words about the last picture must not stand beside this one.
    if (file) part.clear()
    setPicture(file)
  }

  return (
    <Room
      desk={props.desk}
      name={t("openrho.tools.vision")}
      line={t("openrho.tools.vision.line")}
      idle={!picture() && part.run().at === "idle"}
      stage={
        <div class="or-room-look">
          <Show when={picture()}>{(file) => <img src={shown(file())} alt={file().name} />}</Show>
          <Show when={part.run().at !== "idle"}>
            <div class="or-room-stage">
              <Outcome desk={props.desk} part={part} mark={MARKS.vision}>
                {({ result }) => <Words text={wordsOf(result)} />}
              </Outcome>
            </div>
          </Show>
        </div>
      }
    >
      <div class="or-row">
        <PickFile
          busy={part.held()}
          label={t("openrho.tools.picture")}
          accept={PICTURES}
          max={PICTURE_MAX}
          value={picture()}
          onPick={pick}
        />
        <Chips
          label={t("openrho.tools.vision.mode")}
          value={mode()}
          options={[
            { value: "sight.describe", label: t("openrho.tools.vision.describe") },
            { value: "sight.read", label: t("openrho.tools.vision.read") },
          ]}
          onChange={setMode}
        />
      </div>
      <Go desk={props.desk} tool={mode()} part={part} ready={!!picture()} onPress={go} name={t("openrho.tools.vision")}>
        {t(mode() === "sight.read" ? "openrho.tools.vision.read" : "openrho.tools.vision.describe")}
      </Go>
    </Room>
  )
}

/** Words that came back, to read and to copy. */
function Words(props: { text: string }) {
  const t = useT()
  const copy = useCopy()

  return (
    <Show when={props.text.trim()} fallback={<p class="or-lead">{t("openrho.tools.empty")}</p>}>
      <div class="or-card or-room-words">
        <span>{props.text}</span>
        <div class="or-row">
          <Button small onClick={() => void copy.copy(props.text)}>
            {t("openrho.tools.copy")}
          </Button>
          <small role="status">{copy.message()}</small>
        </div>
      </div>
    </Show>
  )
}
