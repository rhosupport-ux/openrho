import { describe, expect, test } from "bun:test"
import { createRoot } from "solid-js"
import type { Prompt } from "@/composer/state"
import { runsHere } from "@/openrho/local-providers"
import en from "@/runtime/i18n/en"
import { flushPersisted } from "@/runtime/persistence/persist"
import type { Platform } from "@/runtime/platform/platform"
import {
  createPrivateHold,
  createPrivateMarks,
  findLine,
  findLines,
  mark,
  onlyUnread,
  transitionPrivate,
  type PrivateFacts,
  type PrivateFind,
  type PrivateHoldState,
} from "./private-hold"

// A key built at run time from pieces, so no line of this file reads like a key.
const key = ["s", "k", "-", "proj", "-", "Zx9".repeat(20)].join("")

const card = "4111 1111 1111 1111"

const cardDigits = "4111111111111111"

const idle = (remembered: string[] = []): PrivateHoldState => ({ type: "idle", remembered })

const found = (over: Partial<PrivateFacts> = {}): PrivateFacts => ({
  shell: false,
  local: false,
  finds: [{ kind: "card", ends: "1111" }],
  marks: ["one"],
  ...over,
})

const none: PrivateFacts = { shell: false, local: false, finds: [], marks: [] }

const effects = (state: PrivateHoldState, event: Parameters<typeof transitionPrivate>[1]) =>
  transitionPrivate(state, event).effects.map((effect) => effect.type)

describe("the card", () => {
  test("asks before a message with a private thing goes", () => {
    const next = transitionPrivate(idle(), { type: "submit", facts: found() })

    expect(next.state.type).toBe("asking")
    expect(next.effects).toEqual([{ type: "show" }])
  })

  test("lets a message with nothing private go", () => {
    const next = transitionPrivate(idle(), { type: "submit", facts: none })

    expect(next.state.type).toBe("idle")
    expect(next.effects).toEqual([{ type: "go" }])
  })

  test("lets a shell command go", () => {
    expect(effects(idle(), { type: "submit", facts: found({ shell: true }) })).toEqual(["go"])
  })

  test("lets a message for a model on this computer go", () => {
    expect(effects(idle(), { type: "submit", facts: found({ local: true }) })).toEqual(["go"])
  })

  test("does not ask twice for the same thing", () => {
    expect(effects(idle(["one"]), { type: "submit", facts: found() })).toEqual(["go"])
  })

  test("asks again for another number", () => {
    expect(effects(idle(["one"]), { type: "submit", facts: found({ marks: ["two"] }) })).toEqual(["show"])
  })

  test("sends on yes and remembers what went", () => {
    const next = transitionPrivate(
      { type: "asking", remembered: [], finds: [{ kind: "card", ends: "1111" }], marks: ["one"] },
      { type: "answer", answer: "send", facts: found() },
    )

    expect(next.state).toEqual({ type: "idle", remembered: ["one"] })
    expect(next.effects).toEqual([{ type: "go" }])
  })

  test("takes the things out and keeps the message", () => {
    const next = transitionPrivate(
      { type: "asking", remembered: [], finds: [{ kind: "card", ends: "1111" }], marks: ["one"] },
      { type: "answer", answer: "take-out" },
    )

    expect(next.state.type).toBe("idle")
    expect(next.effects).toEqual([{ type: "take-out", finds: [{ kind: "card", ends: "1111" }] }])
  })

  test("offers a model on this computer", () => {
    expect(
      effects(
        { type: "asking", remembered: [], finds: [{ kind: "card", ends: "1111" }], marks: ["one"] },
        { type: "answer", answer: "local" },
      ),
    ).toEqual(["local"])
  })

  test("closes on Escape and keeps the message", () => {
    const next = transitionPrivate(
      { type: "asking", remembered: [], finds: [{ kind: "card", ends: "1111" }], marks: ["one"] },
      { type: "close" },
    )

    expect(next.state.type).toBe("idle")
    expect(next.effects).toEqual([{ type: "closed" }])
  })

  test("shows the new things when the message changed under the card", () => {
    const next = transitionPrivate(
      { type: "asking", remembered: [], finds: [{ kind: "card", ends: "1111" }], marks: ["one"] },
      {
        type: "answer",
        answer: "send",
        facts: found({
          finds: [
            { kind: "card", ends: "1111" },
            { kind: "iban", ends: "7034" },
          ],
          marks: ["one", "two"],
        }),
      },
    )

    expect(next.state.type).toBe("asking")
    expect(next.effects).toEqual([{ type: "show" }])
  })

  test("sends when the message kept only what was already said yes to", () => {
    expect(
      effects(
        { type: "asking", remembered: ["one"], finds: [{ kind: "card", ends: "1111" }], marks: ["one"] },
        { type: "answer", answer: "send", facts: found({ marks: ["one"] }) },
      ),
    ).toEqual(["go"])
  })
})

