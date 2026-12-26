import { useDialog } from "@openrho/ui/context/dialog"
import deskrhoMark from "../brand/rb-sign-deskrho.svg"
import { createMemo, createResource, createSignal, For, onCleanup, Show, type JSX } from "solid-js"
import { cards, type Action, type Card, type Desk } from "@/marketplace/addons-model"
import { DialogDeskrhoPlans } from "@/openrho/deskrho-plans"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { usePluginHost } from "@/runtime/plugin/host"
import { useReservedPlugins } from "@/runtime/plugin/root"
import { useServerSDK } from "@/runtime/server/client"
import { useData } from "@/runtime/server/current"
import { formatServerError } from "@/runtime/server/errors"
import { showToast } from "@/shell/notifications/toast"
import { Button, Failed, Glyph, Line, List, Loading, Menu, Page, Section, Sheet, Toggle } from "../kit"
import { skillsWith } from "../skills/model"
import { useT } from "../use-t"
import { saidGone } from "./kept"
import { yourPlugins, type OwnPlugin } from "./yours"
import { productMark } from "../brand/product-marks"

/** While a purchase or a number is on its way, the card asks again this often. */
const AGAIN_MS = 10_000

const WORDS = {
  get: "openrho.addon.get",
  update: "openrho.addon.update",
  buy: "openrho.market.buy",
  pick: "openrho.addon.pick",
  open: "openrho.addon.open",
  check: "openrho.addon.check",
} as const

/** For a part our list has no package for yet, so none came with it. */
const PICTURES = new Map([
  ["deskrho", deskrhoMark],
  ["shaperho", productMark("shaperho")],
])

/** What each of those does, for the same reason. */
const LINES = new Map<string, "openrho.addon.deskrho.line" | "openrho.addon.shaperho.line">([
  ["deskrho", "openrho.addon.deskrho.line"],
  ["shaperho", "openrho.addon.shaperho.line"],
])

