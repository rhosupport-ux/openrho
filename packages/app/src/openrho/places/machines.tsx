import type { ServerInfoOutput, ServerPairedOutput } from "@openrho/client/promise"
import { createMemo, createResource, createSignal, For, onCleanup, Show } from "solid-js"
import { createStore } from "solid-js/store"
import { useServerSDK } from "@/runtime/server/client"
import { usePluginServers } from "@/runtime/plugin/servers"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { reach } from "@/runtime/server/reach"
import { useGlobal } from "@/runtime/server/runtime"
import { createServerConnectController } from "@/servers/connect/controller"
import { gigabytes, money } from "@/servers/marketplace/catalog"
import { sessionTitle } from "@/session/title"
import { displayName } from "@openrho/ui/project-avatar"
import { useTabs } from "@/shell/tabs/tabs"
import type { SessionInbox } from "@/shell/titlebar/inbox-model"
import { useDirectoryPicker } from "@/workspaces/selection/picker"
import { onAccountChange, SignInButton } from "../account"
import { goTo, takeWhat } from "../go"
import {
  Back,
  Button,
  Chevron,
  Glyph,
  Line,
  List,
  Loading,
  Menu,
  Page,
  Picture,
  Section,
  Sheet,
  Tag,
  Toggle,
} from "../kit"
import { machineStatus, remoteStatus } from "../panel-model"
import { useOffers } from "../offers"
import { useRhobear } from "../shared"
import { useNewChat } from "../use-folder"
import { useT } from "../use-t"
import { KeyDoorPanel, useKeyDoor } from "./key-door"
import { PairPlace } from "./pair"
import machinesIcon from "../../../vendor/rhobear-design/parts/place-signs/rb-sign-machines.svg"
import spaces from "../../../vendor/rhobear-design/parts/place-signs/rb-sign-servers.svg"

type View = { at: "list" } | { at: "pair" } | { at: "one"; key: ServerConnection.Key }

/** This computer from a phone, the machines this app reaches, and new ones (screens machines, machine, pair, pk-*). */
export function MachinesPlace(props: { inbox: SessionInbox; close: () => void }) {
  const wanted = takeWhat()
  const [view, setView] = createSignal<View>(wanted === "pair" ? { at: "pair" } : { at: "list" })
  const [adding, setAdding] = createSignal(wanted === "add")
  const [naming, setNaming] = createSignal<Changing>()
  const machines = useMachines(props.inbox)
  const list = () => setView({ at: "list" })

  const one = () => {
    const now = view()

    return now.at === "one" ? now.key : undefined
  }

  return (
    <Show when={view().at !== "pair"} fallback={<PairPlace back={list} />}>
      <Page>
        <Show
          when={one()}
          keyed
          fallback={
            <>
              <Phone pair={() => setView({ at: "pair" })} />
              <Yours inbox={props.inbox} open={(key) => setView({ at: "one", key })} />
              <More add={() => setAdding(true)} servers={() => goTo("servers")} />
            </>
          }
        >
          {(key) => <One id={key} inbox={props.inbox} back={list} close={props.close} />}
        </Show>
      </Page>
      <Show when={adding()}>
        <AddMachine
          onClose={(saved) => {
            setAdding(false)

            if (saved) setNaming({ conn: saved, what: "rename" })
          }}
        />
      </Show>
      <ChangeMachine machines={machines} what={naming()} close={() => setNaming(undefined)} />
    </Show>
  )
}

const REMOTE_MS = 3_000

const DEVICES_MS = 5_000

// The server's own names for the phones paired before it told them apart, and for those that may only add keys.
const OLDER = "older"

const ONLY_KEYS = "door:"

type Device = ServerPairedOutput["devices"][number]

