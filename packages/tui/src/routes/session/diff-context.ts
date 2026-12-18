// The app's diff shows one line of context around each change. Unified patches from the engine carry three, so this
// cuts each hunk down, splitting it where the changes are further apart, and leaves anything it cannot read as is.

type Line = { text: string; old: number; new: number }

export function trimDiffContext(patch: string, context: number) {
  const lines = patch.split("\n")
  const first = lines.findIndex((line) => line.startsWith("@@"))
  if (first < 0) return patch
  const out = lines.slice(0, first)
  let hunk: Line[] = []
  let old = 0
  let next = 0
  const flush = () => {
    const changed = hunk.flatMap((line, index) => (line.text[0] === "+" || line.text[0] === "-" ? [index] : []))
    const keep = hunk.map((_, index) => changed.some((at) => Math.abs(at - index) <= context))
    let start = -1
    for (let index = 0; index <= hunk.length; index++) {
      if (index < hunk.length && (keep[index] || (hunk[index]!.text[0] === "\\" && keep[index - 1]))) {
        if (start < 0) start = index
        continue
      }
      if (start < 0) continue
      const part = hunk.slice(start, index)
      const olds = part.filter((line) => line.text[0] === " " || line.text[0] === "-").length
      const news = part.filter((line) => line.text[0] === " " || line.text[0] === "+").length
      out.push(`@@ -${part[0]!.old},${olds} +${part[0]!.new},${news} @@`, ...part.map((line) => line.text))
      start = -1
    }
    hunk = []
  }
  for (const line of lines.slice(first)) {
    const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line)
    if (header) {
      flush()
      old = Number(header[1])
      next = Number(header[2])
      continue
    }
    hunk.push({ text: line, old, new: next })
    if (line[0] === " " || line[0] === "-") old++
    if (line[0] === " " || line[0] === "+") next++
  }
  flush()
  return out.join("\n")
}
