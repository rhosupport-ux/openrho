import { afterEach, expect, spyOn, test } from "bun:test"
import { createSamples } from "./index"

// The player makes a real element; what it is told to play at is what the person hears.
const rates = new Map<string, number>()

let play: ReturnType<typeof spyOn> | undefined

function recordRates() {
  play = spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (this: HTMLMediaElement) {
    rates.set(this.src, this.playbackRate)

    return Promise.resolve()
  })
}

afterEach(() => {
  play?.mockRestore()
  play = undefined
  rates.clear()
})

test("a recording of a person's own voice is heard at the speed it was made", () => {
  recordRates()
  const samples = createSamples(() => 2)

  samples.play("clip", "blob:http://localhost/recording")

  expect(rates.get("blob:http://localhost/recording")).toBe(1)
})

test("our own samples keep following the reading speed", () => {
  recordRates()
  const samples = createSamples(() => 2)

  samples.play("alba", "alba")

  expect([...rates.values()]).toEqual([2])
})
