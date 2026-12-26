import { cancel, confirm, isCancel, log } from "@clack/prompts"
import { EOL } from "os"
import { Effect, Option, Schedule } from "effect"
import { Service } from "@openrho/client/effect/service"
import { OpenRho } from "@openrho/client/promise"
import { renderUnicodeCompact } from "@openrho/util/qr"
import { Commands } from "../commands"
import { Runtime } from "../../framework/runtime"
import { ServiceConfig } from "../../services/service-config"
import { isLoopback, serverURLs } from "../../services/service-urls"

export default Runtime.handler(
  Commands.commands.pair,
  Effect.fn("cli.pair")(function* (input: Runtime.Input<typeof Commands.commands.pair>) {
    const config = yield* ServiceConfig.read()
    if (config.disabled === true)
      return yield* Effect.fail(
        new Error("Pairing requires the background service; run `rho service unset disabled` first"),
      )
    if (input.remote && Option.isSome(input.url))
      return yield* Effect.fail(new Error("--remote cannot be combined with --url"))
    if (input.remote) return yield* pairAccount(input)
    const endpoint = yield* Service.ensure(yield* ServiceConfig.options())
    const client = OpenRho.make({ baseUrl: endpoint.url, headers: Service.headers(endpoint) })
    const urls = yield* serverURLs(client, input.url)
    const pairing = yield* Effect.tryPromise({ try: () => client.server.pair(), catch: (cause) => cause })
    const links = urls.map((url) => new URL(`/auth/connect/${pairing.code}`, url).href)
    // Loopback URLs are useless to the scanning device, so the QR code only carries reachable addresses.
    const reachable = urls.filter((url) => !isLoopback(new URL(url).hostname))
    process.stdout.write(
      [
        "",
        `  Open a link to connect. Links work once and expire in ${Math.round(pairing.expires_in / 60)} minutes.`,
        "",
        ...(links.length ? links.map((link) => `  ${link}`) : ["  (no server URLs)"]),
        ...(reachable.length
          ? [
              "",
              // renderUnicodeCompact separates rows with "\n" on every platform, so splitting on EOL ("\r\n" on Windows) indents only the first row.
              renderUnicodeCompact(JSON.stringify({ code: pairing.code, urls: reachable }), {
                border: 2,
              })
                .split("\n")
                .map((line) => "  " + line)
                .join(EOL),
            ]
          : []),
        "",
      ].join(EOL) + EOL,
    )

    if (Option.isSome(input.url)) return
    const url = new URL(endpoint.url)
    if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) return
    process.stderr.write(
      [
        `  Over SSH? Forward the port, then open the link on your machine:`,
        `  ssh -L ${url.port}:${url.hostname}:${url.port} <host>`,
        `  If port ${url.port} is busy locally, forward another port and use it in the link.`,
        "",
        "  To connect from other devices, run `rho service set hostname 0.0.0.0`.",
        "",
      ].join(EOL) + EOL,
    )
  }),
)

/** What letting the phone in means, said before it is switched on. */
export const remoteFacts = [
  "Your phone reaches this computer through your RHOBEAR account, from anywhere.",
  "It goes through our own server, which can read what passes: it is not sealed end to end yet.",
  "It stays on until you run `rho service set remote false`, or turn it off in Machines.",
].join(EOL)

export const remoteWarning = [
  remoteFacts,
  "To pair without our server, run `rho pair`, or `rho pair --url` with an address of your own.",
].join(EOL)

const REFUSED = "Your phone was not let in. To pair locally, run `rho pair`."

export interface RemoteConsentPrompt {
  readonly interactive: () => boolean
  readonly confirm: () => Promise<boolean | symbol>
}

const terminalPrompt: RemoteConsentPrompt = {
  interactive: () => Boolean(process.stdin.isTTY && process.stdout.isTTY),
  confirm: () => confirm({ message: "Let your phone in?", initialValue: true }),
}

// The way through the RHOBEAR account: no code and no link, the phone signs in and this computer is in its list.
const pairAccount = Effect.fnUntraced(function* (input: { readonly yes: boolean }) {
  const phone = yield* ServiceConfig.phone()
  if (!phone.signedIn) return yield* Effect.fail(new Error(ServiceConfig.signInToPair))
  // The policy check may start the service, so a run that could never be accepted stops before it.
  if (!phone.on && !canConsent(input)) return
  const connect = Effect.gen(function* () {
    const endpoint = yield* Service.ensure(yield* ServiceConfig.options())
    return OpenRho.make({ baseUrl: endpoint.url, headers: Service.headers(endpoint) })
  })
  yield* ServiceConfig.assertRemoteAllowed(yield* connect)
  if (!phone.on) {
    if (!(yield* remoteConsent(input))) return
    yield* ServiceConfig.set("remote", "true")
  }
  // Asked for again: ending the old tunnel ends the service that held it.
  const client = yield* connect
  // The service looks at the switch every few seconds, then dials our server.
  const machine = yield* Effect.tryPromise(() => client.experimental.rhobear.remote.get()).pipe(
    Effect.flatMap((state) =>
      state?.online === true && state.machine
        ? Effect.succeed(state.machine)
        : Effect.fail(new Error("Not online yet")),
    ),
    Effect.retry({ schedule: Schedule.spaced("1 second") }),
    Effect.timeoutOption("30 seconds"),
  )
  process.stdout.write(
    [
      "",
      "  Open OpenRho on your phone and sign in with the same account.",
      Option.isSome(machine)
        ? `  This computer is in your list as ${machine.value.name}.`
        : "  Our server does not answer yet. OpenRho keeps trying.",
      "",
    ].join(EOL) + EOL,
  )
})

// Without a terminal to ask on, only --yes lets the phone in.
const canConsent = (input: { readonly yes: boolean }, terminal: RemoteConsentPrompt = terminalPrompt) => {
  if (input.yes || terminal.interactive()) return true
  process.stderr.write([remoteWarning, "Run interactively or pass --yes to continue."].join(EOL) + EOL)
  process.exitCode = 1
  return false
}

// Said and asked each time it is switched on. Returns whether the phone may be let in.
export const remoteConsent = Effect.fn("cli.pair.remote-consent")(function* (
  input: { readonly yes: boolean },
  terminal: RemoteConsentPrompt = terminalPrompt,
) {
  if (!canConsent(input, terminal)) return false
  log.warn(remoteWarning)
  if (input.yes) return true
  const accepted = yield* Effect.promise(terminal.confirm)
  if (isCancel(accepted)) {
    cancel(REFUSED)
    process.exitCode = 130
    return false
  }
  if (accepted !== true) log.info(REFUSED)
  return accepted === true
})
