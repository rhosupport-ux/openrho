export * as TerminalService from "./index.js"

import os from "node:os"
import path from "node:path"
import { stripVTControlCharacters } from "node:util"
import { Context, Effect, FiberSet, Layer, Option, Schema, Semaphore, Stream } from "effect"
import { Pty } from "@openrho/schema/pty"
import { Terminals } from "@openrho/schema/terminals"
import { makeGlobalNode } from "@openrho/util/effect/app-node"
import { Global } from "@openrho/util/global"
import { AppProcess } from "@openrho/util/process"
import { Bus } from "../bus.js"
import { KV } from "../kv.js"
import { PersistentPty } from "../persistent-pty/index.js"
import { ShellSelect } from "../shell/select.js"
import { makeRings } from "./rings.js"
import { Ssh } from "./ssh.js"
import { Tmux } from "./tmux.js"

/**
 * The person's own terminals: a shell, a command or a tmux window, open without a chat. They run in the same terminal
 * program as a chat's, under one group no chat has, so nothing that reads "this chat's terminal" ever meets them.
 */
export const GROUP = PersistentPty.OWN

/** Wrote something this recently: it works. */
const WORKING = 5_000
const LINES = 6
/** Enough letters for the last lines, however they are colored. */
const HEARD = 4096
const MAX_INPUT_BYTES = 32 * 1024
/** Input the program has not taken yet. More is refused: the terminal program would stop for it, Ctrl-C included. */
const MAX_WAITING_INPUT = 4
/** A viewer this far behind is let go; it comes back with the last place it drew. */
const MAX_BEHIND_BYTES = 1024 * 1024
const ENDED_KEPT = 10 * 60_000
const SIZE: Terminals.Size = { cols: 80, rows: 24 }
const MARK = "openrho:"
const SHELLS = new Set([
  "sh",
  "bash",
  "zsh",
  "fish",
  "dash",
  "ksh",
  "nu",
  "elvish",
  "xonsh",
  "pwsh",
  "powershell",
  "cmd",
])

const Kind = Schema.Literals([
  "terminal_gone",
  "terminal_ended",
  "terminal_busy",
  "tmux_missing",
  "tmux_failed",
  "name_unknown",
  "folder_missing",
  "input_invalid",
  "unavailable",
])
export type Kind = typeof Kind.Type

export class TerminalError extends Schema.TaggedError<TerminalError>()("Terminals.Error", {
  kind: Kind,
  message: Schema.String,
}) {}

export interface Interface {
  readonly list: () => Effect.Effect<Terminals.List, TerminalError>
  readonly open: (input: Terminals.OpenInput) => Effect.Effect<Terminals.Tile, TerminalError>
  /** `after`: the place up to which the viewer has drawn. None: it starts with the whole screen. */
  readonly stream: (
    id: Pty.ID,
    input: { readonly after?: number; readonly viewer: string; readonly phone?: string },
  ) => Effect.Effect<Stream.Stream<Terminals.StreamEvent>, TerminalError>
  readonly type: (id: Pty.ID, input: Terminals.TypeInput) => Effect.Effect<void, TerminalError>
  readonly resize: (id: Pty.ID, input: Terminals.ResizeInput) => Effect.Effect<void, TerminalError>
  /** Lets go of it. A tmux window goes on; with `end` its program is ended too. */
  readonly stop: (id: Pty.ID, input: { readonly end?: boolean }) => Effect.Effect<void, TerminalError>
  readonly names: () => Effect.Effect<Terminals.Named[]>
  readonly setName: (name: Terminals.Name, target: Terminals.Target) => Effect.Effect<Terminals.Named, TerminalError>
  readonly removeName: (name: Terminals.Name) => Effect.Effect<void>
}

export class Service extends Context.Service<Service, Interface>()("@openrho/Terminals") {}

const nameKey = (name: string) => `terminals:name:${name}`
const decodeTarget = Schema.decodeUnknownOption(Terminals.Target)
const encodeTarget = Schema.encodeSync(Terminals.Target)

