import type { Prompt } from "@/composer/state"

/** The other programs a chat can go on in, as the engine found them on the computer it runs on. */
export type GoOnProgram = {
  id: "claude" | "codex" | "pi" | "kimi" | "grok"
  name: string
  path: string
}

/**
 * Claude, Codex and Pi take their first message as an argument. Kimi Code and Grok Build are not known to, so they
 * start without one and the sentence waits on the clipboard.
 */
const FIRST_MESSAGE_ARGUMENT: Record<GoOnProgram["id"], boolean> = {
  claude: true,
  codex: true,
  pi: true,
  kimi: false,
  grok: false,
}

/** The first message another program reads: where the hand-over is and what to do with it. */
export const goOnSentence = (file: string) => "Read " + file + " and go on."

export type GoOnTerminal = {
  command: string
  args: string[]
  /** The same sentence, for a program that does not take it as an argument. */
  clipboard?: string
}

/** Command and arguments stay apart, never a shell string: a path with spaces or quotes is harmless on Windows too. */
export function goOnTerminal(program: GoOnProgram, file: string): GoOnTerminal {
  return terminalWith(program, goOnSentence(file))
}

/**
 * On Windows a program is often a small `.cmd` file, which reads its arguments a second time as a command line: these
 * signs would mean something there, and the words end at a new line.
 */
const READ_TWICE = /["%^&|<>!\r\n]/

/** The program with the person's own words as its first message. */
export function terminalWith(program: GoOnProgram, words: string): GoOnTerminal {
  const plain = !(/\.(?:cmd|bat)$/i.test(program.path) && READ_TWICE.test(words))

  return FIRST_MESSAGE_ARGUMENT[program.id] && plain
    ? // A first word like "-p" is a word here, not a switch of the program.
      { command: program.path, args: [words.startsWith("-") ? ` ${words}` : words] }
    : { command: program.path, args: [], clipboard: words }
}

/** What stands in the box as plain words. A file of this computer goes along by its path, for the program to read. */
export function wordsFor(prompt: Prompt) {
  const words = prompt
    .map((part) => ("content" in part ? part.content : ""))
    .join("")
    .trim()
  const files = prompt.flatMap((part) => (part.type === "path" ? [part.path] : []))

  return [words, ...files].filter(Boolean).join("\n")
}

/** In the chat's own metadata: the program its first words went to. */
export const STARTED_IN = "startedIn"

export const startedIn = (metadata: Readonly<Record<string, unknown>> | undefined) => {
  const name = metadata?.[STARTED_IN]

  return typeof name === "string" ? name : undefined
}

const TITLE_LENGTH = 60

/** The first line, cut at a word when it is long. */
export function chatTitle(words: string) {
  const line = (words.split("\n")[0] ?? "").trim()

  if (line.length <= TITLE_LENGTH) return line
  const cut = line.slice(0, TITLE_LENGTH)

  return `${cut.slice(0, cut.lastIndexOf(" ") > 20 ? cut.lastIndexOf(" ") : TITLE_LENGTH)}…`
}

/** The sentence about a program's own rules has not been said yet on this computer. */
export function shouldAsk(id: string, said: readonly string[]) {
  return !said.includes(id)
}

/** Remembers a program whose sentence was said, keeping the list as it was when it already holds it. */
export function rememberIn(said: readonly string[], id: string): readonly string[] {
  return said.includes(id) ? said : [...said, id]
}
