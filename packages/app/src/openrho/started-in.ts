import type { JsonValue } from "@openrho/client/promise"
import { Option, Schema } from "effect"

/**
 * On a chat another program started: which one. The program writes it once, when it makes the chat, and brings its own
 * name, color and mark, so no program is named here. It is a label and gives the program no rights. Not `startedIn`,
 * which says that the first words went to a program in the terminal.
 */
export const STARTED_IN_PROGRAM = "openrho/startedIn"

export type StartedInProgram = {
  readonly name: string
  readonly color?: { readonly light: string; readonly dark: string }
  /** One shape in one color. Drawn by us from its lines alone, so nothing of the program loads or runs here. */
  readonly mark?: { readonly viewBox: string; readonly path: string }
}

type Metadata = { readonly [key: string]: JsonValue } | null | undefined

const Hex = Schema.String.check(Schema.isPattern(/^#[0-9a-f]{6}$/i))

// The name also stands in the terminal, where a control character would be a command.
const Program = Schema.Struct({ name: Schema.String.check(Schema.isPattern(/^(?=.*\S)[^\p{C}]{1,40}$/u)) })

const Colored = Schema.Struct({ color: Schema.Struct({ light: Hex, dark: Hex }) })

const Marked = Schema.Struct({
  mark: Schema.Struct({
    viewBox: Schema.String.check(Schema.isPattern(/^-?[\d.]{1,8}(?: -?[\d.]{1,8}){3}$/)),
    path: Schema.String.check(Schema.isPattern(/^[MLHVCSQTAZ\d\s.,e+-]+$/i), Schema.isMaxLength(16_384)),
  }),
})

const program = Schema.decodeUnknownOption(Program)

const colored = Schema.decodeUnknownOption(Colored)

const marked = Schema.decodeUnknownOption(Marked)

/** The program that started the chat. A color or mark that makes no sense is left out; the name still stands. */
export function startedInProgram(metadata: Metadata): StartedInProgram | undefined {
  const written = metadata?.[STARTED_IN_PROGRAM]
  const found = Option.getOrUndefined(program(written))

  if (!found) return

  return {
    name: found.name.trim(),
    color: Option.getOrUndefined(colored(written))?.color,
    mark: Option.getOrUndefined(marked(written))?.mark,
  }
}
