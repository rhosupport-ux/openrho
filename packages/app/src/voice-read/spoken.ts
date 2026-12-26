/** What is worth hearing of a reply: the words. No thoughts, code, tables, addresses or long paths. */
export function spokenText(markdown: string) {
  let code = false

  return (
    markdown
      .replace(/<think(?:ing)?>[^]*?(?:<\/think(?:ing)?>|$)/gi, "")
      .replace(/```[^]*?(?:```|$)/g, () => {
        if (code) return " "
        code = true

        return " a code block. "
      })
      .replace(/<table\b[^>]*>[^]*?(?:<\/table>|$)/gi, "")
      .replace(/^[ \t]*\|.*\|[ \t]*$/gm, "")
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/https?:\/\/\S+/g, "")
      // A path with its start, or one that ends in a file; "and/or" and "24/7" are words.
      .replace(/(?<![\w/\\])(?:[A-Za-z]:[\\/]|~\/|\.{1,2}\/|\/)[\w.@+-]+(?:[\\/][\w.@+-]+)*/g, "a path")
      .replace(/(?<![\w/])(?:[\w.@+-]+\/)+[\w.@+-]*\w\.[a-z]\w{0,4}\b/gi, "a path")
      // A plain name in code marks is part of the sentence; anything with signs in it is not for the ear.
      .replace(/`([^`\n]*)`/g, (_, words: string) => (/^[\p{L}\p{N}][\p{L}\p{N} .'-]*$/u.test(words) ? words : ""))
      .replace(/^[ \t]{0,3}(#{1,6}|>|[-*+]|\d+\.)[ \t]+/gm, "")
      .replace(/(\*\*|__|\*|_)(\S[^*_]*?)\1/g, "$2")
      .replace(/[ \t]+/g, " ")
      .replace(/^[ \t]+|[ \t]+$/gm, "")
      .replace(/ ([.,!?])/g, "$1")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
  )
}

const FIRST_PIECE = 20

const PIECE = 400

/**
 * A long reply in pieces that are asked for one after the other: the first sentence alone, so it starts to speak at
 * once, then a few sentences each. A service may also refuse a text longer than this (Premium takes 1,000 characters).
 */
export function spokenPieces(text: string) {
  const sentences = text
    .split(/(?<=[.!?…:;])\s+|\n+/)
    .flatMap((sentence) => sentence.match(new RegExp(`.{1,${PIECE}}(?:\\s|$)|\\S{1,${PIECE}}`, "g")) ?? [])
    .map((sentence) => sentence.trim())
    .filter(Boolean)

  const pieces: string[] = []

  for (const sentence of sentences) {
    const last = pieces.at(-1)
    const room = pieces.length === 1 ? FIRST_PIECE : PIECE - sentence.length

    if (last !== undefined && last.length < room) pieces[pieces.length - 1] = `${last} ${sentence}`
    else pieces.push(sentence)
  }

  return pieces
}
