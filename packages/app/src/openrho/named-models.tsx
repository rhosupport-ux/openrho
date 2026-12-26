import { onCleanup, Show } from "solid-js"
import { createStore } from "solid-js/store"
import { isModelNotFoundError, isProviderRequestError } from "@openrho/client"
import { retry } from "@openrho/util/retry"
import { useModels } from "@/providers/models/models"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useServerSDK } from "@/runtime/server/client"
import { useData } from "@/runtime/server/current"
import { formatServerError } from "@/runtime/server/errors"
import { Button, Section } from "./kit"
import { useT } from "./use-t"

/** OpenRouter's own words when a setting of the account hides a model. Said only when its answer says so. */
const HIDDEN = /no allowed providers are available|no endpoints found matching your data policy/i

const OPENROUTER_SETTINGS = "https://openrouter.ai/settings/privacy"

export type Refusal = { readonly words: string; readonly hidden: boolean }

/** A model its provider's list does not have, added by its name. */
export function useNamedModels(directory: () => string | undefined) {
  const sdk = useServerSDK()
  const data = useData()
  const language = useLanguage()
  const models = useModels()

  const location = () => {
    const here = directory()

    return here ? { directory: here } : undefined
  }

  const write = (providerID: string, model: string, listed: boolean) =>
    sdk.api.experimental.config.update({ providers: { [providerID]: { model, listed } } })

  const reread = async () => {
    const lists = [data.location.config, data.location.provider, data.location.model]
    const places = [data.location.default(), ...(location() ? [location()!] : [])]

    await Promise.all(
      places.flatMap((at) =>
        lists.map((list) => {
          list.invalidate(at)

          return list.sync(at)
        }),
      ),
    ).catch(() => undefined)
  }

  return {
    takeOut: async (providerID: string, name: string) => {
      await write(providerID, name, false)
      await reread()
    },
    /**
     * Tried with one short message before it stands. What is refused is taken out again, and the answer is the
     * provider's own words.
     */
    add: async (providerID: string, name: string): Promise<Refusal | undefined> => {
      const at = location()
      const written = { value: false }

      const there = async () =>
        (await sdk.api.model.list(at ? { location: at } : undefined)).data.some(
          (row) => row.providerID === providerID && row.id === name,
        )

      try {
        if (!(await there())) {
          await write(providerID, name, true)
          written.value = true
          // The engine reads its settings a moment after they are written.
          await retry(
            async () => {
              if (!(await there())) throw new Error(language.t("openrho.model.add.notTaken"))
            },
            { attempts: 12, delay: 400, factor: 1, retryIf: () => true },
          )
        }

        // The trial runs on the engine's own settings folder, which can read a new name after the folder of the chat
        // has. Until then the engine itself says it has no such model; what the provider refuses says otherwise.
        await retry(
          () =>
            sdk.api.experimental.generate.text({ prompt: "Reply with the word OK.", model: { providerID, id: name } }),
          { attempts: 25, delay: 400, factor: 1, retryIf: isModelNotFoundError },
        )
      } catch (error) {
        if (written.value) await write(providerID, name, false).catch(() => undefined)
        await reread()
        const ours = formatServerError(error, language.t)

        // For some refusals the app's line replaces what the provider said, and only that says which name it does
        // not know. Not for a refused sign-in: a provider may repeat part of the key there.
        const theirs =
          isProviderRequestError(error) && error.reason !== "authentication" && !ours.includes(error.message)
            ? error.message
            : undefined

        const words = theirs ? `${ours} "${theirs}"` : ours

        return { words, hidden: providerID === "openrouter" && HIDDEN.test(words) }
      }

      await reread()
      models.setVisibility({ providerID, modelID: name }, true)

      return undefined
    },
  }
}

/** What the provider said no with, and where to change it when the answer itself names a setting. */
export function Refused(props: { refusal: Refusal }) {
  const t = useT()
  const platform = usePlatform()

  return (
    <div class="or-refused" role="alert">
      <Show when={props.refusal.hidden}>
        <p class="rb-note">{t("openrho.model.add.hidden")}</p>
        <Button small onClick={() => platform.openExternal(OPENROUTER_SETTINGS)}>
          {t("openrho.model.add.hidden.open")}
        </Button>
      </Show>
      <p class="rb-note or-bad">{props.refusal.words}</p>
    </div>
  )
}

/** One field and one press, on a provider's page. */
export function AddModel(props: { id: string; directory: () => string | undefined }) {
  const t = useT()
  const named = useNamedModels(props.directory)
  const [form, setForm] = createStore<{ name: string; busy: boolean; refusal?: Refusal }>({ name: "", busy: false })
  const name = () => form.name.trim()
  const ready = () => !!name() && !/\s/.test(name())
  const gone = { value: false }
  onCleanup(() => (gone.value = true))

  const add = async () => {
    if (!ready() || form.busy) return
    setForm({ busy: true, refusal: undefined })
    const refusal = await named.add(props.id, name())

    if (gone.value) return
    setForm({ busy: false, refusal, name: refusal ? form.name : "" })
  }

  return (
    <Section label={t("openrho.model.add.title")}>
      <form
        class="or-row"
        onSubmit={(event) => {
          event.preventDefault()
          void add()
        }}
      >
        <input
          class="rb-input rb-grow"
          aria-label={t("openrho.model.add.title")}
          placeholder={t("openrho.model.add.hint")}
          spellcheck={false}
          value={form.name}
          onInput={(event) => setForm({ name: event.currentTarget.value, refusal: undefined })}
        />
        <Button type="submit" busy={form.busy} disabled={!ready()}>
          {t("openrho.model.add.press")}
        </Button>
      </form>
      <Show when={form.refusal}>{(refusal) => <Refused refusal={refusal()} />}</Show>
    </Section>
  )
}
