import { createEffect, createSignal, For, on, Show } from "solid-js"
import { createStore } from "solid-js/store"
import type { ExperimentalProviderAskOutput } from "@openrho/client/promise"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { useData } from "@/runtime/server/current"
import { formatServerError } from "@/runtime/server/errors"
import { Button, Glyph, Line, List, Section, Toggle } from "../kit"
import { useT } from "../use-t"

type OwnModel = ExperimentalProviderAskOutput["models"][number]

const ID = /[^a-z0-9]+/g

/** An address of the person's own that speaks like OpenAI (screens custom, custom-ok, custom-bad). */
export function OwnAddressForm(props: { id?: string; env?: string; cancel: () => void; saved: () => void }) {
  const t = useT()
  const language = useLanguage()
  const sdk = useServerSDK()
  const data = useData()

  const entry = () =>
    (data.location.config.list() ?? [])
      .flatMap((row) => (row.type === "document" && row.writable ? [row.info.providers?.[props.id ?? ""]] : []))
      .at(-1)

  const text = (value: unknown) => (typeof value === "string" ? value : "")
  const known = props.id ? entry() : undefined

  const [form, setForm] = createStore({
    name: known?.name ?? props.id ?? props.env?.replace(/_API_KEY$/, "").toLowerCase() ?? "",
    address: text(known?.settings?.baseURL),
    key: "",
    models: Object.keys(known?.models ?? {}).join(", "),
    headers: Object.entries(known?.headers ?? {}).map(([name, value]) => ({ name, value })),
  })

  const [facts, setFacts] = createStore<{ images?: boolean; context: string }>({ context: "" })
  const [state, setState] = createSignal<"ready" | "asking" | "saving">("ready")
  const [said, setSaid] = createSignal<ExperimentalProviderAskOutput>()
  const [trouble, setTrouble] = createSignal<string>()

  // What was tried is not what stands there any more.
  createEffect(
    on(
      () => [form.address, form.key, form.headers.map((row) => [row.name, row.value].join())],
      () => setSaid(undefined),
      { defer: true },
    ),
  )

  const typed = () =>
    form.models
      .split(/[,\n]/)
      .map((name) => name.trim())
      .filter(Boolean)

  const headers = () =>
    Object.fromEntries(form.headers.flatMap((row) => (row.name.trim() ? [[row.name.trim(), row.value]] : [])))

  const ask = async () => {
    setState("asking")
    setTrouble(undefined)
    await sdk.api.experimental.provider
      .ask({
        address: form.address,
        headers: headers(),
        ...(form.key.trim() ? { key: form.key.trim() } : {}),
        ...(typed()[0] ? { model: typed()[0] } : {}),
        ...(props.id ? { providerID: props.id } : {}),
        ...(props.env ? { env: props.env } : {}),
      })
      .then(setSaid, (error: unknown) => setTrouble(formatServerError(error, language.t)))
    setState("ready")
  }

  /** The names typed, else everything the address lists; each with what is known about it. */
  const models = (): OwnModel[] => {
    const listed = said()?.models ?? []
    const names = typed()
    const context = Number(facts.context.replace(/\D/g, ""))

    return (names.length ? names.map((id) => listed.find((row) => row.id === id) ?? { id }) : listed).map((row) => ({
      ...row,
      ...(row.context === undefined && context > 0 ? { context } : {}),
      ...(row.images === undefined && facts.images !== undefined ? { images: facts.images } : {}),
    }))
  }

  const silent = () => {
    const names = typed()
    const listed = said()?.models ?? []
    const own = names.length ? names.map((id) => listed.find((row) => row.id === id) ?? { id }) : listed

    return said()?.state === "ok" && own.some((row) => row.context === undefined || row.images === undefined)
  }

  const missing = () => said()?.state === "ok" && typed().filter((id) => !said()!.models.some((row) => row.id === id))

  const save = async () => {
    const list = models()

    if (!list.length) return setTrouble(t("openrho.own.noModels"))
    setState("saving")
    setTrouble(undefined)
    const address = said()?.address ?? form.address.trim()
    const name = form.name.trim() || address.replace(/^https?:\/\//, "").split("/")[0]
    const taken = new Set((data.location.integration.list() ?? []).map((row) => row.id))

    const base =
      name
        .toLowerCase()
        .replace(ID, "-")
        .replace(/^-+|-+$/g, "") || "own"

    let id = props.id ?? base

    for (let next = 2; !props.id && taken.has(id); next++) id = `${base}-${next}`

    try {
      await sdk.api.experimental.config.update({
        providers: {
          [id]: { name, address, headers: headers(), models: list, ...(form.key.trim() ? {} : { env: props.env }) },
        },
      })
      const at = data.location.default()
      const lists = [data.location.config, data.location.integration, data.location.provider, data.location.model]

      const again = async () => {
        lists.forEach((item) => item.invalidate(at))
        await Promise.all(lists.map((item) => item.sync(at))).catch(() => undefined)
      }

      if (form.key.trim()) {
        const before = await sdk.api.integration.get({ integrationID: id }).catch(() => undefined)
        // The provider is known a moment after its entry is written.
        await until(() =>
          sdk.api.integration.connect.key({
            integrationID: id,
            key: form.key.trim(),
            label: `…${form.key.trim().slice(-4)}`,
          }),
        )
        const old = (before?.data?.connections ?? []).flatMap((row) => (row.type === "credential" ? [row.id] : []))
        await Promise.all(old.map((credentialID) => sdk.api.credential.remove({ credentialID })))
      }

      await again()
      props.saved()
    } catch (error) {
      setTrouble(formatServerError(error, language.t))
      setState("ready")
    }
  }

  const problem = () => {
    const answer = said()

    if (!answer || answer.state === "ok") return
    const status = answer.status ?? 0

    return { title: t(`openrho.own.bad.${answer.state}`, { status }), text: t(`openrho.own.bad.${answer.state}.text`) }
  }

  const seconds = () =>
    ((said()?.ms ?? 0) / 1000).toLocaleString(language.intl(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })

  return (
    <>
      <h2>{t("openrho.own.title")}</h2>
      <ul class="or-ticks">
        <For each={["speaks", "ends", "names"]}>
          {(line) => (
            <li>
              <Glyph name="check" small />
              {t(`openrho.own.tick.${line}`)}
            </li>
          )}
        </For>
      </ul>
      <form
        class="or-own"
        onSubmit={(event) => {
          event.preventDefault()

          if (form.address.trim() && state() === "ready") void ask()
        }}
      >
        <div class="or-card or-form">
          <div class="or-half">
            <label>
              {t("openrho.skills.name")}
              <input
                class="rb-input"
                placeholder={t("openrho.own.name.hint")}
                value={form.name}
                onInput={(event) => setForm("name", event.currentTarget.value)}
              />
            </label>
            <label>
              {t("openrho.own.key")}
              <input
                class="rb-input"
                type="password"
                autocomplete="off"
                placeholder={
                  props.env
                    ? t("openrho.own.key.env", { name: props.env })
                    : t(props.id ? "openrho.own.key.keep" : "openrho.own.key.hint")
                }
                value={form.key}
                onInput={(event) => setForm("key", event.currentTarget.value)}
              />
            </label>
          </div>
          <label>
            {t("openrho.own.address")}
            <input
              class="rb-input"
              spellcheck={false}
              autocomplete="off"
              placeholder="https://my-app.modal.run/v1"
              value={form.address}
              onInput={(event) => setForm("address", event.currentTarget.value)}
            />
          </label>
          <label>
            {t("openrho.own.models.names")}
            <input
              class="rb-input"
              spellcheck={false}
              autocomplete="off"
              placeholder="glm-5.3, gpt-oss-20b"
              value={form.models}
              onInput={(event) => setForm("models", event.currentTarget.value)}
            />
          </label>
          <div class="or-form-group">
            <span class="or-form-label">{t("openrho.own.headers")}</span>
            <For each={form.headers.length ? form.headers : [{ name: "", value: "" }]}>
              {(row, index) => (
                <span class="or-row or-nowrap">
                  <input
                    class="rb-input"
                    aria-label={t("openrho.own.header.name")}
                    placeholder={t("openrho.own.header.name")}
                    spellcheck={false}
                    value={row.name}
                    onChange={(event) =>
                      setForm("headers", index(), { value: row.value, name: event.currentTarget.value })
                    }
                  />
                  <input
                    class="rb-input"
                    aria-label={t("openrho.own.header.value")}
                    placeholder={t("openrho.own.header.value")}
                    spellcheck={false}
                    value={row.value}
                    onChange={(event) =>
                      setForm("headers", index(), { name: row.name, value: event.currentTarget.value })
                    }
                  />
                  <button
                    type="button"
                    class="or-act"
                    aria-label={t("openrho.own.header.more")}
                    onClick={() => setForm("headers", Math.max(1, form.headers.length), { name: "", value: "" })}
                  >
                    <Glyph name="plus" />
                  </button>
                </span>
              )}
            </For>
          </div>
        </div>
        <Show when={said()?.state === "ok"}>
          <div class="rb-notice rb-green" role="status">
            <span>
              <b>{t("openrho.own.good")}</b>{" "}
              {t.count("openrho.own.good.models", said()!.models.length, { seconds: seconds() })}
            </span>
          </div>
          <Show when={(missing() || []).length}>
            <p class="rb-note or-bad" role="alert">
              {t("openrho.own.unknown", { names: (missing() || []).join(", ") })}
            </p>
          </Show>
        </Show>
        <Show when={problem()}>
          {(words) => (
            <div class="rb-notice rb-red" role="alert">
              <span>
                <b>{words().title}</b> {words().text}
              </span>
            </div>
          )}
        </Show>
        <Show when={trouble()}>
          {(words) => (
            <p class="rb-note or-bad" role="alert">
              {words()}
            </p>
          )}
        </Show>
        <Show when={silent()}>
          <Section label={t("openrho.own.facts")}>
            <List>
              <Line
                title={t("openrho.own.facts.images")}
                end={
                  <Toggle
                    on={facts.images === true}
                    label={t("openrho.own.facts.images")}
                    onChange={(on) => setFacts("images", on)}
                  />
                }
              />
              <Line
                title={t("openrho.own.facts.context")}
                detail={t("openrho.own.facts.context.note")}
                end={
                  <input
                    class="rb-input or-number"
                    inputmode="numeric"
                    aria-label={t("openrho.own.facts.context")}
                    placeholder="131072"
                    value={facts.context}
                    onInput={(event) => setFacts("context", event.currentTarget.value)}
                  />
                }
              />
            </List>
          </Section>
        </Show>
        <div class="or-row">
          <Show
            when={said()?.state === "ok"}
            fallback={
              <Button kind="primary" type="submit" disabled={!form.address.trim()} busy={state() === "asking"}>
                {t(state() === "asking" ? "openrho.key.testing" : said() ? "openrho.own.again" : "openrho.own.test")}
              </Button>
            }
          >
            <Button kind="primary" busy={state() === "saving"} onClick={() => void save()}>
              {t("openrho.own.save")}
            </Button>
            <Button type="submit" busy={state() === "asking"}>
              {t("openrho.own.again")}
            </Button>
          </Show>
          <Show when={said() && said()!.state !== "ok" && typed().length}>
            <Button busy={state() === "saving"} onClick={() => void save()}>
              {t("openrho.own.anyway")}
            </Button>
          </Show>
          <Show when={!said()}>
            <Button onClick={() => props.cancel()}>{t("openrho.skills.cancel")}</Button>
          </Show>
        </div>
      </form>
    </>
  )
}

/** Again for a few seconds, until it is not refused any more. */
async function until<A>(work: () => Promise<A>, tries = 12): Promise<A> {
  for (let left = tries; ; left--) {
    try {
      return await work()
    } catch (error) {
      if (left <= 1) throw error
      await new Promise((next) => setTimeout(next, 400))
    }
  }
}
