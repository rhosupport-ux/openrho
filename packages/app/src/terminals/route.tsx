import { createMediaQuery } from "@solid-primitives/media"
import { Key } from "@solid-primitives/keyed"
import { Schema } from "effect"
import {
  createEffect,
  createMemo,
  createSignal,
  Index,
  on,
  For,
  onCleanup,
  onMount,
  Show,
  untrack,
  type Accessor,
  type JSX,
} from "solid-js"
import { createStore } from "solid-js/store"
import { Button, Glyph, Menu, Sheet, Toggle } from "@/openrho/kit"
import { planWords } from "@/openrho/live-agents"
import { StateSymbol } from "@/openrho/state-symbol"
import { useT } from "@/openrho/use-t"
import { useLanguage } from "@/runtime/i18n/language"
import { Persist, persisted } from "@/runtime/persistence/storage"
import { PluginSlot } from "@/runtime/plugin/render"
import { formatServerError } from "@/runtime/server/errors"
import { useCommand } from "@/shell/commands/command"
import { showToast } from "@/shell/notifications/toast"
import { answered, askedTerminal } from "./commands"
import {
  COUNTS,
  first,
  found,
  hostOf,
  kept,
  naming,
  openNamed,
  nextWaiting,
  planOf,
  put,
  seen,
  sorted,
  strangeHost,
  title,
  waits,
  type Count,
  type Entry,
  type Places,
  type Tile,
} from "./model"
import { createTerminals, type TerminalSource } from "./source"
import "./terminals.css"

const Saved = Schema.Struct({
  count: Schema.mutableKey(Schema.Literals(COUNTS)),
  /** What stands where, by computer and terminal; an empty one is free. Undefined: nothing was ever chosen. */
  places: Schema.mutableKey(Schema.optional(Schema.Array(Schema.String))),
  list: Schema.mutableKey(Schema.Boolean),
  plans: Schema.mutableKey(Schema.Boolean),
})

type Failure = Parameters<typeof formatServerError>[0]

const NEXT = "terminals.next"

const SIGN = { needs_you: "needs-you", working: "works", quiet: "sleeps", done: "done", stopped: "broke-off" } as const