describe("what the card says", () => {
  test("names a number by its last four digits", () => {
    expect(findLine({ kind: "card", ends: "1111" })).toEqual({
      key: "openrho.private.card",
      params: { ends: "1111" },
    })
  })

  test("names a file by its name", () => {
    expect(findLine({ kind: "file", name: "notes.txt" })).toEqual({
      key: "openrho.private.file",
      params: { name: "notes.txt" },
    })
  })
})

describe("marks", () => {
  test("never says the value", () => {
    expect(mark("anthropic", "card", cardDigits)).not.toContain(cardDigits)
  })

  test("is the same for the same thing and company", () => {
    expect(mark("anthropic", "card", cardDigits)).toBe(mark("anthropic", "card", cardDigits))
  })

  test("is another for another company", () => {
    expect(mark("anthropic", "card", cardDigits)).not.toBe(mark("openai", "card", cardDigits))
  })

  test("is another for another number", () => {
    expect(mark("anthropic", "card", cardDigits)).not.toBe(mark("anthropic", "card", "5500000000000004"))
  })
})

type Box = {
  hold: ReturnType<typeof createPrivateHold>
  prompt: () => Prompt
  setPrompt: (next: Prompt) => void
  sent: () => number
  went: () => void
  comments: () => readonly string[]
  /** The comments on quotes, notes and files in the box. */
  commented: (id: string, text: string) => void
  /** The comments Take It Out rewrote, by id. */
  updated: () => readonly (readonly [string, string])[]
  switched: () => readonly string[]
  picked: () => number
  opened: () => number
  company: (id: string) => void
  /** The model's own name, such as an Ollama tag. */
  model: (id: string) => void
  local: (models: readonly { providerID: string; modelID: string }[]) => void
  mark: (path: string, on: boolean) => void
  holdText: (path: string, text: string) => void
  /** Whether the held text is a file's whole text. */
  holdWhole: (path: string, whole: boolean) => void
}

function box(start: Prompt | string): Box {
  let prompt: Prompt = Array.isArray(start) ? start : [{ type: "text", content: start, start: 0, end: start.length }]
  let sent = 0
  let picked = 0
  let opened = 0
  const comments: string[] = []
  const boxComments: { id: string; text: string }[] = []
  const updated: [string, string][] = []
  const switched: string[] = []
  const marks = new Set<string>()
  const texts = new Map<string, string>()
  const wholes = new Map<string, boolean>()
  let company = { id: "anthropic", name: "Anthropic" }
  let modelID = "claude"
  let localModels: readonly { providerID: string; modelID: string }[] = []

  const hold = createPrivateHold({
    prompt: () => prompt,
    setPrompt: (next) => {
      prompt = next
    },
    model: () => ({ id: modelID, name: "Claude", provider: company }),
    onThisComputer: (id, model) => runsHere(id, model),
    folder: () => "/project",
    localModels: () => localModels,
    pickLocal: (model) => void switched.push(model.modelID),
    chooseModel: () => void picked++,
    openLocalModels: () => void opened++,
    marked: (path) => marks.has(path),
    held: (path) => texts.get(path),
    heldWhole: (path) => wholes.get(path),
    comments: () => boxComments,
    setComment: (text) => void comments.push(text),
    updateComment: (id, text) => void updated.push([id, text]),
    placeholder: (kind) => `[${kind}]`,
    remembered: new Set<string>(),
  })

  return {
    hold,
    prompt: () => prompt,
    setPrompt: (next) => {
      prompt = next
    },
    sent: () => sent,
    went: () => void sent++,
    comments: () => comments,
    commented: (id, text) => void boxComments.push({ id, text }),
    updated: () => updated,
    switched: () => switched,
    picked: () => picked,
    opened: () => opened,
    company: (id) => {
      company = { id, name: id }
      modelID = id === "ollama" ? "qwen3:8b" : "claude"
    },
    model: (id) => {
      modelID = id
    },
    local: (models) => {
      localModels = models
    },
    mark: (path, on) => (on ? marks.add(path) : marks.delete(path)),
    holdText: (path, text) => texts.set(path, text),
    holdWhole: (path, whole) => void wholes.set(path, whole),
  }
}

