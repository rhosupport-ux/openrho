import { afterEach, beforeEach, describe, expect, test, mock } from "bun:test"
import { createRequire } from "node:module"
import { createComponent, createSignal, type JSX } from "solid-js"
import { render } from "solid-js/web"

// Bun cannot compile Solid JSX for components. Replace the shared hyperscript preload with the real compiler, and
// import the parts after it is in place. This file runs with --isolate, so clearing the plugins touches no other file.
const require = createRequire(import.meta.url)

const solid = createRequire(require.resolve("vite-plugin-solid"))

const { transformSync } = solid("@babel/core")

Bun.plugin.clearAll()

Bun.plugin({
  name: "card-solid",
  setup(build) {
    build.onLoad({ filter: /\.tsx$/ }, async (args) => ({
      contents: transformSync(
        (await Bun.file(args.path).text()).replace(/import\.meta\.glob(?:<[^>]*>)?\([^)]*\)/g, "({})"),
        {
          filename: args.path,
          presets: [solid.resolve("babel-preset-solid"), solid.resolve("@babel/preset-typescript")],
        },
      ).code,
      loader: "js",
    }))
    build.onLoad({ filter: /\.css$/ }, () => ({ contents: "", loader: "js" }))
  },
})

/** Each time a card asked for the list of models. */
let chose = 0

mock.module("@/runtime/server/client", () => ({
  useServerSDK: () => ({ api: { guard: { server: async () => {} } }, event: { on: () => () => {} } }),
}))

mock.module("@/runtime/server/current", () => ({
  useData: () => ({
    session: { get: () => undefined },
    location: { model: { list: () => [] }, provider: { list: () => [] } },
  }),
}))

// The account asks which side is open, and that brings in the whole server.
mock.module("@/openrho/chat-side", () => ({ useChatSide: () => () => false }))

const { LanguageProvider } = await import("@/runtime/i18n/language")

const { PlatformProvider } = await import("@/runtime/platform/platform")

const { GuardCard } = await import("./card")

const { Callers } = await import("./callers")

const cleanups: (() => void)[] = []

/** The card's own time: a test moves it on instead of waiting. */
const clock = { ahead: 0 }

const now = Date.now

Date.now = () => now() + clock.ahead

function mount(view: () => JSX.Element) {
  const container = document.createElement("div")
  document.body.append(container)

  const dispose = render(
    () =>
      createComponent(PlatformProvider, {
        // SAFETY: the test provides only the platform calls these components use.
        value: { platform: "web", openExternal() {}, restart() {}, notify() {} } as never,
        get children() {
          return createComponent(LanguageProvider, {
            locale: "en",
            get children() {
              return view()
            },
          })
        },
      }),
    container,
  )

  cleanups.push(() => {
    dispose()
    container.remove()
  })

  return container
}

beforeEach(() => {
  chose = 0
})

afterEach(() => {
  while (cleanups.length) cleanups.pop()!()
})

// SAFETY: the card decodes only the guard metadata this request carries.
const request = {
  id: "per_1",
  sessionID: "ses_1",
  action: "read",
  resources: ["/project/.env"],
  metadata: {
    required: true,
    guard: {
      mode: "big",
      findings: [
        {
          kind: "secret",
          say: "secret.read",
          title: "read .env",
          target: "/project/.env",
          undo: "unknown",
          key: "secret:/project/.env",
          allows: "read /project/.env",
          always: ["folder", "everywhere"],
        },
      ],
      always: ["folder", "everywhere"],
      folder: "/project",
      asked: Date.now(),
      private: { what: "keys", target: "/project/.env", model: "m", provider: "p" },
    },
  },
} as never

