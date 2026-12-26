import { describe, expect, test } from "bun:test"
import { createRoot } from "solid-js"
import { createMemoryComposerState } from "@/composer/state"
import { createPrivateHold, type PrivateHold, type PrivateSubmit } from "@/secrets/private-hold"
import type { SecretPaste } from "@/secrets/paste"
import { createComposerEditor } from "./interaction"

function card(holds: boolean) {
  let asked: PrivateSubmit | undefined

  const hold: PrivateHold = {
    asking: () => undefined,
    submit: (input) => {
      asked = input

      if (holds) return false
      input.send()

      return true
    },
    answer: () => undefined,
    close: () => {
      asked?.cancel?.()
      asked = undefined
    },
  }

  return { hold, asked: () => asked }
}

function paste(done: number[]) {
  return {
    notice: () => ({ type: "none" as const }),
    coverPaste: async () => undefined,
    beforeSend: () => true,
    undo: () => undefined,
    entries: () => [],
    done: () => void done.push(1),
  } satisfies SecretPaste
}

describe("the real card with the send path", () => {
  function rig(start: string) {
    const state = createMemoryComposerState({ prompt: start })
    const counts = { submitted: 0, sent: 0 }

    const hold = createPrivateHold({
      prompt: () => state.current(),
      setPrompt: (next) => state.set(next),
      model: () => ({ id: "claude", name: "Claude", provider: { id: "anthropic", name: "Anthropic" } }),
      onThisComputer: () => false,
      localModels: () => [],
      pickLocal: () => undefined,
      chooseModel: () => undefined,
      openLocalModels: () => undefined,
      marked: () => false,
      held: () => undefined,
      placeholder: (kind) => `[${kind}]`,
      remembered: new Set<string>(),
    })

    const model = createRoot((dispose) => {
      const editor = createComposerEditor({
        store: state.store,
        commands: () => [],
        context: () => [],
        searchContextFiles: () => [],
        privateHold: () => hold,
        view: {
          submit: {
            stopping: () => false,
            onSubmit: () => {
              counts.submitted++
              hold.submit({ mode: "normal", send: () => void counts.sent++ })
            },
            onStop: () => undefined,
          },
        },
      })

      return { editor, dispose }
    })

    return { ...model, hold, state, counts }
  }

  test("one card, then one send, though both places ask", () => {
    const rigged = rig("my card is 4111 1111 1111 1111")

    rigged.editor.submit()

    expect(rigged.hold.asking()?.finds).toEqual([{ kind: "card", ends: "1111" }])
    expect(rigged.counts).toEqual({ submitted: 0, sent: 0 })

    rigged.hold.answer("send")

    expect(rigged.hold.asking()).toBeUndefined()
    expect(rigged.counts).toEqual({ submitted: 1, sent: 1 })
    rigged.dispose()
  })

  // A chat on another computer has no key store to reach, so no `secretPaste`: the card is what asks there.
  test.each([
    ["alone", ""],
    ["below other lines", "why does this fail?\n# settings\n"],
  ])("a key with no store to keep it in is asked about before it goes, %s", (_name, before) => {
    // Built from pieces, so no line of this file reads like a key.
    const rigged = rig(`${before}DB_PASSWORD=${["correct", "horse", "battery", "staple"].join("")}`)

    rigged.editor.submit()

    expect(rigged.hold.asking()?.finds).toEqual([{ kind: "key" }])
    expect(rigged.counts).toEqual({ submitted: 0, sent: 0 })

    rigged.hold.answer("take-out")

    expect(rigged.editor.value()).toBe(`${before}DB_PASSWORD=[key]`)
    expect(rigged.counts).toEqual({ submitted: 0, sent: 0 })
    rigged.dispose()
  })

  test("Take It Out edits the box and does not send", () => {
    const rigged = rig("my card is 4111 1111 1111 1111")

    rigged.editor.submit()
    rigged.hold.answer("take-out")

    expect(
      rigged.state
        .current()
        .map((part) => ("content" in part ? part.content : ""))
        .join(""),
    ).toBe("my card is [card]")
    expect(rigged.counts).toEqual({ submitted: 0, sent: 0 })
    rigged.dispose()
  })
})

function editor(input: { hold: PrivateHold; sent: number[]; done?: number[] }) {
  const state = createMemoryComposerState({ prompt: "my card is 4111 1111 1111 1111" })

  return createRoot((dispose) => {
    const model = createComposerEditor({
      store: state.store,
      commands: () => [],
      context: () => [],
      searchContextFiles: () => [],
      secretPaste: input.done ? () => paste(input.done!) : undefined,
      privateHold: () => input.hold,
      view: {
        submit: {
          stopping: () => false,
          onSubmit: () => void input.sent.push(1),
          onStop: () => undefined,
        },
      },
    })

    return { model, dispose, state }
  })
}

describe("the private card before the send", () => {
  test("a held message is not sent, and sends once on yes", () => {
    const sent: number[] = []
    const asked = card(true)
    const { model, dispose } = editor({ hold: asked.hold, sent })

    model.submit()

    expect(sent).toEqual([])
    expect(asked.asked()?.mode).toBe("normal")
    expect(model.value()).toContain("4111 1111 1111 1111")

    asked.asked()!.send()

    expect(sent).toEqual([1])
    dispose()
  })

  test("a message the card lets go is sent once, not twice", () => {
    const sent: number[] = []
    const { model, dispose } = editor({ hold: card(false).hold, sent })

    model.submit()

    expect(sent).toEqual([1])
    dispose()
  })

  test("the covered keys keep their Undo while the card holds the message", () => {
    const sent: number[] = []
    const done: number[] = []
    const asked = card(true)
    const { model, dispose } = editor({ hold: asked.hold, sent, done })

    model.submit()

    expect(done).toEqual([])

    asked.asked()!.send()

    expect(done).toEqual([1])
    dispose()
  })
})