const send = (b: Box) => b.went

const inline = (prompt: Prompt) => prompt.map((part) => ("content" in part ? part.content : "")).join("")

describe("the words the card shows", () => {
  test("every line has words in English", () => {
    const finds: PrivateFind[] = [
      { kind: "card", ends: "1111" },
      { kind: "iban", ends: "7034" },
      { kind: "ssn", ends: "6789" },
      { kind: "passport", ends: "4567" },
      { kind: "licence", ends: "4567" },
      { kind: "tax", ends: "4567" },
      { kind: "id", ends: "4567" },
      { kind: "card", ends: "1111", in: "notes.txt" },
      { kind: "iban", ends: "7034", in: "notes.txt" },
      { kind: "ssn", ends: "6789", in: "notes.txt" },
      { kind: "passport", ends: "4567", in: "notes.txt" },
      { kind: "licence", ends: "4567", in: "notes.txt" },
      { kind: "tax", ends: "4567", in: "notes.txt" },
      { kind: "id", ends: "4567", in: "notes.txt" },
      { kind: "key" },
      { kind: "key", in: "config.txt" },
      { kind: "keyFile", name: ".env" },
      { kind: "file", name: "notes.txt" },
      { kind: "unread", name: "notes.txt" },
    ]

    for (const find of finds) expect(Object.hasOwn(en, findLine(find).key)).toBe(true)
  })

  test("every take-out word is in English", () => {
    for (const kind of ["card", "iban", "ssn", "passport", "licence", "tax", "id", "key"])
      expect(Object.hasOwn(en, `openrho.private.take.${kind}`)).toBe(true)
  })

  test("the card's own words are in English", () => {
    for (const key of [
      "openrho.private.title",
      "openrho.private.read",
      "openrho.private.send",
      "openrho.private.takeOut",
      "openrho.private.local",
      "openrho.private.mark.on",
      "openrho.private.mark.off",
    ])
      expect(Object.hasOwn(en, key)).toBe(true)
  })
})