/** The phone's half: whether it reaches this computer, the phones that were let in, and the two ways to let one in. */
function Phone(props: { pair: () => void }) {
  const t = useT()
  const rhobear = useRhobear()
  const sdk = useServerSDK()
  const [remote, actions] = createResource(() => rhobear.remote.get())
  const [paired, pairedActions] = createResource(() => sdk.api.server.paired().catch(() => undefined))
  const [door, doorActions] = useKeyDoor()
  const [adding, setAdding] = createSignal(false)
  const [busy, setBusy] = createSignal(false)
  const [failed, setFailed] = createSignal(false)
  const [removing, setRemoving] = createSignal<{ ids: readonly string[]; name?: string }>()
  onAccountChange(() => void actions.refetch())

  const checking = () => {
    const read = remote.latest

    return !!read && remoteStatus(read).key === "openrho.status.checking"
  }

  // The relay takes a moment to answer, and a phone can come in while the page is open. One look at a time.
  const clock = setInterval(() => checking() && !remote.loading && void actions.refetch(), REMOTE_MS)
  const again = setInterval(() => document.hidden || void pairedActions.refetch(), DEVICES_MS)
  onCleanup(() => {
    clearInterval(clock)
    clearInterval(again)
  })

  const change = async (enabled: boolean) => {
    setBusy(true)
    setFailed(false)
    await rhobear.remote.update({ enabled }).then(actions.mutate, () => setFailed(true))
    setBusy(false)
  }

  /** Ends the single chats a terminal put on the phone. The computer as a whole stays as it is. */
  const endChats = async (chats: readonly string[]) => {
    setBusy(true)
    setFailed(false)
    await Promise.all(chats.map((sessionID) => rhobear.remote.chat.update({ sessionID, open: false }))).catch(() =>
      setFailed(true),
    )
    await actions.refetch()
    setBusy(false)
  }

  const detail = () => {
    const read = remote.latest

    if (!read) return t("openrho.phone.reach.text")

    if (read.removed) return t("openrho.remote.removedDetail")

    if (!read.enabled) return t("openrho.remote.offDetail")

    return read.online === false && !checking() ? t("openrho.phone.reach.not") : t("openrho.phone.reach.text")
  }

  const ago = (time: number) => {
    const minutes = Math.max(0, Math.round((Date.now() - time) / 60_000))
    const words = new Intl.RelativeTimeFormat(document.documentElement.lang || "en", { numeric: "auto" })

    if (minutes < 60) return words.format(-minutes, "minute")

    return minutes < 1440
      ? words.format(-Math.round(minutes / 60), "hour")
      : words.format(-Math.round(minutes / 1440), "day")
  }

  const day = (time: number) =>
    new Date(time).toLocaleDateString(document.documentElement.lang || "en", {
      day: "numeric",
      month: "short",
      year: "numeric",
    })

  const older = () => paired.latest?.older
  const devices = () => paired.latest?.devices ?? []

  const kind = (device: Device) =>
    device.id.startsWith(ONLY_KEYS) ? t("openrho.door.can") : device.model !== device.name ? device.model : undefined

  /** What it is, since when, and when it was last here. */
  const about = (device: Device) =>
    [
      kind(device),
      t(kind(device) ? "openrho.phone.paired" : "openrho.phone.pairedOnly", { date: day(device.time.paired) }),
      device.here
        ? undefined
        : device.time.used
          ? t("openrho.phone.used", { time: ago(device.time.used) })
          : t("openrho.phone.unused"),
    ]
      .filter(Boolean)
      .join(", ")

  const everyone = () => [...devices().map((device) => device.id), ...(older() ? [OLDER] : [])]

  /** Nothing where terminals are not that phone's to have, or this computer's server does not know of them yet. */
  const terminalsOf = (id: string, name: string, on: boolean | undefined) => (
    <Show when={on !== undefined}>
      <span class="rb-note" aria-hidden="true">
        {t("openrho.nav.terminals")}
      </span>
      <Toggle
        on={on === true}
        label={t("openrho.phone.terminals", { name })}
        onChange={(next) => void terminals(id, next)}
      />
    </Show>
  )

  const terminals = async (deviceID: string, on: boolean) => {
    setFailed(false)
    await sdk.api.server.pairedTerminals({ deviceID, on }).catch(() => setFailed(true))
    void pairedActions.refetch()
  }

  const unpair = async (ids: readonly string[]) => {
    setRemoving(undefined)
    setFailed(false)
    await Promise.all(ids.map((deviceID) => sdk.api.server.unpair({ deviceID }))).catch(() => setFailed(true))
    void pairedActions.refetch()
    void doorActions.refetch()
  }

  return (
    <Section label={t("openrho.remote.title")}>
      <List>
        <Show
          when={remote.latest !== null}
          fallback={
            <Line
              icon={<Picture src={machinesIcon} />}
              title={t("openrho.remote.switch")}
              detail={t("openrho.phone.reach.out")}
              end={<SignInButton class="rb-btn rb-small" />}
            />
          }
        >
          <Line
            icon={<Picture src={machinesIcon} />}
            title={t("openrho.remote.switch")}
            detail={detail()}
            end={
              <Toggle
                on={remote.latest?.enabled === true}
                disabled={busy() || !remote.latest}
                label={t("openrho.remote.switch")}
                onChange={(enabled) => void change(enabled)}
              />
            }
          />
          <Show when={remote.latest?.chats}>
            {(chats) => (
              <Line
                icon={<Picture src={machinesIcon} />}
                title={
                  chats().length === 1
                    ? t("openrho.remote.chats.one")
                    : t("openrho.remote.chats.other", { count: chats().length })
                }
                detail={t("openrho.remote.chats.text")}
                end={
                  <Button small disabled={busy()} onClick={() => void endChats(chats())}>
                    {t("openrho.remote.chats.end")}
                  </Button>
                }
              />
            )}
          </Show>
        </Show>
      </List>
      <Show when={failed()}>
        <p class="rb-note or-bad" role="alert">
          {t("openrho.remote.removeFailed")}
        </p>
      </Show>
      <div class="or-row">
        <Button kind="primary" onClick={() => props.pair()}>
          <Glyph name="phone" small /> {t("openrho.phone.pair")}
        </Button>
        <Show when={door.latest && !adding()}>
          <Button onClick={() => setAdding(true)}>{t("openrho.door.open")}</Button>
        </Show>
      </div>
      <Show when={adding()}>
        <KeyDoorPanel close={() => setAdding(false)} changed={() => void doorActions.refetch()} />
      </Show>
      <div class="or-row">
        <span class="rb-label rb-grow">{t("openrho.phone.all")}</span>
        <Show when={everyone().length > 1}>
          <Button kind="plain-danger" small onClick={() => setRemoving({ ids: everyone() })}>
            {t("openrho.phone.removeAll")}
          </Button>
        </Show>
      </div>
      <Show when={paired.latest && !everyone().length}>
        <p class="rb-note">{t("openrho.phone.none")}</p>
      </Show>
      <Show when={everyone().length}>
        <List label={t("openrho.phone.all")}>
          <For each={devices()}>
            {(device) => (
              <Line
                icon={<Glyph name={device.id.startsWith(ONLY_KEYS) ? "key" : "phone"} />}
                title={device.name}
                detail={about(device)}
                end={
                  <>
                    <Show when={device.here}>
                      <Tag tone="green">{t("openrho.phone.here")}</Tag>
                    </Show>
                    {terminalsOf(device.id, device.name, device.terminals)}
                    <Button small onClick={() => setRemoving({ ids: [device.id], name: device.name })}>
                      {t("openrho.door.remove")}
                    </Button>
                  </>
                }
              />
            )}
          </For>
          <Show when={older()}>
            <Line
              icon={<Glyph name="phone" />}
              title={t(older()?.used === undefined ? "openrho.phone.older.unseen" : "openrho.phone.older")}
              detail={t(older()?.used === undefined ? "openrho.phone.older.unseen.text" : "openrho.phone.older.text")}
              end={
                <>
                  {terminalsOf(OLDER, t("openrho.phone.older"), older()?.terminals)}
                  <Button small onClick={() => setRemoving({ ids: [OLDER], name: t("openrho.phone.older") })}>
                    {t("openrho.door.remove")}
                  </Button>
                </>
              }
            />
          </Show>
        </List>
        <Show when={older()?.terminals !== undefined || devices().some((device) => device.terminals !== undefined)}>
          <p class="rb-note">{t("openrho.phone.terminals.text")}</p>
        </Show>
      </Show>
      <Show when={removing()} keyed>
        {(chosen) => (
          <Sheet
            title={
              chosen.name
                ? t("openrho.phone.remove", { name: chosen.name })
                : t("openrho.phone.removeAll.ask", { count: chosen.ids.length })
            }
            onClose={() => setRemoving(undefined)}
          >
            <p>{t("openrho.phone.remove.text")}</p>
            <div class="or-row">
              <span class="rb-grow" />
              <Button onClick={() => setRemoving(undefined)}>{t("openrho.moment.cancel")}</Button>
              <Button kind="danger" onClick={() => void unpair(chosen.ids)}>
                {t(chosen.name ? "openrho.door.remove" : "openrho.phone.removeAll")}
              </Button>
            </div>
          </Sheet>
        )}
      </Show>
    </Section>
  )
}

