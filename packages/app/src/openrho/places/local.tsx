import { createMemo, createResource, createSignal, For, Match, onCleanup, Show, Switch } from "solid-js"
import type { ExperimentalLocalModelGetOutput, ExperimentalLocalModelSearchOutput } from "@openrho/client/promise"
import { goesTo } from "@/openrho/goes-to"
import { useModels } from "@/providers/models/models"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useServerSDK } from "@/runtime/server/client"
import { formatServerError } from "@/runtime/server/errors"
import { answered } from "../answered"
import { Button, Failed, Find, Glyph, Lead, Line, List, Loading, Picture, Section, Tag } from "../kit"
import { Logo } from "../logo"
import { makerOf } from "../makers"
import { useNewChat } from "../use-folder"
import { useT } from "../use-t"
import machines from "../../../vendor/rhobear-design/parts/place-signs/rb-sign-machines.svg"

type Runner = ExperimentalLocalModelGetOutput["runners"][number]

type Download = ExperimentalLocalModelGetOutput["downloads"][number]

type Entry = ExperimentalLocalModelSearchOutput[number]

type Mine = ExperimentalLocalModelGetOutput["mine"][number]

const TYPING_MS = 350

/** The runner of our own, the third beside the two programs of others. */
const OURS = "openrho"

/** While something is on its way the state is read again this often; else only now and then. */
const LOOK_MS = { busy: 1_000, quiet: 10_000 }