/** Every terminal of the person, one to six at once. The terminals are ghostty as it is; ours is only what is around. */
export function TerminalsScreen() {
  const t = useT()
  const language = useLanguage()
  const command = useCommand()
  const narrow = createMediaQuery("(max-width: 767px)")
  const [saved, setSaved] = persisted(Persist.global("terminals"), Saved, { count: 1, list: true, plans: false })
  const source = createTerminals({ plans: () => saved.plans })
  const [view, setView] = createStore<{ focused: number; making?: "new" | Entry; ending?: Entry }>({ focused: 0 })
  let grid!: HTMLDivElement
  const fail = (error: Failure) => showToast({ variant: "error", title: formatServerError(error) })

  const count = (): Count => (narrow() ? 1 : saved.count)
  const entries = createMemo(() => sorted(source.entries()))
  const places = createMemo((): Places => (saved.places ?? []).map((key) => key || undefined))
  const shown = createMemo(() => seen(places(), count()))
  const waiting = createMemo(() => entries().filter(waits).length)

  const setPlaces = (next: Places) =>
    setSaved(
      "places",
      next.map((key) => key ?? ""),
    )

  // Once, when the lists are here. Nothing chosen yet: who needs the person, then who works. Else what was there last
  // time, without what is gone. Later nothing leaves its place by itself: the last screen of one that ended is worth reading.
  const [ready, setReady] = createSignal(false)
  createEffect(() => {
    if (ready() || source.loading()) return
    untrack(() => {
      const chosen = kept(places(), source.entries(), source.answered())

      if (chosen.some(Boolean)) setPlaces(chosen)
      else if (saved.places === undefined || source.entries().length) setPlaces(first(source.entries(), count()))
    })
    setReady(true)
  })

  const focus = (at: number) => {
    setView("focused", at)
    queueMicrotask(() =>
      grid.querySelector<HTMLElement>(`[data-place="${at}"] textarea`)?.focus({ preventScroll: true }),
    )
  }

  const open = (entry: Entry) => {
    if (!entry.idle) return show(entry.key)

    if (entry.away) return void showToast({ variant: "error", title: awayWords(t, source, entry.server) ?? "" })
    // Started first: a name for a tmux window becomes that window.
    void source
      .api(entry.server)
      ?.open({ name: entry.tile.name })
      .then((tile) => source.again(entry.server).then(() => show(`${entry.server}\0${tile.key}`)))
      .catch(fail)
  }

  const show = (key: string) => {
    const next = put(places(), count(), key, Math.min(view.focused, count() - 1))
    setPlaces(next.places)

    if (narrow()) setSaved("list", false)
    focus(next.focused)
  }

  const next = () => {
    const entry = nextWaiting(entries(), shown()[view.focused])

    if (entry) open(entry)
  }

  createEffect(() => {
    const asked = askedTerminal()

    if (asked === "list") {
      answered()

      return setSaved("list", true)
    }

    if (!asked || source.loading()) return
    const entry = source.entries().find((entry) => entry.server === asked.server && entry.tile.name === asked.name)
    answered()

    if (entry) untrack(() => open(entry))
  })

  command.register("terminals", () => [
    {
      id: NEXT,
      title: t("openrho.terminals.next"),
      category: language.t("command.category.terminal"),
      keybind: "mod+shift+j",
      editable: true,
      onSelect: next,
    },
    {
      id: "terminals.list",
      title: t(saved.list ? "openrho.terminals.list.hide" : "openrho.terminals.list.show"),
      category: language.t("command.category.terminal"),
      keybind: "mod+shift+h",
      editable: true,
      onSelect: () => setSaved("list", !saved.list),
    },
  ])

  /** Out of its place. A view of a tmux window is closed with it; the window and its program go on. */
  const leave = (at: number, entry: Entry | undefined) => {
    setPlaces(places().map((key, index) => (index === at ? undefined : key)))

    if (entry?.tile.tmux && entry.tile.id && entry.tile.phones.length === 0)
      void source
        .api(entry.server)
        ?.stop({ id: entry.tile.id })
        .catch(() => {})
  }

  const end = async (entry: Entry) => {
    const api = source.api(entry.server)

    if (!api) return
    // One of tmux that is not open here has no number yet; opening it gives one.
    const id = entry.tile.id ?? (await api.open(target(entry.tile))).id

    if (id) await api.stop({ id, end: true })
    await source.again(entry.server)
  }

  return (
    <div data-slot="terminals" data-theme="night" class="or-terms" classList={{ "or-terms-list": saved.list }}>
      <Show when={saved.list}>
        <TerminalList
          source={source}
          entries={entries()}
          shown={shown()}
          open={open}
          make={(what) => setView("making", what)}
          end={(entry) => setView("ending", entry)}
          fail={fail}
        >
          <div class="or-terms-foot">
            <Show when={waiting()}>
              <button type="button" class="or-terms-next" onClick={next}>
                <StateSymbol state="needs-you" size={14} />
                <span>{t.count("openrho.terminals.waiting", waiting())}</span>
                <kbd>{command.keybindParts(NEXT).join(" ")}</kbd>
              </button>
            </Show>
            <Show when={!narrow()}>
              <div class="rb-seg" role="group" aria-label={t("openrho.terminals.count")}>
                <For each={COUNTS}>
                  {(value) => (
                    <button
                      type="button"
                      aria-pressed={saved.count === value}
                      aria-label={t.count("openrho.terminals.beside", value)}
                      onClick={() => {
                        setSaved("count", value)

                        if (view.focused >= value) focus(0)
                      }}
                    >
                      {value}
                    </button>
                  )}
                </For>
              </div>
            </Show>
            <div class="or-terms-plan">
              <span>{t("openrho.live.plans")}</span>
              <Toggle on={saved.plans} label={t("openrho.live.plans")} onChange={(on) => setSaved("plans", on)} />
            </div>
          </div>
        </TerminalList>
      </Show>
      <div ref={grid} class="or-terms-grid" data-count={count()} hidden={narrow() && saved.list}>
        <Index each={shown()}>
          {(key, at) => (
            <div
              class="or-terms-place"
              data-place={at}
              data-focused={view.focused === at ? "" : undefined}
              onFocusIn={() => setView("focused", at)}
              onPointerDown={() => setView("focused", at)}
            >
              <Show
                when={key()}
                keyed
                fallback={
                  <button
                    type="button"
                    class="or-terms-free"
                    onClick={() => (setView("focused", at), setSaved("list", true))}
                  >
                    {t(entries().length || source.loading() ? "openrho.terminals.free" : "openrho.terminals.none")}
                  </button>
                }
              >
                {(key) => (
                  <Place
                    source={source}
                    server={key.slice(0, key.indexOf("\0"))}
                    entry={() => entries().find((entry) => entry.key === key)}
                    strip={count() > 1 || narrow()}
                    list={narrow() ? () => setSaved("list", true) : undefined}
                    focus={untrack(() => view.focused === at)}
                    leave={(entry) => leave(at, entry)}
                  />
                )}
              </Show>
            </div>
          )}
        </Index>
      </div>
      <Show when={view.making} keyed>
        {(what) => (
          <NameSheet
            source={source}
            entry={what === "new" ? undefined : what}
            close={() => setView("making", undefined)}
            made={(server, tile) => {
              setView("making", undefined)
              void source.again(server).then(() => tile && show(`${server}\0${tile.key}`))
            }}
          />
        )}
      </Show>
      <Show when={view.ending} keyed>
        {(entry) => (
          <Sheet
            title={t("openrho.terminals.end.ask", { name: title(entry.tile) })}
            onClose={() => setView("ending", undefined)}
          >
            <p>{t("openrho.terminals.end.text")}</p>
            <div class="or-row">
              <span class="rb-grow" />
              <Button onClick={() => setView("ending", undefined)}>{t("openrho.moment.cancel")}</Button>
              <Button
                kind="danger"
                onClick={() => {
                  setView("ending", undefined)
                  void end(entry).catch(fail)
                }}
              >
                {t("openrho.terminals.end")}
              </Button>
            </div>
          </Sheet>
        )}
      </Show>
    </div>
  )
}

