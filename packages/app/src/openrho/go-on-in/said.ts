import { Option, Schema } from "effect"
import { createSignal } from "solid-js"
import { rememberIn } from "./model"

/** The programs whose sentence about their own rules was said on this computer, kept across restarts. */
const KEY = "openrho.goOn.said"

const decode = Schema.decodeUnknownOption(Schema.Array(Schema.String))

function read(): readonly string[] {
  try {
    return Option.getOrElse(decode(JSON.parse(globalThis.localStorage?.getItem(KEY) ?? "[]")), () => [])
  } catch {
    return []
  }
}

const [said, setSaid] = createSignal<readonly string[]>(read())

export const saidPrograms = () => said()

export function rememberProgram(id: string) {
  const next = rememberIn(said(), id)

  if (next === said()) return

  setSaid(next)

  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(next))
  } catch {
    // A full disk must not stop the terminal from opening.
  }
}
