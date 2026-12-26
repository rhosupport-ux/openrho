import { afterEach, beforeEach, expect, test } from "bun:test"
import { stateSwap } from "./motion-bind"

type Pending = { frames: Keyframe[]; duration: number; done: () => void }

let pending: Pending[] = []

let seen: Pending[] = []

const originalAnimate = HTMLElement.prototype.animate

const originalMatchMedia = globalThis.matchMedia

// happy-dom has no Web Animations: each animation stays pending until settle(), and cancel() rejects like a browser
function stubAnimate() {
  HTMLElement.prototype.animate = function (frames: Keyframe[], options: KeyframeAnimationOptions) {
    let resolve!: () => void
    let reject!: (error: Error) => void

    const finished = new Promise<void>((res, rej) => {
      resolve = res
      reject = rej
    })

    finished.catch(() => undefined)
    const entry = { frames, duration: Number(options?.duration ?? 0), done: resolve }

    pending.push(entry)
    seen.push(entry)

    const animation = {
      finished,
      playState: "running",
      cancel() {
        pending = pending.filter((item) => item !== entry)
        reject(new Error("AbortError"))
      },
    }

    // SAFETY: the house components only read finished, playState and cancel from what animate() returns
    return animation as unknown as Animation
  }
}

function systemReduced(reduced: boolean) {
  globalThis.matchMedia = ((query: string) => ({
    matches: reduced && query.includes("prefers-reduced-motion"),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof matchMedia
}

async function settle() {
  for (let round = 0; round < 20; round++) {
    const batch = pending
    pending = []
    batch.forEach((item) => item.done())
    await new Promise((resolve) => setTimeout(resolve, 0))

    if (pending.length === 0) return
  }
}

const moves = (calls: Pending[]) =>
  calls.some((call) => call.frames.some((frame) => "transform" in frame || "filter" in frame))

const fadeOnly = (calls: Pending[]) =>
  calls.length > 0 &&
  calls.every(
    (call) =>
      call.duration <= 100 &&
      call.frames.every((frame) =>
        Object.keys(frame).every((key) => ["opacity", "offset", "easing", "composite"].includes(key)),
      ),
  )

beforeEach(() => {
  pending = []
  seen = []
  stubAnimate()
  systemReduced(false)
})

afterEach(() => {
  HTMLElement.prototype.animate = originalAnimate
  globalThis.matchMedia = originalMatchMedia
  document.body.replaceChildren()
})

function label() {
  const el = document.createElement("span")

  document.body.append(el)

  return el
}

test("the first state is written plainly; a change moves and ends on the new words", async () => {
  const el = label()
  const swap = stateSwap(el)

  swap.set("Running", false)
  expect(el.textContent).toBe("Running")
  expect(pending.length).toBe(0)
  swap.set("Running", false)
  expect(pending.length).toBe(0)
  swap.set("Done", false)
  await settle()
  expect(moves(seen)).toBe(true)
  expect(el.textContent).toBe("Done")
})

test("the system setting reduces even when the app asks for full motion", async () => {
  systemReduced(true)
  const el = label()
  const swap = stateSwap(el)

  swap.set("Running", false)
  swap.set("Done", false)
  await settle()
  expect(fadeOnly(seen)).toBe(true)
  expect(el.textContent).toBe("Done")
})

test("the app setting reduces when the system asks for nothing", async () => {
  const el = label()
  const swap = stateSwap(el)

  swap.set("Running", true)
  swap.set("Done", true)
  await settle()
  expect(fadeOnly(seen)).toBe(true)
  expect(el.textContent).toBe("Done")
})

test("rapid changes: the newest words win and an older swap never writes over them", async () => {
  const el = label()
  const swap = stateSwap(el)

  swap.set("Running", false)
  swap.set("Done", false)
  swap.set("Failed", false)
  await settle()
  expect(el.textContent).toBe("Failed")
  swap.set("Running", false)
  await new Promise((resolve) => setTimeout(resolve, 0))
  swap.set("Done", false)
  await settle()
  expect(el.textContent).toBe("Done")
})

test("disposal stops a swap in flight and leaves nothing pending", async () => {
  const el = label()
  const swap = stateSwap(el)

  swap.set("Running", false)
  swap.set("Done", false)
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(pending.length).toBeGreaterThan(0)
  swap.cancel()
  await settle()
  expect(pending.length).toBe(0)
  expect(["Running", "Done"]).toContain(el.textContent ?? "")
})
