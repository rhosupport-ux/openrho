import { createEffect, createMemo, createSignal, For, on, onCleanup, Show, type JSX } from "solid-js"
import { formatServerError } from "@/runtime/server/errors"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { showToast } from "@/shell/notifications/toast"
import { matches, type Listing } from "@/marketplace/catalog"
import { apps, connectPatch, type Patch, type Server } from "@/marketplace/connect-apps"
import { createPlugins } from "@/marketplace/live"
import { yourApps } from "@/marketplace/your-apps-model"
import { addSheet, connector, hostedApp, kindOf } from "@/marketplace/plugins-model"
import { addPublicSheet, findPublic, fromPublic, type Found, type PublicEntry } from "@/marketplace/public-list"
import { unreachedWords } from "../offline"
import { Button, Choose, Failed, Find, Glyph, Loading, Menu, Page, Section, Sheet, Tag, Toggle } from "../kit"
import { Logo } from "../logo"
import { ConnectingSheet, Quit, type Connecting } from "../moment"
import type { Panel } from "../panel-model"
import { useNewChat } from "../use-folder"
import { useT } from "../use-t"
import { YourPlugins } from "./addons"
import { saidGone } from "./kept"
import { OwnConnector } from "./own-connector"
import { AppCard } from "./app-card"
import { Tile } from "./tile"
import { OtherAgents } from "./other-agents"
import { pickedConnectors } from "./plugin-facts"
import { yourConnectors, type Own } from "./yours"

// How long a sign-in in the browser may take before the sheet gives up.
const SIGN_IN_MS = 600_000

const ASK_MS = 700

type Question = {
  readonly title: string
  readonly text: string
  readonly confirm: string
  readonly run: () => void
  readonly danger?: boolean
}

export type Plugins = ReturnType<typeof createPlugins>

