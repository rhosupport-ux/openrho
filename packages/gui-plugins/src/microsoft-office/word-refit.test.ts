import { expect, test } from "bun:test"
import type { WordFirstPages } from "./word-protocol"
import { createRefit } from "./word-refit"
import { fitsStill } from "./word-width"

const WAIT = 5

/** Like the worker: it holds the new layout before its answer arrives, and answers nothing when the old one still fits. */
function setup() {
  const worker = { holds: 800, running: 0, most: 0, asked: [] as number[] }
  const shown = { width: 800, all: [] as number[] }

  const refit = createRefit({
    wait: WAIT,
    fit: async (width) => {
      worker.asked.push(width)
      worker.running++
      worker.most = Math.max(worker.most, worker.running)
      const fits = fitsStill(worker.holds, width)

      if (!fits) worker.holds = width
      await Bun.sleep(40)
      worker.running--

      return fits
        ? undefined
        : ({ pages: [{ width, height: 1000, background: undefined }], loading: false, narrow: true } as WordFirstPages)
    },
    show: (first) => {
      shown.width = first.pages[0]!.width
      shown.all.push(shown.width)
    },
  })

  return { worker, shown, refit }
}

test("the window shows what the worker holds when the pane moves a little while a refit runs", async () => {
  const { worker, shown, refit } = setup()

  refit.pane(500)
  await Bun.sleep(20)
  refit.pane(510)
  await Bun.sleep(120)

  expect(worker.asked).toEqual([500, 510])
  expect(shown.width).toBe(worker.holds)
  refit.dispose()
})

test("a pane that moves far while a refit runs is asked for once that one answered, never beside it", async () => {
  const { worker, shown, refit } = setup()

  refit.pane(500)
  await Bun.sleep(20)
  refit.pane(400)
  await Bun.sleep(2)
  refit.pane(300)
  await Bun.sleep(150)

  expect(worker).toMatchObject({ asked: [500, 300], most: 1, holds: 300 })
  // Both answers are shown, in the order they were asked for.
  expect(shown.all).toEqual([500, 300])
  refit.dispose()
})

test("a pane at rest is asked for once", async () => {
  const { worker, refit } = setup()

  refit.pane(500)
  await Bun.sleep(150)
  refit.pane(500)
  await Bun.sleep(50)

  expect(worker.asked).toEqual([500])
  refit.dispose()
})

test("a document that is gone shows nothing any more", async () => {
  const { shown, refit } = setup()

  refit.pane(500)
  await Bun.sleep(20)
  refit.dispose()
  await Bun.sleep(80)

  expect(shown.width).toBe(800)
})
