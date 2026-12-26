import { applied, distance, join, recognize, type Change, type Part } from "./join"

/** The editor as keeping needs it. */
export interface Hands {
  parts(): readonly Part[]
  /** Shows what the agent changed, outside the person's undo. */
  apply(changes: readonly Change[]): void
  /** A part is in the person's hand right now, so nothing may move. */
  held(): boolean
}

export interface KeepInput {
  /** The file's parts when the editor opened. */
  readonly parts: readonly Part[]
  /** The bytes they were read from. */
  readonly bytes: Uint8Array
  readonly hands: Hands
  read(bytes: Uint8Array): Promise<readonly Part[]>
  write(parts: readonly Part[]): Promise<Uint8Array>
  save(bytes: Uint8Array): Promise<void>
  /** Reads the file as it is on disk now. News of a change comes late, and for some files never. */
  disk?(): Promise<Uint8Array>
  /** What stands in the way now: a file that cannot be read, a save that failed, or nothing. */
  onTrouble(trouble: "file" | "save" | undefined): void
  /** How long the hand rests before a save, in milliseconds. */
  readonly rest?: number
  /** How long to wait before a failed save is tried again, and for the rest of a half-written file. */
  readonly retry?: number
}

/** How long an earlier state may still be the one an agent started from. */
const remembered = 60_000

/** How often a failed save is tried after the view closed. */
const lastTries = 20

/**
 * Keeps one model the same on the screen and on disk while a person and an agent both work on it. One thing runs at a
 * time: the file is read before anything is saved, and what an agent wrote is joined in first, so a save never writes
 * over it. The file on disk is the only truth; nothing is kept anywhere else.
 */
export function keep(input: KeepInput) {
  const rest = input.rest ?? 500
  const retry = input.retry ?? 1500

  // The states the file has had, newest last. An agent may have read the one before our last save.
  let bases = [{ parts: [...input.parts], until: Infinity }]
  // The file as last read or saved here. Anything else on disk is somebody else's work.
  let known = input.bytes
  let echoes: { bytes: Uint8Array; until: number }[] = []
  let incoming: { bytes: Uint8Array; covered: boolean } | undefined
  let final: Part[] | undefined
  let dirty = false
  // The file on disk cannot be read: half written, or left so by a writer that stopped.
  let broken = false
  let saving = false
  let running: Promise<void> | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let notBefore = 0
  let failed = 0

  const mine = () => final ?? input.hands.parts()

  const settle = (parts: readonly Part[]) => {
    const now = Date.now()

    bases = [
      ...bases
        .filter((base) => base.until > now)
        .map((base) => (base.until === Infinity ? { ...base, until: now + remembered } : base)),
      { parts: [...parts], until: Infinity },
    ]
  }

  const wake = (delay: number) => {
    clearTimeout(timer)
    timer = setTimeout(() => void run(), Math.max(delay, notBefore - Date.now()))
  }

  // The state the agent's file is closest to is the one it was made from; the newest on a tie.
  const startOf = (theirs: readonly Part[]) =>
    bases
      .map((base) => ({ parts: base.parts, far: distance(recognize(theirs, base.parts), base.parts) }))
      .reduce((best, next) => (next.far <= best.far ? next : best)).parts

  const take = async (file: { bytes: Uint8Array; covered: boolean }) => {
    const read = await input.read(file.bytes).catch(() => undefined)

    // A newer file came while this one was read, or a hand took hold: this one waits or is passed over.
    if (incoming !== file) return

    if (read && !final && input.hands.held()) return
    incoming = undefined
    known = file.bytes

    if (!read) {
      // It may be half written. Saving now would cut the agent off.
      notBefore = final ? 0 : Date.now() + retry * 2
      broken = true
      input.onTrouble("file")

      return
    }

    notBefore = 0
    broken = false
    const base = startOf(read)
    const theirs = recognize(read, base)
    const changes = join({ base, mine: mine(), theirs })

    if (changes.length && final) final = applied(final, changes)

    if (changes.length && !final) input.hands.apply(changes)
    settle(theirs)
    // Our own save may have landed on top of this file, so what was joined is written again.
    dirty = file.covered || distance(mine(), theirs) > 0
    input.onTrouble(undefined)
  }

  // A file that cannot be read is no reason to keep the person's work back: the save itself says what is wrong.
  const look = async () => {
    const bytes = await input
      .disk?.()
      .catch(() => input.disk?.())
      .catch(() => undefined)

    if (bytes && !incoming && !sameBytes(bytes, known)) incoming = { bytes, covered: false }
  }

  const store = async () => {
    const parts = [...mine()]

    if (!distance(parts, bases.at(-1)!.parts) && !dirty && !broken) return
    dirty = false
    const bytes = await input.write(parts).catch(() => undefined)

    // Last thing before the save, so hardly any time is left to write in between.
    await look()

    // The agent wrote meanwhile: that is joined first.
    if (incoming) {
      dirty = true

      return
    }

    saving = true

    // The file's watcher hands a save back, sometimes before the save has answered.
    if (bytes) echoes = [...echoes.slice(-9), { bytes, until: Date.now() + 10_000 }]

    const done =
      !!bytes &&
      (await input.save(bytes).then(
        () => true,
        () => false,
      ))

    saving = false

    if (!bytes || !done) {
      dirty = true
      failed++
      notBefore = Date.now() + retry
      input.onTrouble("save")

      return
    }

    if (failed || broken) input.onTrouble(undefined)
    failed = 0
    broken = false
    known = bytes
    settle(parts)
  }

  const waiting = () => !!incoming && (!!final || !input.hands.held())
  // Closing leaves a broken file to its writer, who may still be at it, unless there is something to save.
  const unsaved = () => dirty || (broken && !final) || distance(mine(), bases.at(-1)!.parts) > 0

  const pump = async () => {
    while (waiting()) await take(incoming!)

    // A file that waits for the hand to let go is joined before the next save.
    if (incoming || (!final && input.hands.held())) return

    if (unsaved() && Date.now() >= notBefore) await store()
  }

  const run = async (): Promise<void> => {
    if (running) return running
    running = pump()
    await running
    running = undefined

    if (waiting()) return run()

    if (!unsaved() || (final && failed >= lastTries)) return
    wake(final ? 0 : rest)
  }

  return {
    /** The person changed something, or let go of a part. */
    changed() {
      if (final) return

      if (incoming) return void run()
      wake(rest)
    },
    /** The file on disk has new bytes. */
    receive(bytes: Uint8Array) {
      if (final || !bytes.byteLength) return

      // After a broken file even our own last save is news: the file is whole again.
      if (!broken && echoes.some((echo) => echo.until > Date.now() && sameBytes(echo.bytes, bytes))) return
      incoming = { bytes, covered: saving }
      void run()
    },
    /** Saves now what is not saved yet. False when it could not be. */
    async settled() {
      clearTimeout(timer)
      await run()

      // A run that was on its way already may have left out the newest step.
      if (unsaved()) await run()

      return !unsaved() && !incoming
    },
    /** Takes a last look at the parts, before the editor goes, and saves what is left to save. */
    async close() {
      if (final) return
      final = [...input.hands.parts()]
      clearTimeout(timer)
      notBefore = 0
      await run()
      await running
    },
  }
}

function sameBytes(a: Uint8Array, b: Uint8Array) {
  return a.byteLength === b.byteLength && a.every((value, index) => value === b[index])
}
