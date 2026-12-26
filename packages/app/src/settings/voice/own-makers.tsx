import type { ExperimentalVoiceMakerModelsOutput, ExperimentalVoiceMakersOutput } from "@openrho/client/promise"
import { createMemo, createResource, createSignal, For, Show } from "solid-js"
import { goTo } from "@/openrho/go"
import { Button, Choose, Find, Glyph, Line, Loading, Section, Sheet } from "@/openrho/kit"
import { Logo } from "@/openrho/logo"
import { ConnectingSheet, type Connecting } from "@/openrho/moment"
import { keyLabel } from "@/openrho/try-key"
import type { T } from "@/openrho/use-t"
import { useT } from "@/openrho/use-t"
import { useServerSDK } from "@/runtime/server/client"
import { formatServerError } from "@/runtime/server/errors"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useSettings } from "@/settings/model"
import { useReader } from "@/voice-read/context"
import { VoiceFace } from "./faces"
import type { Samples } from "./samples"
import { Pick } from "./pick"

export type Maker = ExperimentalVoiceMakersOutput["makers"][number]

type Price = ExperimentalVoiceMakerModelsOutput["speech"][number]["price"]

/** What a maker charges, in its own words; a list that names no price says so. */
export function priceWords(price: Price, maker: string, t: T) {
  if (!price) return t("openrho.voice.price.see", { maker })

  if (price.credits !== undefined) return t("openrho.voice.price.credits", { credits: price.credits })

  if (price.usd === undefined) return t("openrho.voice.price.see", { maker })

  if (price.usd === 0 && !price.usdOut) return t("openrho.voice.price.free")

  if (price.usdOut !== undefined) return t("openrho.voice.price.tokens", { usd: price.usd, out: price.usdOut })

  return t(price.per === "hour" ? "openrho.voice.price.hour" : "openrho.voice.price.characters", { usd: price.usd })
}

function useModelsOf(maker: () => Maker) {
  const sdk = useServerSDK()

  return createResource(
    () => maker().id,
    (makerID) => sdk.api.experimental.voice.maker.models({ makerID }),
  )
}

/** A maker that listens with the person's own key: one line, and its models once it is the chosen one. */
export function OwnEar(props: { maker: Maker }) {
  const t = useT()
  const language = useLanguage()
  const speech = useSettings().speech
  const [models] = useModelsOf(() => props.maker)
  const list = () => (models.error ? [] : (models.latest?.transcription ?? []))
  const chosen = () => (speech.ears()?.maker === props.maker.id ? speech.ears() : undefined)
  const shown = () => list().find((model) => model.id === chosen()?.model) ?? list()[0]

  return (
    <div class="or-voice-own">
      <Pick
        icon={<Logo name={props.maker.name} />}
        title={props.maker.name}
        detail={
          models.error
            ? formatServerError(models.error, language.t)
            : [t("openrho.voice.own"), shown() && priceWords(shown()!.price, props.maker.name, t)]
                .filter(Boolean)
                .join(" · ")
        }
        on={!!chosen()}
        disabled={!shown()}
        onPick={() => speech.setEars({ maker: props.maker.id, model: shown()!.id })}
      />
      <Show when={chosen() && list().length > 1}>
        <div class="or-voice-models">
          <Choose
            label={t("openrho.voice.model")}
            value={shown()!.id}
            options={list().map((model) => ({
              value: model.id,
              label: `${model.name} · ${priceWords(model.price, props.maker.name, t)}`,
            }))}
            onChange={(model) => speech.setEars({ maker: props.maker.id, model })}
          />
        </div>
      </Show>
    </div>
  )
}

const MANY = 12

/** A maker that speaks with the person's own key: its models, and every voice with a way to hear it. */
export function OwnMouth(props: { maker: Maker; samples: Samples }) {
  const t = useT()
  const language = useLanguage()
  const speech = useSettings().speech
  const [open, setOpen] = createSignal(speech.mouth()?.maker === props.maker.id)
  const [models] = useModelsOf(() => props.maker)
  const list = () => (models.error ? [] : (models.latest?.speech ?? []))
  const chosen = () => (speech.mouth()?.maker === props.maker.id ? speech.mouth() : undefined)
  const [asked, setAsked] = createSignal<string>()

  const model = () =>
    list().find((row) => row.id === (asked() ?? chosen()?.model)) ?? list().find((row) => row.voices) ?? list()[0]

  return (
    <div class="or-voice-maker">
      <div class="or-voice-who">
        <Logo name={props.maker.name} />
        <span class="rb-grow or-words">
          <b>{props.maker.name}</b>
          <small>
            {models.error
              ? formatServerError(models.error, language.t)
              : [t("openrho.voice.own"), model() && priceWords(model()!.price, props.maker.name, t)]
                  .filter(Boolean)
                  .join(" · ")}
          </small>
        </span>
        <span class="or-end">
          <Show when={chosen()}>
            <Glyph name="check" small />
          </Show>
          <Show when={!open() && model()}>
            <Button small onClick={() => setOpen(true)}>
              {t(chosen() ? "openrho.voice.change" : "openrho.voice.voices")}
            </Button>
          </Show>
        </span>
      </div>
      <Show when={open() && model()} keyed>
        {(current) => (
          <>
            <Show when={list().length > 1}>
              <Choose
                label={t("openrho.voice.model")}
                value={current.id}
                options={list().map((row) => ({
                  value: row.id,
                  label: `${row.name} · ${priceWords(row.price, props.maker.name, t)}`,
                }))}
                onChange={setAsked}
              />
            </Show>
            <MakerVoices maker={props.maker} model={current.id} samples={props.samples} />
          </>
        )}
      </Show>
    </div>
  )
}

