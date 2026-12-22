import { useDialog } from "@opencode/ui/context/dialog"
import { Dialog, DialogBody, DialogHeader, DialogTitleGroup } from "@opencode/ui/dialog"
import { useTheme } from "@opencode/ui/theme/context"
import { createMemo, createSignal, createUniqueId, For, onCleanup, Show } from "solid-js"
import { useIntegrations } from "@/providers/catalog/integrations"
import { useProviders } from "@/providers/catalog/providers"
import type { ModelSelection } from "@/providers/models/selection"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useServerSDK } from "@/runtime/server/client"
import { useData } from "@/runtime/server/current"
import { formatServerError } from "@/runtime/server/errors"
import { keyProvider, pasteable, trialModels } from "./paste-key-model"
import "./openrho.css"

/** What a tested key opened: its provider, how many models it brought, and the one that just answered. */
export type PastedKey = {
  provider: { id: string; name: string }
  models: number
  model: { providerID: string; modelID: string }
}

const CATALOG_WAIT = 15_000

const ANSWER_WAIT = 60_000

/**
 * One field for any provider's API key. Its shape names the provider when it can; the key is stored by the server's own
 * key store and tried on a real model at once. A key the provider rejects is taken out again. No account is needed.
 */
export function PasteKey(props: {
  directory?: string
  class?: string
  autofocus?: boolean
  /** While a key is being tried; the caller keeps this on screen, since the new connection changes what it shows. */
  onBusy?: (busy: boolean) => void
  onDone?: (result: PastedKey) => void
}) {
  const language = useLanguage()
  const sdk = useServerSDK()
  const data = useData()
  const integrations = useIntegrations(() => props.directory)
  const id = createUniqueId()
  const [key, setKey] = createSignal("")
  const [picked, setPicked] = createSignal("")
  const [busy, setBusy] = createSignal(false)
  const [note, setNote] = createSignal<{ tone: "error" | "done"; text: string }>()
  const options = createMemo(() => pasteable(integrations.list()))
  const provider = () => options().find((row) => row.id === (picked() || keyProvider(key())))
  let alive = true
  onCleanup(() => {
    alive = false
  })

  const location = () => (props.directory ? { directory: props.directory } : undefined)

  // The provider's models appear a moment after its key does.
  const models = async (integrationID: string) => {
    const until = Date.now() + CATALOG_WAIT

    while (Date.now() < until) {
      const [providers, catalog] = await Promise.all([
        sdk.api.provider.list({ location: location() }),
        sdk.api.model.list({ location: location() }),
      ])

      const own = new Set(
        providers.data.filter((row) => (row.integrationID ?? row.id) === integrationID).map((row) => row.id),
      )

      const found = catalog.data.filter((row) => own.has(row.providerID))

      if (found.length) return found
      await new Promise((done) => setTimeout(done, 400))
    }

    return []
  }

  const connections = async (integrationID: string) => {
    const found = await sdk.api.integration.get({ integrationID, location: location() })

    return (found.data?.connections ?? []).flatMap((row) => (row.type === "credential" ? [row.id] : []))
  }

  const test = async (target: { id: string; name: string }, value: string) => {
    const before = await connections(target.id)
    await sdk.api.integration.connect.key({ integrationID: target.id, location: location(), key: value })
    const catalog = await models(target.id)
    const trials = trialModels(catalog)
    let last: unknown

    for (const model of trials) {
      try {
        await sdk.api.experimental.generate.text(
          { prompt: "Reply with the word OK.", model: { providerID: model.providerID, id: model.id } },
          { signal: AbortSignal.timeout(ANSWER_WAIT) },
        )

        return {
          ok: true as const,
          result: {
            provider: { id: target.id, name: target.name },
            models: catalog.length,
            model: { providerID: model.providerID, modelID: model.id },
          },
        }
      } catch (error) {
        last = error
        const refused = await sdk.api.experimental.provider.refused().catch(() => [])
        const reason = refused.find((row) => row.providerID === model.providerID)?.reason

        if (reason === "credit")
          return { ok: false as const, text: language.t("openrho.key.noCredit", { provider: target.name }) }

        if (reason === "key") {
          const added = (await connections(target.id)).filter((item) => !before.includes(item))
          await Promise.all(added.map((credentialID) => sdk.api.credential.remove({ credentialID })))

          return { ok: false as const, text: language.t("openrho.key.rejected", { provider: target.name }) }
        }
      }
    }

    return {
      ok: false as const,
      text: trials.length
        ? language.t("openrho.key.noAnswer", {
            provider: target.name,
            error: formatServerError(last, language.t),
          })
        : language.t("openrho.key.noModels", { provider: target.name }),
    }
  }

  const submit = async () => {
    const target = provider()
    const value = key().trim()

    if (busy() || !target || !value) return
    setBusy(true)
    setNote(undefined)
    props.onBusy?.(true)

    try {
      const outcome = await test(target, value)
      const at = location() ?? data.location.default()
      // The app's own lists catch up before anything picks the model that answered.
      const lists = [data.location.integration, data.location.provider, data.location.model]
      lists.forEach((list) => list.invalidate(at))
      await Promise.all(lists.map((list) => list.sync(at))).catch(() => undefined)

      if (!alive) return

      if (!outcome.ok) return setNote({ tone: "error", text: outcome.text })
      setKey("")
      setPicked("")
      setNote({
        tone: "done",
        text: language.plural("openrho.key.works", outcome.result.models, { provider: target.name }),
      })
      props.onDone?.(outcome.result)
    } catch (error) {
      if (alive) setNote({ tone: "error", text: formatServerError(error, language.t) })
    } finally {
      if (alive) setBusy(false)
      props.onBusy?.(false)
    }
  }

  return (
    <form
      data-component="openrho-paste-key"
      class={props.class}
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <label class="rb-label" for={id}>
        {language.t("openrho.key.label")}
      </label>
      <div class="openrho-key-row">
        <input
          id={id}
          class="rb-field rb-grow"
          type="password"
          autocomplete="off"
          spellcheck={false}
          placeholder={language.t("openrho.key.placeholder")}
          disabled={busy()}
          value={key()}
          onInput={(event) => {
            setKey(event.currentTarget.value)
            // A key that names its provider beats a choice made for the last one.
            if (keyProvider(event.currentTarget.value)) setPicked("")
            setNote(undefined)
          }}
          ref={(el) => props.autofocus && queueMicrotask(() => el.focus())}
        />
        <button class="rb-btn rb-primary" type="submit" disabled={busy() || !key().trim() || !provider()}>
          {language.t(busy() ? "openrho.key.testing" : "openrho.key.test")}
        </button>
      </div>
      <Show when={key().trim()}>
        <label class="openrho-key-provider">
          <span>{language.t("openrho.key.provider")}</span>
          <select
            class="rb-field rb-select"
            disabled={busy()}
            value={provider()?.id ?? ""}
            onChange={(event) => setPicked(event.currentTarget.value)}
          >
            <option value="" disabled>
              {language.t("openrho.key.choose")}
            </option>
            <For each={options()}>{(row) => <option value={row.id}>{row.name}</option>}</For>
          </select>
        </label>
      </Show>
      <p class="rb-note openrho-key-note" data-tone={note()?.tone} role={note()?.tone === "error" ? "alert" : "status"}>
        {note()?.text ?? language.t("openrho.key.note")}
      </p>
    </form>
  )
}