/** What is known of a terminal that is open here and cannot be read off it. */
interface Open {
  readonly key: string
  /** As it was when it was first seen. */
  readonly info: PersistentPty.Info
  readonly since: number
  rangAt: number
  typedAt: number
  wroteAt: number
  state: Terminals.State
  stateAt: number
  /** As it was last seen: once its program has ended there is nothing left to read. */
  tile?: Terminals.Tile
  /** The newest of what it wrote, as it came. */
  heard: string
  waiting: number
  detach: () => void
  readonly phones: Map<string, string>
  /** The viewers whose stream is open now, each with the connection it has: a new one may come before the old is gone. */
  readonly viewers: Map<string, string>
  /** The newest number taken in from each viewer. */
  readonly taken: Map<string, number>
}

/** So soon after a key, a shell's bell is its beep at that key. */
const BEEP = 500

/** It rang after it was last typed into. In the same millisecond the bell is the answer to what was typed. */
export const rings = (record: Pick<Open, "rangAt" | "typedAt">, shell = false) =>
  // A shell beeps at a key it cannot use, such as Tab with nothing to complete. That is no call for the person.
  record.rangAt > 0 && record.rangAt >= record.typedAt + (shell ? BEEP : 0)

const tmuxKey = (window: { readonly session: string; readonly id: string }) => `tmux:${window.session}:${window.id}`

const windowOf = (key: string) => key.slice(key.lastIndexOf(":") + 1)

/** Which terminal this is, read off how it was started, so it is still known after the server starts anew. */
export function keyOf(info: Pick<PersistentPty.Info, "id" | "args">) {
  const view = Tmux.shown(info.args)
  if (view) return tmuxKey({ session: view.session, id: view.window })
  const mark = info.args.at(-1)
  return mark?.startsWith(MARK) ? mark.slice(MARK.length) : `pty:${info.id}`
}

export const isShell = (program: string | null) =>
  program !== null &&
  SHELLS.has(
    path
      .basename(program)
      .replace(/^-/, "")
      .replace(/\.exe$/i, "")
      .toLowerCase(),
  )

/** The last lines of a program that is gone, read off what it wrote; what a full screen left behind is no text. */
export const lastWords = (heard: string) =>
  Tmux.lastLines(stripVTControlCharacters(heard.split("\x1b[?1049l").at(-1) ?? "").replace(/\r+\n/g, "\n"), LINES)