function MakerVoices(props: { maker: Maker; model: string; samples: Samples }) {
  const t = useT()
  const language = useLanguage()
  const sdk = useServerSDK()
  const speech = useSettings().speech
  const reader = useReader().reader
  const [find, setFind] = createSignal("")
  const [typed, setTyped] = createSignal("")

  const [voices] = createResource(() =>
    sdk.api.experimental.voice.maker
      .voices({ makerID: props.maker.id, model: props.model })
      .then((answer) => answer.voices),
  )

  const list = () => (voices.error ? [] : (voices.latest ?? []))

  const shown = createMemo(() => {
    const words = find().trim().toLowerCase()

    return list()
      .filter((voice) => !words || `${voice.name} ${voice.about ?? ""}`.toLowerCase().includes(words))
      .slice(0, 40)
  })

  const now = () => {
    const mouth = speech.mouth()

    return mouth?.maker === props.maker.id && mouth.model === props.model ? mouth : undefined
  }

  const pick = (voice?: string) => speech.setMouth({ maker: props.maker.id, model: props.model, voice })
  // No recording to hear: the chosen voice says one sentence, which the maker charges.
  const paid = () => list().some((voice) => !voice.sample) || !list().length

  return (
    <>
      <Show when={voices.loading}>
        <Loading rows={1} />
      </Show>
      <Show when={voices.error}>
        <small class="or-bad" role="alert">
          {formatServerError(voices.error, language.t)}
        </small>
      </Show>
      <Show when={list().length > MANY}>
        <Find label={t("openrho.voice.find")} value={find()} onInput={setFind} />
      </Show>
      <Show
        when={list().length || voices.loading || voices.error}
        fallback={
          <form
            class="or-row or-nowrap"
            onSubmit={(event) => {
              event.preventDefault()
              pick(typed().trim() || undefined)
            }}
          >
            <input
              class="rb-input rb-grow"
              aria-label={t("openrho.voice.type")}
              placeholder={t("openrho.voice.type")}
              value={typed() || (now()?.voice ?? "")}
              onInput={(event) => setTyped(event.currentTarget.value)}
            />
            <Button type="submit">{t("openrho.voice.use")}</Button>
          </form>
        }
      >
        <div class="or-voice-chips">
          <For each={shown()}>
            {(voice) => {
              const key = `${props.maker.id}:${voice.id}`

              return (
                <button
                  type="button"
                  class="or-voice-chip"
                  aria-pressed={now()?.voice === voice.id}
                  title={voice.about}
                  onClick={() => {
                    if (props.samples.playing() === key) return props.samples.stop()
                    pick(voice.id)

                    if (voice.sample) props.samples.play(key, voice.sample)
                  }}
                >
                  <VoiceFace voice={voice.id} maker={props.maker.id} />
                  <Show when={voice.sample}>
                    <Glyph name={props.samples.playing() === key ? "pause" : "play"} small />
                  </Show>
                  {voice.name}
                </button>
              )
            }}
          </For>
        </div>
      </Show>
      <Show when={now() && paid() && reader}>
        {(voice) => (
          <div class="or-row">
            <Button small onClick={() => voice().toggle("test", t("openrho.voice.sentence"))}>
              <Glyph name={voice().playing() === "test" ? "pause" : "play"} small />
              {t("openrho.voice.hear")}
            </Button>
            <small>{t("openrho.voice.hear.cost", { count: t("openrho.voice.sentence").length })}</small>
          </div>
        )}
      </Show>
    </>
  )
}

