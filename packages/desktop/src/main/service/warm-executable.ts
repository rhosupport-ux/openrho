import { Worker } from "node:worker_threads"

const code = `
const { parentPort, workerData } = require("node:worker_threads")
const { spawnSync } = require("node:child_process")
const result = spawnSync(workerData.binary, workerData.args, { stdio: "ignore", windowsHide: true })
parentPort.postMessage(result.error ? result.error.message : null)
`

/**
 * Run a new executable once, off the main thread. Windows holds the thread that starts a program until the virus
 * scanner has read all of it, which took a minute on a slow computer, with the window "Not Responding". After this the
 * scanner knows the file, so the real start on the main thread is quick. Answers with what went wrong, if anything;
 * the real start reports its own failure.
 */
export function warmExecutable(binary: string, args: readonly string[] = ["--version"]) {
  return new Promise<string | undefined>((resolve) => {
    const worker = new Worker(code, { eval: true, workerData: { binary, args: [...args] } })
    worker.once("message", (message: string | null) => resolve(message ?? undefined))
    worker.once("error", (error) => resolve(error instanceof Error ? error.message : String(error)))
    worker.once("exit", () => resolve(undefined))
  })
}