describe("before a send", () => {
  test("holds a card number and shows the card", () => {
    const b = box(`my card is ${card}`)
    const went = b.hold.submit({ mode: "normal", send: send(b) })

    expect(went).toBe(false)
    expect(b.sent()).toBe(0)
    expect(b.hold.asking()?.finds).toEqual([{ kind: "card", ends: "1111" }])
    expect(b.hold.asking()?.model).toBe("Claude")
    expect(b.hold.asking()?.provider).toBe("Anthropic")
  })

  test("shows only the last four digits, never the number", () => {
    const b = box(`my card is ${card}`)
    b.hold.submit({ mode: "normal", send: send(b) })

    expect(JSON.stringify(b.hold.asking())).not.toContain(cardDigits)
    expect(JSON.stringify(b.hold.asking())).toContain("1111")
  })

  test("sends at once when nothing is found", () => {
    const b = box("a plain question")

    expect(b.hold.submit({ mode: "normal", send: send(b) })).toBe(true)
    expect(b.sent()).toBe(1)
  })

  test("sends at once in shell mode", () => {
    const b = box(`echo ${card}`)

    expect(b.hold.submit({ mode: "shell", send: send(b) })).toBe(true)
  })

  test("sends at once to a model on this computer", () => {
    const b = box(`my card is ${card}`)
    b.company("ollama")

    expect(b.hold.submit({ mode: "normal", send: send(b) })).toBe(true)
    expect(b.hold.asking()).toBeUndefined()
  })

  test("asks before an Ollama model that runs at ollama.com", () => {
    const b = box(`my card is ${card}`)
    b.company("ollama")
    b.model("gpt-oss:120b-cloud")

    expect(b.hold.submit({ mode: "normal", send: send(b) })).toBe(false)
    expect(b.hold.asking()?.provider).toBe("ollama")
  })

  test("sends when the check itself fails", () => {
    let sent = 0

    const hold = createPrivateHold({
      prompt: () => {
        throw new Error("the box is gone")
      },
      setPrompt: () => undefined,
      model: () => ({ id: "claude", name: "Claude", provider: { id: "anthropic", name: "Anthropic" } }),
      onThisComputer: () => false,
      localModels: () => [],
      pickLocal: () => undefined,
      chooseModel: () => undefined,
      openLocalModels: () => undefined,
      marked: () => false,
      held: () => undefined,
      placeholder: () => "",
      remembered: new Set<string>(),
    })

    expect(hold.submit({ mode: "normal", send: () => void sent++ })).toBe(true)
    expect(sent).toBe(1)
    expect(hold.asking()).toBeUndefined()
  })
})

