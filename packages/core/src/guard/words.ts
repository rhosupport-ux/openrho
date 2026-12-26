export * as GuardWords from "./words.js"

// Also what a step is told by (`@openrho/util/command-kind`), so it lives in util.
export { split } from "@openrho/util/command-words"

/**
 * A variable that holds a key, by its name: one pasted into the chat, or one that says so. KEY and TOKEN are also parts
 * of other words (KEYBOARD, MONKEY) and of what is counted (TOKEN_COUNT), so they stand as a word of their own.
 */
export const SECRET_NAME = String.raw`PASTED_\w+|\w*(?:SECRET|PASSWORD|PASSWD|CREDENTIAL)\w*|(?:\w*_)?(?:API|AUTH|ACCESS|PRIVATE|CLIENT|REFRESH|BEARER|SESSION)?(?:KEY|TOKEN)S?(?:_(?!(?:COUNT|LIMIT|FOUND|LEFT|USED|TOTAL|MAX|MIN|NAME|TYPE|LENGTH|SIZE)S?\b)\w+)?`

/** Files a command's redirects write to, read from its own text: `echo hi > /etc/x` gives `/etc/x`. */
export function writes(text: string) {
  const found: string[] = []
  // A heredoc's body is the text that is written, not more of the command.
  const line = /<<-?\s*\\?['"]?[A-Za-z_]/.test(text) ? (text.split("\n")[0] ?? "") : text
  let quote = ""
  for (let index = 0; index < line.length; index++) {
    const char = line[index]
    if (quote) {
      if (char === "\\" && quote === '"') index++
      else if (char === quote) quote = ""
      continue
    }
    if (char === "\\") {
      index++
      continue
    }
    if (char === "'" || char === '"') {
      quote = char
      continue
    }
    if (char !== ">" || line[index - 1] === "=" || line[index - 1] === "-") continue
    const rest = /^>?[>|]?\s*("[^"]*"|'[^']*'|[^\s;&|<>()]+)/.exec(line.slice(index))
    if (line[index + 1] === "&" || line[index + 1] === "(") continue
    if (rest) {
      found.push(rest[1].replace(/^["']|["']$/g, ""))
      index += rest[0].length - 1
    }
  }
  return found.filter((file) => !/^(?:\/dev\/(?:null|stdout|stderr|tty|fd\/\d+)|\$null|nul)$/i.test(file))
}

/** Files a command's text is fed from: `cat < x` gives `x`. A heredoc and `<(…)` are no files. */
export function reads(text: string) {
  const plain = text
    .split("\n", 1)[0]
    .replace(/"([^"]*)"|'([^']*)'/g, (all, one, two, at: number, whole: string) =>
      /<\s*$/.test(whole.slice(0, at)) ? (one ?? two ?? "") : " ".repeat(all.length),
    )
  return Array.from(plain.matchAll(/(?:^|[^<])<(?![<&(])\s*([^\s;&|<>()]+)/g), (match) => match[1])
}

/** The strings written out in a program's text, those of one list joined as one command. */
export function literals(code: string) {
  const text = code.length > 200_000 ? code.slice(0, 200_000) : code
  const strings = (part: string) =>
    Array.from(part.matchAll(/"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g), (match) =>
      (match[1] ?? match[2] ?? match[3] ?? "").replace(/\\(["'`\\])/g, "$1"),
    )
  return [
    ...strings(text),
    ...Array.from(text.matchAll(/\[([^\][]{3,2000})\]|\(([^()]{3,2000})\)/g), (match) => {
      const words = strings(match[1] ?? match[2] ?? "")
      // `["rm", "-rf", folder]`: which folder shows only once it runs.
      return words[0] === "rm" &&
        words.slice(1).every((word) => word.startsWith("-")) &&
        /,\s*\*?[A-Za-z_]/.test(match[0])
        ? [...words, "$folder"].join(" ")
        : words.join(" ")
    }),
  ].filter((item) => item.length > 1 && item.length < 4000)
}
