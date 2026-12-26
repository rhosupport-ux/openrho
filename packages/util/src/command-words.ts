/** The words of one line of text, quotes taken off. For text no shell scanner reads: cmd.exe, a string inside a script. */
export function split(text: string) {
  const parts: string[][] = [[]]
  let word: string | undefined
  let quote = ""
  const close = () => {
    if (word !== undefined) parts.at(-1)!.push(word)
    word = undefined
  }
  for (const char of text) {
    if (quote) {
      if (char === quote) quote = ""
      else word = (word ?? "") + char
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      word ??= ""
      continue
    }
    if (/\s/.test(char) && char !== "\n") {
      close()
      continue
    }
    if (/[;&|\n]/.test(char)) {
      close()
      if (parts.at(-1)!.length) parts.push([])
      continue
    }
    word = (word ?? "") + char
  }
  close()
  return parts.filter((part) => part.length > 0)
}