/** Models that run on this computer (screens local, local-get, local-big, local-big-get, local-none). */
export function LocalPlace(props: { close: () => void }) {
  const t = useT()
  const language = useLanguage()
  const platform = usePlatform()
  const sdk = useServerSDK()
  const models = useModels()
  const start = useNewChat(() => props.close())
  const [state, actions] = createResource(() => sdk.api.experimental.localModel.get())
  const [query, setQuery] = createSignal("")
  const [asked, setAsked] = createSignal("")
  const [here, setHere] = createSignal(true)
  const [images, setImages] = createSignal(false)
  const [busy, setBusy] = createSignal<string>()
  const [trouble, setTrouble] = createSignal<string>()

  const [found, search] = createResource(asked, (words) =>
    sdk.api.experimental.localModel.search(words ? { query: words } : {}),
  )

  const running = () => (answered(state)?.downloads ?? []).some((row) => row.state === "running")
  let look: ReturnType<typeof setTimeout>

  const again = () => {
    look = setTimeout(
      () =>
        void Promise.resolve(actions.refetch())
          .catch(() => undefined)
          .finally(again),
      running() ? LOOK_MS.busy : LOOK_MS.quiet,
    )
  }

  again()
  let typing: ReturnType<typeof setTimeout>
  onCleanup(() => {
    clearTimeout(look)
    clearTimeout(typing)
  })

  const runners = () => answered(state)?.runners ?? []
  const runner = (id: Runner["id"]) => runners().find((row) => row.id === id)
  const theirs = () => runners().filter((row) => row.id !== OURS)
  const ours = () => runner(OURS)
  /** Ours is here, or a build of it can be fetched for this computer. */
  const oursCan = () => ours()?.state !== "missing" || !!ours()?.bytes
  const none = () => runners().length > 0 && theirs().every((row) => row.state === "missing") && !oursCan()
  /** Nothing to run a model with is here yet. */
  const bare = () => runners().length > 0 && runners().every((row) => row.state === "missing")

  const bytes = (value: number) => {
    if (value < 1e9) return t("openrho.local.mb", { size: Math.max(1, Math.round(value / 1e6)) })
    const giga = value / 1e9

    return t("openrho.local.gb", {
      size: giga.toLocaleString(language.intl(), { maximumFractionDigits: giga < 10 ? 1 : 0 }),
    })
  }

  const attempt = async (id: string, work: () => Promise<unknown>) => {
    setBusy(id)
    setTrouble(undefined)
    await work().catch((error) => setTrouble(formatServerError(error, language.t)))
    await Promise.resolve(actions.refetch()).catch(() => undefined)
    setBusy(undefined)
  }

  const launch = (row: Runner) => attempt(row.id, () => sdk.api.experimental.localModel.start({ runner: row.id }))

  /** Who fetches a size: a program of others that is here, Ollama only for one file; else our own. */
  const takes = (parts: number) =>
    theirs().find((row) => row.state !== "missing" && (parts === 1 || row.id === "lmstudio")) ??
    (oursCan() ? ours() : undefined)

  /** The size that suits this computer. */
  const download = (row: Entry) =>
    attempt(row.model, async () => {
      const sizes = await sdk.api.experimental.localModel.versions({ model: row.model })
      const best = sizes.find((size) => size.best)

      if (!best) throw new Error(t("openrho.local.tooBig", { name: row.name }))
      const which = takes(best.parts)

      if (!which) throw new Error(t("openrho.local.needs", { app: best.parts > 1 ? "LM Studio" : "Ollama" }))

      // Ours starts by itself once the model is here.
      if (which.id !== OURS && which.state === "stopped")
        await sdk.api.experimental.localModel.start({ runner: which.id })
      await sdk.api.experimental.localModel.download({ runner: which.id, model: row.model, size: best.size })
    })

  // What the programs already have, as the list of models knows it.
  const installed = createMemo(() =>
    models
      .list()
      .filter((row) => row.provider.id === "ollama" || row.provider.id === "lmstudio")
      .filter((row) => !query().trim() || row.name.toLowerCase().includes(query().trim().toLowerCase())),
  )

  // What our own runner has, running or not.
  const mine = createMemo(() =>
    (answered(state)?.mine ?? []).filter(
      (row) => !query().trim() || row.name.toLowerCase().includes(query().trim().toLowerCase()),
    ),
  )

  const use = (row: { id: string; provider: { id: string } }) => {
    models.recent.push({ providerID: row.provider.id, modelID: row.id })
    start()
  }

  const useOurs = (id: string) =>
    attempt(id, async () => {
      if (ours()?.state === "stopped") await sdk.api.experimental.localModel.start({ runner: OURS })
      use({ id, provider: { id: OURS } })
    })

  // A file we downloaded goes from the disk, so it is asked about first.
  const [sure, setSure] = createSignal<string>()

  const drop = (row: Mine) => {
    if (!row.own && sure() !== row.id) return void setSure(row.id)
    setSure(undefined)
    void attempt(row.id, () => sdk.api.experimental.localModel.remove({ model: row.id }))
  }

  const dropWords = (row: Mine) => {
    if (row.own) return "openrho.local.drop"

    return sure() === row.id ? "openrho.local.deleteSure" : "openrho.local.delete"
  }

  const addFile = () =>
    attempt(OURS, async () => {
      const picked = await platform.openFilePathPickerDialog?.({
        title: t("openrho.local.addFile"),
        extensions: ["gguf"],
      })

      if (!picked?.[0]) return
      await sdk.api.experimental.localModel.add({ path: picked[0] })

      if (ours()?.state === "missing") await sdk.api.experimental.localModel.start({ runner: OURS })
    })

  const downloads = () => (answered(state)?.downloads ?? []).filter((row) => row.state !== "done")

  const list = createMemo(() =>
    (answered(found) ?? [])
      .filter((row) => !downloads().some((item) => item.model === row.model))
      .filter((row) => (!here() || row.fit !== "no") && (!images() || row.images)),
  )

  const detail = (row: Runner) => {
    if (row.state === "running") return t.count("openrho.local.running", row.models)

    if (row.state !== "missing" || row.id !== OURS) return t(`openrho.local.${row.state}`)

    return row.bytes ? t("openrho.local.weighs", { size: bytes(row.bytes) }) : t("openrho.local.noBuild")
  }

  const small = (row: Entry) =>
    [
      t(row.images ? "openrho.local.sees" : "openrho.local.writes"),
      row.license && t("openrho.local.license", { name: row.license }),
    ]
      .filter(Boolean)
      .join(". ")

  return (
    <Switch>
      <Match when={state.error}>
        <Failed text={t("openrho.local.failed")} onRetry={() => void actions.refetch()} />
      </Match>
      <Match when={!answered(state)}>
        <Loading rows={3} />
      </Match>
      <Match when={answered(state)}>
        {(now) => (
          <>
            <Lead>{t("openrho.local.lead")}</Lead>
            <div class="or-card or-lying">
              <Picture src={machines} />
              <span class="rb-grow">
                <b>{t("openrho.local.this")}</b>
                <small>{t("openrho.local.memory", { size: bytes(now().memory) })}</small>
              </span>
            </div>
            <Show
              when={!bare()}
              fallback={
                <Section label={t("openrho.local.first")}>
                  <div class={ours()?.bytes ? "or-three" : "or-half"}>
                    <Show when={ours()?.bytes}>
                      {(size) => (
                        <div class="or-card">
                          <Logo name="OpenRho" />
                          <h3>OpenRho</h3>
                          <p>{t("openrho.local.about.openrho")}</p>
                          <div class="or-foot">
                            <Button small kind="primary" busy={busy() === OURS} onClick={() => void launch(ours()!)}>
                              {t("openrho.local.getOurs", { size: bytes(size()) })}
                            </Button>
                            <small>{t("openrho.local.free")}</small>
                          </div>
                        </div>
                      )}
                    </Show>
                    <For each={theirs()}>
                      {(row) => (
                        <div class="or-card">
                          <Logo name={row.name} />
                          <h3>{row.name}</h3>
                          <p>{t(`openrho.local.about.${row.id}`)}</p>
                          <div class="or-foot">
                            <Button small onClick={() => platform.openExternal(row.site)}>
                              {goesTo(t("openrho.local.get", { app: row.name }), row.site)}
                            </Button>
                            <small>{t("openrho.local.free")}</small>
                          </div>
                        </div>
                      )}
                    </For>
                  </div>
                  <p class="rb-note">{t("openrho.local.notice")}</p>
                </Section>
              }
            >
              <Section label={t("openrho.local.programs")}>
                <List>
                  <For each={runners()}>
                    {(row) => (
                      <Line
                        icon={<Logo name={row.name} />}
                        title={row.name}
                        detail={detail(row)}
                        end={
                          <Switch>
                            <Match when={row.state === "running"}>
                              <Tag tone="green">{t("openrho.keys.state.ready")}</Tag>
                              <Show when={row.id === OURS}>
                                <Button
                                  small
                                  onClick={() => void attempt(OURS, () => sdk.api.experimental.localModel.quit())}
                                >
                                  {t("openrho.local.quit")}
                                </Button>
                              </Show>
                            </Match>
                            <Match when={row.state === "stopped"}>
                              <Button small busy={busy() === row.id} onClick={() => void launch(row)}>
                                {t(busy() === row.id ? "openrho.local.starting" : "openrho.local.start")}
                              </Button>
                            </Match>
                            <Match when={row.id === OURS && row.bytes}>
                              {(size) => (
                                <Button small busy={busy() === row.id} onClick={() => void launch(row)}>
                                  {t("openrho.local.getOurs", { size: bytes(size()) })}
                                </Button>
                              )}
                            </Match>
                            <Match when={row.id !== OURS && row.state === "missing"}>
                              <Button small onClick={() => platform.openExternal(row.site)}>
                                {goesTo(t("openrho.local.get", { app: row.name }), row.site)}
                              </Button>
                            </Match>
                          </Switch>
                        }
                      />
                    )}
                  </For>
                </List>
              </Section>
            </Show>
            <Section label={t(none() ? "openrho.local.then" : "openrho.local.models")}>
              <div class="or-row or-nowrap">
                <Find
                  label={t("openrho.local.find")}
                  value={query()}
                  onInput={(value) => {
                    setQuery(value)
                    clearTimeout(typing)
                    typing = setTimeout(() => setAsked(value.trim()), TYPING_MS)
                  }}
                />
                <button
                  type="button"
                  class="rb-chip or-chip"
                  aria-pressed={here()}
                  onClick={() => setHere((value) => !value)}
                >
                  {t("openrho.local.here")}
                </button>
                <button
                  type="button"
                  class="rb-chip or-chip"
                  aria-pressed={images()}
                  onClick={() => setImages((value) => !value)}
                >
                  <Glyph name="eye" small />
                  {t("openrho.local.sees")}
                </button>
              </div>
              <Show when={trouble()}>
                {(words) => (
                  <p class="rb-note or-bad" role="alert">
                    {words()}
                  </p>
                )}
              </Show>
              <List tight>
                <For each={downloads()}>
                  {(row) => (
                    <Coming
                      row={row}
                      size={bytes}
                      stop={() => void attempt(row.id, () => sdk.api.experimental.localModel.stop({ id: row.id }))}
                    />
                  )}
                </For>
                <For each={mine()}>
                  {(row) => (
                    <Line
                      icon={<Logo name={makerOf(row.name, row.id) ?? row.name} />}
                      title={row.name}
                      detail={row.own ? t("openrho.local.ownFile") : t("openrho.local.have", { app: "OpenRho" })}
                      end={
                        <>
                          <span class="rb-note or-num">{bytes(row.bytes)}</span>
                          <Button small busy={busy() === row.id} onClick={() => void useOurs(row.id)}>
                            {t("openrho.local.use")}
                          </Button>
                          <Button small onClick={() => drop(row)}>
                            {t(dropWords(row))}
                          </Button>
                        </>
                      }
                    />
                  )}
                </For>
                <For each={installed()}>
                  {(row) => (
                    <Line
                      icon={<Logo name={makerOf(row.name, row.id) ?? row.name} />}
                      title={row.name}
                      detail={t("openrho.local.have", { app: row.provider.name })}
                      end={
                        <Button small onClick={() => use(row)}>
                          {t("openrho.local.use")}
                        </Button>
                      }
                    />
                  )}
                </For>
              </List>
              <Show
                when={!found.error}
                fallback={
                  <Failed text={formatServerError(found.error, language.t)} onRetry={() => void search.refetch()} />
                }
              >
                <Show when={found.latest} fallback={<Loading rows={4} />}>
                  <List tight>
                    <For each={list()}>
                      {(row) => (
                        <Line
                          icon={<Logo name={makerOf(row.name, row.model) ?? row.maker} />}
                          title={row.name}
                          detail={small(row)}
                          end={
                            <>
                              <Show when={row.bytes}>
                                {(size) => <span class="rb-note or-num">{bytes(size())}</span>}
                              </Show>
                              <Show when={row.fit}>
                                {(fit) => (
                                  <Tag tone={fit() === "well" ? "green" : fit() === "tight" ? "amber" : undefined}>
                                    {t(`openrho.local.fit.${fit()}`)}
                                  </Tag>
                                )}
                              </Show>
                              <Show
                                when={!row.locked}
                                fallback={
                                  <Button
                                    small
                                    onClick={() => platform.openExternal(`https://huggingface.co/${row.model}`)}
                                  >
                                    {goesTo(t("openrho.local.ask"), `https://huggingface.co/${row.model}`)}
                                  </Button>
                                }
                              >
                                <Show when={row.fit !== "no"}>
                                  <Button
                                    small
                                    disabled={none()}
                                    busy={busy() === row.model}
                                    onClick={() => void download(row)}
                                  >
                                    {t(none() ? "openrho.local.needsOne" : "openrho.local.download")}
                                  </Button>
                                </Show>
                              </Show>
                            </>
                          }
                        />
                      )}
                    </For>
                  </List>
                  <Show when={!list().length && !installed().length && !mine().length && !downloads().length}>
                    <p class="rb-note" role="status">
                      {t("openrho.local.nothing")}
                    </p>
                  </Show>
                </Show>
              </Show>
              <Show when={platform.openFilePathPickerDialog && oursCan()}>
                <Button small onClick={() => void addFile()}>
                  {t("openrho.local.addFile")}
                </Button>
              </Show>
              <Show when={!theirs().some((row) => row.state !== "missing") && ours()?.bytes}>
                {(size) => <p class="rb-note">{t("openrho.local.withOurs", { size: bytes(size()) })}</p>}
              </Show>
              <p class="rb-note">{t("openrho.local.guess")}</p>
              <Show when={ours()?.card === "cpu"}>
                <p class="rb-note">{t("openrho.local.slowNoCard")}</p>
              </Show>
            </Section>
          </>
        )}
      </Match>
    </Switch>
  )
}