/** How to open it again: by its name, else the very window. */
const target = (tile: Tile) =>
  tile.tmux
    ? { tmux: { session: tile.tmux.session, window: tile.key.slice(tile.key.lastIndexOf(":") + 1) } }
    : { name: tile.name }

function TerminalList(props: {
  source: TerminalSource
  entries: readonly Entry[]
  shown: Places
  open: (entry: Entry) => void
  make: (what: "new" | Entry) => void
  end: (entry: Entry) => void
  fail: (error: Failure) => void
  children: JSX.Element
}) {
  const t = useT()
  const [text, setText] = createSignal("")
  const matching = createMemo(() => found(props.entries, text()))

  const groups = createMemo(() =>
    props.source.known().map((computer) => ({
      ...computer,
      entries: matching().filter((entry) => entry.server === computer.server),
    })),
  )

  const forget = (entry: Entry) => {
    void props.source
      .api(entry.server)
      ?.name.remove({ name: entry.tile.name! })
      .then(() => props.source.again(entry.server))
      .catch(props.fail)
  }

  return (
    <nav class="or-terms-side" aria-label={t("openrho.nav.terminals")}>
      <div class="or-terms-find" data-tauri-drag-region>
        <input
          class="rb-input"
          type="search"
          placeholder={t("openrho.terminals.find")}
          aria-label={t("openrho.terminals.find")}
          value={text()}
          onInput={(event) => setText(event.currentTarget.value)}
          onKeyDown={(event) => {
            const top = matching()[0]

            if (event.key === "Enter" && !event.isComposing && top) props.open(top)
          }}
        />
        <button
          type="button"
          class="rb-iconbtn"
          aria-label={t("openrho.terminals.new")}
          onClick={() => props.make("new")}
        >
          <Glyph name="plus" />
        </button>
      </div>
      <div class="or-terms-rows">
        <Key each={groups()} by="server">
          {(group) => (
            <Show when={group().entries.length}>
              <Show when={groups().length > 1}>
                <h2>{group().name}</h2>
              </Show>
              <Key each={group().entries} by="key">
                {(entry) => (
                  <Row
                    entry={entry()}
                    on={props.shown.includes(entry().key)}
                    open={() => props.open(entry())}
                    items={
                      entry().away
                        ? []
                        : [
                            ...(entry().tile.tmux
                              ? [
                                  {
                                    label: t(entry().tile.name ? "openrho.terminals.rename" : "openrho.terminals.name"),
                                    run: () => props.make(entry()),
                                  },
                                ]
                              : []),
                            ...(entry().tile.name
                              ? [{ label: t("openrho.terminals.forget"), run: () => forget(entry()) }]
                              : []),
                            ...(!entry().idle && (entry().tile.id || entry().tile.tmux)
                              ? [{ label: t("openrho.terminals.end"), danger: true, run: () => props.end(entry()) }]
                              : []),
                          ]
                    }
                  />
                )}
              </Key>
            </Show>
          )}
        </Key>
        <For each={props.source.away()}>
          {(computer) => (
            <p class="or-terms-empty" role="status">
              {t(
                props.entries.some((entry) => entry.server === computer.server)
                  ? "openrho.terminals.away"
                  : "openrho.terminals.away.none",
                { name: computer.name },
              )}
            </p>
          )}
        </For>
        <Show
          when={!props.source.loading() && !matching().length && (props.entries.length || !props.source.away().length)}
        >
          <p class="or-terms-empty">
            {t(props.entries.length ? "openrho.terminals.notFound" : "openrho.terminals.empty")}
          </p>
        </Show>
        <Show when={props.source.withoutTmux().length}>
          <p class="or-terms-empty">{t("openrho.terminals.noTmux", { name: props.source.withoutTmux().join(", ") })}</p>
        </Show>
      </div>
      {props.children}
    </nav>
  )
}

