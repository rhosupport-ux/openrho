import { describe, expect, test } from "bun:test"
import { base64, cloneBody, cloneVoice, named, PREMIUM, problem, READING, readOut } from "./clones"

describe("the words a person reads out", () => {
  test("the consent sentence carries the name they typed, and stands in for it when there is none", () => {
    expect(named("I am {owner_name} and this is my voice.", "Sam Rivera")).toBe("I am Sam Rivera and this is my voice.")
    expect(named("My name is {owner_name}.", "")).toBe("My name is the person named above.")
    expect(named("I am {owner_name}.", "A$&B")).toBe("I am A$&B.")
  })

  test("what they read is the consent line, then the reading", () => {
    expect(readOut("My name is {owner_name}.", "Sam")).toBe(`My name is Sam. ${READING}`)
  })
})

describe("the body the voice service is sent", () => {
  const audio = Uint8Array.from([1, 2, 3])

  test("is the one the web page sends, trimmed", () => {
    expect(
      cloneBody({
        name: " Me, reading ",
        owner: " Sam Rivera ",
        basis: "own",
        line: "My name is {owner_name}.",
        audio,
      }),
    ).toEqual({
      name: "Me, reading",
      owner_name: "Sam Rivera",
      ref_audio: "AQID",
      ref_text: `My name is Sam Rivera. ${READING}`,
      consent: { basis: "own", accepted: true },
    })
  })

  test("says whose voice it is when someone else agreed", () => {
    const body = cloneBody({
      name: "Dad",
      owner: "Robert",
      basis: "permission",
      line: "I am {owner_name} and I agree.",
      audio,
    })

    expect(body.consent).toEqual({ basis: "permission", accepted: true })
    expect(body.ref_text).toBe(`I am Robert and I agree. ${READING}`)
  })
})

test("sound goes as base64, on one line, however long it is", () => {
  expect(base64(Uint8Array.from([0, 255, 128]))).toBe("AP+A")
  expect(base64(new Uint8Array(0))).toBe("")

  const long = base64(new Uint8Array(70_000).fill(1))

  expect(long).not.toContain("\n")
  expect(long.length).toBe(Math.ceil(70_000 / 3) * 4)
})

test("a saved voice is spoken in by its id, at the premium price the panel already shows", () => {
  expect(cloneVoice("ab12")).toEqual({ model: PREMIUM, voice: "clone:ab12" })
})

test("each code the service answers with has a sentence of its own", () => {
  const codes = [
    "unauthorized",
    "consent_required",
    "owner_name_invalid",
    "name_invalid",
    "consent_line_missing",
    "consent_not_spoken",
    "consent_check_unavailable",
    "ref_audio_invalid",
    "too_many_clones",
    "clone_busy",
    "clone_failed",
    "account_deletion_in_progress",
    "too_many_samples",
    "not_found",
    "app_session_required",
    "voice_clones_off",
    "offline",
    "microphone",
    "nothing_heard",
  ]

  const keys = codes.map(problem)

  expect(keys.every((key) => key.startsWith("openrho.voice.yours.problem."))).toBe(true)
  expect(new Set(keys).size).toBeGreaterThan(15)
  // The two ways the service says "sign in again" read as the one thing they mean.
  expect(problem("app_session_required")).toBe(problem("unauthorized"))
  expect(problem("consent_not_spoken")).not.toBe(problem("too_many_clones"))
})

test("a message nobody knows gets the plainest line", () => {
  expect(problem("http_500")).toBe("openrho.voice.yours.problem.other")
  expect(problem("")).toBe("openrho.voice.yours.problem.other")
  expect(problem("The cloud request failed (HTTP 502)")).toBe("openrho.voice.yours.problem.other")
})

test("a request that never reached anything says there is no internet", () => {
  for (const message of ["Failed to fetch", "fetch failed", "The network is offline"])
    expect(problem(message)).toBe("openrho.voice.yours.problem.offline")
})
