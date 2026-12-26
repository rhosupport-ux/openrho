import { describe, expect, test } from "bun:test"
import { Handover } from "@openrho/core/keep-running/handover"

class Cut extends Error {}
type When = "before" | "after"

/** Two computers, each with what it has on disk, and a line that can be cut at any step. */
function world(cuts: ReadonlyMap<number, When> = new Map()) {
  const said: string[] = []
  const home = { runs: true, busy: [] as string[], work: ["one"], journal: undefined as string | undefined }
  const server = {
    runs: false,
    busy: [] as string[],
    work: undefined as string[] | undefined,
    pieces: new Set<string>(),
    journal: undefined as string | undefined,
  }
  const most = { together: 1 }
  let count = 0
  const step = async <A>(name: string, act: () => A): Promise<A> => {
    const cut = cuts.get(count++)
    if (cut === "before") throw new Cut(name)
    const answer = act()
    said.push(name)
    most.together = Math.max(most.together, Number(home.runs) + Number(server.runs))
    if (cut === "after") throw new Cut(name)
    return answer
  }
  const parcel = (work: string[]): Handover.Load => ({
    pieces: work.map((text) => ({ sha256: text, size: 1, offset: 0 })) as never,
    body: work,
  })
  const far = Handover.server({
    read: () => step("server reads", () => server.journal && JSON.parse(server.journal)),
    save: (next) => step("server saves " + next.step, () => void (server.journal = JSON.stringify(next))),
    missing: (load) => step("server looks", () => load.pieces.filter((piece) => !server.pieces.has(piece.sha256))),
    place: (load) => step("server places", () => void (server.work = [...(load.body as string[])])),
    start: () => step("server starts", () => void (server.runs = true)),
    hold: () => step("server holds", () => (server.busy.length > 0 ? server.busy : ((server.runs = false), []))),
    halt: () => step("server halts", () => void (server.runs = false)),
    pack: () => step("server packs", () => parcel(server.work!)),
    over: () => step("server is over with it", () => undefined),
    drop: () => step("server drops", () => void ((server.work = undefined), server.pieces.clear())),
  })
  // The line itself: a call can be lost on its way there, or its answer on its way back.
  const line = Object.fromEntries(
    Object.entries(far).map(([name, call]) => [
      name,
      async (...args: never[]) => {
        await step(`line ${name}`, () => undefined)
        const answer = await (call as (...args: never[]) => Promise<unknown>)(...args)
        await step(`answer ${name}`, () => undefined)
        return answer
      },
    ]),
  ) as unknown as Handover.Far
  const near = Handover.home(
    {
      read: () => step("home reads", () => home.journal && JSON.parse(home.journal)),
      save: (next) => step("home saves " + next.step, () => void (home.journal = JSON.stringify(next))),
      busy: () => step("home looks", () => []),
      hold: () => step("home holds", () => ((home.runs = false), home.busy)),
      release: () => step("home runs", () => void (home.runs = true)),
      pack: () => step("home packs", () => parcel(home.work)),
      send: (piece) => step("piece", () => void server.pieces.add(piece.sha256)),
      fetch: () => step("fetch", () => undefined),
      take: (load) => step("home takes", () => void (home.work = [...(load.body as string[])])),
      takeLast: () => step("home takes the last", () => void (home.work = ["one", "last seen"])),
    },
    line,
  )
  /** Asks again until the line holds, as the engine does. */
  const until = async <A>(act: () => Promise<A>) => {
    for (;;)
      try {
        return await act()
      } catch (error) {
        if (!(error instanceof Cut)) throw error
      }
  }
  return { home, server, near, far: line, until, most, said, steps: () => count }
}

const running = (it: ReturnType<typeof world>) => [it.home.runs && "home", it.server.runs && "server"].filter(Boolean)

/** Every single cut, and every pair of cuts up to four steps apart. */
async function everyCut(story: (it: ReturnType<typeof world>) => Promise<void>) {
  const whole = world()
  await story(whole)
  const steps = whole.steps()
  let stories = 0
  for (let first = 0; first < steps; first++)
    for (const when of ["before", "after"] as const)
      for (let gap = 0; gap <= 4; gap++)
        for (const again of gap === 0 ? (["before"] as const) : (["before", "after"] as const)) {
          const cuts = new Map<number, When>([[first, when]])
          if (gap > 0) cuts.set(first + gap, again)
          const it = world(cuts)
          try {
            await story(it)
            expect(it.most.together).toBe(1)
          } catch (error) {
            throw new Error(`cut ${JSON.stringify([...cuts])}: ${it.said.join(", ")}`, { cause: error })
          }
          stories++
        }
  return stories
}

