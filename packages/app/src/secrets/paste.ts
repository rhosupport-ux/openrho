/**
 * The cover flow behind the message box: a pasted key goes to the key store and its name stands in the text. The box
 * never gets the key itself, so its draft, its history, its undo and the message have nothing to give away.
 *
 * The value lives in this module's map until the message leaves, for Undo and for a store that did not answer. It is
 * never written to a signal, a prompt part, a log line or an error message.
 */

import { createSignal, type Accessor } from "solid-js"
import type { Prompt } from "@/composer/state"
import {
  coverPrompt,
  followed,
  insertCover,
  planCover,
  planTyped,
  promptText,
  renameSecrets,
  uncover,
  type CoverPiece,
} from "./cover"
import { hasSecret } from "./find"
import type { AttachedSecret } from "./composer-secret-state"

/** An entry of the store, and whether this call made it. */
export type KeptSecret = AttachedSecret & { readonly added: boolean }

/** The store's two calls, as the message box needs them. */
export type SecretDoor = {
  /** Keeps a value under `name`, or under the next free name. Never overwrites, and knows a value it has already. */
  readonly keep: (input: { readonly name: string; readonly value: string }) => Promise<KeptSecret>
  readonly remove: (entry: AttachedSecret) => Promise<void>
  /** The names the store has for this chat. */
  readonly names: () => Promise<ReadonlySet<string>>
}

export type SecretNotice =
  | { readonly type: "none" }
  /** The keys are away. `other` is a name that had to get a number. `held`: the message still waits for its Send. */
  | { readonly type: "covered"; readonly names: readonly string[]; readonly held: boolean; readonly other?: string }
  | { readonly type: "unreachable"; readonly names: readonly string[] }
  /** The text names keys nobody has any more, as after a restart before they were kept: they have to be pasted again. */
  | { readonly type: "gone"; readonly names: readonly string[] }

export type SecretPaste = {
  readonly notice: Accessor<SecretNotice>
  /** Covers a pasted text that holds a key: `insert` gets the text with names in place of keys. */
  coverPaste(text: string): Promise<void>
  /** True when the message can leave now. Covers what was typed or dropped, which holds the message for a look. */
  beforeSend(): boolean | Promise<boolean>
  /** Puts the last covered keys back as text and takes out of the store what they put in. */
  undo(): void
  /** The entries behind the names in the box. */
  entries(): readonly AttachedSecret[]
  /** The message left or the box closed: held values go. */
  done(): void
}

const NONE: SecretNotice = { type: "none" }

const PATIENCE = 10_000

type Held = { readonly value: string; readonly base: string; readonly entry?: KeptSecret }

