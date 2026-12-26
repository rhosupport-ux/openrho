// Apart from `launch-links.ts`, which needs Electron: these only read a command line.
import { CALL_TAKEN, READ_SCHEMES } from "../../shared/deep-links"

/** The orb's "Call Rho" starts the app with this flag (`packages/orb/src/call.ts`). */
const CALL_FLAG = "--call"

/** The links of this start. A relaunch starts with the same arguments, and its `--call` was already answered. */
export function startLinks(argv: readonly string[], env: Record<string, string | undefined>) {
  const links = deepLinkArguments(env[CALL_TAKEN] ? argv.filter((arg) => arg !== CALL_FLAG) : argv)
  if (argv.includes(CALL_FLAG)) env[CALL_TAKEN] = "1"
  return links
}

export function deepLinkArguments(argv: readonly string[]) {
  const links = argv.filter((arg) => READ_SCHEMES.some((scheme) => arg.startsWith(`${scheme}://`)))

  // A web page can hand the app a link, never a flag, and no link of its own reads as this one. A start that carries a
  // link is that link's start, so words slipped in beside it do not open the microphone.
  if (links.length || !argv.includes(CALL_FLAG)) return links

  return ["rho-menu://call"]
}
