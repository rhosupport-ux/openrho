import { execFile } from "node:child_process"
import { powerSaveBlocker } from "electron"
import { Schema } from "effect"
import { builtinMainContext } from "@opencode/plugin/gui/builtin"
import type { Plugin } from "@opencode/plugin/gui/main"
import { Pairing } from "./contract"
import { createDispatch } from "./dispatch"
import {
  createPairingMainState,
  pairingMainEffectFailed,
  selectBlocker,
  transitionPairingMain,
  type PairingMainEffect,
  type ServiceRequest,
} from "./main-machine"
import { parseTailscaleCheck, parseTailscaleError, parseTailscaleLogin, parseTailscaleServe } from "./tailscale"
import type { TailscaleStep } from "./machine"

type Waiter = {
  resolve: (value: boolean | TailscaleStep | undefined) => void
  reject: (error: Error) => void
}

/** The tailscale CLI, which main runs where the background service's CLI runs. */
const tailscaleCommand = process.platform === "win32" ? "tailscale.exe" : "tailscale"

const setup: Plugin.MainSetup = (ctx) => {
  // Whether main keeps the display awake; stored before in the desktop's own settings namespace.
  const stored = builtinMainContext(ctx).storage.store("keepScreenActive", {
    schema: Schema.Boolean,
    initial: false,
    from: { state: ["opencode.settings", "keepScreenActive"] },
  })

  const cli = ctx.cli
  const log = ctx.log
  const current = { state: createPairingMainState(), waiter: 0 }
  // Each running command's abort controller, and each caller waiting on a command.
  const commands = new Map<number, AbortController>()
  const waiters = new Map<number, Waiter>()

  const dispatch = createDispatch({
    read: () => current.state,
    write: (state) => {
      current.state = state
    },
    transition: transitionPairingMain,
    run: (effect: PairingMainEffect) => run(effect),
    failed: pairingMainEffectFailed,
  })

  // The OS can drop the blocker, so whether main holds it is asked each time.
  const screenActive = () => {
    const id = selectBlocker(current.state)

    return id !== undefined && powerSaveBlocker.isStarted(id)
  }

  const run = (effect: PairingMainEffect) => {
    if (effect.type === "blocker.start")
      return dispatch({ type: "blocker.started", id: powerSaveBlocker.start("prevent-display-sleep") })

    if (effect.type === "blocker.stop") {
      if (powerSaveBlocker.isStarted(effect.id)) powerSaveBlocker.stop(effect.id)

      return
    }

    if (effect.type === "persist.screen") return stored.set(effect.enabled)

    if (effect.type === "service.abort") {
      commands.get(effect.attempt)?.abort()
      commands.delete(effect.attempt)

      return
    }

    if (effect.type === "waiter.resolve" || effect.type === "waiter.reject") {
      const waiter = waiters.get(effect.waiter)

      waiters.delete(effect.waiter)

      if (effect.type === "waiter.resolve") return waiter?.resolve(effect.value)

      return waiter?.reject(new Error(effect.message))
    }

    // Remote access is a setting of the background service, so it changes through the CLI the app runs, as with
    // `opencode pair --remote`. The Tailscale commands run their own binary the same way, so no key of ours ever
    // exists: the sign-up and the sign-in are Tailscale's. A hung command ends at its timeout, so the next one
    // always runs.
    const attempt = effect.attempt
    const controller = new AbortController()

    if (effect.type === "tailscale.exec") {
      commands.set(attempt, controller)
      execFile(
        tailscaleCommand,
        [...effect.args],
        { signal: AbortSignal.any([ctx.signal, controller.signal]), timeout: effect.timeoutMs, windowsHide: true },
        (error, stdout, stderr) => {
          commands.delete(attempt)

          const answered = tailscaleAnswer(effect.args[0] ?? "", error, stdout)

          if (answered) return dispatch({ type: "service.answered", attempt, value: answered })

          log.write("error", "pairing tailscale command failed", { args: effect.args, error: error?.message, stderr })
          dispatch({
            type: "service.failed",
            attempt,
            message: error?.message ?? "Pairing tailscale command failed",
          })
        },
      )

      return
    }

    commands.set(attempt, controller)
    execFile(
      cli.command[0] ?? "opencode",
      [...cli.command.slice(1), "service", ...effect.args],
      { signal: AbortSignal.any([ctx.signal, controller.signal]), timeout: effect.timeoutMs, windowsHide: true },
      (error, stdout, stderr) => {
        commands.delete(attempt)

        if (!error) return dispatch({ type: "service.succeeded", attempt, stdout: stdout.trim() })
        log.write("error", "pairing service command failed", { args: effect.args, error: error.message, stderr })
        dispatch({ type: "service.failed", attempt, message: error.message })
      },
    )
  }

  // Queues a command. A read stops when its caller goes away; a change goes on.
  const service = (request: ServiceRequest, signal?: AbortSignal) => {
    current.waiter += 1
    const waiter = current.waiter
    const cancel = () => dispatch({ type: "waiter.cancelled", waiter })

    return new Promise<boolean | TailscaleStep | undefined>((resolve, reject) => {
      waiters.set(waiter, { resolve, reject })
      signal?.addEventListener("abort", cancel, { once: true })
      dispatch({ type: "service.requested", waiter, request })

      if (signal?.aborted) cancel()
    }).finally(() => signal?.removeEventListener("abort", cancel))
  }

  // A Tailscale command answers with the state main parsed from it; anything else is a failed command.
  const tailscale = (
    request: Extract<ServiceRequest, { kind: "tailscale-check" | "tailscale-login" | "tailscale-serve" }>,
    signal?: AbortSignal,
  ): Promise<TailscaleStep> =>
    service(request, signal).then((value) => {
      // The machine answers service jobs with true or false and a closed main with undefined; a Tailscale command
      // always answers with the state it parsed, so the other answers are failures the caller sees.
      if (value === undefined || value === true || value === false)
        throw new Error("Pairing tailscale command answered without a value")

      return value
    })

  if (stored.value) dispatch({ type: "screen.set", enabled: true, started: false })
  ctx.onCleanup(() => dispatch({ type: "disposed" }))

  ctx.provide(Pairing, {
    remote: async (_, caller) => (await service({ kind: "get-remote" }, caller.signal)) === true,
    // Changing the setting stops the service, and starting it again brings it back. A window that closes meanwhile
    // does not cancel the change.
    setRemote: async (enabled) => {
      await service({ kind: "set-remote", enabled })
    },
    screenActive,
    setScreenActive: (enabled) => dispatch({ type: "screen.set", enabled, started: screenActive() }),
    // Tailscale's sign-up is theirs, the sign-in URL is theirs, and Serve's HTTPS name is theirs; main only runs
    // their CLI and reads what it prints.
    tailscale: (_, caller) => tailscale({ kind: "tailscale-check" }, caller.signal),
    tailscaleLogin: (_, caller) => tailscale({ kind: "tailscale-login" }, caller.signal),
    tailscaleServe: (port, caller) => tailscale({ kind: "tailscale-serve", port }, caller.signal),
  })
}

/** What one tailscale command answered, or undefined when it failed, so its call fails instead. */
function tailscaleAnswer(command: string, error: Error | null, stdout: string): TailscaleStep | undefined {
  if (error) return parseTailscaleError(error)

  if (command === "status") return parseTailscaleCheck(stdout)

  if (command === "up") return parseTailscaleLogin(stdout)

  if (command === "serve") return parseTailscaleServe(stdout)

  return undefined
}

export default setup