function useMachines(inbox: SessionInbox) {
  const t = useT()
  const registry = useServers()
  const global = useGlobal()
  const tabs = useTabs()
  const plugins = usePluginServers()

  /** Out of the list here; the machine itself, and its chats, stay as they are. */
  const remove = (key: ServerConnection.Key) => {
    tabs.removeServer(key)
    const source = plugins.entries().find((item) => item.key === key)

    if (source) return void source.entry.remove?.()
    registry.remove(key)
  }

  return {
    registry,
    global,
    remove,
    canRename: (conn: ServerConnection.Any) => conn.type === "http" && registry.canRemove(ServerConnection.key(conn)),
    canRemove: (conn: ServerConnection.Any) =>
      registry.canRemove(ServerConnection.key(conn)) ||
      !!plugins.entries().find((item) => item.key === ServerConnection.key(conn))?.entry.remove,
    rename: (conn: ServerConnection.Any, name: string) => {
      if (conn.type === "http") registry.add({ ...conn, displayName: name })
    },
    health: (conn: ServerConnection.Any) => global.servers.health[ServerConnection.key(conn)],
    chats: (conn: ServerConnection.Any) =>
      inbox.entries().filter((entry) => entry.server === ServerConnection.key(conn)),
    icon: (conn: ServerConnection.Any) => (registry.current(conn) ? machinesIcon : spaces),
    // Until somebody names it, a machine goes by the name the computer has for itself; an address says nothing.
    name: (conn: ServerConnection.Any) => {
      if (registry.current(conn)) return t("openrho.machines.this")
      const health = global.servers.health[ServerConnection.key(conn)]

      return conn.displayName || (health?.type === "healthy" && health.hostname) || registry.label(conn)
    },
  }
}

