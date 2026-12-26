import { expect, test } from "bun:test"
import { createTurns, loudness, minutesLeft, readHostedVoices, talkers, tenMinutes } from "./model"

const model = (providerID: string, id: string) => ({ id, name: id, provider: { id: providerID } })

test("the model that answers in a talk stands first, then the ones the person uses, each once", () => {
  const models = [..."abcdefg"].map((id) => model("openai", id)).concat(model("rhobear", "ours"))
  const local = () => false
  const plain = talkers(models, { used: [{ providerID: "openai", modelID: "f" }], local })
  expect(plain.now?.id).toBe("ours")
  expect(plain.first.map((row) => row.id)).toEqual(["ours", "f"])
  expect(plain.rest.map((row) => row.id)).toEqual(["a", "b", "c", "d", "e", "g"])

  const chosen = talkers(models, { chosen: { providerID: "openai", modelID: "g" }, used: [], local })
  expect(chosen.now?.id).toBe("g")
  expect(chosen.first.map((row) => row.id)).toEqual(["g", "ours"])
})

test("ten minutes of talk are priced from the model's own price, and not guessed without one", () => {
  expect(tenMinutes({ input: 0.1, output: 0.4 })).toBeCloseTo(0.84)
  expect(tenMinutes({ input: 0, output: 0 })).toBe(0)
  expect(tenMinutes(undefined)).toBeUndefined()
  expect(minutesLeft(2579)).toBe(42)
})

test("a pause shorter than the person's setting does not end the turn", () => {
  const ends = (pauseMs: number) => {
    const next = createTurns({ threshold: () => 0.5, pauseMs: () => pauseMs })
    const talk = [...Array(30).fill(80), ...Array(15).fill(0), ...Array(30).fill(80), ...Array(60).fill(0)]

    return talk.filter((loud) => next(loud).ended).length
  }

  expect([ends(300), ends(800)]).toEqual([2, 1])
})

test("only what is louder than the setting counts as speech", () => {
  const speech = (threshold: number) => createTurns({ threshold: () => threshold, pauseMs: () => 800 })(40).speech
  expect([speech(0.3), speech(0.9)]).toEqual([true, false])
  expect(loudness(Float32Array.from([...Array(100).fill(0.5), ...Array(100).fill(0)]), 3000)).toEqual([100, 0])
})

test("reads RHOBEAR's voices with their names and their price", async () => {
  const asked: string[] = []

  const send = (async (url: string) => {
    asked.push(url)

    return Response.json({
      object: "list",
      model: "rhobear-tts-premium",
      usd_per_million_characters: 10,
      data: [{ id: "june", name: "June", description: "warm" }, { id: "wren" }],
    })
  }) as unknown as typeof fetch

  expect(await readHostedVoices(send, "rhobear-tts-premium")).toEqual({
    model: "rhobear-tts-premium",
    price: 10,
    voices: [
      { id: "june", name: "June" },
      { id: "wren", name: "Wren" },
    ],
  })
  expect(asked[0]).toContain("model=rhobear-tts-premium")
})
