import { comparablePath } from "@openrho/util/path"

/** Where a chat runs, said the same everywhere in the app. */

const folders = (directory: string) => directory.split(/[/\\]+/).filter(Boolean)

const separatorOf = (path: string) => (path.includes("\\") ? "\\" : "/")

/**
 * The folder's own name. When another folder the person knows is called the same, as much of the path as tells the two
 * apart.
 */
export function placeName(directory: string, known: readonly string[] = []) {
  const parts = folders(directory)

  // A whole disk has no name of its own.
  if (parts.length === 0 || (parts.length === 1 && parts[0].endsWith(":"))) return directory

  const own = comparablePath(directory)
  const others = known.flatMap((other) => (comparablePath(other) === own ? [] : [folders(other)]))
  const end = (of: readonly string[], depth: number) => of.slice(-depth).join("/").toLowerCase()
  let depth = 1

  while (depth < parts.length && others.some((other) => end(other, depth) === end(parts, depth))) depth++

  return parts.slice(-depth).join(separatorOf(directory))
}

/** A path cut in the middle to `max` letters: where it starts and the folders it ends in stay. */
export function middlePath(path: string, max: number) {
  if (path.length <= max) return path

  const separator = separatorOf(path)
  const parts = path.split(separator)
  const first = parts.findIndex(Boolean)
  // "C:" and the folder under it, "/home", or "\\server".
  const head = parts.slice(0, first + (first === 0 ? 2 : 1))
  const cut = (tail: number) => [...head, "…", ...parts.slice(-tail)].join(separator)

  const fits = Array.from({ length: Math.max(0, parts.length - head.length - 1) }, (_, index) => cut(index + 1))
    .filter((candidate) => candidate.length <= max)
    .at(-1)

  if (fits) return fits

  // One folder name longer than the line: the cut goes through it.
  const start = Math.floor((max - 1) / 3)

  return `${path.slice(0, start)}…${path.slice(start + 1 - max)}`
}

export interface PlaceWords {
  readonly home: string
  readonly on: (folder: string, machine: string) => string
}

/** What a place is called: "Downloads", "Your home folder", "Downloads on Studio PC". */
export function placeLabel(
  input: {
    directory: string
    home: string
    known: readonly string[]
    /** The computer, when there is more than one to tell apart. */
    machine?: string
  },
  words: PlaceWords,
) {
  const name =
    input.home && comparablePath(input.directory) === comparablePath(input.home)
      ? words.home
      : placeName(input.directory, input.known)

  return input.machine ? words.on(name, input.machine) : name
}