function Yours(props: { inbox: SessionInbox; open: (key: ServerConnection.Key) => void }) {
  const t = useT()
  const machines = useMachines(props.inbox)
  const { registry, global, health, chats, icon, name } = machines
  const [changing, setChanging] = createSignal<Changing>()
  const [asking, setAsking] = createSignal(false)
  const off = () => registry.list.some((conn) => health(conn)?.type !== "healthy")

  const again = async () => {
    setAsking(true)
    await global.servers.retry().catch(() => undefined)
    setAsking(false)
  }

  return (
    <Section
      label={t("openrho.machines.all")}
      more={
        <Show when={registry.hydrated() && off()}>
          <Button kind="plain" small busy={asking()} onClick={() => void again()}>
            {t("openrho.machines.again")}
          </Button>
        </Show>
      }
    >
      <Show when={registry.hydrated()} fallback={<Loading rows={2} />}>
        <List>
          <For each={registry.list}>
            {(conn) => (
              <Line
                icon={<Picture src={icon(conn)} />}
                title={name(conn)}
                detail={t.count("openrho.machines.chats", chats(conn).length)}
                onOpen={() => props.open(ServerConnection.key(conn))}
                end={
                  <>
                    <State conn={conn} />
                    <Show when={machines.canRemove(conn)}>
                      <Menu
                        label={t("openrho.machines.more", { name: name(conn) })}
                        items={[
                          ...(machines.canRename(conn)
                            ? [
                                {
                                  label: t("openrho.machines.rename"),
                                  run: () => setChanging({ conn, what: "rename" } as const),
                                },
                              ]
                            : []),
                          {
                            label: t("openrho.door.remove"),
                            danger: true,
                            run: () => setChanging({ conn, what: "remove" } as const),
                          },
                        ]}
                      />
                    </Show>
                    <Chevron />
                  </>
                }
              />
            )}
          </For>
        </List>
      </Show>
      <ChangeMachine machines={machines} what={changing()} close={() => setChanging(undefined)} />
    </Section>
  )

  function State(at: { conn: ServerConnection.Any }) {
    return <MachineTag health={health(at.conn)} />
  }
}

