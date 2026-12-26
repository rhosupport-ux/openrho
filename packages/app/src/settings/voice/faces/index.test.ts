import { expect, test } from "bun:test"
import { SAMPLES } from "../samples"
import { faceOf } from "./index"

test("every voice of ours with a sample has a face", () => {
  expect([...SAMPLES.keys()].filter((voice) => !faceOf(voice))).toEqual([])
})

// "michael" at another maker is somebody else: our face on it would be a lie.
test("another maker's voice never wears our face", () => {
  expect(faceOf("michael", "rhobear")).toBe(faceOf("michael"))
  expect(faceOf("michael", "openai")).toBeUndefined()
  expect(faceOf("marius")).toBeUndefined()
  expect(faceOf("clone:abc")).toBeUndefined()
})