/** Marketplace > Connectors (screens m-conn, conn-own, conn-cmd, conn-agents, link, link-wait). */
export function ConnectorsPlace(props: { header: JSX.Element; navigate: (panel: Panel) => void; close: () => void }) {
  const t = useT()
  const language = useLanguage()
  const platform = usePlatform()
  const plugins = createPlugins("panel")
  const { runtime } = plugins
  const chat = useNewChat(() => props.close())
  const [query, setQuery] = createSignal("")
  const [topic, setTopic] = createSignal<string>()
  const [own, setOwn] = createSignal(false)
  const [agents, setAgents] = createSignal(false)
  const [question, setQuestion] = createSignal<Question>()
  const [linking, setLinking] = createSignal<Connecting>()
  const [busy, setBusy] = createSignal<string>()
  const [details, setDetails] = createSignal<string>()

  const yours = createMemo(() =>
    yourConnectors(
      plugins.entries(),
      plugins.list() ?? [],
      runtime.state(connector) === "taken" ? [] : [connector.server],
    ),
  )

  const has = (server: string) => yours().some((item) => item.id === server)
  const fits = (...text: string[]) => matches(query(), text)
  const shown = createMemo(() => yours().filter((item) => fits(item.title, item.id)))

  // The bundled catalogue's connectors, found by the same search box; the job tabs are where they are browsed.
  const picked = () => pickedConnectors(query(), has)

  const browsing = () => !!query().trim() || !!topic()

  const status = async (server: string) => {
    const directory = plugins.directory()
    const list = await plugins.sdk.api.mcp.list({ location: directory ? { directory } : undefined })

    return list.data.find((item) => item.name === server)
  }

  const works = (tools: number | undefined) =>
    tools === undefined ? t("openrho.conn.ready") : t.count("openrho.conn.tools", tools)

  /** Saves it, starts it, waits for its sign-in where it wants one, and is done only once its tools are there. */
  const connecting = (name: string, server: string, save: () => Promise<void>, signsIn = true): Connecting => ({
    kind: "connector",
    name,
    steps: signsIn
      ? [t("openrho.conn.step.open"), t("openrho.conn.step.signIn"), t("openrho.conn.step.tools")]
      : [t("openrho.conn.step.save"), t("openrho.conn.step.start"), t("openrho.conn.step.tools")],
    run: async (step, signal) => {
      await save()
      step(1)
      const until = Date.now() + SIGN_IN_MS
      let asked = false

      while (!signal.aborted && Date.now() < until) {
        const now = await status(server).catch(() => undefined)
        const state = now?.status

        if (state?.status === "connected") {
          step(3)
          await plugins.reload()

          return works(now?.tools)
        }

        if ((state?.status === "needs_auth" || state?.status === "disabled") && !asked) {
          asked = true
          const opened = await plugins.controller.controller().toggle(server, true, state.status)

          if (!opened) throw new Error(t("openrho.conn.silent", { name }))

          if (state.status === "needs_auth") step(1)
          continue
        }

        if (state?.status === "failed") {
          if (asked) throw new Error(t("openrho.conn.failed", { name }), { cause: state.error })
          asked = true
          await plugins.controller
            .controller()
            .toggle(server, true, state.status)
            .catch(() => false)
        }

        if (state?.status === "pending" && asked) step(2)
        await new Promise((resolve) => setTimeout(resolve, ASK_MS))
      }

      if (signal.aborted) throw new Quit()
      throw new Error(t("openrho.conn.silent", { name }))
    },
  })

  const save = async (patch: Patch) => {
    await plugins.sdk.api.experimental.config.update(patch)
  }

  const link = (app: Server) => setLinking(connecting(app.name, app.server, () => save(connectPatch(app))))

  const work = async (id: string, run: () => Promise<void>) => {
    setBusy(id)

    try {
      await run()
    } catch (error) {
      showToast({ title: language.t("common.requestFailed"), description: formatServerError(error, language.t) })
    } finally {
      await plugins.reload()
      setBusy(undefined)
    }
  }

  const turn = (item: Own, next: boolean) =>
    work(item.id, async () => {
      await plugins.sdk.api.experimental.config.update({ mcp: { servers: { [item.id]: next } } })

      // A connector another agent's settings left off starts here for now.
      if (!next) return
      const now = await status(item.id)

      if (now?.status.status === "disabled") await plugins.controller.controller().toggle(item.id, true, "disabled")
    })

  // A yes taken back in Settings changes a row here too.
  onCleanup(plugins.sdk.event.on("guard.updated", () => void plugins.reload()))

  // "reads" is what holds until the person chooses: a connector out of a file or another agent's settings has no rule.
  const may = (item: Own) => item.server?.may ?? "reads"

  const choices = (now: ReturnType<typeof may>) => [
    ...(now === "reads" ? [now] : []),
    "allow" as const,
    "ask" as const,
    "never" as const,
  ]

  const choose = (item: Own, next: "allow" | "ask" | "never") =>
    work(item.id, () => plugins.sdk.api.experimental.mcp.may({ server: item.id, may: next }))

  const signIn = (item: Own) => setLinking(connecting(item.title, item.id, () => Promise.resolve()))

  /** One real call: it starts again and says how many tools it brings. */
  const test = (item: Own) =>
    work(item.id, async () => {
      const said = await (async () => {
        if (item.off && item.config) {
          const answer = await plugins.sdk.api.experimental.mcp.probe({ config: item.config })

          if (answer.type === "works") return { good: true, text: works(answer.tools.length) }

          return { good: false, text: answer.type === "sign-in" ? t("openrho.conn.signIn") : silent(item) }
        }

        const directory = plugins.directory()
        await plugins.sdk.api.experimental.mcp.connect({
          server: item.id,
          location: directory ? { directory } : undefined,
        })
        const now = await status(item.id)

        if (now?.status.status === "connected") return { good: true, text: works(now.tools) }

        return {
          good: false,
          text: now?.status.status === "failed" ? silent(item) : t("openrho.conn.signIn"),
        }
      })()

      showToast({
        variant: said.good ? undefined : "error",
        title: said.good ? t("openrho.conn.test.good", { name: item.title }) : said.text,
        description: said.good ? said.text : undefined,
      })
    })

  const remove = (item: Own) =>
    setQuestion({
      title: t("openrho.phone.remove", { name: item.title }),
      text: t("openrho.conn.remove.text"),
      confirm: t("openrho.door.remove"),
      danger: true,
      run: () =>
        void work(item.id, async () => {
          const integrationID = item.server?.integrationID

          const copies: string[] = []

          for (const path of item.paths)
            copies.push(
              (await plugins.sdk.api.experimental.config.takeOut({ path, kind: "connector", id: item.id })).copy,
            )

          // Then its sign-in: what is gone must not leave a live token behind.
          const kept = integrationID
            ? await plugins.sdk.api.integration.get({ integrationID }).catch(() => undefined)
            : undefined

          await Promise.all(
            (kept?.data?.connections ?? []).flatMap((entry) =>
              entry.type === "credential"
                ? [plugins.sdk.api.credential.remove({ credentialID: entry.id }).catch(() => undefined)]
                : [],
            ),
          )
          saidGone(language, platform, item.title, copies.at(-1))
        }),
    })

  const silent = (item: Own) =>
    t(item.config?.type === "local" ? "openrho.conn.failed.local" : "openrho.conn.failed", { name: item.title })

  /** What it really answered, for who wants to know. */
  const raw = (item: Own) => {
    const state = item.server?.status

    return !item.off && state?.status === "failed" ? state.error : undefined
  }

  const said = (item: Own) => {
    const state = item.server?.status

    if (item.off) return t("openrho.conn.off")

    if (state?.status === "connected") return t.count("openrho.conn.on", item.server?.tools ?? 0)

    if (state?.status === "needs_auth") return t("openrho.conn.signIn")

    if (state?.status === "failed") return silent(item)

    return t("openrho.conn.starting")
  }

  const composio = apps[0]
  const zapier = apps[1]
  const appsReady = () => runtime.state(composio) === "connected"

  /** Another app, by name: Composio has them all; the six we name have their own pages in the job tabs. */
  const another = (name: string) => {
    if (appsReady()) return chat({ prompt: t("openrho.conn.app.other") })

    setQuestion({
      title: t("openrho.conn.app.title", { name }),
      text: t("openrho.conn.app.text", { name }),
      confirm: t("openrho.conn.app.go"),
      run: () => link(composio),
    })
  }

  /** Written into OpenRho's own settings; its tools ask before they do something, like every new connector's. */
  const saveOwn = async (id: string, config: NonNullable<Own["config"]>) => {
    await plugins.sdk.api.experimental.config.save({ entry: { kind: "connector", id, config } })
    await plugins.sdk.api.experimental.mcp.may({ server: id, may: "ask" })
  }

  /** One bundled connector from the search: saved and started here, as the job tab's own page would. */
  const pick = (item: Listing) => {
    const sheet = addSheet(item)
    const kind = kindOf(item)

    setQuestion({
      title: sheet.title,
      text: kind === "local" ? t("openrho.conn.local") : sheet.text,
      confirm: kind === "steps" ? sheet.confirm : t("openrho.conn.add.yes"),
      run: () => {
        if (kind === "steps") return platform.openExternal(item.source)

        if (kind === "hosted") return link(hostedApp(item))
        const id = `market-${item.id}`

        setLinking(
          connecting(
            item.name,
            id,
            () => saveOwn(id, { type: "local", command: ["npx", "-y", `${item.package}@${item.version}`] }),
            false,
          ),
        )
      },
    })
  }

  const named = () =>
    yourApps.filter((app) => fits(app.name, app.asks, t(`openrho.apps.${app.slug}`), "composio zapier apps"))

  return (
    <Show when={!agents()} fallback={<OtherAgents back={() => setAgents(false)} />}>
      <Page wide>
        {props.header}
        <div class="or-row or-nowrap">
          <Find label={t("openrho.conn.find")} value={query()} onInput={setQuery} />
          <Button kind="primary" onClick={() => setOwn(true)}>
            <Glyph name="plus" small />
            {t("openrho.conn.own")}
          </Button>
          <Button kind="plain" onClick={() => setAgents(true)}>
            {t("openrho.market.jobs.others")}
          </Button>
        </div>
        <p class="or-lead">{t("openrho.market.jobs.more.line")}</p>
        <Show when={runtime.error()}>{(text) => <Failed text={text()} onRetry={() => runtime.retry()} />}</Show>
        <Show when={runtime.ready()} fallback={<Loading rows={3} />}>
          <Show when={shown().length || !browsing()}>
            <Section label={t("openrho.conn.yours")}>
              <Show when={shown().length} fallback={<p class="rb-note">{t("openrho.conn.yours.none")}</p>}>
                <div class="or-two">
                  <For each={shown().map((item) => item.id)}>
                    {(id) => (
                      <Show when={shown().find((item) => item.id === id)}>
                        {(item) => (
                          <Tile
                            icon={<Logo name={item().title} />}
                            title={item().title}
                            detail={said(item())}
                            bad={raw(item()) !== undefined}
                            under={
                              <Show when={raw(item())}>
                                {(text) => (
                                  <>
                                    <span class="or-row">
                                      <Button small busy={busy() === id} onClick={() => void test(item())}>
                                        {t("openrho.conn.again")}
                                      </Button>
                                      <Button
                                        kind="plain"
                                        small
                                        onClick={() => setDetails((now) => (now === id ? undefined : id))}
                                      >
                                        {t("openrho.conn.details")}
                                      </Button>
                                    </span>
                                    <Show when={details() === id}>
                                      <code class="or-raw">{text()}</code>
                                    </Show>
                                  </>
                                )}
                              </Show>
                            }
                            end={
                              <>
                                <Show when={!item().off}>
                                  <Choose
                                    label={t("openrho.conn.may", { name: item().title })}
                                    value={may(item())}
                                    options={choices(may(item())).map((value) => ({
                                      value,
                                      label: t(`openrho.conn.may.${value}`),
                                    }))}
                                    disabled={busy() !== undefined}
                                    onChange={(next) => next !== "reads" && void choose(item(), next)}
                                  />
                                </Show>
                                <Show
                                  when={!item().off && item().server?.status.status === "needs_auth"}
                                  fallback={
                                    <Toggle
                                      on={!item().off}
                                      label={item().title}
                                      disabled={busy() !== undefined}
                                      onChange={(next) => void turn(item(), next)}
                                    />
                                  }
                                >
                                  <Button small onClick={() => signIn(item())}>
                                    {t("openrho.signIn.short")}
                                  </Button>
                                </Show>
                                <Menu
                                  label={t("openrho.conn.more", { name: item().title })}
                                  items={[
                                    { label: t("openrho.conn.test"), run: () => void test(item()) },
                                    ...(!item().off && item().server?.status.status === "needs_auth"
                                      ? [{ label: t("openrho.keys.off"), run: () => void turn(item(), false) }]
                                      : []),
                                    ...(item().paths.length
                                      ? [
                                          {
                                            label: t("openrho.door.remove"),
                                            danger: true,
                                            run: () => remove(item()),
                                          },
                                        ]
                                      : []),
                                  ]}
                                />
                              </>
                            }
                          />
                        )}
                      </Show>
                    )}
                  </For>
                </div>
                <p class="rb-note">{t("openrho.conn.may.note")}</p>
              </Show>
            </Section>
          </Show>
        </Show>
        <Show when={!topic() && (!browsing() || named().length)}>
          <Section label={t("openrho.conn.apps")}>
            <p class="rb-note">{t("openrho.apps.lead")}</p>
            <Show when={runtime.apps.error()}>
              {(text) => (
                <p class="or-bad" role="alert">
                  {text()}
                </p>
              )}
            </Show>
            <div class="or-two">
              <For each={named()}>
                {(app) => (
                  <AppCard
                    app={app}
                    state={runtime.apps.state(app)}
                    signedIn={appsReady()}
                    busy={!runtime.ready() || !!runtime.busy()}
                    connect={() => runtime.apps.connect(app)}
                    reopen={() => runtime.apps.reopen(app)}
                    cancel={() => runtime.apps.cancel(app)}
                    disconnect={() => runtime.apps.disconnect(app)}
                    use={() => chat({ prompt: t("openrho.conn.app.ask", { name: app.name }) })}
                  />
                )}
              </For>
            </div>
            <div class="or-row">
              <Button small disabled={!runtime.ready()} onClick={() => another(t("openrho.conn.app.yours"))}>
                {t("openrho.conn.app.find")}
              </Button>
              <Show when={!has(zapier.server)}>
                <Button kind="plain" small disabled={!runtime.ready()} onClick={() => link(zapier)}>
                  {t("openrho.conn.zapier")}
                </Button>
              </Show>
            </div>
            <p class="rb-note">{t("openrho.conn.apps.note")}</p>
          </Section>
        </Show>
        <Show when={!topic() && !!query().trim() && picked().length}>
          <Section label={t("openrho.conn.picked")}>
            <div class="or-two">
              <For each={picked()}>
                {(item) => (
                  <Tile
                    icon={<Logo name={item.name} />}
                    title={item.name}
                    detail={item.line}
                    end={
                      <Button
                        small
                        label={t("openrho.conn.add", { name: item.name })}
                        disabled={!runtime.ready()}
                        onClick={() => pick(item)}
                      >
                        {t("openrho.conn.add.yes")}
                      </Button>
                    }
                  />
                )}
              </For>
            </div>
          </Section>
        </Show>
        <Show when={!browsing()}>
          <YourPlugins />
        </Show>
        <PublicList
          query={query()}
          topic={topic()}
          choose={setTopic}
          has={has}
          ready={runtime.ready()}
          add={(entry) => {
            const sheet = addPublicSheet(entry)
            setQuestion({ ...sheet, confirm: t("openrho.conn.add.yes"), run: () => link(fromPublic(entry)) })
          }}
        />
        <p class="rb-note or-market-note">
          {t("openrho.market.marks")} {t("openrho.market.marks.drive")}
        </p>
      </Page>
      <Show when={own()}>
        <OwnConnector
          plugins={plugins}
          taken={(id) => has(id) || id === connector.server}
          onClose={() => setOwn(false)}
          add={(name, id, config) => {
            setOwn(false)
            setLinking(connecting(name, id, () => saveOwn(id, config), false))
          }}
        />
      </Show>
      <Show when={question()} keyed>
        {(asked) => (
          <Sheet title={asked.title} onClose={() => setQuestion(undefined)}>
            <p>{asked.text}</p>
            <div class="or-row">
              <span class="rb-grow" />
              <Button onClick={() => setQuestion(undefined)}>{t("openrho.moment.cancel")}</Button>
              <Button
                kind={asked.danger ? "danger" : "primary"}
                onClick={() => {
                  setQuestion(undefined)
                  asked.run()
                }}
              >
                {asked.confirm}
              </Button>
            </div>
          </Sheet>
        )}
      </Show>
      <Show when={linking()} keyed>
        {(what) => (
          <ConnectingSheet
            what={what}
            onDone={() => setLinking(undefined)}
            onClose={() => {
              setLinking(undefined)
              void plugins.reload()
            }}
          />
        )}
      </Show>
    </Show>
  )
}

