import { createMemo, createResource, createSignal, For, Show } from "solid-js"
import { Button, Find, Section } from "@/openrho/kit"
import { ON_THIS_COMPUTER } from "@/openrho/local-providers"
import { Logo } from "@/openrho/logo"
import { providerName, useWhoPays } from "@/openrho/who-pays"
import { useT } from "@/openrho/use-t"
import { useModels } from "@/providers/models/models"
import { useSettings } from "@/settings/model"
import { useServerSDK } from "@/runtime/server/client"
import { FoldersPanel } from "./folders"
import { talkers, tenMinutes } from "./model"
import { Pick } from "./pick"
import { RestartFlag } from "./restart-flag"
import { isTalker } from "@/voice/transport"

type Listed = ReturnType<ReturnType<typeof useModels>["list"]>[number]

/** Which AI answers in a talk: any model the person has, the ones they use first. */
export function ThinksPanel(props: { directory: string | undefined }) {
  const t = useT()
  const settings = useSettings()
  const models = useModels()
  const pays = useWhoPays(() => props.directory)
  const sdk = useServerSDK()

  const [whole] = createResource(() =>
    sdk.api.experimental.voice.models().then(
      (answer) => answer.models,
      () => [],
    ),
  )

  const [all, setAll] = createSignal(false)
  const [find, setFind] = createSignal("")

  const offered = createMemo(() =>
    talkers(models.list(), {
      chosen: settings.call.brain(),
      used: [...models.favorite.list(), ...models.recent.list()],
      local: (id) => ON_THIS_COMPUTER.has(id),
    }),
  )

  /** A talk can use the folder tools when the model that answers it does; a whole voice model always can. */
  const canLookInFolders = () => !!settings.speech.whole() || offered().now?.capabilities.toolcall !== false

  const rest = createMemo(() => {
    const words = find().trim().toLowerCase()

    return offered()
      .rest.filter((model) => !words || `${model.name} ${model.provider.name}`.toLowerCase().includes(words))
      .slice(0, 60)
  })

  const price = (model: Listed) => {
    if (ON_THIS_COMPUTER.has(model.provider.id)) return t("openrho.voice.thinks.free")
    const cents = tenMinutes(model.cost)

    // A plan of one's own has no price per token, and a model may simply not say.
    if (cents === undefined || (cents === 0 && pays.payer(model.provider.id) === "plan")) return

    if (cents < 1) return t("openrho.voice.thinks.less")

    return t.count("openrho.voice.thinks.cents", Math.round(cents))
  }

  const row = (model: Listed) => (
    <>
      <Pick
        icon={<Logo name={providerName(model.provider)} />}
        title={model.name}
        detail={[pays.words(model.provider), price(model)].filter(Boolean).join(" · ")}
        on={!settings.speech.whole() && offered().now === model}
        onPick={() => {
          settings.speech.setWhole(undefined)
          settings.call.setBrain({ providerID: model.provider.id, modelID: model.id })
        }}
      />
      <Show when={!settings.speech.whole() && offered().now === model}>
        <RestartFlag />
      </Show>
    </>
  )

  return (
    <>
      <p class="rb-note">{t("openrho.voice.thinks.chat")}</p>
      <div class="or-list" role="radiogroup" aria-label={t("openrho.voice.thinks.who")}>
        <For each={offered().first}>{row}</For>
      </div>
      <Show when={offered().rest.length}>
        <Show
          when={all()}
          fallback={
            <div class="or-row">
              <Button small onClick={() => setAll(true)}>
                {t.count("openrho.voice.thinks.more", offered().rest.length)}
              </Button>
            </div>
          }
        >
          <Section label={t("openrho.voice.thinks.all")}>
            <Find label={t("openrho.voice.thinks.find")} value={find()} onInput={setFind} />
            <div class="or-list" role="radiogroup" aria-label={t("openrho.voice.thinks.all")}>
              <For each={rest()}>{row}</For>
            </div>
          </Section>
        </Show>
      </Show>
      <div class="or-list">
        <div class="rb-li">
          <span class="rb-grow or-words">
            <b>{t("openrho.voice.thinks.level")}</b>
            <small>{t("openrho.voice.thinks.level.detail")}</small>
          </span>
          <span class="or-end">{t("openrho.voice.off")}</span>
        </div>
      </div>
      <p class="rb-note">{t("openrho.voice.thinks.note")}</p>
      <Show when={whole.latest?.length}>
        <Section label={t("openrho.voice.whole")}>
          <div class="or-list" role="radiogroup" aria-label={t("openrho.voice.whole")}>
            <For each={whole.latest}>
              {(model) => (
                <>
                  <Pick
                    icon={<Logo name={model.provider === "openai" ? "OpenAI" : model.provider} />}
                    title={model.name}
                    detail={t(
                      !isTalker(model)
                        ? "openrho.voice.whole.later"
                        : model.available
                          ? "openrho.voice.whole.detail"
                          : "openrho.voice.whole.key",
                    )}
                    on={settings.speech.whole()?.model === model.model}
                    disabled={!model.available || !isTalker(model)}
                    onPick={() => settings.speech.setWhole({ model: model.model, name: model.name })}
                  />
                  <Show when={settings.speech.whole()?.model === model.model}>
                    <RestartFlag />
                  </Show>
                </>
              )}
            </For>
          </div>
        </Section>
      </Show>
      <Show when={canLookInFolders()} fallback={<p class="rb-note">{t("openrho.voice.folders.notools")}</p>}>
        <FoldersPanel />
      </Show>
    </>
  )
}
