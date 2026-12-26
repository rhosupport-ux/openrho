import { expect, test } from "bun:test"
import { microphoneFailure, microphoneWords } from "./microphone"

const refusal = (name: string) => new DOMException("no", name)

test("a computer without a microphone is told apart from one that did not let us", () => {
  expect(microphoneFailure(refusal("NotFoundError"))).toBe("noMicrophone")
  expect(microphoneFailure(new Error("The microphone did not open", { cause: refusal("NotFoundError") }))).toBe(
    "noMicrophone",
  )
  expect(microphoneFailure(refusal("NotAllowedError"))).toBe("microphone")
  expect(microphoneFailure(undefined)).toBe("microphone")
})

test("each has its own sentence, and any other reason has none", () => {
  expect(microphoneWords("noMicrophone")).toBe("dictation.noMicrophone")
  expect(microphoneWords("microphone")).toBe("dictation.microphone")
  expect(microphoneWords("error")).toBeUndefined()
})
