import type { UpdaterState } from "@openrho/plugin/gui/updater"

/**
 * What the Update button says; undefined shows none.
 * - `ready`: a press installs and restarts.
 * - `busy`: a chat works, which the restart would cut off; a press waits for it.
 * - `wait`: it installs by itself after the last chat.
 * - `failed`: the last try did not install it; a press tries again.
 * - `download`: this build cannot install it; a press opens the download.
 * - `now`: it is being installed.
 */
export type UpdateKind = "ready" | "busy" | "wait" | "failed" | "download" | "now"

export function updateKind(input: {
  state: UpdaterState | undefined
  working: boolean
  waiting: boolean
  failed: boolean
}): UpdateKind | undefined {
  const { state } = input

  if (state?.status === "installing") return "now"

  if (state?.status === "download-required") return "download"

  if (state?.status !== "ready") return undefined

  if (input.waiting) return "wait"

  if (input.working) return "busy"

  return input.failed ? "failed" : "ready"
}