describe("the three answers", () => {
  test("Send sends the message that was held", () => {
    const b = box(`my card is ${card}`)
    b.hold.submit({ mode: "normal", send: send(b) })
    b.hold.answer("send")

    expect(b.sent()).toBe(1)
    expect(b.hold.asking()).toBeUndefined()
  })

  test("Send once is enough for the same number", () => {
    const b = box(`my card is ${card}`)
    b.hold.submit({ mode: "normal", send: send(b) })
    b.hold.answer("send")

    expect(b.hold.submit({ mode: "normal", send: send(b) })).toBe(true)
    expect(b.sent()).toBe(2)
  })

  test("another number asks again", () => {
    const b = box(`my card is ${card}`)
    b.hold.submit({ mode: "normal", send: send(b) })
    b.hold.answer("send")
    b.setPrompt([{ type: "text", content: "my card is 5500 0000 0000 0004", start: 0, end: 0 }])

    expect(b.hold.submit({ mode: "normal", send: send(b) })).toBe(false)
  })

  test("another company's model asks again", () => {
    const b = box(`my card is ${card}`)
    b.hold.submit({ mode: "normal", send: send(b) })
    b.hold.answer("send")
    b.company("openai")

    expect(b.hold.submit({ mode: "normal", send: send(b) })).toBe(false)
  })

  test("Take It Out replaces the numbers and keeps the message", () => {
    const b = box(`my card is ${card}, thanks`)
    b.hold.submit({ mode: "normal", send: send(b) })
    b.hold.answer("take-out")

    expect(b.sent()).toBe(0)
    expect(b.hold.asking()).toBeUndefined()
    expect(inline(b.prompt())).toBe("my card is [card], thanks")
  })

  test("Take It Out takes a file out of the box", () => {
    const b = box([
      { type: "text", content: "look at this", start: 0, end: 12 },
      { type: "path", id: "p1", filename: ".env", mime: "text/plain", path: "/project/.env" },
      {
        type: "attachment",
        attachmentID: "p1",
        filename: ".env",
        mime: "text/plain",
        content: "@.env",
        start: 12,
        end: 17,
      },
    ])

    b.hold.submit({ mode: "normal", send: send(b) })

    expect(b.hold.asking()?.finds).toEqual([{ kind: "keyFile", name: ".env" }])
    b.hold.answer("take-out")

    expect(b.sent()).toBe(0)
    expect(b.prompt().map((part) => part.type)).toEqual(["text"])
  })

  test("Take It Out leaves no mention of a file it takes out, in the box's own order", () => {
    const b = box([
      { type: "text", content: "read ", start: 0, end: 5 },
      {
        type: "attachment",
        attachmentID: "p1",
        filename: ".env",
        mime: "text/plain",
        content: "@.env",
        start: 5,
        end: 10,
      },
      { type: "path", id: "p1", filename: ".env", mime: "text/plain", path: "/project/.env" },
    ])

    b.hold.submit({ mode: "normal", send: send(b) })
    b.hold.answer("take-out")

    expect(b.prompt().map((part) => part.type)).toEqual(["text"])
  })

  test("a second send while the card is up settles the first and sends nothing", () => {
    const b = box(`my card is ${card}`)
    let first = 0
    let cancelled = 0
    let second = 0

    expect(b.hold.submit({ mode: "normal", send: () => void first++, cancel: () => void cancelled++ })).toBe(false)
    expect(b.hold.submit({ mode: "normal", send: () => void second++ })).toBe(false)

    // The held send is not dropped in silence, and the second does not send under the first card.
    expect(cancelled + first).toBe(1)
    expect(second).toBe(0)
    expect(b.hold.asking()).toBeUndefined()
  })

  test("a send goes on when the model turns local and the card goes away", () => {
    const b = box(`my card is ${card}`)
    let sent = 0

    expect(b.hold.submit({ mode: "normal", send: () => void sent++ })).toBe(false)
    b.company("ollama")
    expect(b.hold.asking()).toBeUndefined()

    expect(b.hold.submit({ mode: "normal", send: () => void sent++ })).toBe(true)
    expect(sent).toBe(1)
  })

  test("Use a Model on This Computer with none opens the page where one is loaded", () => {
    const b = box(`my card is ${card}`)
    b.hold.submit({ mode: "normal", send: send(b) })
    b.hold.answer("local")

    expect(b.opened()).toBe(1)
    expect(b.sent()).toBe(0)
    expect(b.prompt().some((part) => "content" in part && part.content.includes(card))).toBe(true)
  })

  test("Use a Model on This Computer with one switches to it and sends", () => {
    const b = box(`my card is ${card}`)
    b.local([{ providerID: "ollama", modelID: "qwen3" }])
    b.hold.submit({ mode: "normal", send: send(b) })
    b.hold.answer("local")

    expect(b.switched()).toEqual(["qwen3"])
    expect(b.sent()).toBe(1)
  })

  test("Use a Model on This Computer with several opens the picker", () => {
    const b = box(`my card is ${card}`)
    b.local([
      { providerID: "ollama", modelID: "qwen3" },
      { providerID: "lmstudio", modelID: "llama3" },
    ])
    b.hold.submit({ mode: "normal", send: send(b) })
    b.hold.answer("local")

    expect(b.picked()).toBe(1)
    expect(b.sent()).toBe(0)
  })

  test("Escape closes the card and keeps everything", () => {
    const b = box(`my card is ${card}`)
    b.hold.submit({ mode: "normal", send: send(b) })
    b.hold.close()

    expect(b.hold.asking()).toBeUndefined()
    expect(b.sent()).toBe(0)
    expect(inline(b.prompt())).toContain(card)
  })

  test("a comment on a quote asks for its own words", () => {
    const b = box("")
    const went = b.hold.submit({ mode: "normal", text: `see ${card}`, send: send(b) })

    expect(went).toBe(false)
    expect(b.hold.asking()?.finds).toEqual([{ kind: "card", ends: "1111" }])
  })

  test("Take It Out on a comment puts the words back in the comment", () => {
    const b = box("")
    b.hold.submit({ mode: "normal", text: `see ${card}`, send: send(b) })
    b.hold.answer("take-out")

    expect(b.comments()).toEqual(["see [card]"])
    expect(b.sent()).toBe(0)
  })
})