describe("GuardCard", () => {
  test("a key file's private question offers another model beside the other answers", () => {
    const replies: unknown[] = []

    const container = mount(() =>
      createComponent(GuardCard, {
        request,
        responding: false,
        onReply: (reply) => replies.push(reply),
        onChooseModel: () => chose++,
      }),
    )
    clock.ahead += 1000

    const choose = container.querySelector<HTMLButtonElement>('[data-answer="5"]')

    expect(choose?.textContent).toInclude("Choose another model")

    choose?.click()

    expect(replies).toEqual([{ decision: "reject" }])
    expect(chose).toBe(1)
  })

  test("money offers no 'Yes, in this chat', also beside another finding; other big things keep it", () => {
    const finding = (kind: string, say: string) => ({
      kind,
      say,
      title: "spend money: stripe: create_refund",
      target: "stripe: create_refund",
      undo: "no",
      key: `${kind}:stripe`,
      allows: "stripe: create_refund",
      always: [],
    })
    const card = (...findings: unknown[]) => {
      const asked = {
        ...(request as object),
        action: "stripe_create_refund",
        resources: ["*"],
        metadata: { required: true, guard: { mode: "big", findings, always: [], folder: "/project", asked: 1 } },
      } as never

      return mount(() =>
        createComponent(GuardCard, { request: asked, responding: false, onReply: () => {}, onChooseModel: () => {} }),
      )
    }
    const answers = (box: HTMLElement) =>
      [...box.querySelectorAll("[data-answer]")].map((button) => button.getAttribute("data-answer"))

    expect(answers(card(finding("money", "money")))).not.toContain("2")
    expect(answers(card(finding("send", "send.web"), finding("money", "money")))).not.toContain("2")
    expect(answers(card(finding("send", "send.web")))).toContain("2")
  })

  test("a first ring asks in plain words, with why, and offers a yes that lasts", () => {
    const ring = {
      id: "per_2",
      sessionID: "ses_1",
      action: "call",
      resources: ["build"],
      save: ["build"],
      metadata: { why: "I need your word." },
    } as never

    const container = mount(() =>
      createComponent(GuardCard, { request: ring, responding: false, onReply: () => {}, onChooseModel: () => {} }),
    )

    expect(container.textContent).toInclude("wants to call you")
    expect(container.textContent).toInclude("I need your word.")
    expect(container.textContent).not.toInclude("use call")
    // The agent's inner id says nothing to a person, also not where "always" says what it allows.
    expect(container.textContent).not.toInclude("build")

    clock.ahead += 2000
    const always = [...container.querySelectorAll<HTMLButtonElement>("[data-answer]")].find((button) =>
      button.textContent!.startsWith("Always"),
    )
    always!.click()

    expect(container.textContent).toInclude("Rho may call you")
    expect(container.textContent).not.toInclude("chat.")
    expect(container.textContent).not.toInclude("build")
  })

  test("an edit shows what will change, a few lines first and the rest on a press", () => {
    const patch = [
      "--- knox.md",
      "+++ knox.md",
      "@@ -1 +1,9 @@",
      "-old",
      ...Array.from({ length: 9 }, (_, i) => `+line ${i}`),
    ]
    const edit = {
      ...(request as object),
      action: "edit",
      resources: ["knox.md"],
      metadata: { files: [{ file: "knox.md", patch: patch.join("\n") }] },
    } as never

    const container = mount(() =>
      createComponent(GuardCard, { request: edit, responding: false, onReply: () => {}, onChooseModel: () => {} }),
    )
    const lines = () => [...container.querySelectorAll(".or-guard-changes > div")].map((line) => line.textContent)

    clock.ahead += 1000
    expect(lines()).toEqual(["−old", "+line 0", "+line 1", "+line 2", "+line 3", "+line 4"])
    container.querySelector<HTMLButtonElement>(".or-guard-more")!.click()
    expect(lines()).toHaveLength(10)
  })

  // Owner's rule, 25 Dec 2026: words typed while a card is open must never answer it. The message box goes when the card comes, so
  // the rest of a sentence lands on the card.
  const plain = { ...(request as object), metadata: {} } as never

  const server = {
    ...(request as object),
    metadata: {
      required: true,
      guard: {
        mode: "big",
        findings: [
          {
            kind: "server",
            say: "server.change",
            title: "change a server",
            target: "shop.example",
            undo: "no",
            key: "server:shop.example",
            allows: "work on shop.example",
            always: ["server"],
            level: "change",
            live: true,
          },
        ],
        always: ["server"],
        folder: "/project",
        asked: Date.now(),
      },
    },
  } as never

  const big = {
    ...(request as object),
    metadata: {
      required: true,
      guard: {
        mode: "big",
        findings: [
          {
            kind: "big",
            say: "big",
            title: "start a big job",
            undo: "no",
            key: "big:job",
            allows: "12 pictures",
            always: [],
            big: { makes: "picture", pieces: 12, price: 0.6, purse: "plan", left: 5000, unit: "credits" },
          },
        ],
        always: [],
        folder: "/project",
        asked: Date.now(),
      },
    },
  } as never

  /** The same job with other facts about who pays and what it costs. */
  const paying = (facts: Record<string, unknown>) => {
    const copy = JSON.parse(JSON.stringify(big))
    Object.assign(copy.metadata.guard.findings[0].big, facts)
    // A fact left out is left out, as the engine sends it.
    return JSON.parse(JSON.stringify(copy)) as never
  }

  const open = (first = request) => {
    const replies: unknown[] = []
    const [asked, ask] = createSignal<never>(first)

    const container = mount(() =>
      createComponent(GuardCard, {
        get request() {
          return asked()
        },
        responding: false,
        onReply: (reply) => replies.push(reply),
        onChooseModel: () => chose++,
      }),
    )

    const box = container.querySelector<HTMLElement>("[data-component=openrho-guard]")!

    /** One key as a browser does it: unless the card stops it, Tab moves on, and Enter and Space press the button. */
    const press = (key: string, more: KeyboardEventInit = {}) => {
      const target = document.activeElement ?? document.body
      const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more })
      target.dispatchEvent(event)

      if (event.defaultPrevented) return

      if (key === "Tab") return (document.activeElement as HTMLElement | null)?.blur()

      if ((key === "Enter" || key === " ") && target instanceof HTMLButtonElement) return target.click()

      if (key === "Enter" && target instanceof HTMLInputElement) target.form!.requestSubmit()
    }

    return {
      replies,
      ask,
      box,
      press,
      wait: (ms: number) => (clock.ahead += ms),
      type: (keys: readonly string[], gap = 120) => {
        for (const key of keys) {
          press(key)
          clock.ahead += gap
        }
      },
      answer: (key: string) => container.querySelector<HTMLButtonElement>(`[data-answer="${key}"]`)!,
      view: () => box.getAttribute("data-view"),
      close: () => cleanups.pop()!(),
    }
  }

  const words = (text: string) => [...text]

  for (const [name, keys] of [
    ["words", words("ask me")],
    ["yes", words("yes please")],
    ["numbers", words("10 files, 1 3 1")],
    ["a number and Enter", [...words("10 files"), "Enter", "1", "Enter"]],
    ["a suggestion and a space", [...words("@pho"), "Tab", " ", ...words("and")]],
    ["a suggestion and Enter", [...words("@pho"), "Tab", "Enter"]],
    ["two suggestions and Enter", [...words("@pho"), "Tab", "Tab", "Enter"]],
    ["the second suggestion and Enter", ["@", "ArrowDown", "ArrowDown", "Enter"]],
    ["the last suggestion and Enter", ["@", "ArrowUp", "ArrowUp", "Enter"]],
    ["the last message again and Enter", ["ArrowUp", "Enter"]],
    ["three suggestions down and Enter", [...words("@pho"), ...Array(3).fill("ArrowDown"), "Enter"]],
    ["a long way down the suggestions and Enter", [...words("@pho"), ...Array(9).fill("ArrowDown"), "Enter"]],
    ["a long way up the suggestions and Enter", [...words("@pho"), ...Array(9).fill("ArrowUp"), "Enter"]],
    ["arrows to the side and Enter", [...Array(5).fill("ArrowRight"), ...Array(3).fill("ArrowLeft"), "Enter"]],
    ["Tab, the list and Enter", ["Tab", "Tab", "Tab", "Tab", "ArrowDown", "Enter"]],
    ["Tab, a word, a space, Enter", ["Tab", ...words("ok "), "Enter"]],
    ["Shift+Tab's way", ["Tab", "Tab", " ", " "]],
  ] as const)
    test(`typing on never says yes: ${name}`, () => {
      for (const card of [plain, request, server, big])
        for (const settled of [0, 900, 3000])
          for (const gap of [40, 120, 2000]) {
            const seen = open(card)
            seen.wait(settled)
            seen.type(keys, gap)
            expect(seen.replies.filter((reply) => (reply as { decision: string }).decision !== "reject")).toEqual([])
            expect(chose).toBe(0)
            expect(seen.box.querySelector("[role=switch]")?.getAttribute("aria-checked") ?? "true").toBe("true")
            seen.close()
          }
    })

  test("a key that is no word lets the choice go as well", () => {
    for (const [key, more] of [
      ["Backspace", {}],
      ["Delete", {}],
      ["Home", {}],
      ["End", {}],
      ["F5", {}],
      ["Dead", {}],
      ["Process", { isComposing: true }],
      ["v", { ctrlKey: true }],
      ["@", { ctrlKey: true, altKey: true }],
      ["ArrowUp", { altKey: true }],
    ] as const) {
      const card = open(plain)
      card.wait(2000)
      card.type(["Tab", "Tab", "Tab", "Tab"])
      expect(document.activeElement).not.toBe(card.box)
      card.press(key, more)
      expect(document.activeElement).toBe(card.box)
      card.wait(5000)
      card.press("Enter")
      expect(card.replies).toEqual([])
      card.press("Tab")
      expect(document.activeElement).toBe(card.answer("4"))
      card.close()
    }
  })

  test("Tab goes to No, then to what is asked, and to 'yes, once' last; Enter there answers", () => {
    const card = open()
    card.wait(1000)
    const way: string[] = []

    for (let step = 0; step < 6; step++) {
      card.press("Tab")
      way.push(document.activeElement?.getAttribute("data-answer") ?? document.activeElement!.tagName)
    }

    expect(way).toEqual(["4", "H2", "5", "3", "2", "1"])
    card.press("Enter")
    expect(card.replies).toEqual([{ decision: "once" }])
  })

  for (const [why, facts] of [
    ["credit pays", { purse: "credit" }],
    ["who pays is not known", { purse: undefined }],
    ["the price on the own key is not whole", { purse: "key", atLeast: true }],
    ["there is no price on the own key", { purse: "key", price: undefined }],
  ] as const)
    test(`a big job offers no yes for the chat when ${why}`, () => {
      const card = open(paying(facts))
      expect(card.box.textContent).toContain("12 pictures")
      expect(card.answer("2")).toBeFalsy()
      expect(card.answer("1")).toBeTruthy()
      expect(card.answer("4")).toBeTruthy()
    })

  test("on a plan with no credit behind it a job without a price keeps the chat's yes", () => {
    expect(open(paying({ price: undefined })).answer("2")).toBeTruthy()
  })

  test("helpers that start on the plan and may end on credit say so, and are yes once or no", () => {
    const card = open(paying({ helpers: 5, makes: undefined, pieces: undefined, price: undefined, purse: "credit", planFirst: true, left: 5, unit: "dollars" }))

    expect(card.box.textContent).toContain("Your plan until it is used up, then your RHOBEAR credit")
    expect(card.box.textContent).toContain("$5.00")
    expect(card.answer("2")).toBeFalsy()
  })

  test("a big job's card goes to Stop first, and no number on it is a yes", () => {
    const card = open(big)
    card.wait(1000)
    const way: string[] = []

    for (let step = 0; step < 4; step++) {
      card.press("Tab")
      way.push(document.activeElement?.getAttribute("data-answer") ?? document.activeElement!.tagName)
    }

    expect(way).toEqual(["4", "H2", "2", "1"])
    card.press("ArrowDown")
    expect(document.activeElement).toBe(card.answer("4"))
    card.press("Enter")
    expect(card.view()).toBe("no")
    expect(card.replies).toEqual([])
  })

  test("Tab leaves the card behind the last answer and Shift+Tab before the first", () => {
    const card = open(plain)
    card.wait(1000)

    while (document.activeElement !== card.answer("1")) card.press("Tab")
    card.press("Tab")
    expect(card.box.contains(document.activeElement)).toBe(false)
    card.press("Tab")
    expect(document.activeElement).toBe(card.answer("4"))
    card.press("Tab", { shiftKey: true })
    expect(card.box.contains(document.activeElement)).toBe(false)
  })

  test("a button the focus fell on by itself is not pressed", () => {
    for (const answer of ["1", "2", "3", "5"]) {
      const card = open()
      card.wait(2000)
      card.answer(answer).focus()
      card.press("Enter")
      expect(card.replies).toEqual([])
      expect(card.view()).toBe("ask")
      card.press("Tab")
      expect(document.activeElement).toBe(card.answer("4"))
      card.close()
    }
  })

  test("a choice is gone when the window was left and comes back", () => {
    const card = open(plain)
    card.wait(1000)

    while (document.activeElement !== card.answer("1")) card.press("Tab")
    card.answer("1").blur()
    card.answer("1").focus()
    card.press("Enter")
    expect(card.replies).toEqual([])
  })

  test("a held Enter, and Enter with another key, answer nothing", () => {
    const card = open(plain)
    card.wait(1000)

    while (document.activeElement !== card.answer("1")) card.press("Tab")
    card.press("Enter", { repeat: true })
    card.press("Enter", { ctrlKey: true })
    card.press("Enter", { metaKey: true })
    card.press("Enter", { shiftKey: true })
    expect(card.replies).toEqual([])
  })

  test("a new question starts over, also for the mouse", () => {
    const card = open(plain)
    card.wait(1000)

    while (document.activeElement !== card.answer("1")) card.press("Tab")
    card.press("Enter")
    expect(card.replies).toHaveLength(1)
    card.ask({ ...(plain as object), id: "per_2" } as never)
    expect(document.activeElement).toBe(card.box)
    card.type(["Enter", "Enter", "Enter", " "], 300)
    card.ask({ ...(plain as object), id: "per_3" } as never)
    card.answer("1").click()
    expect(card.replies).toHaveLength(1)
    card.wait(800)
    card.answer("1").click()
    expect(card.replies).toHaveLength(2)
  })

  test("No opens its field; Enter there sends it, but not while words are still being typed", async () => {
    const card = open(plain)
    card.wait(1000)
    card.press("Tab")
    card.press("Enter")
    await Promise.resolve()
    expect(card.view()).toBe("no")
    const field = card.box.querySelector("input")!
    expect(document.activeElement).toBe(field)
    card.press("Enter")
    expect(card.replies).toEqual([])
    card.wait(800)
    card.press("k")
    field.value = "keep them"
    field.dispatchEvent(new InputEvent("input", { bubbles: true }))
    card.wait(200)
    card.press("Enter")
    expect(card.replies).toEqual([])
    card.wait(800)
    card.press("Enter")
    expect(card.replies).toEqual([{ decision: "reject", message: "keep them" }])
  })

  test("Always shows what it covers first, and Enter twice does not confirm it", () => {
    const card = open()
    card.wait(1000)

    while (document.activeElement !== card.answer("3")) card.press("Tab")
    card.type(["Enter", "Enter", "Enter"])
    expect(card.view()).toBe("always")
    expect(card.replies).toEqual([])

    while (document.activeElement !== card.answer("3")) card.press("Tab")
    card.press("Enter")
    expect(card.replies).toEqual([{ decision: "always", scope: "folder" }])
  })

  test("the card says how to answer it and shows no numbers", () => {
    const card = open()
    expect(card.box.getAttribute("aria-description")).toBe("Tab, then Enter")
    expect(card.box.querySelector("kbd")).toBeNull()
  })
})

// finish-5's M1: a lasting yes to ringing has a place where it is seen and taken back.
describe("Callers", () => {
  test("lists who may call, and Remove takes the yes back", async () => {
    let rows = [
      { id: "psv_1", projectID: "p", action: "call", resource: "build", time: { created: Date.now(), updated: 0 } },
      { id: "psv_2", projectID: "p", action: "edit", resource: "src/*", time: { created: Date.now(), updated: 0 } },
    ]
    const removed: string[] = []
    const saved = {
      list: async () => rows,
      remove: async (input: { id: string }) => {
        removed.push(input.id)
        rows = rows.filter((row) => row.id !== input.id)
      },
    }
    const container = mount(() => createComponent(Callers, { saved: saved as never, changes: () => () => {} }))
    await new Promise((resolve) => setTimeout(resolve, 10))

    expect(container.textContent).toInclude("May call you")
    expect(container.textContent).not.toInclude("src/*")
    const remove = [...container.querySelectorAll("button")].find((button) => button.textContent === "Remove")
    remove!.click()
    await new Promise((resolve) => setTimeout(resolve, 10))

    expect(removed).toEqual(["psv_1"])
    expect(container.textContent).not.toInclude("May call you")
  })
})
