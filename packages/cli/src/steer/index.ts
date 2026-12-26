import { homedir } from "node:os"
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio"
import { Global } from "@openrho/util/global"
import { makeServer, type Options } from "./server"

/** Serves OpenRho's tools on stdin and stdout until the other agent closes them, or `signal` ends the command. */
export async function steer(options: Pick<Options, "connect" | "ready">, signal: AbortSignal) {
  const server = makeServer({ ...options, home: homedir(), settings: process.env.OPENRHO_CONFIG_DIR ?? Global.Path.config })
  const closed = new Promise<void>((resolve) => {
    server.onclose = () => resolve()
    process.stdin.once("end", resolve)
    process.stdin.once("close", resolve)
    signal.addEventListener("abort", () => resolve(), { once: true })
  })
  await server.connect(new StdioServerTransport())
  await closed
  await server.close()
}