/** Everybody else's: the official registry, from our daily copy of it. */
function PublicList(props: {
  query: string
  topic: string | undefined
  choose: (topic: string | undefined) => void
  has: (server: string) => boolean
  ready: boolean
  add: (entry: PublicEntry) => void
}) {
  const t = useT()
  const language = useLanguage()
  const [found, setFound] = createSignal<Found>()
  const [state, setState] = createSignal<"asking" | "there" | "silent">("asking")
  const [unreached, setUnreached] = createSignal<ReturnType<typeof unreachedWords>>()
  const [again, setAgain] = createSignal(0)
  const open = () => !!props.query.trim() || !!props.topic
  let turn = 0

  const load = async (offset: number) => {
    const mine = ++turn
    setState("asking")
    setUnreached(undefined)

    const answer = await findPublic(props.query, props.topic, offset).catch((error: Error) => {
      if (mine === turn) setUnreached(unreachedWords(error))

      return undefined
    })

    if (mine !== turn) return
    setState(answer ? "there" : "silent")

    if (answer)
      setFound((before) => (offset && before ? { ...answer, items: [...before.items, ...answer.items] } : answer))
  }

  createEffect(
    on([() => props.query, () => props.topic, again], ([query]) => {
      turn++
      setFound((before) => before && { ...before, items: [], next: undefined })
      setState("asking")
      const wait = setTimeout(() => void load(0), query ? 300 : 0)
      onCleanup(() => clearTimeout(wait))
    }),
  )

  return (
    <Section label={t("openrho.conn.else")}>
      <span class="or-row" role="group" aria-label={t("openrho.conn.else")}>
        <For each={found()?.categories}>
          {(item) => (
            <button
              type="button"
              class="rb-chip or-chip"
              aria-pressed={props.topic === item.id}
              onClick={() => props.choose(props.topic === item.id ? undefined : item.id)}
            >
              {item.label}
            </button>
          )}
        </For>
      </span>
      <p class="rb-note">
        {found()?.total
          ? t("openrho.conn.else.count", { count: found()!.total!.toLocaleString(language.intl()) })
          : t("openrho.conn.else.note")}
      </p>
      <Show when={open()}>
        <div class="or-two">
          <For each={found()?.items}>
            {(entry) => (
              <Tile
                icon={<Logo name={entry.title} />}
                title={entry.title}
                detail={entry.description || entry.publisher}
                end={
                  <Show
                    when={!props.has(fromPublic(entry).server)}
                    fallback={<Tag tone="green">{t("openrho.conn.added")}</Tag>}
                  >
                    <Button
                      small
                      disabled={!props.ready}
                      label={t("openrho.conn.add", { name: entry.title })}
                      onClick={() => props.add(entry)}
                    >
                      {t("openrho.conn.add.yes")}
                    </Button>
                  </Show>
                }
              />
            )}
          </For>
        </div>
        <Show when={state() === "asking"}>
          <Loading rows={2} />
        </Show>
        <Show when={state() === "there" && !found()?.items.length}>
          <p class="rb-note" role="status">
            {t("openrho.conn.nothing")}
          </p>
        </Show>
        <Show when={state() === "there" && found()?.next !== undefined}>
          <div class="or-row">
            <Button onClick={() => void load(found()!.next!)}>{t("openrho.conn.moreOf")}</Button>
          </div>
        </Show>
      </Show>
      <Show when={state() === "silent"}>
        <Failed text={t(unreached() ?? "openrho.conn.else.silent")} onRetry={() => setAgain((count) => count + 1)} />
      </Show>
    </Section>
  )
}
