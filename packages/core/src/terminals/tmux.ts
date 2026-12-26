export * as Tmux from "./tmux.js"

import { Effect } from "effect"
import { ChildProcess } from "effect/process"
import type { AppProcess } from "@openrho/util/process"

export interface Ref {
  readonly session: string
  /** A window's name, its number, or tmux's own id (`@3`). None: the session's first window. */
  readonly window?: string
  /** One window, whatever it is called now, for as long as the tmux started at `since` runs. */
  readonly id?: string
  readonly since?: number
}

export interface Window {
  readonly session: string
  readonly id: string
  readonly index: number
  readonly name: string
  readonly bell: boolean
  readonly activity: number
  readonly cols: number
  readonly rows: number
  readonly command: string
  readonly cwd: string
  readonly dead: boolean
  readonly exitCode: number | undefined
  /** When its tmux was started; an old tmux does not say. */
  readonly since: number | undefined
}

const VIEW = "openrho_"
const FORMAT = [
  "session_name",
  "window_id",
  "window_index",
  "window_name",
  "window_bell_flag",
  "window_activity",
  "window_width",
  "window_height",
  "pane_current_command",
  "pane_current_path",
  "pane_dead",
  "pane_dead_status",
  "start_time",
]
  .map((name) => `#{${name}}`)
  .join("\t")

/** The name of the session one open view gets. It carries its window, so a restart still knows what it shows. */
export const viewName = (ref: { readonly session: string; readonly window: string }, unique: string) =>
  `${VIEW}${Buffer.from(JSON.stringify([ref.session, ref.window])).toString("base64url")}_${unique}`

export function viewed(name: string): { readonly session: string; readonly window: string } | undefined {
  const match = /^openrho_([A-Za-z0-9_-]+)_[a-z0-9]+$/.exec(name)
  if (!match) return
  try {
    const value: unknown = JSON.parse(Buffer.from(match[1], "base64url").toString("utf8"))
    if (!Array.isArray(value) || typeof value[0] !== "string" || typeof value[1] !== "string") return
    return { session: value[0], window: value[1] }
  } catch {
    return
  }
}

/** The window a terminal shows, read from the command that `view` gave it. */
export function shown(args: ReadonlyArray<string>) {
  const at = args.indexOf("attach-session")
  return at === -1 ? undefined : viewed((args[at + 2] ?? "").replace(/^=/, ""))
}

export const parse = (text: string): Window[] =>
  text.split("\n").flatMap((line) => {
    const [session, id, index, name, bell, activity, cols, rows, command, cwd, dead, exit, since] = line.split("\t")
    if (!session || !id?.startsWith("@") || dead === undefined || session.startsWith(VIEW)) return []
    return [
      {
        session,
        id,
        index: Number(index),
        name,
        bell: bell === "1",
        activity: Number(activity) * 1000,
        cols: Number(cols),
        rows: Number(rows),
        command,
        cwd,
        dead: dead === "1",
        exitCode: exit ? Number(exit) : undefined,
        since: since ? Number(since) : undefined,
      },
    ]
  })

/** How a name keeps one window: by its id, and by what it is called for when tmux is started anew. */
export const pin = (window: Window): Ref => ({
  session: window.session,
  window: window.name || String(window.index),
  ...(window.since !== undefined && { id: window.id, since: window.since }),
})

/** Two windows of one name are not guessed between: the number or the id says which. */
export function find(windows: ReadonlyArray<Window>, ref: Ref) {
  if (ref.id !== undefined && windows.some((window) => window.since === ref.since)) {
    // Gone is gone: another window of its name is another one.
    const same = windows.filter((window) => window.id === ref.id)
    return same.find((window) => window.session === ref.session) ?? same[0]
  }
  const own = windows.filter((window) => window.session === ref.session)
  if (ref.window === undefined) return own.toSorted((a, b) => a.index - b.index)[0]
  const named = own.filter((window) => window.id === ref.window || window.name === ref.window)
  if (named.length > 0) return named.length === 1 ? named[0] : undefined
  return own.find((window) => String(window.index) === ref.window)
}

export function lastLines(text: string, count: number) {
  const lines = text.split("\n").map((line) => line.trimEnd())
  return lines.slice(0, lines.findLastIndex((line) => line !== "") + 1).slice(-count)
}

/** `missing`: there is no tmux here. `failed`: tmux said no, in its own words. */
export type Failure = { readonly kind: "missing" | "failed"; readonly message: string }

/**
 * The terminal program ends a terminal by typing Enter and its end-of-input key into it. tmux may still be there to pass
 * both on, into the person's own window: a line sent that was not finished, a shell closed. Without such a key it types
 * nothing.
 */
const ATTACH = `stty eof '^@'; exec "$0" "$@"`

