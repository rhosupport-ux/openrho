import { expect, test } from "bun:test"
import type { OpenRho } from "@openrho/client/promise"
import { attach } from "../src/terminal/attach"

type Client = ReturnType<typeof OpenRho.make>

/** A terminal that says nothing and takes keys; `input` is what the server does with them. */
function open(input: () => Promise<void> = async () => {}) {
  const typed: string[] = []
  const written: string[] = []
  const window: { press: (keys: string) => void } = { press: () => {} }
  const terminals = {
    resize: async () => {},
    input: async (body: { data: string }) => {
      await input()
      typed.push(Buffer.from(body.data, "base64").toString("latin1"))
    },
    stream: async function* (_: unknown, options: { signal: AbortSignal }) {
      yield { type: "pane", terminal: { lastSeq: 0 } }
      yield { type: "reset", seq: 0, checkpoint: "" }
      await new Promise((done) => options.signal.addEventListener("abort", done, { once: true }))
    },
  }
  const end = attach({
    client: { experimental: { terminals } } as unknown as Client,
    id: "pty_1",
    retry: 10,
    screen: {
      size: () => ({ cols: 80, rows: 24 }),
      write: (data) => void written.push(String(data)),
      onKeys: (listener) => {
        window.press = (keys) => listener(Buffer.from(keys, "latin1"))
        return () => (window.press = () => {})
      },
      onResize: () => () => {},
    },
  })
  return { end, typed, written, press: (keys: string) => window.press(keys) }
}
const within = <A>(end: Promise<A>, ms: number) => Promise.race([end, Bun.sleep(ms).then(() => "still there" as const)])

test.each([
  ["the byte", "\x1d"],
  ["the newer key protocol", "\x1b[93;5u"],
  ["the same with Num Lock on", "\x1b[93;133u"],
  ["the same with the kind of press and the shifted key", "\x1b[93:125;5:1u"],
  ["modifyOtherKeys", "\x1b[27;5;93~"],
])("Ctrl+] leaves, sent as %s", async (_, keys) => {
  const { end, typed, press } = open()
  await Bun.sleep(20)
  press(keys)
  expect(await within(end, 1_000)).toEqual({ end: "left" })
  expect(typed).toEqual([])
})

test("other keys of those protocols go to the program", async () => {
  const { end, typed, press } = open()
  await Bun.sleep(20)
  // ], Alt+], Ctrl+[, Ctrl+] let go, Ctrl+Shift+] and Ctrl+a.
  const others = ["\x1b[93u", "\x1b[93;3u", "\x1b[91;5u", "\x1b[93;5:3u", "\x1b[93;6u", "\x1b[27;5;97~"]
  for (const keys of others) press(keys)
  expect(await within(end, 100)).toBe("still there")
  expect(typed.join("")).toBe(others.join(""))
  press("\x1d")
  await end
})

test("what was typed right before it still arrives, also while an earlier key is on its way", async () => {
  const { end, typed, press } = open(() => Bun.sleep(50))
  await Bun.sleep(20)
  press("a")
  press("b")
  press("c\x1b[93;5uq")
  expect(await within(end, 1_000)).toEqual({ end: "left" })
  expect(typed.join("")).toBe("abc")
})

test("it leaves as well when nothing can be sent", async () => {
  const { end, press } = open(() => Promise.reject(new Error("no connection")))
  await Bun.sleep(20)
  press("a\x1d")
  expect(await within(end, 4_000)).toEqual({ end: "left" })
})

test("the window's keys are as before afterwards", async () => {
  const { end, written, press } = open()
  await Bun.sleep(20)
  press("\x1d")
  await end
  expect(written.at(-1)).toContain("\x1b[<u")
  expect(written.at(-1)).toContain("\x1b[>4m")
})
