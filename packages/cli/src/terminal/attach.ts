import {
  isTerminalBusyError,
  isTerminalConflictError,
  isTerminalNotFoundError,
  type OpenRho,
} from "@openrho/client/promise"
import type { Terminals } from "@openrho/schema/terminals"

type Client = ReturnType<typeof OpenRho.make>

/** This shell's own window, as far as it is needed here; `process` outside tests. */
export interface Screen {
  readonly size: () => Terminals.Size
  readonly write: (data: Uint8Array | string) => void
  /** Each returned function ends the listening. */
  readonly onKeys: (listener: (data: Uint8Array) => void) => () => void
  readonly onResize: (listener: () => void) => () => void
}

/**
 * Ctrl+], as telnet and others have it: no shell or editor needs it. A program may have switched this window to another
 * way of sending keys, so it comes as the byte, by the newer key protocol (`ESC [ 93 ; 5 u`) or by modifyOtherKeys
 * (`ESC [ 27 ; 5 ; 93 ~`). 69, 133 and 197 are the same with Caps Lock or Num Lock on; `:3` is the key let go.
 */
const LEAVE = /\x1d|\x1b\[93(?::\d*)*;(?:5|69|133|197)(?::[12])?(?:;[\d:]*)?u|\x1b\[27;5;93~/
/** What was typed right before leaving gets this long to arrive. */
const LAST_KEYS = 2_000
const MAX_INPUT_BYTES = 32 * 1024
/** Whatever a program had switched on in this window goes off again: second screen, mouse, paste marks, keys, colors. */
const RESTORE = `\x1b[?1049l${[1000, 1002, 1003, 1004, 1006, 2004, 1].map((mode) => `\x1b[?${mode}l`).join("")}\x1b[<u\x1b[>4m\x1b[?25h\x1b[0m`

/**
 * Shows a terminal in this shell's window until it ends (`ended`) or the person leaves it (`left`). Nothing is drawn
 * around it: the window itself is the terminal. A connection that breaks goes on from where it was.
 */
export async function attach(input: {
  readonly client: Client
  readonly id: string
  readonly screen: Screen
  readonly retry?: number
}): Promise<{ readonly end: "left" } | { readonly end: "ended"; readonly exitCode?: number }> {
  const { client, screen } = input
  const viewer = crypto.randomUUID()
  const stop = new AbortController()
  const api = client.experimental.terminals
  const pause = () => new Promise((resolve) => setTimeout(resolve, input.retry ?? 1000))
  let failed: unknown
  let left = false

  // One request at a time keeps the order; what is typed meanwhile goes with the next one.
  let typed: number[] = []
  let sending: Promise<void> | undefined
  let n = 0
  const send = () => (sending ??= flush().finally(() => (sending = undefined)))
  const flush = async () => {
    while (typed.length > 0 && !stop.signal.aborted) {
      const part = typed.slice(0, MAX_INPUT_BYTES)
      typed = typed.slice(part.length)
      const body = { id: input.id, viewer, n: ++n, data: Buffer.from(part).toString("base64") }
      while (!stop.signal.aborted) {
        const error = await api.input({ ...body, ...screen.size() }).then(
          () => undefined,
          (error: unknown) => error ?? new Error("The key was not sent"),
        )
        // The end itself comes with the output.
        if (error === undefined || isTerminalConflictError(error) || isTerminalNotFoundError(error)) break
        // The same number again: it is typed once, however often it arrives.
        await (isTerminalBusyError(error) ? new Promise((resolve) => setTimeout(resolve, 100)) : pause())
      }
    }
  }

  /** Up to here the output is old: the program that asked this window something has its answer long since. */
  let old = 0
  let seen: number | undefined
  const ends = [
    screen.onKeys((data) => {
      if (left) return
      const at = Buffer.from(data).toString("latin1").search(LEAVE)
      const keys = at === -1 ? data : data.subarray(0, at)
      if (keys.length > 0) {
        typed.push(...(seen !== undefined && seen < old ? [] : keys))
        void send()
      }
      if (at === -1) return
      left = true
      const late = new Promise((resolve) => setTimeout(resolve, LAST_KEYS))
      void Promise.race([send(), late]).then(() => stop.abort())
    }),
    screen.onResize(() => {
      void api.resize({ id: input.id, viewer, ...screen.size() }).catch(() => {})
    }),
  ]

  try {
    while (!stop.signal.aborted) {
      try {
        for await (const event of api.stream(
          { id: input.id, viewer, ...(seen !== undefined && { after: seen }) },
          { signal: stop.signal },
        )) {
          switch (event.type) {
            case "pane":
              old = event.terminal.lastSeq ?? 0
              if (seen === undefined) void api.resize({ id: input.id, viewer, ...screen.size() }).catch(() => {})
              break
            case "reset":
              screen.write(`${RESTORE}\x1b[2J\x1b[H`)
              screen.write(Buffer.from(event.checkpoint, "base64"))
              seen = event.seq
              break
            case "output":
              screen.write(Buffer.from(event.data, "base64"))
              seen = event.seq
              break
            case "exit":
              return { end: "ended", exitCode: event.terminal.exitCode }
          }
        }
      } catch (error) {
        if (isTerminalNotFoundError(error) || isTerminalConflictError(error)) return { end: "ended" }
        failed = error
      }
      if (!stop.signal.aborted) await pause()
      // Never reached at all: say why instead of trying for ever.
      if (failed !== undefined && seen === undefined && !stop.signal.aborted) throw failed
    }
    return left ? { end: "left" } : { end: "ended" }
  } finally {
    stop.abort()
    for (const end of ends) end()
    screen.write(RESTORE)
  }
}