const LOCAL = [
  { id: "ollama", name: "Ollama", url: "https://ollama.com/download" },
  { id: "lmstudio", name: "LM Studio", url: "https://lmstudio.ai/download" },
] as const

/** Models that run on this computer. The server looks for both programs by itself every half minute. */
export function LocalModels() {
  const language = useLanguage()
  const platform = usePlatform()
  const providers = useProviders(() => undefined)
  const count = (id: string) => Object.keys(providers.all().get(id)?.models ?? {}).length

  return (
    <section class="openrho-panel-group" data-component="openrho-local-models">
      <span class="rb-label">{language.t("openrho.local.title")}</span>
      <p class="rb-note">{language.t("openrho.local.body")}</p>
      <div class="rb-card">
        <For each={LOCAL}>
          {(app) => (
            <div class="rb-li openrho-panel-row">
              <div class="rb-grow openrho-row-copy">
                <b>{app.name}</b>
                <small>
                  {count(app.id)
                    ? language.plural("openrho.local.found", count(app.id))
                    : language.t("openrho.local.missing")}
                </small>
              </div>
              <Show when={!count(app.id)}>
                <button class="rb-btn rb-small" type="button" onClick={() => platform.openExternal(app.url)}>
                  {language.t("openrho.local.get", { app: app.name })}
                </button>
              </Show>
            </div>
          )}
        </For>
      </div>
    </section>
  )
}

/** The same field in a dialog, for the model picker: the model that answered becomes the chat's model. */
export function DialogPasteKey(props: { directory?: string; selection?: ModelSelection }) {
  const language = useLanguage()
  const dialog = useDialog()
  const theme = useTheme()

  return (
    <Dialog size="normal" fit>
      <DialogHeader closeLabel={language.t("common.close")}>
        <DialogTitleGroup title={language.t("openrho.key.title")} description={language.t("openrho.key.body")} />
      </DialogHeader>
      <DialogBody>
        <div class="rb-app openrho-key-dialog" data-theme={theme.mode() === "dark" ? "night" : "light"}>
          <PasteKey
            directory={props.directory}
            autofocus
            onDone={(result) => {
              props.selection?.set(result.model, { recent: true })
              dialog.close()
            }}
          />
        </div>
      </DialogBody>
    </Dialog>
  )
}
