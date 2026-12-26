import { describe, expect } from "bun:test"
import { Effect } from "effect"
import { WebSearch } from "@openrho/core/websearch"
import { testEffect } from "./lib/effect"
import { TestWebSearch } from "./lib/websearch"

const it = testEffect(TestWebSearch.layer)
const id = (value: string) => WebSearch.ID.make(value)
const ours = (websearch: WebSearch.Interface) =>
  websearch.transform((editor) =>
    editor.add({
      id: id("rhobear"),
      name: "RHOBEAR Search",
      first: () => true,
      execute: () => Effect.succeed([{ url: "https://ours.test", time: {} }]),
    }),
  )

describe("somebody who pressed 'Disable web search' in 2.5.x", () => {
  it.effect("gets the search back when Settings says RHOBEAR Search (the setting writes null, so no selection)", () =>
    Effect.gen(function* () {
      const websearch = yield* WebSearch.Service
      yield* ours(websearch)
      yield* websearch.select(false) // what the old card stored
      // Settings reads the settings file only: nothing there, so it shows "RHOBEAR Search"; choosing it writes null.
      expect(yield* websearch.available()).toBe(true)
    }),
  )
})
