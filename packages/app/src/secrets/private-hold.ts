/**
 * The one card in the send path for private things: whether a message asks, what the card says, and what each of the
 * three answers does. `transitionPrivate` is pure: no DOM, no store, no model. The driver below keeps the card's state
 * and runs the answers. It never keeps a value, only a salted hash of one.
 */

import { checksum } from "@openrho/util/encode"
import { comparablePathKey, getFilename } from "@openrho/util/path"
import { Schema } from "effect"
import { createSignal, type Accessor } from "solid-js"
import type { Prompt } from "@/composer/state"
import { isAttachment, mergeAdjacentText, promptLength, withOffsets } from "@/composer/prompt-parts"
import { Persistence } from "@/runtime/persistence/schema"
import { Persist, persisted } from "@/runtime/persistence/storage"
import type { Platform } from "@/runtime/platform/platform"
import { findPrivate, heldWhole, isTextAttachment, nameSaysKeys, type PrivateHit, type PrivateKind } from "./private"

const SHAPE = /\.(?:stl|obj|ply|off|step|stp|iges|igs)$/i

export type PrivateFind =
  | { readonly kind: Exclude<PrivateKind, "key">; readonly ends: string; readonly in?: string }
  | { readonly kind: "key"; readonly in?: string }
  /** A file whose name says it holds keys. */
  | { readonly kind: "keyFile"; readonly name: string }
  /** A file the person marked private. */
  | { readonly kind: "file"; readonly name: string }
  /** A text file whose text the composer could not read whole, so the card cannot say what is in it. */
  | { readonly kind: "unread"; readonly name: string }

/** Nothing private was found: the card asks only because a file was not read. */
export const onlyUnread = (finds: readonly PrivateFind[]) => finds.every((find) => find.kind === "unread")

export type PrivateFacts = {
  /** A shell command runs as it stands. */
  readonly shell: boolean
  /** The model that would read it runs on this computer. */
  readonly local: boolean
  readonly finds: readonly PrivateFind[]
  /** One salted hash per find, never a value. */
  readonly marks: readonly string[]
}

export type PrivateHoldState =
  | { readonly type: "idle"; readonly remembered: readonly string[] }
  | {
      readonly type: "asking"
      readonly remembered: readonly string[]
      readonly finds: readonly PrivateFind[]
      readonly marks: readonly string[]
    }

export type PrivateHoldEvent =
  | { readonly type: "submit"; readonly facts: PrivateFacts }
  | { readonly type: "answer"; readonly answer: "send" | "take-out" | "local"; readonly facts?: PrivateFacts }
  | { readonly type: "close" }

export type PrivateHoldEffect =
  | { readonly type: "go" }
  | { readonly type: "show" }
  | { readonly type: "take-out"; readonly finds: readonly PrivateFind[] }
  | { readonly type: "local" }
  | { readonly type: "closed" }

const NOTHING: PrivateFacts = { shell: true, local: false, finds: [], marks: [] }

/** What a file says: the lines the card shows, and the values the caller hashes with the company. */
type FileFinds = {
  readonly finds: PrivateFind[]
  readonly values: { readonly kind: string; readonly value: string }[]
}

const idle = (remembered: readonly string[]): PrivateHoldState => ({ type: "idle", remembered })

const remember = (remembered: readonly string[], marks: readonly string[]) => [...new Set([...remembered, ...marks])]

// A long file may have thousands, so they are looked up, not searched for.
const isSubset = (marks: readonly string[], known: readonly string[]) => {
  const all = new Set(known)

  return marks.every((mark) => all.has(mark))
}

const passes = (facts: PrivateFacts, remembered: readonly string[]) =>
  facts.shell ||
  facts.local ||
  facts.finds.length === 0 ||
  (facts.marks.length > 0 && isSubset(facts.marks, remembered))

/**
 * One step of the card. A message with nothing private, a shell command, one for a model on this computer, or one whose
 * finds were all said yes to already goes on at once. Anything else is held and shown once.
 */