function Row(props: { entry: Entry; on: boolean; open: () => void; items: Parameters<typeof Menu>[0]["items"] }) {
  const t = useT()
  const tile = () => props.entry.tile
  const still = () => props.entry.idle || props.entry.away

  return (
    <div
      class="or-terms-row"
      classList={{ "or-terms-on": props.on, "or-terms-idle": still() }}
      data-state={props.entry.away ? undefined : tile().state}
    >
      <button type="button" onClick={() => props.open()} aria-current={props.on ? "true" : undefined}>
        <span class="or-terms-sign">
          <StateSymbol
            state={still() ? "unknown" : SIGN[tile().state]}
            size={14}
            label={still() ? undefined : t(`openrho.terminals.state.${tile().state}`)}
          />
        </span>
        <span class="or-terms-title">{title(tile())}</span>
        <Show when={tile().phones.length}>
          <Phone names={tile().phones} />
        </Show>
        <small>
          {props.entry.idle
            ? t("openrho.terminals.idle")
            : waits(props.entry)
              ? t("openrho.terminals.state.needs_you")
              : tile().program}
        </small>
      </button>
      <Show when={props.items.length}>
        <Menu night label={t("openrho.terminals.more", { name: title(tile()) })} items={props.items} />
      </Show>
    </div>
  )
}

