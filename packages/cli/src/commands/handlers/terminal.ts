import { EOL } from "node:os"
import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { Effect, Option } from "effect"
import { isTerminalNotFoundError, OpenRho } from "@openrho/client/promise"
import { Service, type Endpoint } from "@openrho/client/effect/service"
import type { Terminals } from "@openrho/schema/terminals"
import { Commands } from "../commands"
import { Runtime } from "../../framework/runtime"
import { ServerConnection } from "../../services/server-connection"
import { attach, type Screen } from "../../terminal/attach"
import { errorMessage } from "../../util/error"

export const NAME = /^[a-z0-9][a-z0-9._-]{0,39}$/

const signs: Record<Terminals.State, string> = {
  needs_you: "needs you",
  working: "working",
  quiet: "quiet",
  done: "done",
  stopped: "stopped",
}

const connect = (endpoint: Endpoint) => OpenRho.make({ baseUrl: endpoint.url, headers: Service.headers(endpoint) })
type Client = ReturnType<typeof connect>

const ask = <A>(run: () => Promise<A>) =>
  Effect.tryPromise({ try: run, catch: (cause) => new Error(errorMessage(cause)) })

export default Runtime.handler(
  Commands.commands.terminal,
  Effect.fn("cli.terminal")(function* (input) {
    const typed = Option.getOrUndefined(input.name)
    const name = typed?.toLowerCase()
    if (name !== undefined && !NAME.test(name))
      return yield* Effect.fail(
        new Error("A short name is letters, digits, dots, dashes and underscores, such as claude-a"),
      )
    const tmux = Option.getOrUndefined(input.tmux)
    const command = Option.getOrUndefined(input.run)
    const host = Option.getOrUndefined(input.on)
    if (name === undefined && (tmux !== undefined || command !== undefined || host !== undefined || input.forget))
      return yield* Effect.fail(new Error("Say which name: rho terminal claude-a --tmux work:claude"))

    const server = yield* ServerConnection.resolve()
    const client = connect(server.endpoint)
    if (name === undefined) return yield* ask(() => list(client))
    if (input.forget) {
      yield* ask(() => client.experimental.terminals.name.remove({ name }))
      process.stdout.write(`Forgot ${name}. Its terminal goes on.${EOL}`)
      return
    }
    if (tmux !== undefined || command !== undefined || host !== undefined) {
      const at = tmux?.indexOf(":") ?? -1
      const target = {
        ...(host !== undefined && { host }),
        ...(tmux !== undefined && {
          tmux: at === -1 ? { session: tmux } : { session: tmux.slice(0, at), window: tmux.slice(at + 1) },
        }),
        ...(command !== undefined && { command, cwd: process.cwd() }),
      }
      yield* ask(() => client.experimental.terminals.name.set({ name, ...target }))
      if (!process.stdin.isTTY || !process.stdout.isTTY) {
        process.stdout.write(`${name} is saved.${EOL}`)
        return
      }
    }
    if (!(yield* ask(() => enter(client, name))))
      return yield* Effect.fail(
        new Error(`No terminal is called "${name}". Give it one: rho terminal ${name} --tmux session:window`),
      )
  }),
)

async function list(client: Client) {
  const [{ terminals }, names] = await Promise.all([
    client.experimental.terminals.list(),
    client.experimental.terminals.names(),
  ])
  // A name whose terminal is not there now still stands in the list: it can be started.
  const rows = [
    ...terminals.map((tile) => [
      tile.name ?? "-",
      signs[tile.state],
      tile.tmux ? `${tile.tmux.session}:${tile.tmux.window}` : "",
      tile.program,
    ]),
    ...names
      .filter((named) => !terminals.some((tile) => tile.name === named.name))
      .map((named) => [
        named.name,
        "not open",
        named.target.tmux?.session ?? "",
        named.target.command ?? named.target.host ?? "",
      ]),
  ]
  if (rows.length === 0) {
    process.stdout.write(`No terminals yet. Name one: rho terminal claude-a --tmux session:window${EOL}`)
    return
  }
  const widths = [0, 1, 2].map((column) => Math.max(...rows.map((row) => row[column].length)))
  for (const row of rows)
    process.stdout.write(
      row
        .map((cell, column) => cell.padEnd(widths[column] ?? 0))
        .join("  ")
        .trimEnd() + EOL,
    )
}

export async function known(client: Client, name: string) {
  return NAME.test(name) && (await client.experimental.terminals.names()).some((named) => named.name === name)
}

/** False when there is no such name. Otherwise shows that terminal here until it ends or the person leaves it. */
export async function enter(client: Client, name: string) {
  if (!(await known(client, name))) return false
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error(`Open ${name} from a terminal window`)
  // Shown inside itself, a window would repeat its own output without end.
  const inside = await ownWindow()
  if (inside !== undefined) {
    const { terminals } = await client.experimental.terminals.list()
    if (terminals.some((tile) => tile.name === name && tile.key === inside)) throw new Error(`This is ${name} already`)
  }
  const tile = await client.experimental.terminals.open({ name, size: screen.size() }).catch((error: unknown) => {
    if (isTerminalNotFoundError(error) && error.kind === "name_unknown") return undefined
    throw error
  })
  if (!tile?.id) return false
  process.stdin.setRawMode(true)
  try {
    const result = await attach({ client, id: tile.id, screen })
    process.stdout.write(
      result.end === "left" ? `${EOL}${name} goes on. Back in: rho ${name}${EOL}` : `${EOL}${name} ended.${EOL}`,
    )
    if (result.end === "ended" && result.exitCode) process.exitCode = result.exitCode
  } finally {
    process.stdin.setRawMode(false)
    process.stdin.pause()
  }
  return true
}

const screen: Screen = {
  size: () => ({ cols: process.stdout.columns || 80, rows: process.stdout.rows || 24 }),
  write: (data) => void process.stdout.write(data),
  onKeys: (listener) => {
    process.stdin.on("data", listener).resume()
    return () => void process.stdin.off("data", listener)
  },
  onResize: (listener) => {
    process.stdout.on("resize", listener)
    return () => void process.stdout.off("resize", listener)
  },
}

/** The key of the tmux window this shell runs in, as the list of terminals has it. */
async function ownWindow() {
  if (!process.env.TMUX || !process.env.TMUX_PANE) return
  const format = "tmux:#{session_name}:#{window_id}"
  const run = promisify(execFile)("tmux", ["display-message", "-p", "-t", process.env.TMUX_PANE, format])
  return run.then(
    (result) => result.stdout.trim(),
    () => undefined,
  )
}
