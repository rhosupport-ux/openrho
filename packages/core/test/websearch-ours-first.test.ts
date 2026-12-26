import { describe, expect } from "bun:test"
import { Effect } from "effect"
import { WebSearch } from "@openrho/core/websearch"
import { testEffect } from "./lib/effect"
import { TestWebSearch } from "./lib/websearch"

const it = testEffect(TestWebSearch.layer)
const id = (value: string) => WebSearch.ID.make(value)

// "Ours" stands for RHOBEAR Search; "Exa" for a service a person has to pick by name.
const register = (state: { signedIn: boolean }) =>
  Effect.gen(function* () {
    const websearch = yield* WebSearch.Service
    yield* websearch.transform((editor) => {
      editor.add({
        id: id("rhobear"),
        name: "RHOBEAR Search",
        first: () => state.signedIn,
        execute: () => Effect.succeed([{ url: "https://ours.test", time: {} }]),
      })
      editor.add({
        id: id("exa"),
        name: "Exa",
        named: true,
        execute: () => Effect.succeed([{ url: "https://exa.test", time: {} }]),
      })
    })
    return websearch
  })

describe("which search service answers", () => {
  it.effect("is ours, unasked, for somebody signed in", () =>
    Effect.gen(function* () {
      const websearch = yield* register({ signedIn: true })
      expect((yield* websearch.query({ query: "q" })).providerID).toBe(id("rhobear"))
    }),
  )

  it.effect("stays ours when an old consent stored 'any provider'", () =>
    Effect.gen(function* () {
      const websearch = yield* register({ signedIn: true })
      yield* websearch.select("random")
      const answered = new Set<string>()
      for (const _ of Array.from({ length: 20 })) answered.add((yield* websearch.query({ query: "q" })).providerID)
      expect([...answered]).toEqual(["rhobear"])
    }),
  )

  it.effect("is nobody's for somebody signed out until they name one", () =>
    Effect.gen(function* () {
      const websearch = yield* register({ signedIn: false })
      expect(yield* websearch.default()).toBeUndefined()
      yield* websearch.select("random")
      expect(yield* websearch.query({ query: "q" }).pipe(Effect.flip)).toBeInstanceOf(WebSearch.ProviderRequiredError)
      yield* websearch.select(id("exa"))
      expect((yield* websearch.query({ query: "q" })).providerID).toBe(id("exa"))
    }),
  )

  it.effect("is ours again when the choice somebody made is gone", () =>
    Effect.gen(function* () {
      const websearch = yield* register({ signedIn: true })
      yield* websearch.select(id("parallel"))
      expect((yield* websearch.query({ query: "q" })).providerID).toBe(id("rhobear"))
    }),
  )

  it.effect("asks to sign in again somebody who chose ours and signed out", () =>
    Effect.gen(function* () {
      const websearch = yield* register({ signedIn: false })
      yield* websearch.select(id("rhobear"))
      expect(yield* websearch.query({ query: "q" }).pipe(Effect.flip)).toBeInstanceOf(WebSearch.ProviderRequiredError)
    }),
  )

  it.effect("is the one somebody chose, signed in too", () =>
    Effect.gen(function* () {
      const websearch = yield* register({ signedIn: true })
      yield* websearch.select(id("exa"))
      expect((yield* websearch.query({ query: "q" })).providerID).toBe(id("exa"))
    }),
  )
})