type Changing = { readonly conn: ServerConnection.Any; readonly what: "rename" | "remove" }

/** Its name here, or out of the list. */
function ChangeMachine(props: {
  machines: ReturnType<typeof useMachines>
  what: Changing | undefined
  close: () => void
  gone?: () => void
}) {
  const t = useT()
  let field!: HTMLInputElement
  let typed = false

  return (
    <Show when={props.what} keyed>
      {({ conn, what }) => (
        <Show
          when={what === "rename"}
          fallback={
            <Sheet title={t("openrho.phone.remove", { name: props.machines.name(conn) })} onClose={props.close}>
              <p>{t("openrho.machines.remove.text")}</p>
              <div class="or-row">
                <span class="rb-grow" />
                <Button onClick={props.close}>{t("openrho.moment.cancel")}</Button>
                <Button
                  kind="danger"
                  onClick={() => {
                    props.close()
                    props.gone?.()
                    props.machines.remove(ServerConnection.key(conn))
                  }}
                >
                  {t("openrho.door.remove")}
                </Button>
              </div>
            </Sheet>
          }
        >
          <Sheet title={t("openrho.machines.rename.ask")} onClose={props.close}>
            <form
              class="or-form"
              onSubmit={(event) => {
                event.preventDefault()
                const name = field.value.trim()

                if (name) props.machines.rename(conn, name)
                props.close()
              }}
            >
              <input
                ref={field}
                class="rb-input"
                aria-label={t("openrho.machines.rename.ask")}
                // Its own name comes with its first answer, a moment after it is added.
                value={typed ? field.value : props.machines.name(conn)}
                onInput={() => (typed = true)}
                maxLength={60}
              />
              <div class="or-row">
                <span class="rb-grow" />
                <Button onClick={props.close}>{t("openrho.moment.cancel")}</Button>
                <Button kind="primary" type="submit">
                  {t("openrho.machines.rename.save")}
                </Button>
              </div>
            </form>
          </Sheet>
        </Show>
      )}
    </Show>
  )
}

function MachineTag(props: { health: Parameters<typeof machineStatus>[0] }) {
  const t = useT()
  const status = () => machineStatus(props.health)
  const tone = () => (props.health?.type === "healthy" ? ("green" as const) : undefined)

  return <Tag tone={tone()}>{t(status().key)}</Tag>
}

function More(props: { add: () => void; servers: () => void }) {
  const t = useT()
  const [offers] = useOffers()
  const cheapest = () => (offers.error ? undefined : offers.latest?.[0])

  return (
    <div class="or-half">
      <button type="button" class="or-card or-press" onClick={() => props.add()}>
        <Picture src={machinesIcon} />
        <h3>{t("openrho.machines.connect")}</h3>
        <p>{t("openrho.machines.connect.text")}</p>
      </button>
      <button type="button" class="or-card or-press" onClick={() => props.servers()}>
        <Picture src={spaces} />
        <h3>{t("openrho.machines.rent")}</h3>
        <p>
          <Show when={cheapest()} fallback={t("openrho.machines.rent.text")}>
            {(offer) => t("openrho.machines.rent.from", { price: money(offer().priceMonthly) })}
          </Show>
        </p>
      </button>
    </div>
  )
}