export function transitionPrivate(state: PrivateHoldState, event: PrivateHoldEvent) {
  if (event.type === "submit") {
    if (passes(event.facts, state.remembered))
      return { state: idle(state.remembered), effects: [{ type: "go" as const }] }

    return {
      state: {
        type: "asking" as const,
        remembered: state.remembered,
        finds: event.facts.finds,
        marks: event.facts.marks,
      },
      effects: [{ type: "show" as const }],
    }
  }

  if (event.type === "close") {
    if (state.type === "idle") return { state, effects: [] }

    return { state: idle(state.remembered), effects: [{ type: "closed" as const }] }
  }

  if (state.type !== "asking") return { state, effects: [] }

  if (event.answer === "take-out")
    return {
      state: idle(state.remembered),
      effects: [{ type: "take-out" as const, finds: state.finds }],
    }

  if (event.answer === "local") return { state: idle(state.remembered), effects: [{ type: "local" as const }] }

  const facts = event.facts ?? NOTHING
  const changed = !isSubset(facts.marks, state.marks)

  if (facts.shell || facts.local || !changed)
    return { state: idle(remember(state.remembered, facts.marks)), effects: [{ type: "go" as const }] }

  // The message changed under the card: what it says now is what the person has to see before saying yes.
  return {
    state: { type: "asking" as const, remembered: state.remembered, finds: facts.finds, marks: facts.marks },
    effects: [{ type: "show" as const }],
  }
}

/** One line the card shows: the words' key and what fills them in. */
export type FindLine = { readonly key: string; readonly params: Record<string, string | number> }

/** How many finds of one kind in one place the card names; the rest are a number, so the answers stay in the window. */
const NAMED = 3

/** The line the card shows for one find: a number by its last four digits, a file by its name. */
export function findLine(find: PrivateFind): FindLine {
  if (find.kind === "file") return { key: "openrho.private.file", params: { name: find.name } }

  if (find.kind === "keyFile") return { key: "openrho.private.keyFile", params: { name: find.name } }

  if (find.kind === "unread") return { key: "openrho.private.unread", params: { name: find.name } }

  if (find.kind === "key")
    return find.in
      ? { key: "openrho.private.key.in", params: { name: find.in } }
      : { key: "openrho.private.key", params: {} }

  return find.in
    ? { key: `openrho.private.${find.kind}.in`, params: { ends: find.ends, name: find.in } }
    : { key: `openrho.private.${find.kind}`, params: { ends: find.ends } }
}

/** What the card shows: at most three lines for one kind in one place, then how many more there are. */
export function findLines(finds: readonly PrivateFind[]): FindLine[] {
  const groups = Map.groupBy(finds, (find) => JSON.stringify([find.kind, "in" in find ? find.in : undefined]))

  return [...groups.values()].flatMap((group) => {
    const named = group.slice(0, NAMED).map(findLine)
    const count = group.length - NAMED

    if (count <= 0) return named
    const first = group[0]
    const name = first && "in" in first ? first.in : undefined

    return [
      ...named,
      name
        ? { key: "openrho.private.more.in", params: { count, name } }
        : { key: "openrho.private.more", params: { count } },
    ]
  })
}

/** Each number once, by what the card says of it. */
function once(hits: readonly PrivateHit[], name?: string): PrivateFind[] {
  const seen = new Map(hits.map((hit) => [`${hit.kind}:${hit.ends}`, hit]))
  const place = name === undefined ? {} : { in: name }

  return [...seen.values()].map((hit) =>
    hit.kind === "key" ? { kind: "key", ...place } : { kind: hit.kind, ends: hit.ends, ...place },
  )
}

// One salt for this window. A hash of a value is kept, never the value.
const salt = (() => {
  const bytes = new Uint8Array(8)
  const random = globalThis.crypto?.getRandomValues

  if (random) random.call(globalThis.crypto, bytes)
  else for (let index = 0; index < bytes.length; index++) bytes[index] = Math.floor(Math.random() * 256)

  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")
})()