/** The rule of the signs, in one place. Nothing here reads words off the screen. */
export function stateOf(input: {
  readonly now: number
  readonly rang: boolean
  readonly wroteAt: number
  readonly program: string | null
  /** It was started as a command: a shell in front is then the command itself, not one that waits for the next. */
  readonly started?: boolean
  readonly exit?: { readonly code: number | undefined }
}): Terminals.State {
  if (input.exit) return input.exit.code === 0 ? "done" : "stopped"
  if (input.rang) return "needs_you"
  if (!input.started && isShell(input.program)) return "done"
  return input.now - input.wroteAt < WORKING ? "working" : "quiet"
}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const bus = yield* Bus.Service
    const global = yield* Global.Service
    const kv = yield* KV.Service
    const pty = yield* PersistentPty.Service
    const tmux = Tmux.make(yield* AppProcess.Service)
    const runFork = yield* FiberSet.makeRuntime()
    const open = new Map<Pty.ID, Open>()
    const ended = new Map<Pty.ID, Terminals.Tile>()
    const supported = process.platform !== "win32"

    const fail = (kind: Kind, message: string) => new TerminalError({ kind, message })
    const gone = () => fail("terminal_gone", "That terminal has closed")
    const unavailable = (error: { readonly message: string }) => fail("unavailable", error.message)
    const terminal = <A>(effect: Effect.Effect<A, PersistentPty.NotFoundError | PersistentPty.UnavailableError>) =>
      effect.pipe(
        Effect.catchTags({
          "PersistentPty.NotFoundError": () => Effect.fail(gone()),
          "PersistentPty.UnavailableError": (error) => Effect.fail(unavailable(error)),
        }),
      )
    const tmuxFailed = (error: Tmux.Failure) =>
      error.kind === "missing"
        ? fail("tmux_missing", "tmux is not installed on this computer")
        : fail("tmux_failed", error.message)
    /** The open streams here, which want to know which one changed. */
    const listeners = new Set<(key: string) => void>()
    const changed = (key: string) =>
      Effect.suspend(() => {
        listeners.forEach((listener) => listener(key))
        return bus.publish(Terminals.Event.Changed, {}, { global: true }).pipe(Effect.asVoid)
      })
    // Two devices that open the same one at the same moment: the second finds what the first has opened.
    const opening = yield* Semaphore.make(1)

    const names = Effect.fn("Terminals.names")(function* () {
      return (yield* KV.scanAll(kv, nameKey(""), 1000)).flatMap((entry): Terminals.Named[] => {
        const target = decodeTarget(entry.value)
        if (Option.isNone(target)) return []
        const name = entry.key.slice(nameKey("").length)
        const last = [...ended.values()].findLast((tile) => tile.key === `name:${name}`)
        return [
          {
            name,
            target: target.value,
            ...(last && {
              last: { state: last.state, at: last.stateAt, lines: last.lines, exitCode: last.exitCode },
            }),
          },
        ]
      })
    })

    /** Listens in on one terminal for as long as it runs: when it writes, when it rings, when it ends. */
    const watch = Effect.fn("Terminals.watch")(function* (info: PersistentPty.Info) {
      if (open.has(info.id)) return
      const now = Date.now()
      const record: Open = {
        key: keyOf(info),
        info,
        since: now,
        rangAt: 0,
        typedAt: 0,
        wroteAt: 0,
        state: "quiet",
        stateAt: now,
        heard: "",
        waiting: 0,
        detach: () => {},
        phones: new Map(),
        viewers: new Map(),
        taken: new Map(),
      }
      open.set(info.id, record)
      if (!looking) {
        looking = true
        runFork(look)
      }
      const listen: (cursor: number) => Effect.Effect<void> = Effect.fnUntraced(function* (cursor: number) {
        const rings = makeRings()
        const text = new TextDecoder()
        let place = cursor
        const hear = (data: Uint8Array) => {
          record.wroteAt = Date.now()
          record.heard = (record.heard + text.decode(data, { stream: true })).slice(-HEARD)
          if (!rings(data)) return
          record.rangAt = record.wroteAt
          runFork(settle(info.id))
        }
        const attached = yield* pty
          .attach(info.id, {
            cursor,
            attachmentID: `openrho-ear-${crypto.randomUUID()}`,
            role: "observer",
            onEvent: (event) => {
              if (event.type === "output") {
                place = event.end
                hear(event.data)
              }
              if (event.type === "exited") runFork(over(info.id, event.exitCode))
              if (event.type === "foreground_process_changed") runFork(settle(info.id))
            },
            // The terminal program lets a viewer go that fell behind; the terminal itself may still run.
            onEnd: () => {
              if (open.get(info.id) === record) runFork(listen(place))
            },
          })
          .pipe(Effect.option)
        if (Option.isNone(attached)) {
          if (open.get(info.id) === record) yield* over(info.id, undefined)
          return
        }
        record.detach = attached.value.detach
        if (attached.value.replay.data.length > 0) hear(attached.value.replay.data)
        attached.value.activate()
      })
      yield* listen(info.output.tail)
    })

    /** Its program has ended. In one step, so whoever hears it second finds the end already written down. */
    const over = (id: Pty.ID, code: number | undefined) =>
      Effect.suspend(() => {
        const record = open.get(id)
        if (!record) return Effect.void
        const info = record.info
        open.delete(id)
        record.detach()
        const now = Date.now()
        const lines = lastWords(record.heard)
        // It may have ended before anybody looked at it.
        const seen = record.tile ?? {
          ...{ key: record.key, id, title: info.title, program: path.basename(info.command), folder: info.cwd },
          ...{ cols: info.size.cols, rows: info.size.rows, lines: [] },
        }
        ended.set(id, {
          ...seen,
          lines: lines.length > 0 ? lines : seen.lines,
          state: stateOf({ now, rang: false, wroteAt: 0, program: null, exit: { code } }),
          stateAt: now,
          phones: [],
          ...(code !== undefined && { exitCode: code }),
        })
        for (const [old, kept] of ended) if (now - kept.stateAt > ENDED_KEPT) ended.delete(old)
        return changed(record.key)
      })

    const windowsNow = supported
      ? tmux.windows().pipe(
          Effect.map((windows) => ({ tmux: "ready" as const, windows })),
          Effect.catch(() => Effect.succeed({ tmux: "missing" as const, windows: [] as Tmux.Window[] })),
        )
      : Effect.succeed({ tmux: "unsupported" as const, windows: [] as Tmux.Window[] })

    const nameFor = (
      saved: ReadonlyArray<Terminals.Named>,
      windows: ReadonlyArray<Tmux.Window>,
      key: string,
      window?: Tmux.Window,
    ) =>
      saved.find((item) => {
        if (!item.target.tmux || item.target.host) return key === `name:${item.name}`
        const found = window && Tmux.find(windows, item.target.tmux)
        return found !== undefined && found.id === window?.id && found.session === window.session
      })?.name

    /** The tile of a terminal that is open here; `window` where it shows one of tmux. */
    const openTile = (input: {
      readonly info: PersistentPty.Info
      readonly record: Open
      readonly window?: Tmux.Window
      readonly name?: string
      readonly lines: ReadonlyArray<string>
    }): Terminals.Tile => {
      const { info, record, window } = input
      const program = window?.command ?? info.foregroundProcess ?? path.basename(info.command)
      const now = Date.now()
      const started = /^(name|own):/.test(record.key) && info.args.length > 0
      const rang = rings(record, !started && isShell(program))
      const state = stateOf({ now, rang, wroteAt: record.wroteAt, program, started })
      if (state !== record.state) {
        record.state = state
        record.stateAt =
          state === "needs_you" ? record.rangAt : state === "quiet" ? record.wroteAt || record.since : now
      }
      const tile: Terminals.Tile = {
        key: record.key,
        id: info.id,
        ...(input.name && { name: input.name }),
        title: info.userTitle ?? input.name ?? window?.name ?? (info.title || program),
        program,
        folder: window?.cwd ?? info.cwd,
        state,
        stateAt: record.stateAt,
        lines: input.lines,
        cols: info.size.cols,
        rows: info.size.rows,
        ...(window && { tmux: { session: window.session, window: window.name, index: window.index } }),
        lastSeq: info.output.tail,
        phones: [...new Set(record.phones.values())],
      }
      record.tile = tile
      return tile
    }

    const tileOf = Effect.fnUntraced(function* (id: Pty.ID) {
      const info = yield* pty.get(id).pipe(terminal)
      const record = open.get(id)
      if (!record) return yield* gone()
      const windows = record.key.startsWith("tmux:") ? (yield* windowsNow).windows : []
      const window = windows.find((window) => tmuxKey(window) === record.key)
      const text = yield* pty.snapshot(id).pipe(
        terminal,
        Effect.map((snapshot) => snapshot.text),
      )
      return openTile({
        info,
        record,
        window,
        name: nameFor(yield* names(), windows, record.key, window),
        lines: Tmux.lastLines(text, LINES),
      })
    })

    /** Tells everybody when a sign has turned. */
    const settle = Effect.fnUntraced(function* (id: Pty.ID) {
      const record = open.get(id)
      if (!record) return
      const before = record.state
      const tile = yield* tileOf(id).pipe(Effect.option)
      if (Option.isNone(tile)) return
      if (tile.value.state !== before) yield* changed(record.key)
      if (record.key.startsWith("tmux:") && !tile.value.tmux) yield* tmux.release(windowOf(record.key))
    })

    // Works turns into quiet without a word from the program, so somebody has to look. With nothing open nobody does: an
    // idle server keeps no timer.
    let looking = false
    const look: Effect.Effect<void> = Effect.suspend(() =>
      Effect.forEach([...open.keys()], settle, { discard: true }),
    ).pipe(
      Effect.andThen(Effect.sleep("2 seconds")),
      Effect.repeat({ while: () => (looking = open.size > 0) }),
      Effect.asVoid,
    )

    const list = Effect.fn("Terminals.list")(function* () {
      const [infos, found, saved] = yield* Effect.all(
        [pty.list(GROUP).pipe(Effect.mapError(unavailable)), windowsNow, names()],
        { concurrency: "unbounded" },
      )
      yield* Effect.forEach(infos, watch, { discard: true })
      const byKey = new Map(found.windows.map((window) => [tmuxKey(window), window]))
      const lines = yield* tmux.lines(
        found.windows.map((window) => window.id).filter((id, index, all) => all.indexOf(id) === index),
        LINES,
      )
      const here = yield* Effect.forEach(
        infos,
        (info) =>
          Effect.gen(function* () {
            const record = open.get(info.id)
            if (!record) return []
            const window = byKey.get(record.key)
            const text = window
              ? undefined
              : yield* pty.snapshot(info.id).pipe(
                  Effect.map((snapshot) => snapshot.text),
                  Effect.orElseSucceed(() => ""),
                )
            return [
              openTile({
                info,
                record,
                window,
                name: nameFor(saved, found.windows, record.key, window),
                lines: window ? (lines.get(window.id) ?? []) : Tmux.lastLines(text ?? "", LINES),
              }),
            ]
          }),
        { concurrency: 8 },
      ).pipe(Effect.map((tiles) => tiles.flat()))
      const shown = new Set(here.map((tile) => tile.key))
      const now = Date.now()
      const others = found.windows
        .filter((window) => !shown.has(tmuxKey(window)))
        .map((window): Terminals.Tile => {
          const name = nameFor(saved, found.windows, tmuxKey(window), window)
          return {
            key: tmuxKey(window),
            ...(name && { name }),
            title: name ?? window.name,
            program: window.command,
            folder: window.cwd,
            state: stateOf({
              now,
              rang: window.bell,
              wroteAt: window.activity,
              program: window.command,
              ...(window.dead && { exit: { code: window.exitCode } }),
            }),
            stateAt: window.activity,
            lines: lines.get(window.id) ?? [],
            cols: window.cols,
            rows: window.rows,
            tmux: { session: window.session, window: window.name, index: window.index },
            phones: [],
          }
        })
      return { tmux: found.tmux, terminals: [...here, ...others] }
    })

    const existing = Effect.fnUntraced(function* (key: string) {
      const infos = yield* pty.list(GROUP).pipe(Effect.mapError(unavailable))
      const info = infos.find((info) => info.status === "running" && keyOf(info) === key)
      if (!info) return
      yield* watch(info)
      return yield* tileOf(info.id)
    })

    const start = Effect.fnUntraced(function* (input: {
      readonly key: string
      readonly command: string
      readonly args: readonly string[]
      readonly cwd: string
      readonly title: string
      readonly size: Terminals.Size
    }) {
      const info = yield* pty
        .create(GROUP, {
          command: input.command,
          args: input.args,
          cwd: input.cwd,
          title: input.title,
          // Started from inside tmux itself, this server must still be able to show a window of it.
          env: { TERM: "xterm-256color", COLORTERM: "truecolor", TMUX: "" },
          cols: input.size.cols,
          rows: input.size.rows,
        })
        .pipe(
          Effect.catchTags({
            "PersistentPty.InvalidCwdError": (error) =>
              Effect.fail(fail("folder_missing", `That folder is not there: ${error.cwd}`)),
            "PersistentPty.UnavailableError": (error) => Effect.fail(unavailable(error)),
          }),
        )
      // From its first byte: a program that rings and ends at once is still heard.
      yield* watch({ ...info, output: { ...info.output, tail: info.output.head } })
      yield* changed(input.key)
      return yield* tileOf(info.id).pipe(
        Effect.catch((error) => {
          const tile = ended.get(info.id)
          return tile ? Effect.succeed(tile) : Effect.fail(error)
        }),
      )
    })

    const openWindow = Effect.fnUntraced(function* (
      ref: Terminals.TmuxRef,
      target: Terminals.Target,
      size: Terminals.Size,
      title: string | undefined,
    ) {
      if (!supported) return yield* fail("tmux_missing", "tmux does not run on this computer")
      const find = tmux.windows().pipe(
        Effect.mapError(tmuxFailed),
        Effect.map((windows) => ({
          window: Tmux.find(windows, ref),
          exists: windows.some((item) => item.session === ref.session),
        })),
      )
      let found = yield* find
      // A new window gets tmux's own number, so one asked for by number would be started anew at every try.
      const numbered = ref.window !== undefined && /^(@?\d+)$/.test(ref.window)
      if (!found.window && target.command && !numbered) {
        const id = yield* tmux
          .start(ref, { command: target.command, cwd: target.cwd, exists: found.exists })
          .pipe(Effect.mapError(tmuxFailed))
        const windows = yield* tmux.windows().pipe(Effect.mapError(tmuxFailed))
        found = { window: windows.find((window) => window.id === id), exists: true }
      }
      const window = found.window
      if (!window)
        return yield* fail(
          "terminal_gone",
          `There is no ${ref.window ? `window "${ref.window}" in ` : ""}tmux session "${ref.session}" now`,
        )
      // Started again, here or with tmux itself: from now on the name keeps this one.
      if (title !== undefined && ref.id !== undefined && (ref.id !== window.id || ref.since !== window.since))
        yield* kv.set(nameKey(title), encodeTarget({ ...target, tmux: Tmux.pin(window) }))
      const key = tmuxKey(window)
      const again = yield* existing(key)
      if (again) return again
      const view = yield* tmux.view(window, size).pipe(Effect.mapError(tmuxFailed))
      const tile = yield* start({
        key,
        command: view.command,
        args: view.args,
        cwd: global.home,
        title: title ?? window.name,
        size,
      }).pipe(Effect.tapError(() => tmux.endView(view.name)))
      // What rang before it was opened still waits for an answer.
      const record = tile.id && open.get(tile.id)
      if (!record || !window.bell) return tile
      record.rangAt = window.activity
      return yield* tileOf(tile.id)
    })

    /** tmux there opens the session, on whichever window was last seen: a window asked for would be another, unsaid. */
    const allowed = (target: Pick<Terminals.Target, "host" | "tmux">) =>
      target.host && target.tmux?.window !== undefined
        ? fail("input_invalid", "On another machine name only the session of tmux, not a window in it")
        : Effect.void
    /** What the person's shell is told to run; none for the shell itself. */
    const lineOf = (target: Pick<Terminals.Target, "host" | "tmux" | "command">) =>
      target.host ? Ssh.command(target.host, target) : target.command

    const openTerminal = Effect.fn("Terminals.open")(function* (input: Terminals.OpenInput) {
      const size = input.size ?? SIZE
      const saved = input.name === undefined ? undefined : (yield* names()).find((item) => item.name === input.name)
      if (input.name !== undefined && !saved)
        return yield* fail("name_unknown", `There is no terminal named "${input.name}"`)
      const target = saved?.target ?? input
      if (target.host && !supported)
        return yield* fail("input_invalid", "Another machine by ssh cannot be opened from Windows yet")
      yield* allowed(target)
      if (target.tmux && !target.host) return yield* openWindow(target.tmux, target, size, saved?.name)
      const key = saved ? `name:${saved.name}` : `own:${crypto.randomUUID()}`
      const again = saved && (yield* existing(key))
      if (again) return again
      const shell = ShellSelect.environment(global.bin)
      const command = lineOf(target)
      return yield* start({
        key,
        command: shell,
        // The last word is $0 of the command: it says which terminal this is and is never run.
        args: command && supported ? ["-lic", command, MARK + key] : [],
        cwd:
          target.cwd && !target.host
            ? path.resolve(global.home, target.cwd.replace(/^~(?=\/|$)/, os.homedir()))
            : global.home,
        title: saved?.name ?? target.host ?? target.command ?? path.basename(shell),
        size,
      })
    }, opening.withPermit)

    const alive = Effect.fnUntraced(function* (id: Pty.ID) {
      const record = open.get(id)
      if (record) return record
      if (ended.has(id)) return yield* fail("terminal_ended", "The program in that terminal has ended")
      const info = yield* pty.get(id).pipe(terminal)
      // A chat's terminal has its own door.
      if (info.sessionID !== GROUP) return yield* gone()
      yield* watch(info)
      return open.get(id) ?? (yield* gone())
    })

    const stream = Effect.fn("Terminals.stream")(function* (id: Pty.ID, input: Parameters<Interface["stream"]>[1]) {
      const record = yield* alive(id)
      const waiting: Terminals.StreamEvent[] = []
      let behind = 0
      let finished = false
      let wake: (() => void) | undefined
      const push = (event: Terminals.StreamEvent) => {
        if (finished) return
        if ("data" in event) behind += event.data.length
        waiting.push(event)
        if (behind > MAX_BEHIND_BYTES) finished = true
        wake?.()
      }
      const finish = () => {
        finished = true
        wake?.()
      }
      const attachmentID = `${input.viewer}:${crypto.randomUUID()}`
      const base64 = (data: Uint8Array) => Buffer.from(data).toString("base64")

      const first = yield* tileOf(id)
      let place = input.after
      let reset: Terminals.StreamEvent | undefined
      const whole = Effect.gen(function* () {
        const snapshot = yield* pty.snapshot(id).pipe(terminal)
        place = snapshot.info.output.tail
        reset = {
          type: "reset",
          seq: place,
          ...snapshot.info.size,
          checkpoint: base64(snapshot.checkpoint),
        }
      })
      const info = yield* pty.get(id).pipe(terminal)
      // Older than what is kept, or from another life of this terminal: start over with the whole screen.
      if (place === undefined || place < info.output.head || place > info.output.tail) yield* whole
      const attached = yield* pty
        .attach(id, {
          cursor: place!,
          attachmentID,
          role: "observer",
          onEvent: (event) => {
            if (event.type === "output") {
              place = event.end
              push({ type: "output", seq: event.end, data: base64(event.data) })
            }
            if (event.type === "resized")
              push({
                type: "resize",
                seq: place!,
                cols: event.cols,
                rows: event.rows,
                checkpoint: base64(event.checkpoint),
              })
            if (event.type === "exited")
              runFork(
                over(id, event.exitCode).pipe(
                  Effect.andThen(
                    Effect.sync(() => {
                      const tile = ended.get(id)
                      if (tile) push({ type: "exit", terminal: tile })
                      finish()
                    }),
                  ),
                ),
              )
          },
          onEnd: finish,
        })
        .pipe(terminal)
      // Sent before anything else: up to here the output is old, and an old question must not be answered again.
      push({ type: "pane", terminal: { ...first, lastSeq: attached.replay.endOffset } })
      if (reset) push(reset)
      if (attached.replay.data.length > 0)
        push({ type: "output", seq: attached.replay.endOffset, data: base64(attached.replay.data) })
      place = attached.replay.endOffset
      record.viewers.set(input.viewer, attachmentID)
      if (input.phone) {
        record.phones.set(input.viewer, input.phone)
        yield* changed(record.key)
      }
      let state = first.state
      const sign = (key: string) => {
        if (key !== record.key) return
        runFork(
          tileOf(id).pipe(
            Effect.map((tile) => {
              if (tile.state === state) return
              state = tile.state
              push({ type: "state", terminal: tile })
            }),
            Effect.ignore,
          ),
        )
      }
      listeners.add(sign)
      attached.activate()

      const close = Effect.gen(function* () {
        finish()
        attached.detach()
        listeners.delete(sign)
        if (record.viewers.get(input.viewer) !== attachmentID) return
        record.viewers.delete(input.viewer)
        if (record.phones.delete(input.viewer)) yield* changed(record.key)
      })
      const next = Effect.callback<Terminals.StreamEvent | undefined>((resume) => {
        const give = () => {
          const event = waiting.shift()
          if (event === undefined && !finished) return
          wake = undefined
          if (event && "data" in event) behind -= event.data.length
          resume(Effect.succeed(event))
        }
        wake = give
        give()
      })
      return Stream.unfold(undefined, () =>
        next.pipe(Effect.map((event) => (event === undefined ? undefined : ([event, undefined] as const)))),
      ).pipe(Stream.ensuring(close))
    })

    /**
     * The terminal program takes input only from who is connected. A viewer whose stream just broke still types: through a
     * connection for this one key. Refused as not connected means nothing was typed, so the second way types it once.
     */
    const as = <A>(
      id: Pty.ID,
      record: Open,
      viewer: string,
      act: (attachment: string) => Effect.Effect<A, PersistentPty.UnavailableError | PersistentPty.NotFoundError>,
    ) => {
      const short = Effect.gen(function* () {
        const info = yield* pty.get(id)
        const attachmentID = `${viewer}:${crypto.randomUUID()}`
        return yield* Effect.acquireUseRelease(
          pty.attach(id, {
            cursor: info.output.tail,
            attachmentID,
            role: "observer",
            onEvent: () => {},
            onEnd: () => {},
          }),
          (attached) => Effect.sync(() => attached.activate()).pipe(Effect.andThen(act(attachmentID))),
          (attached) => Effect.sync(() => attached.detach()),
        )
      })
      const connected = record.viewers.get(viewer)
      if (connected === undefined) return short
      return act(connected).pipe(
        Effect.catchIf(
          (error) => error._tag === "PersistentPty.UnavailableError" && error.message.endsWith("is not subscribed"),
          () => short,
        ),
      )
    }

    const type = Effect.fn("Terminals.type")(function* (id: Pty.ID, input: Terminals.TypeInput) {
      const record = yield* alive(id)
      if (input.n <= (record.taken.get(input.viewer) ?? 0)) return
      const data = Buffer.from(input.data, "base64")
      if (data.length === 0 || data.length > MAX_INPUT_BYTES)
        return yield* fail("input_invalid", `Send between 1 and ${MAX_INPUT_BYTES} bytes at a time`)
      if (record.waiting >= MAX_WAITING_INPUT)
        return yield* fail("terminal_busy", "The program does not read what is typed right now")
      const before = record.taken.get(input.viewer)
      // Counted before it is sent, so the same number coming twice at once is typed once.
      record.taken.set(input.viewer, input.n)
      record.waiting++
      yield* as(id, record, input.viewer, (viewer) => pty.input(id, viewer, input.cols, input.rows, data)).pipe(
        terminal,
        Effect.tapError(() =>
          Effect.sync(() => {
            if (record.taken.get(input.viewer) !== input.n) return
            if (before === undefined) record.taken.delete(input.viewer)
            else record.taken.set(input.viewer, before)
          }),
        ),
        Effect.ensuring(Effect.sync(() => record.waiting--)),
      )
    })

    const resize = Effect.fn("Terminals.resize")(function* (id: Pty.ID, input: Terminals.ResizeInput) {
      const record = yield* alive(id)
      yield* as(id, record, input.viewer, (viewer) => pty.control(id, viewer, input.cols, input.rows)).pipe(terminal)
    })

    const stop = Effect.fn("Terminals.stop")(function* (id: Pty.ID, input: { readonly end?: boolean }) {
      if (ended.delete(id)) return
      const record = yield* alive(id)
      const window = record.key.startsWith("tmux:") ? record.key.slice(record.key.lastIndexOf(":") + 1) : undefined
      open.delete(id)
      record.detach()
      if (window && input.end) yield* tmux.endWindow(window).pipe(Effect.mapError(tmuxFailed))
      // A program that never read what was typed keeps the terminal program busy long after the terminal itself is gone.
      const gone = pty.get(id).pipe(
        Effect.as(false),
        Effect.catchTags({
          "PersistentPty.NotFoundError": () => Effect.succeed(true),
          "PersistentPty.UnavailableError": () => Effect.succeed(false),
        }),
        Effect.delay("100 millis"),
        Effect.repeat({ until: (is) => is }),
      )
      yield* pty.remove(id).pipe(
        Effect.catchTags({
          "PersistentPty.NotFoundError": () => Effect.void,
          "PersistentPty.UnavailableError": (error) => Effect.fail(unavailable(error)),
        }),
        Effect.raceFirst(gone),
      )
      yield* changed(record.key)
    })

    const setName = Effect.fn("Terminals.setName")(function* (name: Terminals.Name, target: Terminals.Target) {
      yield* allowed(target)
      // One that is open is shown again by its name, whatever the name says by then: the person would type into the first
      // machine and mean the second. A window of tmux here has a number of its own.
      const infos = target.tmux && !target.host ? [] : yield* pty.list(GROUP).pipe(Effect.orElseSucceed(() => []))
      const running = infos.find((info) => info.status === "running" && keyOf(info) === `name:${name}`)
      if (running && supported && running.args[1] !== lineOf(target))
        return yield* fail(
          "input_invalid",
          `"${name}" is open and runs something else. End it first, or take another name`,
        )
      // Given to one window by its id, the name stays with that window, whatever tmux calls it later.
      const window =
        target.tmux?.window?.startsWith("@") && !target.host
          ? Tmux.find((yield* windowsNow).windows, target.tmux)
          : undefined
      const kept = window?.since === undefined ? target : { ...target, tmux: Tmux.pin(window) }
      yield* kv.set(nameKey(name), encodeTarget(kept))
      yield* changed(`name:${name}`)
      return { name, target: kept }
    }, opening.withPermit)
    const removeName = Effect.fn("Terminals.removeName")(function* (name: Terminals.Name) {
      yield* kv.remove(nameKey(name))
      yield* changed(`name:${name}`)
    })

    const quiet = pty.onInput((id, sentAt) => {
      const record = open.get(id)
      if (!record) return
      const rang = rings(record)
      record.typedAt = Math.max(record.typedAt, sentAt)
      if (!rang) return
      if (record.key.startsWith("tmux:")) runFork(tmux.unring(windowOf(record.key)))
      runFork(settle(id))
    })
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        quiet()
        for (const record of open.values()) record.detach()
        open.clear()
      }),
    )
    return Service.of({ list, open: openTerminal, stream, type, resize, stop, names, setName, removeName })
  }),
)

export const node = makeGlobalNode({
  service: Service,
  layer,
  deps: [AppProcess.node, Bus.node, Global.node, KV.node, PersistentPty.node],
})