describe("files", () => {
  test("a file marked private asks", () => {
    const b = box([
      { type: "text", content: "read this", start: 0, end: 9 },
      { type: "path", id: "p1", filename: "notes.txt", mime: "text/plain", path: "/project/notes.txt" },
    ])

    b.mark("/project/notes.txt", true)

    expect(b.hold.submit({ mode: "normal", send: send(b) })).toBe(false)
    expect(b.hold.asking()?.finds).toEqual([{ kind: "file", name: "notes.txt" }])
  })

  test("a card number in an attached text file asks", () => {
    const b = box([
      { type: "text", content: "read this", start: 0, end: 9 },
      { type: "path", id: "p1", filename: "notes.txt", mime: "text/plain", path: "/project/notes.txt" },
    ])

    b.holdText("/project/notes.txt", "paid with 4111 1111 1111 1111 today")

    expect(b.hold.submit({ mode: "normal", send: send(b) })).toBe(false)
    expect(b.hold.asking()?.finds).toEqual([{ kind: "card", ends: "1111", in: "notes.txt" }])
  })

  test("a key in an attached text file asks", () => {
    const b = box([
      { type: "text", content: "read this", start: 0, end: 9 },
      { type: "path", id: "p1", filename: "config.txt", mime: "text/plain", path: "/project/config.txt" },
    ])

    b.holdText("/project/config.txt", `OPENAI_API_KEY=${key}`)

    expect(b.hold.submit({ mode: "normal", send: send(b) })).toBe(false)
    expect(b.hold.asking()?.finds).toEqual([{ kind: "key", in: "config.txt" }])
  })

  test("a binary key file with a space in its name asks", () => {
    const b = box([
      { type: "text", content: "read this", start: 0, end: 9 },
      { type: "path", id: "p1", filename: "my cert.p12", mime: "application/x-pkcs12", path: "C:/keys/my cert.p12" },
    ])

    expect(b.hold.submit({ mode: "normal", send: send(b) })).toBe(false)
    expect(b.hold.asking()?.finds).toEqual([{ kind: "keyFile", name: "my cert.p12" }])
  })

  test("a picture is not looked into", () => {
    const b = box([
      { type: "text", content: "see", start: 0, end: 3 },
      { type: "image", id: "i1", filename: "shot.png", mime: "image/png", blob: { id: "blob", url: "" } },
    ])

    expect(b.hold.submit({ mode: "normal", send: send(b) })).toBe(true)
  })

  test("a marked mention of a file asks", () => {
    const b = box([{ type: "file", path: "/project/notes.txt", content: "@notes.txt", start: 0, end: 10 }])
    b.mark("/project/notes.txt", true)

    expect(b.hold.submit({ mode: "normal", send: send(b) })).toBe(false)
    expect(b.hold.asking()?.finds).toEqual([{ kind: "file", name: "notes.txt" }])
  })

  test("a file marked private by its full path asks when mentioned by its name", () => {
    const b = box([{ type: "file", path: "notes.txt", content: "@notes.txt", start: 0, end: 10 }])
    b.mark("/project/notes.txt", true)

    expect(b.hold.submit({ mode: "normal", send: send(b) })).toBe(false)
    expect(b.hold.asking()?.finds).toEqual([{ kind: "file", name: "notes.txt" }])
  })

  test("a file marked in another folder is not the one mentioned", () => {
    const b = box([{ type: "file", path: "notes.txt", content: "@notes.txt", start: 0, end: 10 }])
    b.mark("/elsewhere/notes.txt", true)

    expect(b.hold.submit({ mode: "normal", send: send(b) })).toBe(true)
  })

  test("a file marked private is not asked twice when attached and then mentioned by name", () => {
    const b = box([{ type: "path", id: "p1", filename: "notes.txt", mime: "text/plain", path: "/project/notes.txt" }])

    b.mark("/project/notes.txt", true)

    expect(b.hold.submit({ mode: "normal", send: send(b) })).toBe(false)
    b.hold.answer("send")

    b.setPrompt([{ type: "file", path: "notes.txt", content: "@notes.txt", start: 0, end: 10 }])

    expect(b.hold.submit({ mode: "normal", send: send(b) })).toBe(true)
  })

  test("Take It Out takes a marked mention out of the box", () => {
    const b = box([
      { type: "text", content: "read ", start: 0, end: 5 },
      { type: "file", path: "/project/notes.txt", content: "@notes.txt", start: 5, end: 15 },
    ])

    b.mark("/project/notes.txt", true)
    b.hold.submit({ mode: "normal", send: send(b) })
    b.hold.answer("take-out")

    expect(b.prompt().map((part) => part.type)).toEqual(["text"])
  })

  test("Take It Out takes a marked mention by its name out of the box", () => {
    const b = box([
      { type: "text", content: "read ", start: 0, end: 5 },
      { type: "file", path: "notes.txt", content: "@notes.txt", start: 5, end: 15 },
    ])

    b.mark("/project/notes.txt", true)
    b.hold.submit({ mode: "normal", send: send(b) })
    b.hold.answer("take-out")

    expect(b.prompt().map((part) => part.type)).toEqual(["text"])
  })

  test("two card numbers in one file are both on the card", () => {
    const b = box([
      { type: "text", content: "read this", start: 0, end: 9 },
      { type: "path", id: "p1", filename: "notes.txt", mime: "text/plain", path: "/project/notes.txt" },
    ])

    b.holdText("/project/notes.txt", `${card} and 5500 0000 0000 0004`)

    b.hold.submit({ mode: "normal", send: send(b) })

    expect(b.hold.asking()?.finds).toEqual([
      { kind: "card", ends: "1111", in: "notes.txt" },
      { kind: "card", ends: "0004", in: "notes.txt" },
    ])
  })

  test("a text file the composer read only in part asks, saying so", () => {
    const b = box([
      { type: "text", content: "read this", start: 0, end: 9 },
      { type: "path", id: "p1", filename: "big.txt", mime: "text/plain", path: "/project/big.txt" },
    ])

    b.holdText("/project/big.txt", "no number in the part that was read")
    b.holdWhole("/project/big.txt", false)

    expect(b.hold.submit({ mode: "normal", send: send(b) })).toBe(false)
    expect(b.hold.asking()?.finds).toEqual([{ kind: "unread", name: "big.txt" }])
  })

  test("a 3D shape nobody read is no private thing", () => {
    const b = box([
      { type: "text", content: "what is this", start: 0, end: 12 },
      { type: "path", id: "p1", filename: "cube.stl", mime: "text/plain", path: "/project/cube.stl" },
    ])

    expect(b.hold.submit({ mode: "normal", send: send(b) })).toBe(true)
  })

  test("only a file that was not read never says there are private things", () => {
    expect(onlyUnread([{ kind: "unread", name: "notes.txt" }])).toBe(true)
    expect(onlyUnread([{ kind: "unread", name: "notes.txt" }, { kind: "key" }])).toBe(false)
  })

  test("a text file the composer never read asks, saying so", () => {
    const b = box([
      { type: "text", content: "read this", start: 0, end: 9 },
      { type: "path", id: "p1", filename: "restored.txt", mime: "text/plain", path: "/project/restored.txt" },
    ])

    expect(b.hold.submit({ mode: "normal", send: send(b) })).toBe(false)
    expect(b.hold.asking()?.finds).toEqual([{ kind: "unread", name: "restored.txt" }])
  })
})

