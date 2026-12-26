import type { Picked } from "./door"

const most = 12

const cut = (text: string, length: number) => (text.length > length ? `${text.slice(0, length)}…` : text)

/**
 * What the person picked, as the chip says it and as the agent reads it. Names come out of a file, so they are quoted
 * as data and can never end their quote.
 */
export function pickedNote(path: string, parts: readonly Picked[]) {
  const names = parts
    .slice(0, most)
    .map((part) => `${JSON.stringify(cut(part.name, 80))} (id ${JSON.stringify(part.id)})`)

  const rest = parts.length > most ? ` and ${parts.length - most} more` : ""

  return {
    label: parts.length === 1 ? cut(parts[0].name, 30) : `${cut(parts[0].name, 24)} +${parts.length - 1}`,
    subject: `the picked ${parts.length === 1 ? "part" : "parts"} ${names.join(", ")}${rest} of the 3D model ${JSON.stringify(path)}. "This" and "it" mean what is picked. Change it in that file; the person may be working on the other parts right now`,
  }
}
