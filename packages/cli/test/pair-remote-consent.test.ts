import { afterEach, beforeEach, expect, test } from "bun:test"
import { Effect } from "effect"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { cliName } from "@openrho/util/brand"
import { remoteConsent, type RemoteConsentPrompt } from "../src/commands/handlers/pair"
import { isolatedEnv } from "./fixture/environment"
import { renderHelp } from "./fixture/help"

let root = ""
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "openrho-pair-remote-consent-"))
})
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true })
  process.exitCode = 0
})

// Records whether the user was asked so tests can assert the prompt was skipped.
function terminal(input: { readonly interactive: boolean; readonly answer?: boolean | symbol }) {
  const asked: true[] = []
  const prompt: RemoteConsentPrompt = {
    interactive: () => input.interactive,
    confirm: async () => {
      asked.push(true)
      return input.answer ?? false
    },
  }
  return { prompt, asked }
}

const consent = (yes: boolean, prompt: RemoteConsentPrompt) => Effect.runPromise(remoteConsent({ yes }, prompt))

test("a yes lets the phone in, a no and Escape do not, and it is asked each time", async () => {
  const accepting = terminal({ interactive: true, answer: true })
  expect(await consent(false, accepting.prompt)).toBe(true)
  expect(await consent(false, accepting.prompt)).toBe(true)
  expect(accepting.asked).toHaveLength(2)

  const declining = terminal({ interactive: true, answer: false })
  expect(await consent(false, declining.prompt)).toBe(false)
  expect(declining.asked).toHaveLength(1)

  expect(await consent(false, terminal({ interactive: true, answer: Symbol("clack:cancel") }).prompt)).toBe(false)
})

test("without a terminal only --yes lets the phone in", async () => {
  const headless = terminal({ interactive: false })
  expect(await consent(false, headless.prompt)).toBe(false)
  expect(process.exitCode).toBe(1)
  expect(await consent(true, headless.prompt)).toBe(true)
  expect(headless.asked).toHaveLength(0)
})

test("pair --remote says how to sign in, then without a terminal what it means, and turns nothing on", async () => {
  const cli = async (args: string[]) => {
    const child = Bun.spawn([process.execPath, "run", path.join(import.meta.dir, "../src/index.ts"), ...args], {
      env: isolatedEnv(root),
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    })
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ])
    return { output: stdout + stderr, exitCode }
  }
  const [signedOut, help] = await Promise.all([cli(["pair", "--remote"]), renderHelp(["pair", "--help"])])
  expect(signedOut.exitCode).toBe(1)
  expect(signedOut.output).toContain("Sign in to pair: run `rho auth login rhobear` here")
  expect(signedOut.output).toContain("`rho pair --url https://your-computer.example`")

  const data = path.join(root, "data", cliName)
  await fs.mkdir(data, { recursive: true })
  await fs.writeFile(
    path.join(data, "cloud.json"),
    JSON.stringify({ url: "http://127.0.0.1:9", email: "synthetic@example.test", signedInAt: "", sessionId: "s1" }),
  )
  const pair = await cli(["pair", "--remote"])
  expect(pair.exitCode).toBe(1)
  expect(pair.output).toBe(
    [
      "Your phone reaches this computer through your RHOBEAR account, from anywhere.",
      "It goes through our own server, which can read what passes: it is not sealed end to end yet.",
      "It stays on until you run `rho service set remote false`, or turn it off in Machines.",
      "To pair without our server, run `rho pair`, or `rho pair --url` with an address of your own.",
      "Run interactively or pass --yes to continue.",
      "",
    ].join(os.EOL),
  )
  expect(await Array.fromAsync(new Bun.Glob("**/service*.json").scan({ cwd: root, dot: true }))).toEqual([])
  expect(await Bun.file(path.join(data, "remote.json")).exists()).toBe(false)
  expect(help.exitCode).toBe(0)
  expect(help.stdout).toContain("--yes")
})
