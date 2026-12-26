import { createStore } from "solid-js/store"
import { useRhobear } from "../shared"
import { follow, type Press, type Result, type Run } from "./model"

/** What was made and paid for, and the words or choices it came from. */
export type Made = { result: Result; asked: Press["input"] }

type Held = { run: Run; press?: Press; stop?: AbortController; made?: Made }

// What each part of the page last did. It outlives the page: a model takes minutes, and what was paid for must still be
// there when the person comes back from a chat.
const [held, setHeld] = createStore<Record<string, Held>>({})

let owner: string | undefined

/** Forgets everything when `email` is not whose work this is: one account never sees or pays for another's. */
export function keepFor(email: string | undefined) {
  if (owner === email) return
  owner = email

  for (const key of Object.keys(held)) {
    held[key]?.stop?.abort()
    setHeld(key, { run: { at: "idle" }, press: undefined, stop: undefined, made: undefined })
  }
}

/** One part of a tool's screen: what it does now, and the one press that starts it. */
export function useRun(key: string, settled: () => void) {
  const rhobear = useRhobear()
  const run = (): Run => held[key]?.run ?? { at: "idle" }

  const send = async (press: Press) => {
    const mine = owner
    const stop = new AbortController()
    setHeld(key, { run: { at: "working" }, press, stop })

    await follow({
      press,
      signal: stop.signal,
      show: (next) =>
        setHeld(
          key,
          next.at === "done" ? { run: next, made: { result: next.result, asked: press.input } } : { run: next },
        ),
      use: async (asked) => {
        // The engine pays with whoever is signed in at that moment, so a long make is never asked about as another.
        const who = await rhobear.account()

        if (mine === undefined || who?.email !== mine) {
          keepFor(who?.email)
          throw new Error("another_account")
        }

        // Said with the press, so that a sign-in that changes between here and there pays for nothing.
        return rhobear.tools.use({ ...asked, email: mine })
      },
    })
    settled()
  }

  return {
    run,
    /** Whether a press is under way or lost, so that nothing it was about may change now. */
    held: () => run().at === "working" || run().at === "unsure",
    /** What was last made. It stays until something new is made, so a refused or lost press takes nothing away. */
    made: () => held[key]?.made,
    /** The words or choices of the last press. */
    asked: () => held[key]?.press?.input,
    start: (tool: Press["tool"], input: Press["input"]) => {
      if (run().at === "working" || run().at === "unsure") return
      void send({ tool, operation: crypto.randomUUID(), input })
    },
    /** The same press again: the cloud answers from what it already did. */
    again: () => {
      const press = held[key]?.press

      if (press && run().at === "unsure") void send(press)
    },
    /** Lets a lost press go, so that a new one can be made. */
    leave: () => {
      const made = held[key]?.made

      if (run().at === "unsure") setHeld(key, { run: made ? { at: "done", result: made.result } : { at: "idle" } })
    },
    /** Takes the last result away; a press that is under way or lost stays, or the next one could pay for it twice. */
    clear: () => {
      if (run().at !== "working" && run().at !== "unsure")
        setHeld(key, { run: { at: "idle" }, press: undefined, stop: undefined, made: undefined })
    },
  }
}

export type Part = ReturnType<typeof useRun>