export const make = (proc: AppProcess.Interface) => {
  const run = (...args: string[]) =>
    proc
      .run(
        // A last ";" ends tmux's command, also inside a word of the person's, such as a session named "a;".
        ChildProcess.make(
          "tmux",
          args.map((arg) => (arg === ";" ? arg : arg.replace(/;$/, "\\;"))),
          {
            // Started from inside tmux itself, this server must still be able to open a view.
            env: { TMUX: "", TERM: "xterm-256color" },
            extendEnv: true,
            stdin: "ignore",
          },
        ),
        { timeout: "5 seconds", maxOutputBytes: 4 * 1024 * 1024 },
      )
      .pipe(
        Effect.mapError((error): Failure => ({ kind: "missing", message: error.message })),
        Effect.flatMap((result) =>
          result.exitCode === 0
            ? Effect.succeed(result.stdout.toString("utf8"))
            : Effect.fail<Failure>({ kind: "failed", message: result.stderr.toString("utf8").trim() }),
        ),
      )

  /** Every window of the person. No tmux server running is no windows, not a failure. */
  const windows = Effect.fn("Tmux.windows")(function* () {
    return yield* run("list-windows", "-a", "-F", FORMAT).pipe(
      Effect.map(parse),
      Effect.catchIf(
        (error) => error.kind === "failed",
        () => Effect.succeed<Window[]>([]),
      ),
    )
  })

  /** The last lines of many windows with one call. */
  const lines = Effect.fn("Tmux.lines")(function* (ids: ReadonlyArray<string>, count: number) {
    if (ids.length === 0) return new Map<string, string[]>()
    const mark = `openrho-${crypto.randomUUID()}`
    const text = yield* run(
      ...ids.flatMap((id, index) => [
        ...(index === 0 ? [] : [";"]),
        "capture-pane",
        "-p",
        "-t",
        id,
        ";",
        "display-message",
        "-p",
        mark,
      ]),
    ).pipe(Effect.orElseSucceed(() => ""))
    const parts = text.split(`${mark}\n`)
    return new Map(ids.map((id, index) => [id, lastLines(parts[index] ?? "", count)]))
  })

  /**
   * A session of its own that holds this one window and no other. When the window's program ends, the session is empty and
   * the terminal ends with it, so what is typed never lands in the next window. It has its window before anybody sees it,
   * so opening it changes no size elsewhere, and it rings only for its own. The person's session is not changed.
   */
  const view = Effect.fn("Tmux.view")(function* (
    window: Window,
    size: { readonly cols: number; readonly rows: number },
  ) {
    const name = viewName({ session: window.session, window: window.id }, crypto.randomUUID().slice(0, 8))
    yield* run(
      ...["new-session", "-d", "-s", name, "-x", `${size.cols}`, "-y", `${size.rows}`, "sleep 5"],
      ...[";", "set-option", "-t", `=${name}:`, "status", "off"],
      ...[";", "set-option", "-t", `=${name}:`, "bell-action", "current"],
      // Whatever the person set for their own sessions: this one never leads on to another.
      ...[";", "set-option", "-t", `=${name}:`, "detach-on-destroy", "on"],
      ...[";", "link-window", "-d", "-s", window.id, "-t", `=${name}:9999`],
      ...[";", "select-window", "-t", `=${name}:9999`],
      // The first one only kept the place.
      ...[";", "kill-window", "-t", `=${name}:^`],
    )
    return {
      name,
      command: "sh",
      args: ["-c", ATTACH, "tmux", "attach-session", "-t", `=${name}`, ";", "set-option", "destroy-unattached", "on"],
    }
  })

  const start = Effect.fn("Tmux.start")(function* (
    ref: Ref,
    input: { readonly command: string; readonly cwd?: string; readonly exists: boolean },
  ) {
    const named = ref.window !== undefined && !/^(@|\d+$)/.test(ref.window) ? ["-n", ref.window] : []
    const cwd = input.cwd === undefined ? [] : ["-c", input.cwd]
    const tell = ["-P", "-F", "#{window_id}"]
    const id = yield* input.exists
      ? run("new-window", "-d", ...tell, "-t", `=${ref.session}:`, ...named, ...cwd, input.command)
      : run("new-session", "-d", ...tell, "-s", ref.session, ...named, ...cwd, input.command)
    return id.trim()
  })

  /** Takes tmux's bell mark off a window once the person has answered; tmux itself keeps it until somebody walks by. */
  const unring = Effect.fn("Tmux.unring")(function* (id: string) {
    const name = `${VIEW}unring_${crypto.randomUUID().slice(0, 8)}`
    yield* run(
      ...["new-session", "-d", "-s", name, "sleep 5"],
      ...[";", "link-window", "-d", "-s", id, "-t", `=${name}:9`],
      ...[";", "select-window", "-t", `=${name}:9`],
    ).pipe(Effect.ignore)
    yield* run("kill-session", "-t", `=${name}`).pipe(Effect.ignore)
  })

  const endView = (name: string) => run("kill-session", "-t", `=${name}`).pipe(Effect.ignore)

  /**
   * Lets go of a window whose session was closed. Only our own views still hold it then, and would keep its program
   * running unseen after the person closed it.
   */
  const release = Effect.fn("Tmux.release")(function* (id: string) {
    const text = yield* run("list-windows", "-a", "-F", "#{window_id}\t#{session_name}").pipe(
      Effect.orElseSucceed(() => ""),
    )
    const homes = text.split("\n").flatMap((line) => (line.startsWith(`${id}\t`) ? [line.slice(id.length + 1)] : []))
    if (homes.every((session) => session.startsWith(VIEW))) yield* Effect.forEach(homes, endView, { discard: true })
  })

  const endWindow = (id: string) => run("kill-window", "-t", id).pipe(Effect.asVoid)

  return { windows, lines, view, start, unring, release, endView, endWindow }
}