/** Somebody is in it from a phone: said wherever the terminal is seen. */
function Phone(props: { names: readonly string[] }) {
  const t = useT()
  const words = () => t("openrho.terminals.phone", { name: props.names.join(", ") })

  return (
    <span class="or-terms-phone" role="img" aria-label={words()} title={words()}>
      <Glyph name="phone" small />
    </span>
  )
}

const awayWords = (t: ReturnType<typeof useT>, source: TerminalSource, server: string) => {
  const computer = source.away().find((item) => item.server === server)

  return computer && t("openrho.terminals.away.here", { name: computer.name })
}

const RETRY_MS = 1_000

function Place(props: {
  source: TerminalSource
  server: string
  entry: Accessor<Entry | undefined>
  strip: boolean
  /** Back to all of them, where the list has no room beside it. */
  list?: () => void
  focus: boolean
  leave: (entry: Entry | undefined) => void
}) {
  const t = useT()

  // `turn` counts the connections: each is a pane of its own. `over`: it ended, or `problem` says why it does not open.
  const [open, setOpen] = createStore<{ id?: string; turn: number; over: boolean; problem?: string }>({
    turn: 0,
    over: false,
  })

  const running = () => {
    const entry = props.entry()

    return entry && !entry.idle ? entry : undefined
  }

  // The strip of one that ended still says which it was.
  const entry = createMemo<Entry | undefined>((last) => running() ?? props.entry() ?? last)
  const tile = () => entry()?.tile
  let timer: ReturnType<typeof setTimeout> | undefined
  let tries = 0
  let gone = false

  const connect = async () => {
    if (gone) return
    const api = props.source.api(props.server)
    const now = untrack(running)

    // Its computer answers and does not know it: it is over. No answer: the line is down, so go on trying.
    if (api && !now && props.source.answered().has(props.server)) return setOpen("over", true)

    if (!api || !now) {
      tries = 0

      return again()
    }

    try {
      // Opening one that is open gives the same one back.
      const id = now.tile.tmux || now.tile.name ? (await api.open(target(now.tile))).id : now.tile.id

      if (gone) return

      if (!id) return setOpen("over", true)
      setOpen({ id, turn: untrack(() => open.turn) + 1, over: false, problem: undefined })
      timer = setTimeout(() => (tries = 0), 5_000)
    } catch (error) {
      if (gone) return

      if (tries >= 5) return setOpen({ over: true, problem: formatServerError(error) })
      again()
    }
  }

  const again = () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      tries++
      // The list first: a program that ended is not started again by looking at it.
      void props.source
        .again(props.server)
        .catch(() => {})
        .then(connect)
    }, RETRY_MS)
  }

  const restart = () => {
    const name = tile()?.name
    tries = 0

    // The old screen goes: what is said below it is about the new start.
    setOpen({ id: undefined, over: false, problem: undefined })

    if (!name || running()) {
      return void connect()
    }

    void props.source
      .api(props.server)
      ?.open({ name })
      .then(() => props.source.again(props.server))
      .then(connect)
      .catch((error) => setOpen("problem", formatServerError(error)))
  }

  onMount(() => void connect())
  // One that ends well says nothing on its line: its computer's list no longer has it.
  createEffect(
    on(running, (now, before) => {
      if (before && !now && props.source.answered().has(props.server)) setOpen("over", true)
    }),
  )
  onCleanup(() => {
    gone = true
    clearTimeout(timer)
  })

  const plan = () => {
    const now = tile()
    const left = now && planOf(now, props.source.plans(props.server), Date.now())

    return left && planWords(t, left)
  }

  return (
    <>
      <Show when={props.strip}>
        <div class="or-terms-strip" data-state={entry()?.away ? undefined : tile()?.state}>
          <Show when={tile()}>
            {(now) => (
              <>
                <StateSymbol
                  state={entry()?.away ? "unknown" : SIGN[now().state]}
                  size={13}
                  label={entry()?.away ? undefined : t(`openrho.terminals.state.${now().state}`)}
                />
                <span class="or-terms-title">{title(now())}</span>
                <Show when={now().phones.length}>
                  <Phone names={now().phones} />
                </Show>
                <Show when={plan()}>{(words) => <small>{words()}</small>}</Show>
              </>
            )}
          </Show>
          <span class="rb-grow" />
          <Show
            when={props.list}
            fallback={
              <button type="button" aria-label={t("openrho.terminals.leave")} onClick={() => props.leave(running())}>
                <Glyph name="x" small />
              </button>
            }
          >
            {(list) => (
              <button type="button" onClick={() => list()()}>
                {t("openrho.terminals.all")}
              </button>
            )}
          </Show>
        </div>
      </Show>
      <div class="or-terms-shell">
        {/* A terminal alone has no strip, so these two stand on the shell itself, and only while there is something to say. */}
        <Show when={!props.strip && (tile()?.phones.length || plan())}>
          <div class="or-terms-corner">
            <Show when={tile()?.phones.length}>
              <Phone names={tile()!.phones} />
            </Show>
            <Show when={plan()}>{(words) => <small>{words()}</small>}</Show>
          </div>
        </Show>
        <Show when={open.id && open.turn} keyed>
          <PluginSlot
            at="terminals.pane"
            input={{ server: props.server, ptyID: open.id!, focus: props.focus, failed: again }}
          />
        </Show>
        {/* It ended before there was a screen to show: the last it said, which is why. */}
        <Show when={open.over && !open.id && tile()?.lines.length}>
          <pre class="or-terms-last">{tile()!.lines.join("\n")}</pre>
        </Show>
      </div>
      <Show when={!open.over && awayWords(t, props.source, props.server)}>
        {(words) => (
          <div class="or-terms-over" role="status">
            <span>{words()}</span>
          </div>
        )}
      </Show>
      <Show when={open.over}>
        <div class="or-terms-over" role="status">
          <span>
            {open.problem ??
              t(tile() && strangeHost(tile()!) ? "openrho.terminals.over.host" : "openrho.terminals.over")}
          </span>
          <Show when={open.problem || tile()?.name}>
            <Button small onClick={restart}>
              {t(open.problem ? "openrho.terminals.again" : "openrho.terminals.restart")}
            </Button>
          </Show>
          <Button small onClick={() => props.leave(running())}>
            {t("openrho.terminals.leave")}
          </Button>
        </div>
      </Show>
    </>
  )
}