function One(props: { id: ServerConnection.Key; inbox: SessionInbox; back: () => void; close: () => void }) {
  const t = useT()
  const sdk = useServerSDK()
  const global = useGlobal()
  const pick = useDirectoryPicker()
  const tabs = useTabs()
  const start = useNewChat(() => props.close())
  const machines = useMachines(props.inbox)
  const { registry, health, chats, icon, name } = machines
  const conn = createMemo(() => registry.list.find((item) => ServerConnection.key(item) === props.id))
  const here = () => !!conn() && registry.current(conn()!)
  const [changing, setChanging] = createSignal<Changing>()

  const [local] = createResource(here, (on) =>
    on ? sdk.api.experimental.localModel.get().catch(() => undefined) : undefined,
  )

  // How that computer is doing, asked of its own address while this page is open and in sight. `answered` without
  // `health` is an OpenRho there that predates it; no answer at all shows nothing rather than old numbers.
  const [seen, setSeen] = createStore<{ answered: boolean; health?: ServerInfoOutput["health"] }>({ answered: false })

  // One question at a time: a busy computer may take longer to answer than the five seconds between questions.
  let open = false

  const ask = () => {
    if (open || document.visibilityState !== "visible") return
    const sdk = global.serverCtx(props.id)?.sdk

    if (!sdk) return
    open = true
    void sdk.api.server
      .info({ signal: AbortSignal.timeout(30_000) })
      .then(
        (info) => setSeen({ answered: true, health: info.health }),
        () => setSeen({ answered: false, health: undefined }),
      )
      .finally(() => {
        open = false
      })
  }

  ask()
  const asking = setInterval(ask, 5_000)
  onCleanup(() => clearInterval(asking))

  const free = (of: { total: number; free: number }) =>
    t("openrho.machines.free", {
      free: gigabytes(Math.round(of.free / 1024 ** 3)),
      total: gigabytes(Math.round(of.total / 1024 ** 3)),
    })

  const [picking, setPicking] = createSignal(false)

  /** What a computer opened through the account's door has worked in, the last one first. */
  const projects = () => {
    const known = global.serverCtx(props.id)?.projects
    const last = known?.last()

    return (known?.unique() ?? []).toSorted(
      (a, b) => Number(b.worktree === last?.worktree) - Number(a.worktree === last?.worktree),
    )
  }

  const begin = (directory: string) => {
    global.serverCtx(props.id)?.projects.touch(directory)
    void tabs.newDraft({ server: props.id, directory })
    props.close()
  }

  const version = () => {
    const now = conn() && health(conn()!)

    return now?.type === "healthy" ? now.version : undefined
  }

  const address = () => {
    const now = conn()

    return now?.type === "http" && !here() ? now.http.url : undefined
  }

  return (
    <Show when={conn()} fallback={<Back to={t("openrho.panel.machines")} onClick={props.back} />}>
      {(now) => (
        <>
          <Back to={t("openrho.panel.machines")} onClick={props.back} />
          <div class="or-head">
            <Picture src={icon(now())} />
            <span class="rb-grow">
              <h2>{name(now())}</h2>
              <small>{here() ? registry.label(now()) : t("openrho.machines.yoursOne")}</small>
            </span>
            <Show when={seen.health}>
              <Tag>
                {t(
                  chats(now()).some((entry) => entry.status === "working")
                    ? "openrho.machines.atWork"
                    : "openrho.machines.quiet",
                )}
              </Tag>
            </Show>
            <MachineTag health={health(now())} />
          </div>
          <div class="or-row">
            <Button
              kind="primary"
              onClick={() => {
                if (here()) return start()

                // A computer opened through the account's door offers its own projects, not a picker over its disk.
                if (!reach(props.id).worktrees) {
                  const known = projects()

                  // One is no choice. None, or several: the sheet says so, or asks.
                  if (known.length === 1) return begin(known[0].worktree)

                  return setPicking(true)
                }

                pick({
                  server: now(),
                  title: t("openrho.machines.folder"),
                  onSelect: (directory) => {
                    const picked = Array.isArray(directory) ? directory[0] : directory

                    if (!picked) return
                    void tabs.newDraft({ server: props.id, directory: picked })
                    props.close()
                  },
                })
              }}
            >
              {t("openrho.machines.chatHere")}
            </Button>
            <Show when={machines.canRename(now())}>
              <Button onClick={() => setChanging({ conn: now(), what: "rename" })}>
                {t("openrho.machines.rename")}
              </Button>
            </Show>
            <Show when={machines.canRemove(now())}>
              <Button kind="danger" onClick={() => setChanging({ conn: now(), what: "remove" })}>
                {t("openrho.door.remove")}
              </Button>
            </Show>
          </div>
          <Show when={picking()}>
            <Sheet title={t("openrho.machines.folder")} onClose={() => setPicking(false)}>
              <Show when={projects().length} fallback={<p>{t("openrho.machines.noFolder", { name: name(now()) })}</p>}>
                <List>
                  <For each={projects()}>
                    {(project) => (
                      <Line
                        icon={<Glyph name="folder" />}
                        title={displayName(project)}
                        detail={project.worktree}
                        onOpen={() => begin(project.worktree)}
                        end={<Chevron />}
                      />
                    )}
                  </For>
                </List>
              </Show>
            </Sheet>
          </Show>
          <Section label={t("openrho.machines.itsChats")}>
            <Show when={chats(now()).length} fallback={<p class="rb-note">{t("openrho.machines.noChats")}</p>}>
              <List>
                <For each={chats(now())}>
                  {(entry) => (
                    <Line
                      icon={<Glyph name="chat" />}
                      title={sessionTitle(entry.session.title) || t("openrho.untitled")}
                      onOpen={() => {
                        props.close()
                        props.inbox.open(entry)
                      }}
                      end={
                        <>
                          <Show when={entry.status === "working"}>
                            <Tag tone="violet">{t("openrho.machines.atWork")}</Tag>
                          </Show>
                          <Chevron />
                        </>
                      }
                    />
                  )}
                </For>
              </List>
            </Show>
          </Section>
          <Section label={t("openrho.machines.what")}>
            <div class="or-card">
              <Show when={address()}>
                {(url) => (
                  <div class="rb-kv">
                    <span>{t("openrho.own.address")}</span>
                    <b class="rb-mono rb-ell">{url()}</b>
                  </div>
                )}
              </Show>
              <Show
                when={seen.health}
                fallback={
                  <Show when={local.latest?.memory}>
                    {(memory) => (
                      <div class="rb-kv">
                        <span>{t("openrho.machines.memory")}</span>
                        <b>{gigabytes(Math.round(memory() / 1024 ** 3))}</b>
                      </div>
                    )}
                  </Show>
                }
              >
                {(reading) => (
                  <>
                    <div class="rb-kv">
                      <span>{t("openrho.machines.processor")}</span>
                      <b>
                        {reading().cpu.busy === undefined
                          ? t("openrho.machines.cores", { cores: reading().cpu.cores })
                          : t("openrho.machines.busy", {
                              percent: Math.round(reading().cpu.busy! * 100),
                              cores: reading().cpu.cores,
                            })}
                      </b>
                    </div>
                    <div class="rb-kv">
                      <span>{t("openrho.machines.memory")}</span>
                      <b>
                        {free(reading().memory)}
                        <Show when={reading().memory.free < reading().memory.total / 10}>
                          {" "}
                          <Tag tone="amber">{t("openrho.machines.low")}</Tag>
                        </Show>
                      </b>
                    </div>
                    <Show when={reading().disk}>
                      {(disk) => (
                        <div class="rb-kv">
                          <span>{t("openrho.machines.disk")}</span>
                          <b>
                            {free(disk())}
                            <Show when={disk().free < disk().total / 10}>
                              {" "}
                              <Tag tone="amber">{t("openrho.machines.low")}</Tag>
                            </Show>
                          </b>
                        </div>
                      )}
                    </Show>
                  </>
                )}
              </Show>
              <div class="rb-kv">
                <span>OpenRho</span>
                <b>{version() ?? t("openrho.machines.unknown")}</b>
              </div>
            </div>
            <Show when={seen.answered && !seen.health}>
              <p class="rb-note">{t("openrho.machines.updateToSee")}</p>
            </Show>
          </Section>
          <ChangeMachine machines={machines} what={changing()} close={() => setChanging(undefined)} gone={props.back} />
        </>
      )}
    </Show>
  )
}

