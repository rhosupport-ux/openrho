import { oldLinkScheme } from "./legacy-name"

/** The link names this app claims on the computer. */
export const LINK_SCHEMES = ["openrho"] as const

/** The link names it reads when one is handed to it. */
export const READ_SCHEMES = [...LINK_SCHEMES, oldLinkScheme] as const

// `openrho://console/authorized?window=<id>` brings back the window that started a Console sign-in. Main handles it
// itself; every other `openrho://` link goes to the app (`packages/app/src/shell/deep-links/machine.ts`).

export function consoleReturnWindow(value: string) {
  const url = parseDeepLink(value)

  if (url?.hostname !== "console" || url.pathname !== "/authorized") return
  const id = url.searchParams.get("window")

  if (!id || id.length > 256 || /[\u0000-\u001f\u007f]/.test(id)) return

  return id
}

function parseDeepLink(value: string) {
  if (!URL.canParse(value)) return
  const url = new URL(value)

  if (url.protocol !== "openrho:") return

  return url
}

/** In the environment once a start's `--call` has been taken: a relaunch keeps both, and must not call by itself. */
export const CALL_TAKEN = "OPENRHO_CALL_TAKEN"