/** Marketplace > Add-ons (screen m-addons): the parts we make for OpenRho, and the plugins a person added. */
export function AddonsPlace(props: { header: JSX.Element }) {
  const t = useT()
  const language = useLanguage()
  const sdk = useServerSDK()
  const dialog = useDialog()
  const platform = usePlatform()
  const rhobear = sdk.api.experimental.rhobear
  const addon = sdk.api.experimental.config.addon

  const [desk, deskActions] = createResource<Desk>(() => rhobear.deskrho.get().catch(() => "unknown" as const))
  const [list, listActions] = createResource(() => addon.list())
  const [busy, setBusy] = createSignal<string>()
  const [failed, setFailed] = createSignal<{ name: string; text: string }>()

  // Coming back from the browser (the payment, the number) or a slow set-up both show without a restart.
  const again = () => void deskActions.refetch()
  window.addEventListener("focus", again)

  const timer = setInterval(() => {
    const now = desk.latest

    if (now && now !== "unknown" && now.state === "getting_ready") again()
  }, AGAIN_MS)

  onCleanup(() => {
    window.removeEventListener("focus", again)
    clearInterval(timer)
  })

  const all = createMemo(() => cards((list.error ? undefined : list.latest)?.items ?? [], desk.latest ?? null))

  const run = async (card: Card, action: Action) => {
    if (action === "buy") return void dialog.show(() => <DialogDeskrhoPlans />)
    setBusy(card.name)
    setFailed(undefined)

    try {
      if (action === "check") return void (await deskActions.refetch())

      if (action === "pick" || action === "open") {
        const page = await rhobear.deskrho.open()

        return page && platform.openExternal(page.url)
      }

      // DeskRho's tools are switched on the account, so every computer agrees; it is saved first, as a part that says
      // Off while the account still lets agents run the desk would be the wrong way round.
      if (card.name === "deskrho" && action !== "update")
        deskActions.mutate(await rhobear.deskrho.update({ agents: action === "get" || action === "on" }))
      listActions.mutate(
        action === "remove"
          ? await addon.remove({ name: card.name })
          : action === "on" || action === "off"
            ? await addon.turn({ name: card.name, on: action === "on" })
            : await addon.install({ name: card.name }),
      )
    } catch (error) {
      setFailed({ name: card.name, text: formatServerError(error, language.t) })
      void listActions.refetch()
    } finally {
      setBusy(undefined)
    }
  }

  const lineOf = (name: string) => {
    const key = LINES.get(name)

    return key ? t(key) : ""
  }

  const says = (card: Card) => {
    // Only the unlisted ShapeRho has nothing to say of itself and nothing to press.
    if (card.main === "none" && card.name === "shaperho") return t("openrho.addon.shaperho.here")

    if (card.main === "soon") return t("openrho.market.comingSoon")

    if (card.main === "off") return t("openrho.addon.on", { price: card.name === "deskrho" ? "" : card.price })

    if (card.main === "on") return t("openrho.addon.off")

    return card.main === "get" ? card.price : card.status
  }

  return (
    <Page wide>
      {props.header}
      <p class="or-lead">{t("openrho.addon.lead")}</p>
      <Show
        when={!list.error}
        fallback={<Failed text={t("openrho.addon.failed")} onRetry={() => void listActions.refetch()} />}
      >
        <Show when={list.latest} fallback={<Loading rows={3} />}>
          {(value) => (
            <>
              <Show when={value().unreachable}>
                <Failed text={t("openrho.addon.silent")} onRetry={() => void listActions.refetch()} />
              </Show>
              <div class="or-three">
                <For each={all().map((card) => card.name)}>
                  {(name) => (
                    <Show when={all().find((card) => card.name === name)}>
                      {(card) => (
                        <div class="or-card or-ours" data-addon={name}>
                          <Show when={card().picture ?? PICTURES.get(name)}>
                            {(src) => <img class="rb-ic" src={src()} alt="" />}
                          </Show>
                          <h3>{card().title}</h3>
                          <p>{card().line || lineOf(name)}</p>
                          <Show when={card().main !== "soon" && skillsWith(name)}>
                            {(names) => <p>{t("openrho.addon.with", { names: names() })}</p>}
                          </Show>
                          <Show when={failed()?.name === name}>
                            <p class="or-bad" role="alert">
                              {failed()?.text}
                            </p>
                          </Show>
                          <div class="or-foot">
                            <small>{says(card())}</small>
                            <span class="or-end">
                              <Show when={card().main !== "soon" && card().main !== "none"}>
                                <Show
                                  when={card().main !== "on" && card().main !== "off"}
                                  fallback={
                                    <Toggle
                                      on={card().main === "off"}
                                      label={card().title}
                                      disabled={busy() !== undefined}
                                      onChange={(on) => void run(card(), on ? "on" : "off")}
                                    />
                                  }
                                >
                                  <Button
                                    kind={card().main === "check" ? undefined : "primary"}
                                    small
                                    busy={busy() === name}
                                    onClick={() => void run(card(), card().main)}
                                  >
                                    {t(
                                      // SAFETY: "soon" and "none" show no button, "on" and "off" show the switch.
                                      WORDS[card().main as keyof typeof WORDS],
                                    )}
                                  </Button>
                                </Show>
                              </Show>
                              <Show when={card().removable}>
                                <Menu
                                  label={t("openrho.conn.more", { name: card().title })}
                                  items={[
                                    {
                                      label: t("openrho.door.remove"),
                                      danger: true,
                                      run: () => void run(card(), "remove"),
                                    },
                                  ]}
                                />
                              </Show>
                            </span>
                          </div>
                        </div>
                      )}
                    </Show>
                  )}
                </For>
              </div>
            </>
          )}
        </Show>
      </Show>
    </Page>
  )
}