/** Another computer with OpenRho, by the link it shows or by its address (screens machine-add, machine-pass). */
function AddMachine(props: { onClose: (saved?: ServerConnection.Any) => void }) {
  const t = useT()
  const tabs = useTabs()

  const form = createServerConnectController({
    surface: "dialog",
    target: { kind: "add" },
    removeTabs: (key) => tabs.removeServer(key),
    onClose: (saved) => props.onClose(saved),
  })

  const view = form.view
  const link = () => view().draft.method === "link"

  return (
    <Sheet title={t(link() ? "openrho.machines.connect" : "openrho.machines.address")} onClose={() => props.onClose()}>
      <form
        class="or-form"
        onSubmit={(event) => {
          event.preventDefault()
          form.dispatch({ type: "submitted" })
        }}
      >
        <Show
          when={link()}
          fallback={
            <>
              <label>
                {t("openrho.machines.its")}
                <input
                  class="rb-input"
                  spellcheck={false}
                  placeholder="http://192.168.1.20:4096"
                  value={view().draft.url}
                  disabled={view().disabled}
                  onInput={(event) =>
                    form.dispatch({ type: "field.changed", field: "url", value: event.currentTarget.value })
                  }
                />
              </label>
              <label>
                {t("openrho.machines.password")}
                <input
                  class="rb-input"
                  type="password"
                  autocomplete="off"
                  placeholder={t("openrho.machines.password.hint")}
                  value={view().draft.password}
                  disabled={view().disabled}
                  onInput={(event) =>
                    form.dispatch({ type: "field.changed", field: "password", value: event.currentTarget.value })
                  }
                />
              </label>
            </>
          }
        >
          <label>
            {t("openrho.machines.link")}
            <input
              class="rb-input"
              spellcheck={false}
              placeholder="http://192.168.1.20:4096/auth/connect/…"
              value={view().draft.link}
              disabled={view().disabled}
              onInput={(event) =>
                form.dispatch({ type: "field.changed", field: "link", value: event.currentTarget.value })
              }
            />
          </label>
          <p class="rb-note">{t("openrho.machines.link.note")}</p>
        </Show>
        <Show when={view().error}>
          <p class="rb-note or-bad" role="alert">
            {view().error}
          </p>
        </Show>
        <div class="or-row">
          <button
            type="button"
            class="rb-btn rb-plain rb-small rb-link"
            disabled={view().disabled}
            onClick={() => form.dispatch({ type: "method.changed", method: link() ? "password" : "link" })}
          >
            {t(link() ? "openrho.machines.noLink" : "openrho.machines.haveLink")}
          </button>
          <span class="rb-grow" />
          <Button onClick={() => props.onClose()}>{t("openrho.moment.cancel")}</Button>
          <Button kind="primary" type="submit" busy={view().busy} disabled={!view().canSubmit && !view().busy}>
            {t(view().busy ? "openrho.machines.connecting" : "openrho.machines.connectNow")}
          </Button>
        </div>
      </form>
    </Sheet>
  )
}