export function createSecretPaste(input: {
  readonly door: SecretDoor
  readonly prompt: () => Prompt
  readonly cursor: () => number
  readonly setPrompt: (prompt: Prompt, cursor?: number) => void
  /** Drops the editor's own undo steps once a typed key has been covered. */
  readonly resetUndo?: () => void
  readonly patience?: number
}): SecretPaste {
  const [raw, setRaw] = createSignal<SecretNotice>(NONE)
  // How many works on the box are under way: each one holds Send.
  let busy = 0
  // The places of the pastes the store still thinks about, in the order they were made.
  const places: { was: string; at: number }[] = []
  // By the name that stands in the text.
  const held = new Map<string, Held>()
  // What the person said is no key; it stays text.
  const plain = new Set<string>()
  // The values this box put into the store, also where the answer came after our patience.
  const made = new Set<string>()
  // How many calls to the store still think about a value, and which of those values nobody wants any more.
  const flying = new Map<string, number>()
  const dropped = new Set<string>()
  // What is on its way out: the same key pasted again waits for it, or it would be found and then be gone.
  const leaving = new Map<string, Promise<unknown>>()

  const names = () => new Set(input.prompt().flatMap((part) => (part.type === "secret" ? [part.name] : [])))

  // A notice about a name the person deleted from the text is gone with it.
  const notice = () => {
    const value = raw()

    if (value.type === "none") return value
    const standing = names()

    return value.names.some((name) => standing.has(name)) ? value : NONE
  }

  const patiently = async <T>(work: Promise<T>) => {
    let timer: ReturnType<typeof setTimeout> | undefined

    try {
      return await Promise.race([
        work,
        new Promise<undefined>((resolve) => {
          timer = setTimeout(() => resolve(undefined), input.patience ?? PATIENCE)
        }),
      ])
    } catch {
      return
    } finally {
      clearTimeout(timer)
    }
  }

  const remove = (value: string, entry: AttachedSecret) => {
    made.delete(value)

    const gone = input.door
      .remove(entry)
      .catch(() => undefined)
      .finally(() => {
        if (leaving.get(value) === gone) leaving.delete(value)
      })

    leaving.set(value, gone)
  }

  const ask = async (name: string, value: string) => {
    flying.set(value, (flying.get(value) ?? 0) + 1)

    try {
      await leaving.get(value)
      const entry = await input.door.keep({ name, value })

      if (!entry.added) return entry

      // Given up while the store still thought about it: it goes out again.
      if (dropped.has(value)) remove(value, entry)
      else made.add(value)

      return entry
    } finally {
      const left = (flying.get(value) ?? 1) - 1

      if (left > 0) flying.set(value, left)
      else {
        flying.delete(value)
        dropped.delete(value)
      }
    }
  }

  const keep = (name: string, value: string) => {
    dropped.delete(value)

    return patiently(ask(name, value))
  }

  /** Nobody wants this key kept any more: out of the store with what this box put in, also when it gets there late. */
  const giveUp = (name: string, item: Held) => {
    held.delete(name)

    if (flying.has(item.value)) dropped.add(item.value)

    if (item.entry?.added) remove(item.value, item.entry)
  }

  /** A name nobody has: neither the text nor a key that waits for the store. */
  const free = (base: string) => {
    const used = new Set([...names(), ...held.keys()])
    let name = base

    for (let index = 2; used.has(name); index++) name = `${base}_${index}`

    return name
  }

  /** The store gave this name to another key than the one that waited under it: that one moves on, in the text too. */
  const makeRoom = (name: string, value: string) => {
    const other = held.get(name)

    if (!other || other.entry || other.value === value) return
    const next = free(other.base)
    held.delete(name)
    held.set(next, other)
    const renamed = renameSecrets(input.prompt(), new Map([[name, next]]), input.cursor())
    input.setPrompt(renamed.prompt, renamed.cursor)
  }

  /** The pieces by the names their keys have now: another paste may have moved one meanwhile. */
  const byNow = (pieces: readonly CoverPiece[]) =>
    pieces.map((piece) => {
      if (piece.type === "text") return piece
      const name = [...held].find(([, item]) => item.value === piece.value)?.[0]

      return name ? { ...piece, name } : piece
    })

  /** The pieces with the names the store gave them; a key it did not take keeps a name of its own and waits. */
  const store = async (pieces: readonly CoverPiece[]) => {
    const next: CoverPiece[] = []

    for (const piece of pieces) {
      if (piece.type === "text") {
        next.push(piece)
        continue
      }

      const entry = await keep(piece.name, piece.value)
      const waiting = [...held].find(([, item]) => item.value === piece.value)?.[0]

      if (entry) makeRoom(entry.name, piece.value)
      const name = entry?.name ?? waiting ?? free(piece.name)

      // The same key pasted while the store was away waits under one name; now it has the store's.
      if (entry && waiting && waiting !== name && !held.get(waiting)?.entry) {
        const renamed = renameSecrets(input.prompt(), new Map([[waiting, name]]), input.cursor())
        held.delete(waiting)
        input.setPrompt(renamed.prompt, renamed.cursor)
      }

      held.set(name, { value: piece.value, base: piece.name, entry: added(piece.value, entry) })
      next.push({ ...piece, name })
    }

    return next
  }

  // The same key pasted twice is one entry, and Undo still has to take it out.
  const added = (value: string, entry: KeptSecret | undefined) =>
    entry && { ...entry, added: entry.added || made.has(value) }

  const tell = (pieces: readonly CoverPiece[], waits: boolean) => {
    const covered = pieces.flatMap((piece) => (piece.type === "secret" ? [piece.name] : []))
    // Also one of an earlier paste: "covered" is said when the store has them all.
    const waiting = [...names()].filter((name) => held.has(name) && !held.get(name)?.entry)

    if (waiting.length > 0) return setRaw({ type: "unreachable", names: [...new Set([...covered, ...waiting])] })
    const other = covered.find((name) => held.get(name)?.entry?.added && held.get(name)?.base !== name)
    setRaw({ type: "covered", names: covered, held: waits, other })
  }

  /** Tries the keys the store did not take once more. */
  const retry = async () => {
    const standing = names()
    const waiting = [...held].filter(([name, item]) => standing.has(name) && !item.entry)
    const renamed = new Map<string, string>()
    const taken = new Map<string, Held>()

    for (const [name, item] of waiting) {
      const entry = await keep(item.base, item.value)

      if (!entry) continue
      taken.set(entry.name, { ...item, entry: added(item.value, entry) })
      renamed.set(name, entry.name)
    }

    // All at once: the store may give one key the name another one had been waiting under.
    renamed.forEach((_, name) => held.delete(name))
    taken.forEach((item, name) => held.set(name, item))

    if (renamed.size > 0) {
      const next = renameSecrets(input.prompt(), renamed, input.cursor())
      input.setPrompt(next.prompt, next.cursor)
    }

    if (renamed.size === waiting.length) return true
    setRaw({ type: "unreachable", names: [...names()] })

    return false
  }

  /** Whether the store still has the keys that only their names speak of, as in a draft from before. */
  const standing = async (strange: readonly string[]) => {
    const known = await patiently(input.door.names())

    if (!known) setRaw({ type: "unreachable", names: strange })
    const gone = known ? strange.filter((name) => !known.has(name)) : strange

    if (known && gone.length > 0) setRaw({ type: "gone", names: gone })

    return gone.length === 0
  }

  const alone = async <T>(work: () => Promise<T>) => {
    busy++

    try {
      return await work()
    } finally {
      busy--
    }
  }

  return {
    notice,
    coverPaste: (text) =>
      alone(async () => {
        const place = { was: promptText(input.prompt()), at: input.cursor() }
        places.push(place)
        const pieces = byNow(await store(planCover(text, plain)))
        const now = promptText(input.prompt())
        const cursor = input.cursor()

        // The person may have written on, and another paste may have landed meanwhile.
        for (const one of places) {
          one.at = followed(one.was, now, one.at)
          one.was = now
        }

        const next = insertCover(input.prompt(), place.at, pieces)
        const after = promptText(next.prompt)
        const more = after.length - now.length
        const mine = places.indexOf(place)

        places.forEach((one, index) => {
          one.was = after

          if (one.at > place.at || (one.at === place.at && index > mine)) one.at += more
        })
        places.splice(mine, 1)
        input.setPrompt(next.prompt, cursor >= place.at ? cursor + more : cursor)
        tell(pieces, false)
      }),
    beforeSend() {
      if (busy) return false
      const typed = planTyped(input.prompt(), plain).some((piece) => piece.type === "secret")

      if (typed)
        return alone(async () => {
          const before = input.prompt()
          const pieces = byNow(await store(planTyped(before, plain)))

          // Someone who went on typing meanwhile keeps their words; the next Send looks again.
          if (promptText(input.prompt()) !== promptText(before)) {
            const still = names()

            for (const piece of pieces) {
              const item = piece.type === "secret" && !still.has(piece.name) ? held.get(piece.name) : undefined

              if (piece.type === "secret" && item) giveUp(piece.name, item)
            }

            return false
          }

          // As it is now: a picture may have joined it.
          const next = coverPrompt(input.prompt(), pieces)
          input.setPrompt(next.prompt, next.cursor)
          input.resetUndo?.()
          tell(pieces, true)

          return false
        })

      const strange = [...names()].filter((name) => !held.has(name))
      const waiting = [...names()].some((name) => held.has(name) && !held.get(name)?.entry)

      if (strange.length === 0 && !waiting) return true

      return alone(async () => (strange.length === 0 || (await standing(strange))) && (!waiting || (await retry())))
    },
    undo() {
      const current = notice()

      if (busy || current.type === "none") return

      for (const name of current.names) {
        const item = held.get(name)

        if (!item) continue
        plain.add(item.value)
        const next = uncover(input.prompt(), name, item.value)
        input.setPrompt(next.prompt, next.cursor)
        giveUp(name, item)
      }

      setRaw(NONE)
    },
    entries: () =>
      [...names()].flatMap((name) => {
        const entry = held.get(name)?.entry

        return entry ? [{ name: entry.name, scope: entry.scope, projectID: entry.projectID }] : []
      }),
    done() {
      held.clear()
      plain.clear()
      made.clear()
      setRaw(NONE)
    },
  }
}

export { hasSecret }