/** The salted hash that says "this find, read by this company's model" without keeping the find. */
export function mark(company: string, kind: string, value: string) {
  return checksum(`${salt}|${company}|${kind}|${value}`) ?? `${company}|${kind}`
}

export type PrivateAsk = {
  readonly finds: readonly PrivateFind[]
  readonly model: string
  readonly provider: string
}

export type PrivateSubmit = {
  readonly mode: "normal" | "shell"
  /** Goes on with the send that asked. */
  readonly send: () => void
  /** The card closed without sending: a send that waits on it settles as not sent. */
  readonly cancel?: () => void
  /** The words of a comment sent on its own, when they are not the box's own text. */
  readonly text?: string
  /** The item whose comment `text` is: a quote's open editor owns its words, a file's or a note's are the box's. */
  readonly comment?: { readonly id: string; readonly quote: boolean }
}

/** A comment in the box that leaves with the message. */
export type PrivateComment = { readonly id: string; readonly text: string }

export type PrivateHold = {
  readonly asking: Accessor<PrivateAsk | undefined>
  /** Before a send: true when it goes now, false when the card holds it. */
  submit(input: PrivateSubmit): boolean
  answer(what: "send" | "take-out" | "local"): void
  /** Escape or going on typing: the card closes and the message stays as it is. */
  close(): void
}

export type PrivateHoldInput = {
  readonly prompt: () => Prompt
  readonly setPrompt: (prompt: Prompt, cursor?: number) => void
  readonly model: () =>
    | {
        readonly id: string
        readonly name: string
        readonly provider: { readonly id: string; readonly name: string }
      }
    | undefined
  /** Whether a provider's model runs on this computer. */
  readonly onThisComputer: (providerID: string, modelID: string) => boolean
  readonly localModels: () => readonly { readonly providerID: string; readonly modelID: string }[]
  readonly pickLocal: (model: { readonly providerID: string; readonly modelID: string }) => void
  readonly chooseModel: () => void
  readonly openLocalModels: () => void
  /** Whether the person marked this file private. */
  readonly marked: (path: string) => boolean
  /** The folder the chat is in, so a mention's relative path can be compared with a marked full path. */
  readonly folder?: () => string | undefined
  /** The first megabyte of an attached text file, when the composer holds it. */
  readonly held: (path: string) => string | undefined
  /** Whether `held` is a file's whole text; nothing when the composer holds none. */
  readonly heldWhole?: (path: string) => boolean | undefined
  /** The comments on quotes, notes and files in the box; they go with the message. */
  readonly comments?: () => readonly PrivateComment[]
  /** Puts the words of a comment back in the open quote editor. */
  readonly setComment?: (text: string) => void
  /** Rewrites a comment in the box after Take It Out. */
  readonly updateComment?: (id: string, text: string) => void
  /** The quoted words in the box, such as lines of the terminal, by their comment's id: they go as they stand. */
  readonly quotes?: () => readonly PrivateComment[]
  /** Rewrites a quote's own words after Take It Out. */
  readonly updateQuote?: (id: string, text: string) => void
  /** The files beside the box, each under its comment's id: the file goes with the comment. */
  readonly files?: () => readonly { readonly id: string; readonly path: string }[]
  /** Takes such a file out of the box. */
  readonly removeFile?: (id: string) => void
  /** The words a number is taken out to, such as "[card number]". */
  readonly placeholder: (kind: PrivateKind) => string
  /** What was already said yes to, this window. Shared unless a test brings its own. */
  readonly remembered?: Set<string>
}

// The window's own memory: a hash of each find said yes to, never the find.
const WINDOW = new Set<string>()

const textOf = (prompt: Prompt) => prompt.map((part) => ("content" in part ? part.content : "")).join("")