describe("a chat is handed over", () => {
  test("wherever the line is cut, it runs in one place, whole, and never in two", async () => {
    const stories = await everyCut(async (it) => {
      expect(await it.until(it.near.go)).toEqual({ step: "there" })
      expect(running(it)).toEqual(["server"])
      expect(it.server.work).toEqual(["one"])
      expect(it.home.work).toEqual(["one"])
    })
    expect(stories).toBeGreaterThan(300)
  })

  test("and back, with what was done there", async () => {
    await everyCut(async (it) => {
      await it.until(it.near.go)
      it.server.work = ["one", "two, in the night"]
      expect(await it.until(it.near.back)).toEqual({ step: "home" })
      expect(running(it)).toEqual(["home"])
      expect(it.home.work).toEqual(["one", "two, in the night"])
    })
  })

  test("there and back, and there again", async () => {
    await everyCut(async (it) => {
      await it.until(it.near.go)
      await it.until(it.near.back)
      await it.until(it.near.go)
      expect(running(it)).toEqual(["server"])
    })
  })

  test("given up before it was handed over, home goes on alone, also without a line", async () => {
    // Every place up to the write that hands it over.
    const steps = await (async () => {
      const it = world()
      await it.near.go()
      return it.said
    })()
    const handed = steps.indexOf("home saves handed")
    expect(handed).toBeGreaterThan(0)
    for (let at = 0; at <= handed; at++) {
      const cuts = new Map<number, When>([[at, "before"]])
      const it = world(cuts)
      await it.near.go().catch(() => undefined)
      // From here on nothing gets through any more.
      const wall = { ...it }
      for (let later = at + 1; later < at + 400; later++) cuts.delete(later)
      const answer = await wall.until(it.near.giveUp)
      expect(answer.step).toBe("home")
      expect(running(it)).toEqual(["home"])
      expect(it.most.together).toBe(1)
      // The caller tells the server when it can be reached. A late word to go finds the door shut.
      await it.far.stop({ move: "mov_1", round: 1 })
      expect((await it.far.go({ move: "mov_1" }).catch(() => ({ step: "refused" }))).step).not.toBe("running")
      expect(running(it)).toEqual(["home"])
    }
  })

  test("given up without a line, it can go again later", async () => {
    const whole = world()
    await whole.near.go()
    const handed = whole.said.indexOf("home saves handed")
    for (let at = 0; at < handed; at++) {
      const it = world(new Map([[at, "after"]]))
      await it.near.go().catch(() => undefined)
      const dead = Handover.home(
        it.near.ports,
        new Proxy({} as Handover.Far, { get: () => () => Promise.reject(new Cut("line")) }),
      )
      expect(await dead.giveUp()).toEqual({ step: "home" })
      expect(await it.near.go()).toEqual({ step: "there" })
      expect(running(it)).toEqual(["server"])
      expect(it.most.together).toBe(1)
    }
  })

  test("after it was handed over, home never takes it back without the server's word", async () => {
    // Cut right after the write, before the server heard anything.
    const first = world()
    await first.near.go()
    const handed = first.said.indexOf("home saves handed")
    const cuts = new Map<number, When>()
    for (let at = handed + 1; at < handed + 200; at++) cuts.set(at, "before")
    // The home's own disk still works; only the line is dead.
    const it = world(new Map([[handed, "after"]]))
    await it.near.go().catch(() => undefined)
    const dead = Handover.home(
      it.near.ports,
      new Proxy({} as Handover.Far, { get: () => () => Promise.reject(new Cut("line")) }),
    )
    await expect(dead.giveUp()).rejects.toThrow(Cut)
    expect(running(it)).toEqual([])
    expect(await dead.look()).toEqual({ step: "handed" })
    // The line is back: the server says it gave up, and only then home runs.
    expect(await it.near.giveUp()).toEqual({ step: "home" })
    expect(running(it)).toEqual(["home"])
    expect((await it.far.go({ move: "mov_1" }).catch(() => ({ step: "refused" }))).step).not.toBe("running")
  })

  test("give up pressed when the server runs already leaves it there", async () => {
    const it = world()
    await it.near.go()
    expect(await it.near.giveUp()).toEqual({ step: "there" })
    expect(running(it)).toEqual(["server"])
  })

  test("a server that is gone for good: only the person's own yes runs it here", async () => {
    const it = world()
    await it.near.go()
    await expect(it.near.runHere({ serverIsGone: false })).rejects.toThrow("still")
    expect(running(it)).toEqual(["server"])
    it.server.runs = false
    expect(await it.near.runHere({ serverIsGone: true })).toEqual({ step: "home" })
    expect(running(it)).toEqual(["home"])
    expect(it.home.work).toEqual(["one", "last seen"])
  })

  test("and should that server come back, it lets go before anything else is asked of it", async () => {
    const whole = world()
    await whole.near.go()
    const before = whole.steps()
    for (let at = 0; at < 60; at++)
      for (const when of ["before", "after"] as const) {
        const it = world(new Map([[before + at, when]]))
        await it.near.go()
        await it.until(() => it.near.runHere({ serverIsGone: true }))
        expect(it.home.runs).toBe(true)
        // It was not gone, only out of reach. This is the one time both may run, and the person was told so.
        await it.until(it.near.stop)
        expect(running(it)).toEqual(["home"])
        it.most.together = 1
        expect(await it.until(it.near.go)).toEqual({ step: "there" })
        expect(running(it)).toEqual(["server"])
        expect(it.server.work).toEqual(["one", "last seen"])
        expect(it.most.together).toBe(1)
      }
  })

  test("something that began to work while it was held lets it go again, on both sides", async () => {
    await everyCut(async (it) => {
      it.home.busy = ["messages"]
      expect(await it.until(it.near.go)).toEqual({ step: "home", busy: ["messages"] })
      expect(running(it)).toEqual(["home"])
      it.home.busy = []
      expect(await it.until(it.near.go)).toEqual({ step: "there" })

      it.server.busy = ["working"]
      expect(await it.until(it.near.back)).toEqual({ step: "there", busy: ["working"] })
      expect(running(it)).toEqual(["server"])
      it.server.busy = []
      expect(await it.until(it.near.back)).toEqual({ step: "home" })
      expect(running(it)).toEqual(["home"])
    })
  })

  test("an unknown format is refused before anything is held", async () => {
    const it = world()
    const old = Handover.home(it.near.ports, { ...it.far, hello: async () => ({ format: 99 }) })
    await expect(old.go()).rejects.toThrow("newer OpenRho")
    expect(running(it)).toEqual(["home"])
    expect(it.said).not.toContain("home holds")
  })
})
