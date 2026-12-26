import { useDialog } from "@openrho/ui/context/dialog"
import { Dialog, DialogBody, DialogHeader, DialogTitleGroup } from "@openrho/ui/dialog"
import { useTheme } from "@openrho/ui/theme/context"
import { createMemo, createSignal, createUniqueId, For, onCleanup, Show } from "solid-js"
import { goesTo } from "@/openrho/goes-to"
import { useIntegrations } from "@/providers/catalog/integrations"
import { useProviders } from "@/providers/catalog/providers"
import type { ModelSelection } from "@/providers/models/selection"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useServerSDK } from "@/runtime/server/client"
import { useData, useServer } from "@/runtime/server/current"
import { reach } from "@/runtime/server/reach"
import { formatServerError } from "@/runtime/server/errors"
import { keyProvider, pasteable } from "./paste-key-model"
import { ConnectingSheet, type Connecting } from "./moment"
import { keyProblem, tryKey } from "./try-key"
import "./openrho.css"

/** What a tested key opened: its provider, how many models it brought, and the one that just answered. */
export type PastedKey = {
  provider: { id: string; name: string }
  models: number
  model: { providerID: string; modelID: string }
}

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
  /** Change one stored key instead of adding one. */
  replaces?: { provider: { id: string; name: string }; id: string; label: string }
  /** The provider the key is for, when the place it stands in says so. */
  for?: { id: string; name: string }
  label?: string
  placeholder?: string
  /** Show it connect, step by step, over the place. */
  moment?: boolean
  /** The first-start layout and its fixed explanation. */
  first?: boolean
  /** The key of the words on the button. */
  submitLabel?: Parameters<ReturnType<typeof useLanguage>["t"]>[0]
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
  const [connecting, setConnecting] = createSignal<Connecting>()

  const provider = () =>
    props.replaces?.provider ?? props.for ?? options().find((row) => row.id === (picked() || keyProvider(key())))

  let alive = true
  onCleanup(() => {
    alive = false
  })

  const location = () => (props.directory ? { directory: props.directory } : undefined)

  // What the last try left behind, by provider: trying again replaces it.
  const kept = new Map<string, readonly string[]>()

  const test = async (target: { id: string; name: string }, value: string, onStep?: (done: number) => void) => {
    const tried = await tryKey(sdk.api, {
      integrationID: target.id,
      directory: props.directory,
      key: value,
      kept: kept.get(target.id),
      replaces: props.replaces,
      onStep,
    })

    kept.set(target.id, tried.ok ? [] : tried.kept)

    if (!tried.ok) return { ok: false as const, text: keyProblem(tried, target.name, language.t, !!props.replaces) }

    return {
      ok: true as const,
      result: {
        provider: { id: target.id, name: target.name },
        models: tried.models,
        model: { providerID: tried.model.providerID, modelID: tried.model.id },
      },
    }
  }

  const refresh = () => {
    const at = location() ?? data.location.default()
    // The app's own lists catch up before anything picks the model that answered.
    const lists = [data.location.integration, data.location.provider, data.location.model]
    lists.forEach((list) => list.invalidate(at))

    return Promise.all(lists.map((list) => list.sync(at))).catch(() => undefined)
  }

  let opened: PastedKey | undefined

  const show = (target: { id: string; name: string }, value: string) =>
    setConnecting({
      kind: "provider",
      name: target.name,
      steps: [
        language.t("openrho.key.step.save"),
        language.t("openrho.key.step.models"),
        language.t("openrho.key.step.call"),
      ],
      run: async (step) => {
        props.onBusy?.(true)

        try {
          const outcome = await test(target, value, step)
          await refresh()

          if (!outcome.ok) throw new Error(outcome.text)
          opened = outcome.result

          return language.plural("openrho.key.ready", outcome.result.models)
        } finally {
          props.onBusy?.(false)
        }
      },
    })

  const submit = async () => {
    const target = provider()
    const value = key().trim()

    if (busy() || !target || !value) return

    if (props.moment) return void show(target, value)
    setBusy(true)
    setNote(undefined)
    props.onBusy?.(true)

    try {
      const outcome = await test(target, value)
      await refresh()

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
    <>
      <Show when={connecting()} keyed>
        {(what) => (
          <ConnectingSheet
            what={what}
            onClose={() => setConnecting(undefined)}
            onDone={() => {
              setConnecting(undefined)
              setKey("")
              setPicked("")

              if (opened) props.onDone?.(opened)
            }}
          />
        )}
      </Show>
      <form
        data-component="openrho-paste-key"
        class={props.class}
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <label class="rb-label" for={id}>
          {props.label ?? language.t("openrho.key.label")}
        </label>
        <div class="openrho-key-row">
          <input
            id={id}
            class="rb-field rb-grow"
            type="password"
            autocomplete="off"
            spellcheck={false}
            placeholder={props.placeholder ?? language.t("openrho.key.placeholder")}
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
          <Show when={props.first && provider()}>
            {(whose) => <span class="openrho-key-whose">{whose().name}</span>}
          </Show>
          <Show when={!props.first}>
            <button class="rb-btn rb-primary" type="submit" disabled={busy() || !key().trim() || !provider()}>
              {language.t(busy() ? "openrho.key.testing" : (props.submitLabel ?? "openrho.key.test"))}
            </button>
          </Show>
        </div>
        <Show when={!props.replaces && !props.for && key().trim() && !(props.first && keyProvider(key()))}>
          <label class="openrho-key-provider">
            <span>{language.t("openrho.key.provider")}</span>
            <select
              class="rb-field rb-select"
              disabled={busy()}
              onChange={(event) => setPicked(event.currentTarget.value)}
            >
              {/* Chosen on the options: they are drawn again when the catalog reloads after a key is tried. */}
              <option value="" disabled selected={!provider()}>
                {language.t("openrho.key.choose")}
              </option>
              <For each={options()}>
                {(row) => (
                  <option value={row.id} selected={row.id === provider()?.id}>
                    {row.name}
                  </option>
                )}
              </For>
            </select>
          </label>
        </Show>
        <p
          class="rb-note openrho-key-note"
          data-tone={note()?.tone}
          role={note()?.tone === "error" ? "alert" : "status"}
        >
          {note()?.text ??
            (props.first
              ? language.t(
                  key().trim() && provider() ? "openrho.first.apiKey.note" : "openrho.first.apiKey.defaultNote",
                  { provider: provider()?.name ?? "" },
                )
              : language.t(props.replaces ? "openrho.key.changeNote" : "openrho.key.note"))}
        </p>
        {/* Drawn at the foot of the page, and only once there is a key to check. */}
        <Show when={props.first && key().trim() && provider()}>
          <button class="first-main rb-metal" type="submit" disabled={busy()} aria-busy={busy()}>
            <Show when={busy()} fallback={language.t(props.submitLabel ?? "openrho.key.test")}>
              {language.t("openrho.key.testing")}
            </Show>
          </button>
        </Show>
      </form>
    </>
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
                    : language.t("openrho.local.none")}
                </small>
              </div>
              <Show when={!count(app.id)}>
                <button class="rb-btn rb-small" type="button" onClick={() => platform.openExternal(app.url)}>
                  {goesTo(language.t("openrho.local.get", { app: app.name }), app.url)}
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
  const server = useServer()

  return (
    <Dialog size="normal" fit>
      <DialogHeader closeLabel={language.t("common.close")}>
        <DialogTitleGroup title={language.t("openrho.key.title")} description={language.t("openrho.key.body")} />
      </DialogHeader>
      <DialogBody>
        {/* A computer opened through the account's door has no keys of its own to add from here. */}
        <Show when={reach(server.key).makers} fallback={<p class="rb-note">{language.t("openrho.key.elsewhere")}</p>}>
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
        </Show>
      </DialogBody>
    </Dialog>
  )
}
