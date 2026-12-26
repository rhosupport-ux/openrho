export * as ClaudeUsage from "./usage.js"

import os from "node:os"
import type { HarnessLive } from "../../../../session/harness/live.js"
import { ClaudeIO } from "./io.js"
import { ClaudeProbe } from "./probe.js"
import { ClaudeQueryOptions } from "./query-options.js"
import { ClaudeSDK } from "./sdk.js"

const TIMEOUT_MS = 90_000

/**
 * What is left of the plan the installed Claude is signed into, asked of Claude itself, the way its own /usage does.
 * No prompt is sent, so no model is called; OpenRho never opens the sign-in.
 */
export async function read(configDir: string, io: ClaudeIO.Interface = ClaudeIO.real): Promise<HarnessLive.PlanWindow[]> {
  const executable = io.which()
  if (!executable) throw new Error("claude is not installed")
  const { query } = await ClaudeSDK.load()
  const stop = Promise.withResolvers<void>()
  const session = query({
    prompt: (async function* (): AsyncGenerator<never> {
      await stop.promise
    })(),
    options: {
      ...ClaudeQueryOptions.base({
        executable,
        io,
        connection: ClaudeQueryOptions.withoutDefaultFolder({ CLAUDE_CONFIG_DIR: configDir }, io),
      }),
      // A folder of its own: a usage ask must not run in whatever project the server was started in.
      cwd: os.tmpdir(),
      persistSession: false,
    },
  })
  const late = setTimeout(() => session.close(), TIMEOUT_MS)
  try {
    const init = await session.initializationResult()
    // A folder without a sign-in has no plan to ask about, and OpenRho never opens the sign-in.
    if (!ClaudeProbe.isLoggedIn(init.account)) return []
    // Only the two rate-limit windows are used: skip Claude's scan of every local transcript behind them.
    const usage = await session.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true })
    const limits = usage.rate_limits
    if (!limits) return []
    const asOf = Date.now()
    return (
      [
        ["five_hour", limits.five_hour],
        ["week", limits.seven_day],
      ] as const
    ).flatMap(([window, limit]) =>
      typeof limit?.utilization !== "number"
        ? []
        : [
            {
              harness: "claude" as const,
              account: init.account.email,
              window,
              leftPercent: Math.max(0, Math.min(100, Math.round(100 - limit.utilization))),
              ...(limit.resets_at ? { resetsAt: Date.parse(limit.resets_at) } : {}),
              asOf,
            },
          ],
    )
  } finally {
    clearTimeout(late)
    stop.resolve()
    session.close()
  }
}