/** Plugins from anywhere: a package by its name, or a folder of the person's own. */
export function YourPlugins() {
  const t = useT()
  const language = useLanguage()
  const sdk = useServerSDK()
  const data = useData()
  const platform = usePlatform()
  const host = usePluginHost()
  const reserved = useReservedPlugins()
  const [adding, setAdding] = createSignal(false)
  const [asked, setAsked] = createSignal<OwnPlugin>()
  const [busy, setBusy] = createSignal<string>()
  const [target, setTarget] = createSignal("")

  const [read, { refetch }] = createResource(async () => {
    const location = data.location.default()

    const [entries, plugins, ours] = await Promise.all([
      sdk.api.config.get({ location }),
      sdk.api.plugin.list(),
      sdk.api.experimental.config.addon.list().catch(() => undefined),
    ])

    // Our own parts have their cards under Add-ons.
    return yourPlugins(entries, plugins.data).filter(
      (item) => !ours?.items.some((part) => part.installed && item.target.includes(part.name)),
    )
  })

  onCleanup(sdk.event.on("plugin.updated", () => void refetch()))

  const list = () => (read.error ? [] : (read.latest ?? []))

  const work = async (id: string, run: () => Promise<void>) => {
    setBusy(id)

    try {
      await run()
    } catch (error) {
      showToast({ title: language.t("common.requestFailed"), description: formatServerError(error, language.t) })
    } finally {
      await refetch()
      setBusy(undefined)
    }
  }

  // Why a plugin does not run: the engine's part of it, or its screens in this window.
  const problem = (item: OwnPlugin) => {
    if (item.off) return

    if (item.info?.state.status === "failed") return item.info.state.error
    const id = item.info?.id

    if (!id) return

    if (reserved().includes(id)) return language.t("settings.plugins.reserved")

    return host.failure(id)?.error ?? host.installed().find((entry) => entry.id === id && !entry.builtin)?.error
  }

  const detail = (item: OwnPlugin) => {
    if (item.off) return t("openrho.conn.off")
    const wrong = problem(item)

    if (wrong) return wrong.split("\n", 1)[0]

    return t(item.info ? "openrho.plugin.on" : "openrho.plugin.silent")
  }

  const update = (item: OwnPlugin) =>
    item.info?.source.type === "package" && item.info.source.outdated ? item.info.source.target : undefined

  return (
    <Section
      label={t("openrho.plugin.yours")}
      more={
        <Button kind="plain" small onClick={() => setAdding(true)}>
          {t("openrho.plugin.add")}
        </Button>
      }
    >
      <Show when={list().length} fallback={<p class="rb-note">{t("openrho.plugin.none")}</p>}>
        <List label={t("openrho.plugin.yours")}>
          <For each={list()}>
            {(item) => (
              <Line
                icon={<Glyph name="folder" />}
                title={item.title}
                detail={detail(item)}
                bad={problem(item) !== undefined}
                end={
                  <>
                    <Show when={update(item)}>
                      {(at) => (
                        <Button
                          small
                          busy={busy() === item.target}
                          onClick={() => void work(item.target, () => sdk.api.plugin.update({ targets: [at()] }))}
                        >
                          {t("openrho.addon.update")}
                        </Button>
                      )}
                    </Show>
                    <Toggle
                      on={!item.off}
                      label={item.title}
                      disabled={busy() !== undefined}
                      onChange={(on) =>
                        void work(item.target, () =>
                          sdk.api.experimental.config.update({ plugins: { [item.target]: on } }),
                        )
                      }
                    />
                    <Show when={item.paths.length}>
                      <Menu
                        label={t("openrho.conn.more", { name: item.title })}
                        items={[{ label: t("openrho.door.remove"), danger: true, run: () => setAsked(item) }]}
                      />
                    </Show>
                  </>
                }
              />
            )}
          </For>
        </List>
      </Show>
      <Show when={asked()} keyed>
        {(item) => (
          <Sheet title={t("openrho.phone.remove", { name: item.title })} onClose={() => setAsked(undefined)}>
            <p>{t("openrho.conn.remove.text")}</p>
            <div class="or-row">
              <span class="rb-grow" />
              <Button onClick={() => setAsked(undefined)}>{t("openrho.moment.cancel")}</Button>
              <Button
                kind="danger"
                onClick={() => {
                  setAsked(undefined)
                  void work(item.target, async () => {
                    const copies: string[] = []

                    for (const path of item.paths)
                      copies.push(
                        (await sdk.api.experimental.config.takeOut({ path, kind: "plugin", id: item.target })).copy,
                      )
                    saidGone(language, platform, item.title, copies.at(-1))
                  })
                }}
              >
                {t("openrho.door.remove")}
              </Button>
            </div>
          </Sheet>
        )}
      </Show>
      <Show when={adding()}>
        <Sheet title={t("openrho.plugin.add")} onClose={() => setAdding(false)}>
          <form
            class="or-form"
            onSubmit={(event) => {
              event.preventDefault()
              const id = target().trim()

              if (!id) return
              setAdding(false)
              setTarget("")
              void work(id, () => sdk.api.experimental.config.save({ entry: { kind: "plugin", id } }))
            }}
          >
            <label>
              {t("openrho.plugin.add.name")}
              <input
                class="rb-input rb-mono"
                value={target()}
                placeholder="my-plugin"
                spellcheck={false}
                autocapitalize="off"
                onInput={(event) => setTarget(event.currentTarget.value)}
              />
            </label>
            <p class="rb-note">{t("openrho.plugin.add.text")}</p>
            <div class="or-row">
              <span class="rb-grow" />
              <Button onClick={() => setAdding(false)}>{t("openrho.moment.cancel")}</Button>
              <Button kind="primary" type="submit" disabled={!target().trim()}>
                {t("openrho.conn.add.yes")}
              </Button>
            </div>
          </form>
        </Sheet>
      </Show>
    </Section>
  )
}