/** Replaces each hit in the box's text with the word for its kind; a hit over a mention is left alone. */
function replaceHits(prompt: Prompt, hits: readonly PrivateHit[], placeholder: (kind: PrivateKind) => string) {
  let position = 0

  const next = prompt.map((part) => {
    if (isAttachment(part)) return part
    const start = position
    position += part.content.length

    if (part.type !== "text") return part
    let content = ""
    let at = start

    for (const hit of hits) {
      const from = Math.max(hit.start, start)
      const to = Math.min(hit.end, position)

      if (from >= to) continue
      content += part.content.slice(at - start, from - start)

      // A hit that runs over two parts gets its word in the first one only.
      if (from === hit.start) content += placeholder(hit.kind)
      at = to
    }

    content += part.content.slice(at - start)

    return { ...part, content }
  })

  return withOffsets(mergeAdjacentText(next))
}

/** A file's path as the marks hold it: the chat's folder joined to a relative mention. */
function fullPath(path: string, folder: string | undefined) {
  if (!folder || /^(?:[A-Za-z]:[\\/]|[\\/]|~[\\/])/.test(path)) return path

  return `${folder.replace(/[\\/]+$/, "")}/${path.replace(/^[\\/]+/, "")}`
}

/** The same, for words that are not in the box, such as a comment on a quote. */
function replaceWords(text: string, hits: readonly PrivateHit[], placeholder: (kind: PrivateKind) => string) {
  let out = ""
  let at = 0

  for (const hit of hits) {
    out += text.slice(at, hit.start) + placeholder(hit.kind)
    at = hit.end
  }

  return out + text.slice(at)
}

