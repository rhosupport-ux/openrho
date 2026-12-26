import { describe, expect, test } from "bun:test"
import { createLockWatch, readSessionLocked } from "./session-lock"

/** What loginctl prints for a session whose screen is locked or unlocked. */
const ANSWERS = { locked: "yes\n", unlocked: "no\n" }

describe("the screen lock on Linux", () => {
  test("the session is asked for its own LockedHint, and a session that cannot answer says nothing", async () => {
    const runs: string[][] = []

    const read = (args: string[]) => {
      runs.push(args)

      return Promise.resolve(ANSWERS.locked)
    }

    expect(await readSessionLocked(read, "3")).toBe(true)
    expect(runs).toEqual([["show-session", "3", "-p", "LockedHint", "--value"]])
    expect(await readSessionLocked(async () => ANSWERS.unlocked, "3")).toBe(false)

    // No loginctl, no session, or an answer that is neither: unknown, never "unlocked".
    expect(await readSessionLocked(async () => Promise.reject(new Error("no loginctl")), "3")).toBeUndefined()
    expect(await readSessionLocked(async () => "", "3")).toBeUndefined()
    expect(await readSessionLocked(read, undefined)).toBeUndefined()
  })

  test("a lock closes the ear once, and an unlock opens it again", async () => {
    const seen: boolean[] = []
    let answer: string | undefined = ANSWERS.unlocked

    const check = createLockWatch(
      () => readSessionLocked(async () => answer!, "3"),
      (locked) => seen.push(locked),
    )

    await check()
    expect(seen).toEqual([false])

    answer = ANSWERS.locked
    await check()
    expect(seen).toEqual([false, true])

    // Still locked: nothing to say again.
    await check()
    expect(seen).toEqual([false, true])

    answer = ANSWERS.unlocked
    await check()
    expect(seen).toEqual([false, true, false])

    // A session that cannot be asked leaves the last answer as it was.
    answer = undefined
    await check()
    expect(seen).toEqual([false, true, false])
  })
})
