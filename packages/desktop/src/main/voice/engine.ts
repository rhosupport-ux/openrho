/** The voice engine as an Electron utility process: its own threads and memory, and a crash costs only the voice. */
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { utilityProcess } from "electron"
import type { EngineProcess } from "@openrho/voice-kit"

// What a process needs to start and find its temp folder, never the app's keys.
const ENV = ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "WINDIR", "HOME", "USERPROFILE", "TMP", "TEMP", "TMPDIR"]

const LIBRARY_PATHS = ["LANG", "LD_LIBRARY_PATH", "DYLD_LIBRARY_PATH"]

export function engineUnavailableReason() {
  const missing = "The on-device voice engine is not installed with this build."
  const platform = process.platform === "win32" ? "win" : process.platform

  try {
    const binding = createRequire(import.meta.url).resolve("sherpa-onnx-node")
    createRequire(binding).resolve(`sherpa-onnx-${platform}-${process.arch}/package.json`)

    return null
  } catch {
    return missing
  }
}

const ENGINES = {
  voice: "OpenRho Voice",
  dictation: "OpenRho Dictation",
  turn: "OpenRho Turn Detection",
  ear: "OpenRho Ear",
}

export function startEngine(kind: keyof typeof ENGINES): EngineProcess {
  const child = utilityProcess.fork(join(dirname(fileURLToPath(import.meta.url)), `${kind}-engine.js`), [], {
    serviceName: ENGINES[kind],
    stdio: ["ignore", "ignore", "pipe"],
    env: Object.fromEntries(
      [...ENV, ...LIBRARY_PATHS].flatMap((name) =>
        process.env[name] === undefined ? [] : [[name, process.env[name]]],
      ),
    ),
  })

  let stderr = ""
  child.stderr?.on("data", (chunk: Buffer) => (stderr = (stderr + chunk.toString()).slice(-400)))

  return {
    get pid() {
      return child.pid
    },
    post: (message) => child.postMessage(message),
    onMessage: (listener) => void child.on("message", listener),
    onExit: (listener) => void child.on("exit", (code) => listener(code, stderr)),
    kill: () => void child.kill(),
  }
}