export function createPrivateHold(input: PrivateHoldInput): PrivateHold {
  const memory = input.remembered ?? WINDOW
  const [state, setState] = createSignal<PrivateHoldState>(idle([...memory]))
  let held: PrivateSubmit | undefined

  const write = (next: ReturnType<typeof transitionPrivate>) => {
    setState(next.state)
    next.state.remembered.forEach((mark) => memory.add(mark))

    return next.effects
  }

  const privateMention = (path: string): PrivateFind[] => {
    const name = getFilename(path)
    const full = fullPath(path, input.folder?.())

    if (input.marked(full) || (full !== path && input.marked(path))) return [{ kind: "file", name }]

    if (nameSaysKeys(path)) return [{ kind: "keyFile", name }]

    return []
  }

  // What a file says about itself: its mark, its name, and the text the composer holds of it. The values are the
  // caller's to hash with the company, so the same file read by another company's model asks again.
  const privateFile = (path: string, name: string, mime: string): FileFinds => {
    const full = fullPath(path, input.folder?.())

    if (input.marked(full) || (full !== path && input.marked(path)))
      return { finds: [{ kind: "file", name }], values: [{ kind: "file", value: full }] }

    const finds: PrivateFind[] = []
    const values: { kind: string; value: string }[] = []

    if (nameSaysKeys(name)) {
      finds.push({ kind: "keyFile", name })
      values.push({ kind: "keyFile", value: full })
    }

    const textual = isTextAttachment(name, mime)
    const text = textual ? input.held(path) : undefined
    const whole = input.heldWhole?.(path) ?? heldWhole(path)

    // A text file the composer did not read whole is not one it can say is clean; a file already asking by its name
    // does not need to say it twice. A 3D shape is numbers and nothing else, so nobody is asked about one.
    if (textual && !SHAPE.test(name) && finds.length === 0 && (text === undefined || whole === false)) {
      finds.push({ kind: "unread", name })
      values.push({ kind: "unread", value: full })
    }

    if (text) {
      const hits = findPrivate(text)

      finds.push(...once(hits, name))
      values.push(...hits.map((hit) => ({ kind: hit.kind, value: hit.value })))
    }

    return { finds, values }
  }

  // What leaves beside the words: all of it with the box, or the one item whose comment is sent on its own.
  const beside = (request: PrivateSubmit | undefined) => {
    const goes = (item: { readonly id: string }) => request?.text === undefined || item.id === request.comment?.id

    return { quotes: (input.quotes?.() ?? []).filter(goes), files: (input.files?.() ?? []).filter(goes) }
  }

  const factsFor = (request: PrivateSubmit | undefined): PrivateFacts => {
    if (request?.mode === "shell") return { shell: true, local: false, finds: [], marks: [] }
    const model = input.model()

    if (!model) return { shell: false, local: false, finds: [], marks: [] }

    if (input.onThisComputer(model.provider.id, model.id)) return { shell: false, local: true, finds: [], marks: [] }

    const company = model.provider.id
    const finds: PrivateFind[] = []
    const marks: string[] = []

    const extra = beside(request)
    const prompt = request?.text === undefined ? input.prompt() : []

    // A quote's, note's or file's comment is part of the message: it goes in the same send's metadata.
    const written =
      request?.text === undefined
        ? [textOf(prompt), ...(input.comments?.() ?? []).map((comment) => comment.text)]
        : [request.text]

    const words = [...written, ...extra.quotes.map((quote) => quote.text)].flatMap(findPrivate)

    finds.push(...once(words))
    marks.push(...words.map((hit) => mark(company, hit.kind, hit.value)))

    // Several comments on one file send one file.
    for (const path of new Set(extra.files.map((file) => file.path))) {
      const mention = privateMention(path)

      finds.push(...mention)
      marks.push(...mention.map((find) => mark(company, find.kind, fullPath(path, input.folder?.()))))
    }

    for (const part of prompt) {
      if (part.type === "path") {
        const file = privateFile(part.path, part.filename, part.mime)

        finds.push(...file.finds)
        marks.push(...file.values.map((item) => mark(company, item.kind, item.value)))
        continue
      }

      if (part.type === "file") {
        const mention = privateMention(part.path)
        const full = fullPath(part.path, input.folder?.())

        finds.push(...mention)
        marks.push(...mention.map((find) => mark(company, find.kind, full)))
      }
    }

    return { shell: false, local: false, finds, marks }
  }

  const safeFacts = (request: PrivateSubmit | undefined) => {
    try {
      return factsFor(request)
    } catch {
      // A check that cannot finish sends the message as it would have without it, and says nothing false.
      return NOTHING
    }
  }

  const takeOut = (request: PrivateSubmit | undefined) => {
    const extra = beside(request)

    // Before the comments: a rewritten comment may give its item another key.
    extra.files.filter((file) => privateMention(file.path).length > 0).forEach((file) => input.removeFile?.(file.id))

    for (const quote of extra.quotes) {
      const hits = findPrivate(quote.text)

      if (hits.length > 0) input.updateQuote?.(quote.id, replaceWords(quote.text, hits, input.placeholder))
    }

    if (request?.text !== undefined) {
      const words = replaceWords(request.text, findPrivate(request.text), input.placeholder)

      // A quote's open editor owns its words; a note's or a file's are the box's own, with the item.
      if (request.comment && !request.comment.quote) input.updateComment?.(request.comment.id, words)
      else input.setComment?.(words)

      return
    }

    const prompt = input.prompt()
    const next = replaceHits(prompt, findPrivate(textOf(prompt)), input.placeholder)
    const removed = new Set<string>()

    // The mention stands before the path in the box, so what leaves is known before anything is filtered out.
    for (const part of next) {
      if (part.type !== "path") continue

      if (privateFile(part.path, part.filename, part.mime).finds.length > 0) removed.add(part.id)
    }

    const kept = next.filter((part) => {
      if (part.type === "path") return !removed.has(part.id)

      if (part.type === "file") return privateMention(part.path).length === 0

      if (part.type === "attachment") return !removed.has(part.attachmentID)

      return true
    })

    input.setPrompt(withOffsets(mergeAdjacentText(kept)), promptLength(kept))

    // A comment leaves with the message too, so what it says goes out of it as well.
    for (const comment of input.comments?.() ?? []) {
      const hits = findPrivate(comment.text)

      if (hits.length > 0) input.updateComment?.(comment.id, replaceWords(comment.text, hits, input.placeholder))
    }
  }

  /** Switches to the one model on this computer and sends; with several or none the message stays. */
  const useLocal = (request: PrivateSubmit | undefined) => {
    const models = input.localModels()

    if (models.length === 1) {
      const only = models[0]

      if (!only) return false
      input.pickLocal(only)
      request?.send()

      return true
    }

    if (models.length > 1) input.chooseModel()
    else input.openLocalModels()

    return false
  }

  // The card only shows for a company's model; a local one needs none, and one nobody chose cannot say who reads it.
  const visible = () => {
    const current = state()

    if (current.type !== "asking") return undefined
    const model = input.model()

    if (!model || input.onThisComputer(model.provider.id, model.id)) return undefined

    return { finds: current.finds, model: model.name, provider: model.provider.name }
  }

  return {
    asking: visible,
    submit(request) {
      const current = state()

      if (current.type === "asking") {
        const waiting = held

        // A card nobody can see holds nothing: the model changed under it, so this send goes on with the one it held
        // cancelled rather than dropped.
        if (visible() === undefined) {
          held = undefined
          waiting?.cancel?.()
        } else {
          // A send pressed while the card is up sends nothing: the one it holds goes back to where it came from, and
          // the card closes, so the next send starts clean rather than dropping the held one without a word.
          write(transitionPrivate(current, { type: "close" }))
          held = undefined
          waiting?.cancel?.()
          request.cancel?.()

          return false
        }
      }

      const effects = write(transitionPrivate(current, { type: "submit", facts: safeFacts(request) }))

      if (effects.some((effect) => effect.type === "go")) {
        request.send()

        return true
      }

      held = request

      return false
    },
    answer(what) {
      const current = state()

      if (current.type !== "asking") return

      const effects = write(
        transitionPrivate(current, {
          type: "answer",
          answer: what,
          facts: what === "send" ? safeFacts(held) : undefined,
        }),
      )

      const request = held

      if (effects.some((effect) => effect.type === "go")) {
        held = undefined
        request?.send()

        return
      }

      if (effects.some((effect) => effect.type === "take-out")) {
        held = undefined
        request?.cancel?.()
        takeOut(request)

        return
      }

      if (effects.some((effect) => effect.type === "local")) {
        held = undefined

        if (useLocal(request)) return
        request?.cancel?.()

        // A quote's editor that was sending goes back to what it showed, unchanged.
        if (request?.text !== undefined && request.comment?.quote !== false) input.setComment?.(request.text)
      }
    },
    close() {
      const request = held

      write(transitionPrivate(state(), { type: "close" }))
      held = undefined
      request?.cancel?.()

      // A quote's editor that was sending goes back to what it showed, unchanged.
      if (request?.text !== undefined && request.comment?.quote !== false) input.setComment?.(request.text)
    },
  }
}

const MarkedFiles = Persistence.struct({ paths: Persistence.array(Schema.String) })

export type PrivateMarks = {
  readonly has: (path: string) => boolean
  readonly set: (path: string, on: boolean) => void
}

/** The files the person marked private, kept on this computer with the app's own storage. */
export function createPrivateMarks(platform?: Platform): PrivateMarks {
  const [store, setStore] = persisted(
    // Every chat's box has its own copy, so a mark made in one reaches the others.
    { ...Persist.global("private-files"), sync: true },
    MarkedFiles,
    { paths: [] },
    platform,
  )

  return {
    // The same file may be named with either separator on Windows, and a mention may have a trailing slash.
    has: (path) => store.paths.some((item) => comparablePathKey(item) === comparablePathKey(path)),
    set: (path, on) =>
      setStore("paths", (paths) => {
        const key = comparablePathKey(path)
        const found = paths.some((item) => comparablePathKey(item) === key)

        return on ? (found ? paths : [...paths, path]) : paths.filter((item) => comparablePathKey(item) !== key)
      }),
  }
}