/** A new terminal, or a short name for one that is there. */
function NameSheet(props: {
  source: TerminalSource
  entry?: Entry
  close: () => void
  made: (server: string, tile?: Tile) => void
}) {
  const t = useT()

  const [form, setForm] = createStore({
    name: props.entry?.tile.name ?? "",
    command: "",
    cwd: "",
    host: "",
    session: "",
    server: props.entry?.server ?? "",
    busy: false,
    problem: "",
  })

  // Asked when it is needed: the first computer may answer only while this sheet is open.
  const server = () => form.server || props.source.computers()[0]?.server || ""
  let field!: HTMLInputElement
  onMount(() => field.focus())

  const save = async () => {
    const api = props.source.api(server())

    if (form.busy) return

    if (!api) return setForm("problem", awayWords(t, props.source, server()) ?? t("openrho.terminals.nobody"))
    const name = form.name.trim().toLowerCase()
    const tmux = props.entry?.tile.tmux
    const command = form.command.trim() || undefined
    const cwd = form.cwd.trim() || undefined
    setForm({ busy: true, problem: "" })

    try {
      const target = name ? naming(props.entry?.tile, await api.names(), name) : {}

      if (!target) return setForm({ busy: false, problem: t("openrho.terminals.field.name.taken", { name }) })

      if (props.entry && tmux) {
        await api.name.set({ name, ...target })

        if (props.entry.tile.name && props.entry.tile.name !== name)
          await api.name.remove({ name: props.entry.tile.name })

        return props.made(server())
      }

      const host = hostOf(form.host) || undefined
      const session = form.session.trim()
      const there = host ? { host, command, tmux: session ? { session } : undefined } : undefined

      // A name needs something to open: the person's own shell, when they give no command.
      const made = name
        ? await openNamed(api, name, there ?? { command: command ?? "exec $SHELL", cwd })
        : await api.open(there ?? { command, cwd })
      props.made(server(), made)
    } catch (error) {
      setForm({ busy: false, problem: formatServerError(error) })
    }
  }

  return (
    <Sheet title={t(props.entry ? "openrho.terminals.name" : "openrho.terminals.new")} onClose={props.close}>
      <form
        class="or-form"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <label>
          {t("openrho.terminals.field.name")}
          <input
            ref={field}
            class="rb-input"
            value={form.name}
            placeholder="claude-a"
            maxLength={40}
            pattern="[A-Za-z0-9][A-Za-z0-9._\-]*"
            title={t("openrho.terminals.field.name.rule")}
            // Only a name keeps how it ended: without one, a machine that refuses would say nothing but "It ended".
            required={!!props.entry || !!form.host.trim()}
            autocomplete="off"
            spellcheck={false}
            onInput={(event) => setForm("name", event.currentTarget.value)}
          />
          <small>
            {t(form.host.trim() ? "openrho.terminals.field.name.host" : "openrho.terminals.field.name.hint")}
          </small>
        </label>
        <Show when={!props.entry}>
          <label>
            {t("openrho.terminals.field.command")}
            <input
              class="rb-input"
              value={form.command}
              placeholder={t("openrho.terminals.field.command.example")}
              autocomplete="off"
              spellcheck={false}
              onInput={(event) => setForm("command", event.currentTarget.value)}
            />
            <small>{t("openrho.terminals.field.command.hint")}</small>
          </label>
          <label>
            {t("openrho.terminals.field.host")}
            <input
              class="rb-input"
              value={form.host}
              placeholder="me@my-server"
              autocomplete="off"
              autocapitalize="off"
              spellcheck={false}
              onInput={(event) => setForm("host", event.currentTarget.value)}
            />
            <small>
              {t(form.host.trim() ? "openrho.terminals.field.host.first" : "openrho.terminals.field.host.hint")}
            </small>
          </label>
          <Show
            when={form.host.trim()}
            fallback={
              <label>
                {t("openrho.terminals.field.folder")}
                <input
                  class="rb-input"
                  value={form.cwd}
                  placeholder="~"
                  autocomplete="off"
                  spellcheck={false}
                  onInput={(event) => setForm("cwd", event.currentTarget.value)}
                />
              </label>
            }
          >
            <label>
              {t("openrho.terminals.field.session")}
              <input
                class="rb-input"
                value={form.session}
                placeholder="work"
                autocomplete="off"
                spellcheck={false}
                onInput={(event) => setForm("session", event.currentTarget.value)}
              />
              <small>{t("openrho.terminals.field.session.hint")}</small>
            </label>
          </Show>
          <Show when={props.source.computers().length > 1}>
            <label>
              {t("openrho.terminals.field.computer")}
              <select
                class="rb-input"
                value={server()}
                onChange={(event) => setForm("server", event.currentTarget.value)}
              >
                <For each={props.source.computers()}>{(item) => <option value={item.server}>{item.name}</option>}</For>
              </select>
            </label>
          </Show>
        </Show>
        <Show when={form.problem}>
          <p role="alert">{form.problem}</p>
        </Show>
        <div class="or-row">
          <span class="rb-grow" />
          <Button onClick={props.close}>{t("openrho.moment.cancel")}</Button>
          <Button kind="primary" type="submit" busy={form.busy}>
            {t(props.entry ? "openrho.terminals.save" : "openrho.terminals.open")}
          </Button>
        </div>
      </form>
    </Sheet>
  )
}