describe("the comments in the box", () => {
  test("a card number in a quote's comment is on the card before the box sends", () => {
    const b = box("a question")
    b.commented("q1", `my card is ${card}`)

    expect(b.hold.submit({ mode: "normal", send: send(b) })).toBe(false)
    expect(b.hold.asking()?.finds).toEqual([{ kind: "card", ends: "1111" }])
    expect(b.sent()).toBe(0)
  })

  test("Take It Out takes the number out of a comment too", () => {
    const b = box("a question")
    b.commented("q1", `my card is ${card}`)
    b.hold.submit({ mode: "normal", send: send(b) })
    b.hold.answer("take-out")

    expect(b.updated()).toEqual([["q1", "my card is [card]"]])
  })

  test("a file's own comment asks for its words, and Take It Out puts them back in the file's comment", () => {
    const b = box("")

    const went = b.hold.submit({
      mode: "normal",
      text: `see ${card}`,
      comment: { id: "f1", quote: false },
      send: send(b),
    })

    expect(went).toBe(false)
    expect(b.hold.asking()?.finds).toEqual([{ kind: "card", ends: "1111" }])

    b.hold.answer("take-out")

    expect(b.updated()).toEqual([["f1", "see [card]"]])
    expect(b.comments()).toEqual([])
  })
})

