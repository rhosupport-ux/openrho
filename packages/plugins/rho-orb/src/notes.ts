import type { OrbNote } from "./shared"

const MOST = 20

type Note<Window> = OrbNote & { readonly window: Window }

/** What Rho has to say, newest first: a note goes when it is opened, answered or read, or all at once when closed. */
export function createNotes<Window>(show: (note: OrbNote | undefined, more: number) => void) {
  let notes: readonly Note<Window>[] = []
  // Who told news and waits to hear whether it is on the screen.
  let asking: readonly { readonly id: string; readonly hear: (shown: boolean) => void }[] = []

  const answer = (shown: boolean, about: (id: string) => boolean = () => true) => {
    const now = asking.filter((ask) => about(ask.id))
    asking = asking.filter((ask) => !about(ask.id))
    now.forEach((ask) => ask.hear(shown))
  }

  const set = (next: readonly Note<Window>[]) => {
    if (next.length === notes.length && next.every((note, i) => note === notes[i])) return
    notes = next
    show(notes[0], Math.max(0, notes.length - 1))
  }

  return {
    current: () => ({ note: notes[0] as OrbNote | undefined, more: Math.max(0, notes.length - 1) }),
    /** Resolves once it is known whether the note is on the screen; false leaves it to the computer. */
    tell(window: Window, note: OrbNote) {
      const shown = new Promise<boolean>((hear) => (asking = [...asking, { id: note.id, hear }]))
      const next = [{ ...note, window }, ...notes.filter((old) => old.id !== note.id)]
      const left = new Set(next.slice(MOST).map((old) => old.id))
      set(next.slice(0, MOST))
      // No room for these any more, so nobody will see them here.
      answer(false, (id) => left.has(id))

      return shown
    },
    /** The bubble is on the screen, or will not be: everyone who waits hears it. */
    answer: (shown: boolean) => answer(shown),
    dismiss: (id: string) => set(notes.filter((note) => note.id !== id)),
    /** Takes the note that was opened out and says whose it is. */
    take(id: string) {
      const note = notes.find((one) => one.id === id)
      set(notes.filter((one) => one !== note))

      return note && { id: note.id, window: note.window }
    },
    clear: () => set([]),
    /** Only the window that sent a note can open it. */
    closed: (window: Window) => set(notes.filter((note) => note.window !== window)),
  }
}