function Coming(props: { row: Download; size: (bytes: number) => string; stop: () => void }) {
  const t = useT()

  const name = () =>
    props.row.model
      .split("/")
      .at(-1)
      ?.replace(/-GGUF$/i, "") ?? props.row.model

  const share = () => (props.row.total ? Math.min(100, (props.row.done / props.row.total) * 100) : 0)

  const words = () => {
    if (props.row.state === "failed") return props.row.reason ?? t("openrho.local.broke")

    if (props.row.state === "stopped") return t("openrho.local.halted")

    if (!props.row.total) return t("openrho.local.begins")
    const so = t("openrho.local.sofar", { done: props.size(props.row.done), all: props.size(props.row.total) })
    const minutes = props.row.left === undefined ? undefined : Math.max(1, Math.round(props.row.left / 60))

    return minutes === undefined ? so : `${so}, ${t.count("openrho.local.left", minutes)}`
  }

  return (
    <Line
      icon={<Logo name={makerOf(props.row.model) ?? name()} />}
      title={name()}
      detail={words()}
      bad={props.row.state === "failed"}
      under={
        <Show when={props.row.state === "running"}>
          <span class="rb-meter or-coming">
            <i style={{ width: `${share()}%` }} />
          </span>
        </Show>
      }
      end={
        <Button small onClick={props.stop}>
          {t(props.row.state === "running" ? "openrho.local.stop" : "openrho.local.away")}
        </Button>
      }
    />
  )
}
