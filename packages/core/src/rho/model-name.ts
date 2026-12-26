/**
 * The name a person reads for a model. The cloud labels most rows with the exact version and size, but a row can
 * be added with a short label ("Glimmer") while its id still says which one it is ("glimmer-1.5-30b"). Take the
 * version, the size and a dated release from the id when the label leaves them out. The id itself never changes:
 * it is what is sent and saved.
 */

type Part = {
  kind: "version" | "size" | "date" | "word"
  /** What a person reads when this part is added to a name. */
  text: string
  /** Parts that say the same thing share a key, however they are written. */
  key: string
}

/** Spellings that look like a version but are quantisation: fp8, nvfp4 and the like. */
const notAVersion = new Set(["fp4", "fp8", "fp16", "bf16", "int4", "int8", "nvfp4", "q4", "q8"])

/** The label plus the parts of the id it leaves out, in the order of the id. */
export function exactName(id: string, label?: string): string {
  if (!label) return id
  const said = keysOf(label)
  const missing = partsOf(id).filter((part) => part.kind !== "word" && !said.has(part.key))
  if (!missing.length) return label
  const before = label.trimEnd()
  const added = missing.map((part) => part.text).join(" ")
  return before ? `${before} ${added}` : added
}

/** The same names for a whole list: two models that would read the same both get what tells them apart. */
export function exactNames(models: readonly { id: string; label?: string }[]): string[] {
  return uniqueNames(models.map((model) => ({ id: model.id, name: exactName(model.id, model.label) })))
}

/**
 * Names that are already exact, made different: a name two models share gets the parts of the id it leaves out, and
 * a name still shared gets the whole id, which is unique in the list.
 */
export function uniqueNames(models: readonly { id: string; name: string }[]): string[] {
  const counts = count(models.map((model) => model.name))
  const told = models.map((model) => (counts.get(model.name)! < 2 ? model.name : tellApart(model.id, model.name)))
  const after = count(told)
  return told.map((name, index) => (after.get(name)! < 2 ? name : `${name} ${models[index].id}`))
}

function count(names: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1)
  return counts
}

function tellApart(id: string, name: string): string {
  const said = keysOf(name)
  const extra = partsOf(id).filter((part) => !said.has(part.key))
  // Only an id that says nothing beyond its name is left with the id itself to tell the two apart.
  return extra.length ? `${name} ${extra.map((part) => part.text).join(" ")}` : `${name} ${id}`
}

/** The maker before a slash names somebody else, so only the model's own part of the id is read. */
function partsOf(id: string): Part[] {
  return parse(id.slice(id.lastIndexOf("/") + 1))
}

function keysOf(text: string): Set<string> {
  return new Set(parse(text).map((part) => part.key))
}

function parse(text: string): Part[] {
  const parts: Part[] = []
  const numbers: string[] = []
  const flush = () => {
    if (!numbers.length) return
    const number = numbers.join(".")
    parts.push({ kind: "version", text: number, key: numberKey(number) })
    numbers.length = 0
  }
  // A date written 2024-08-06 is one part; the hyphens are not a separator between numbers.
  for (const raw of text.match(/\b\d{4}-\d{2}-\d{2}\b|[A-Za-z0-9.]+/g) ?? []) {
    const token = raw.replace(/\.+$/, "")
    if (!token) continue
    const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(token)
    if (date) {
      flush()
      parts.push({ kind: "date", text: token, key: numberKey(token.replace(/-/g, "")) })
      continue
    }
    const size = /^(\d+(?:\.\d+)?)[bB]$/.exec(token)
    if (size) {
      flush()
      parts.push({ kind: "size", text: `${size[1]}B`, key: `${numberKey(size[1])}b` })
      continue
    }
    if (/^\d+(?:\.\d+)*$/.test(token)) {
      if (token.length === 4 || token.length === 8) {
        flush()
        parts.push({ kind: "date", text: token, key: numberKey(token) })
        continue
      }
      numbers.push(token)
      continue
    }
    flush()
    // it, instruct, turbo, exp, a3b and 16e are words by their shape: no version-shaped number.
    const attached = /^([A-Za-z]+)(\d+(?:\.\d+)*)$/.exec(token)
    if (attached && !notAVersion.has(token.toLowerCase())) {
      parts.push({
        kind: "version",
        text: /^[Vv]$/.test(attached[1]) ? token : attached[2],
        key: numberKey(attached[2]),
      })
      continue
    }
    parts.push({ kind: "word", text: token, key: token.toLowerCase() })
  }
  flush()
  return parts
}

/** 3.0 and 3 are the same version; 1.50 and 1.5 too; a leading zero never makes a different date. */
function numberKey(value: string): string {
  const segments = value.split(".").map((part) => part.replace(/^0+(?=\d)/, ""))
  if (segments.length === 2) {
    segments[1] = segments[1].replace(/0+$/, "") || "0"
    if (segments[1] === "0") segments.pop()
  }
  return segments.join(".")
}
