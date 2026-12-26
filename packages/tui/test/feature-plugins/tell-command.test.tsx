import { expect, test } from "bun:test"
import { addressed, setupTell } from "../../src/feature-plugins/prompt/tell"
import { emptyPrompt, type PromptInfo } from "../../src/prompt/history"
import { expandPromptInputPastedText } from "../../src/prompt/mention"
import { withChatNames } from "../../src/ui/session-link"

const id = (letter: string) => `ses_${letter.repeat(26)}`
const chat = (letter: string, title?: string) => ({ id: id(letter), title, location: { directory: `/work/${letter}` } })

/** The words the engine gets, as the message box sends them. */
const sent = (prompt: PromptInfo) => expandPromptInputPastedText(prompt, prompt.pasted, "unicode").text

function fake(options: {
  chats?: ReturnType<typeof chat>[]
  pick?: string
  typed?: PromptInfo
  noBox?: boolean
  fails?: boolean
}) {
  const said: string[] = []
  const offered: { title: string; value: string }[][] = []
  const asked: object[] = []
  const box = {
    current: options.typed ?? emptyPrompt(),
    set: (next: PromptInfo) => void (box.current = next),
    setMode() {},
    focus() {},
  }
  let run: () => Promise<unknown> = async () => {}
  const context = {
    ui: {
      toast: { show: (input: { message: string }) => said.push(input.message) },
      router: { current: () => ({ type: "session", sessionID: id("a") }) },
      dialog: {
        select: async (input: { options: { title: string; value: string }[] }) => {
          offered.push(input.options)
          return options.pick
        },
      },
      slot: (claim: { render: () => unknown }) => claim.render(),
    },
    keymap: { layer: (read: () => { commands: { run: typeof run }[] }) => (run = read().commands[0]!.run) },
    client: {
      session: {
        list: async (input: object) => {
          asked.push(input)
          if (options.fails) throw new Error("the server is away")
          return { data: options.chats ?? [chat("a", "Mine"), chat("b", "Summer\n list"), chat("c")] }
        },
      },
    },
  }
  // SAFETY: only what /tell touches is there.
  setupTell(context as never, () => ({ box: options.noBox ? {} : { current: box as never }, width: "unicode" }))
  return { said, offered, asked, box, run: () => run() }
}

test("/tell puts the chosen chat in front, by name for the person and by ID for the agent", async () => {
  const tell = fake({ pick: id("b") })
  await tell.run()
  expect(tell.offered[0]!.map((option) => option.title)).toEqual(["Summer\n list", "New session"])
  expect(tell.box.current.text).toBe("Write to @Summer list: ")
  expect(sent(tell.box.current)).toBe(`Write to @session:${id("b")}: `)
  expect(tell.asked).toEqual([{ limit: 50, order: "desc", parentID: null, archived: false }])
})

test("words and chips that stood in the box stay, behind the name", async () => {
  const typed = {
    ...emptyPrompt(),
    text: "please [Pasted ~3 lines] now",
    pasted: [{ text: "one\ntwo\nthree", source: { start: 7, end: 24, text: "[Pasted ~3 lines]" } }],
  }
  const both = addressed(chat("b", "Größe 夏"), typed, "unicode")
  expect(both.text).toBe("Write to @Größe 夏: please [Pasted ~3 lines] now")
  expect(sent(both)).toBe(`Write to @session:${id("b")}: please one\ntwo\nthree now`)
  expect(typed.pasted[0]!.source.start).toBe(7)
})

test("nothing chosen, no other chat, no box, no server: the box stays as it is and the person hears why", async () => {
  const typed = { ...emptyPrompt(), text: "half a thought" }
  const left = fake({ typed })
  await left.run()
  const alone = fake({ typed, chats: [chat("a", "Mine")] })
  await alone.run()
  const away = fake({ typed, fails: true })
  await away.run()
  const closed = fake({ typed, noBox: true, pick: id("b") })
  await closed.run()
  for (const one of [left, alone, away, closed]) expect(one.box.current).toEqual(typed)
  expect([left.said, alone.said, away.said, closed.said]).toEqual([
    [],
    ["There is no other chat to write to yet."],
    ["the server is away"],
    ["Open a chat first: the message is written there."],
  ])
})

test("a sent message shows names in place of chat IDs, where the chat is known", () => {
  const known = (sessionID: string) => (sessionID === id("b") ? "Summer list" : undefined)
  expect(withChatNames(`Write to @session:${id("b")}: hi ${id("c")} and ${id("b")}`, known)).toBe(
    `Write to @Summer list: hi ${id("c")} and @Summer list`,
  )
})