/** Every maker with where it stands: connected, or a button that asks for its key. */
export function AddMaker(props: { makers: readonly Maker[]; onAdded: () => Promise<unknown> }) {
  const t = useT()
  const [adding, setAdding] = createSignal<Maker>()

  return (
    <Section label={t("openrho.voice.add")}>
      <div class="or-list">
        <For each={props.makers}>
          {(maker) => (
            <Line
              icon={<Logo name={maker.name} />}
              title={maker.name}
              detail={t(
                maker.problem === "key_refused"
                  ? "openrho.voice.add.refused"
                  : maker.ready
                    ? "openrho.voice.own"
                    : "openrho.voice.add.pay",
                { maker: maker.name },
              )}
              bad={maker.problem === "key_refused"}
              end={
                <Show when={!maker.ready} fallback={<small>{t("openrho.voice.connected")}</small>}>
                  <Button small onClick={() => setAdding(maker)}>
                    {t("openrho.voice.connect")}
                  </Button>
                </Show>
              }
            />
          )}
        </For>
        <Line title={t("openrho.voice.apikeys")} onOpen={() => goTo("keys")} />
        <Line
          icon={
            <span class="rb-ic or-voice-ic">
              <Glyph name="key" />
            </span>
          }
          title={t("openrho.voice.add.address")}
          detail={t("openrho.voice.add.address.detail")}
          end={
            <Button small onClick={() => goTo("keys", "own")}>
              {t("openrho.voice.add.open")}
            </Button>
          }
        />
      </div>
      <p class="rb-note">{t("openrho.voice.add.note")}</p>
      <Show when={adding()} keyed>
        {(maker) => (
          <MakerKey
            maker={maker}
            onClose={() => setAdding(undefined)}
            onDone={() => {
              setAdding(undefined)
              void props.onAdded()
            }}
          />
        )}
      </Show>
    </Section>
  )
}

/** One key for one maker. Reading the maker's own list proves it, which costs nothing. */
function MakerKey(props: { maker: Maker; onClose: () => void; onDone: () => void }) {
  const t = useT()
  const language = useLanguage()
  const platform = usePlatform()
  const sdk = useServerSDK()
  const [key, setKey] = createSignal("")
  const [connecting, setConnecting] = createSignal<Connecting>()
  const integrationID = props.maker.id

  const stored = async () => {
    const found = await sdk.api.integration.get({ integrationID })

    return (found.data?.connections ?? []).flatMap((row) => (row.type === "credential" ? [row.id] : []))
  }

  const run = async (step: (done: number) => void) => {
    const before = await stored()

    try {
      await sdk.api.integration.connect.key({ integrationID, key: key().trim(), label: keyLabel(key()) })
      step(1)
      const { makers } = await sdk.api.experimental.voice.makers()
      const maker = makers.find((row) => row.id === integrationID)

      if (!maker?.ready || maker.problem)
        throw new Error(t(`openrho.voice.problem.${maker?.problem ?? "maker_down"}`, { maker: props.maker.name }))

      return t(
        maker.speaks && maker.hears
          ? "openrho.voice.can.both"
          : maker.speaks
            ? "openrho.voice.can.speak"
            : maker.hears
              ? "openrho.voice.can.hear"
              : "openrho.voice.can.neither",
      )
    } catch (error) {
      // A key that did not work is not kept.
      const added = (await stored().catch(() => [])).filter((id) => !before.includes(id))
      await Promise.all(added.map((credentialID) => sdk.api.credential.remove({ credentialID }))).catch(() => undefined)
      throw error instanceof Error ? error : new Error(formatServerError(error, language.t))
    }
  }

  return (
    <Show
      when={!connecting()}
      fallback={
        <ConnectingSheet what={connecting()!} onClose={() => setConnecting(undefined)} onDone={() => props.onDone()} />
      }
    >
      <Sheet title={t("openrho.voice.key.for", { maker: props.maker.name })} onClose={props.onClose}>
        <form
          class="or-form"
          onSubmit={(event) => {
            event.preventDefault()

            if (!key().trim()) return
            setConnecting({
              kind: "provider",
              name: props.maker.name,
              steps: [t("openrho.voice.key.step.keep"), t("openrho.voice.key.step.ask")],
              run,
            })
          }}
        >
          <input
            class="rb-input"
            type="password"
            autocomplete="off"
            spellcheck={false}
            aria-label={t("openrho.voice.key")}
            placeholder={t("openrho.voice.key")}
            value={key()}
            onInput={(event) => setKey(event.currentTarget.value)}
          />
          <p>{t("openrho.voice.key.note")}</p>
          <div class="or-row or-voice-go">
            <Show when={props.maker.keyUrl}>
              {(url) => (
                <Button kind="plain" onClick={() => platform.openExternal(url())}>
                  {t("openrho.voice.key.get", { maker: props.maker.name })}
                </Button>
              )}
            </Show>
            <Button kind="primary" type="submit" disabled={!key().trim()}>
              {t("openrho.voice.key.test")}
            </Button>
          </div>
        </form>
      </Sheet>
    </Show>
  )
}