describe("a card with many finds", () => {
  const many = Array.from({ length: 9_000 }, (_, index) => `passport number: ${1_000_001 + index}`).join("\n")

  test("says three of a kind in a file and how many more", () => {
    const b = box([
      { type: "text", content: "read this", start: 0, end: 9 },
      { type: "path", id: "p1", filename: "server.log", mime: "text/plain", path: "/project/server.log" },
    ])

    b.holdText("/project/server.log", `${many}\npaid with ${card}`)
    b.holdWhole("/project/server.log", true)
    b.hold.submit({ mode: "normal", send: send(b) })

    expect(findLines(b.hold.asking()!.finds)).toEqual([
      { key: "openrho.private.passport.in", params: { ends: "0001", name: "server.log" } },
      { key: "openrho.private.passport.in", params: { ends: "0002", name: "server.log" } },
      { key: "openrho.private.passport.in", params: { ends: "0003", name: "server.log" } },
      { key: "openrho.private.more.in", params: { count: 8_997, name: "server.log" } },
      { key: "openrho.private.card.in", params: { ends: "1111", name: "server.log" } },
    ])
  })

  test("says the same of the words in the box, and each number once", () => {
    const b = box(`${many}\n${many}`)
    b.hold.submit({ mode: "normal", send: send(b) })

    expect(findLines(b.hold.asking()!.finds).slice(2)).toEqual([
      { key: "openrho.private.passport", params: { ends: "0003" } },
      { key: "openrho.private.more", params: { count: 8_997 } },
    ])

    // Take It Out takes them all, not only the three that are named.
    b.hold.answer("take-out")
    expect(inline(b.prompt())).not.toMatch(/[0-9]/)
  })

  test("says three files of a kind and how many more", () => {
    const finds = Array.from({ length: 5 }, (_, index) => ({ kind: "unread" as const, name: `${index}.txt` }))

    expect(findLines(finds).map((line) => line.key)).toEqual([
      "openrho.private.unread",
      "openrho.private.unread",
      "openrho.private.unread",
      "openrho.private.more",
    ])
    expect(findLines(finds.slice(0, 3))).toHaveLength(3)
  })

  test("a yes to all of them is quick to look up", () => {
    const b = box(many)
    b.hold.submit({ mode: "normal", send: send(b) })
    b.hold.answer("send")
    const start = performance.now()

    expect(b.hold.submit({ mode: "normal", send: send(b) })).toBe(true)
    expect(b.sent()).toBe(2)
    expect(performance.now() - start).toBeLessThan(1_000)
  })
})

test("a file marked private in one chat is known in another that is open already", async () => {
  const saved = new Map<string, string>()

  // SAFETY: the store only asks the platform for its kind and its storage.
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- see SAFETY above
  const platform = {
    platform: "desktop",
    storage: () => ({
      getItem: async (name: string) => saved.get(name) ?? null,
      setItem: async (name: string, value: string) => void saved.set(name, value),
      removeItem: async (name: string) => void saved.delete(name),
    }),
  } as unknown as Platform

  const open = createRoot((dispose) => ({
    one: createPrivateMarks(platform),
    two: createPrivateMarks(platform),
    dispose,
  }))

  const settled = async () => {
    flushPersisted()
    await new Promise((resolve) => setTimeout(resolve, 20))
  }

  await settled()
  open.one.set("/project/diary.txt", true)
  await settled()
  expect(open.two.has("/project/diary.txt")).toBe(true)

  // The second chat adds to the list instead of writing its old one over it.
  open.two.set("/project/notes.txt", true)
  await settled()
  expect(open.one.has("/project/diary.txt")).toBe(true)
  expect([...saved.values()].join()).toContain("diary.txt")
  open.dispose()
})
