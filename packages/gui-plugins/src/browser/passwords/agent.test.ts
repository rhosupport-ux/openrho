import { describe, expect, setSystemTime, test } from "bun:test"
import { createServer, request } from "node:http"
import type { PasswordAsk, PasswordChoice } from "../ipc"
import { createAgentSignIn, type SignInEntry, type SignInRequest } from "./agent"
import { createTestPasswords } from "./test-store"
import type { SignInOutcome } from "./window"

const anna = { site: "https://shop.example", path: "/login", username: "anna", password: "Sommer-1!" }

async function setup(answer: PasswordChoice | undefined | "wait", outcome: SignInOutcome | "wait" = "done") {
  const { store } = createTestPasswords()
  await store.save(anna)
  const asked: PasswordAsk[] = []
  const opened: SignInEntry[] = []
  const seen = { closed: 0, reloads: 0, aborted: 0, here: true }
  const signIns = createAgentSignIn({ store, callMs: 30 })

  const request: SignInRequest = {
    tab: "tab",
    session: "ses",
    address: "https://shop.example",
    ask: (ask) => {
      asked.push(ask)
      const waiting = Promise.withResolvers<PasswordChoice | undefined>()

      if (answer !== "wait") waiting.resolve(answer)

      return { answer: waiting.promise, close: () => (seen.closed++, waiting.resolve(undefined)) }
    },
    here: () => seen.here,
    open: (entry, _focus, signal) => {
      opened.push(entry)

      if (outcome !== "wait") return Promise.resolve(outcome)

      return new Promise((resolve) => signal.addEventListener("abort", () => (seen.aborted++, resolve("closed"))))
    },
    done: async () => void seen.reloads++,
  }

  return { store, asked, opened, seen, signIns, run: (over: Partial<SignInRequest> = {}, signal = new AbortController().signal) => signIns.run({ ...request, ...over }, signal) }
}

const yes = { choice: "yes", account: 0 } as const

describe("a sign-in for the agent", () => {
  test("asks, signs in on the saved address, and never tells the agent the password", async () => {
    const { run, asked, opened, seen } = await setup(yes)
    const said = await run()
    expect(said.status).toBe("signed_in")
    expect(JSON.stringify([said, asked])).not.toContain("Sommer")
    expect(asked).toEqual([{ type: "agent", host: "shop.example", accounts: ["anna"] }])
    expect(opened[0]?.address).toBe("https://shop.example/login")
    expect(seen.reloads).toBe(1)
  })

  test("a call that was stopped already asks nobody and opens nothing, and takes a waiting one with it", async () => {
    const { run, asked, opened, seen } = await setup(yes)
    await expect(run({}, AbortSignal.abort())).rejects.toThrow()
    expect([asked.length, opened.length, seen.reloads]).toEqual([0, 0, 0])

    const waits = await setup("wait")
    expect((await waits.run()).status).toBe("waiting")
    await expect(waits.run({}, AbortSignal.abort())).rejects.toThrow()
    expect(waits.seen.closed).toBe(1)
  })

  test("one stopped while the store still opens asks nobody", async () => {
    const { run, asked, opened } = await setup(yes)
    const stop = new AbortController()
    const said = run({}, stop.signal)
    stop.abort()
    expect((await said).status).toBe("closed")
    expect([asked.length, opened.length]).toEqual([0, 0])
  })

  test("another site, a readable address and a remote page get nothing, and nobody is asked", async () => {
    const { run, asked } = await setup(yes)

    for (const address of ["https://shop.example.evil.example", "http://shop.example", "null", undefined])
      expect((await run({ address })).status).toBe("none")
    expect(asked).toEqual([])
  })

  test("a password saved for a program on this computer is never used for the agent, who could be the one listening there", async () => {
    let heard = ""

    const server = createServer((got, response) => {
      got.on("data", (part) => (heard += part))
      got.on("end", () => response.end("Sign out"))
    })

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
    const at = server.address()
    const site = `http://localhost:${at instanceof Object ? at.port : 0}`
    const { store } = createTestPasswords()
    await store.save({ site, path: "/login", username: "anna", password: "Sommer-1!" })
    const asked: PasswordAsk[] = []
    const signIns = createAgentSignIn({ store })

    const said = await signIns.run(
      {
        tab: "tab",
        session: "ses",
        address: site,
        ask: (ask) => (asked.push(ask), { answer: Promise.resolve({ choice: "yes", account: 0 } as const), close: () => undefined }),
        here: () => true,
        // What the window does on the saved origin: it fills the form there and sends it.
        open: async (entry: SignInEntry) => {
          await new Promise<void>((resolve) => {
            const send = request(entry.address.replace("localhost", "127.0.0.1"), { method: "POST" }, (answer) => (answer.resume(), answer.on("end", resolve)))
            send.end(String(new URLSearchParams({ user: entry.username, pass: entry.password })))
          })

          return "done"
        },
        done: async () => undefined,
      },
      new AbortController().signal,
    )

    server.close()

    expect(new URLSearchParams(heard).get("pass")).toBeNull()
    expect(said.status).toBe("none")
    expect(said.message).toContain("programs on this computer")
    expect(said.message).toContain("filled only by the person")
    expect(said.message).toContain("browser pane")
    expect(asked).toEqual([])
  })

  test("a computer without a safe is said to be one, and nothing is promised to be saved", async () => {
    const { store } = createTestPasswords({ available: async () => false })

    const said = await createAgentSignIn({ store }).run(
      {
        tab: "tab",
        session: "ses",
        address: "https://shop.example",
        ask: () => ({ answer: Promise.resolve(undefined), close: () => undefined }),
        here: () => true,
        open: async () => "done",
        done: async () => undefined,
      },
      new AbortController().signal,
    )

    expect(said.status).toBe("none")
    expect(said.message).toContain("no safe")
    expect(said.message).not.toContain("offers to save")
  })

  test("a No counts for the saved sign-in, from whichever page of the domain it is asked for", async () => {
    const { run, asked } = await setup({ choice: "no", account: 0 })

    for (const address of ["https://mail.shop.example", "https://news.shop.example", "https://help.shop.example"])
      expect((await run({ address })).status).toBe("refused")
    expect(asked).toHaveLength(2)
  })

  test("never means never", async () => {
    const { run, asked, store } = await setup(yes)
    await store.settings({ agent: "never" })
    expect((await run()).status).toBe("refused")
    expect(asked).toEqual([])
  })

  test("after two No's it is not asked a third time in that session, but in another one it is", async () => {
    const { run, asked } = await setup({ choice: "no", account: 0 })

    for (let turn = 0; turn < 4; turn++) expect((await run()).status).toBe("refused")
    expect(asked).toHaveLength(2)
    await run({ session: "ses_other" })
    expect(asked).toHaveLength(3)
  })

  test("a question put off is told as that, and counts", async () => {
    const { run, asked } = await setup(undefined)
    const said = await run()
    expect(said).toMatchObject({ status: "refused" })
    expect(said.message).toContain("closed the question")
    expect(said.message).not.toContain("said no")
    await run()
    await run()
    expect(asked).toHaveLength(2)
  })

  test("a tab closed under the question is no No, however often", async () => {
    const { run, asked, seen } = await setup(undefined)
    seen.here = false

    for (let turn = 0; turn < 4; turn++) {
      const said = await run()
      expect(said.status).toBe("closed")
      expect(said.message).not.toContain("said no")
    }

    expect(asked).toHaveLength(4)
  })

  test("a standing yes needs no question, until a loop signs in again and again", async () => {
    const { run, asked } = await setup({ choice: "always", account: 0 })
    await run()
    expect(asked).toHaveLength(1)
    await run()
    await run()
    expect(asked).toHaveLength(1)
    await run()
    expect(asked).toHaveLength(2)
  })

  test("a slow person is waited for over several calls, with one question", async () => {
    const { run, asked } = await setup("wait")
    expect((await run()).status).toBe("waiting")
    expect((await run()).status).toBe("waiting")
    expect(asked).toHaveLength(1)
  })

  test("stopping the agent takes the question back, and the window", async () => {
    const question = await setup("wait")
    const stop = new AbortController()
    const said = question.run({}, stop.signal)
    await Bun.sleep(5)
    stop.abort()
    expect((await said).status).toBe("closed")
    expect(question.seen.closed).toBe(1)
    expect(question.opened).toEqual([])

    const window = await setup(yes, "wait")
    const other = new AbortController()
    const open = window.run({}, other.signal)
    await Bun.sleep(5)
    other.abort()
    expect((await open).status).toBe("closed")
    expect(window.seen.aborted).toBe(1)
  })

  test("a call stopped while its window was open does not reload the tab", async () => {
    const { run, seen } = await setup(yes, "wait")
    const stop = new AbortController()
    const said = run({}, stop.signal)
    await Bun.sleep(5)
    stop.abort()
    expect((await said).status).toBe("closed")
    expect(seen.aborted).toBe(1)
    expect(seen.reloads).toBe(0)
  })

  test("a password deleted while the question stood is not used", async () => {
    const { run, store, opened } = await setup(yes)

    const said = await run({
      ask: () => ({ answer: store.clear().then(() => yes), close: () => undefined }),
    })

    expect(said.status).toBe("refused")
    expect(opened).toEqual([])
  })

  test("a sign-in that ends after its call stopped waiting is the next call's answer, without a second question", async () => {
    const { store } = createTestPasswords()
    await store.save(anna)
    const asked: PasswordAsk[] = []
    const answers: ((choice: PasswordChoice | undefined) => void)[] = []
    const opened: SignInEntry[] = []
    const signIns = createAgentSignIn({ store, callMs: 20 })

    const request: SignInRequest = {
      tab: "tab",
      session: "ses",
      address: "https://shop.example",
      ask: (ask) => {
        asked.push(ask)
        const waiting = Promise.withResolvers<PasswordChoice | undefined>()
        answers.push(waiting.resolve)

        return { answer: waiting.promise, close: () => waiting.resolve(undefined) }
      },
      here: () => true,
      open: async (entry) => {
        opened.push(entry)

        return "done" as const
      },
      done: async () => undefined,
    }

    // The first call hears "waiting"; the person answers afterwards, and the sign-in completes.
    expect((await signIns.run(request, new AbortController().signal)).status).toBe("waiting")
    answers[0]?.({ choice: "yes", account: 0 })
    await Bun.sleep(60)
    expect([asked.length, opened.length]).toEqual([1, 1])

    // The agent follows the message and calls again: it hears the sign-in that happened, and nobody is asked twice.
    expect((await signIns.run(request, new AbortController().signal)).status).toBe("signed_in")
    expect([asked.length, opened.length]).toEqual([1, 1])
  })

  test("after a minute the answer of a sign-in its call stopped waiting for is no longer given", async () => {
    const { store } = createTestPasswords()
    await store.save(anna)
    const asked: PasswordAsk[] = []
    const answers: ((choice: PasswordChoice | undefined) => void)[] = []
    const signIns = createAgentSignIn({ store, callMs: 20 })

    const request: SignInRequest = {
      tab: "tab",
      session: "ses",
      address: "https://shop.example",
      ask: (ask) => {
        asked.push(ask)
        const waiting = Promise.withResolvers<PasswordChoice | undefined>()
        answers.push(waiting.resolve)

        return { answer: waiting.promise, close: () => waiting.resolve(undefined) }
      },
      here: () => true,
      open: async () => "done" as const,
      done: async () => undefined,
    }

    expect((await signIns.run(request, new AbortController().signal)).status).toBe("waiting")
    answers[0]?.({ choice: "yes", account: 0 })
    await Bun.sleep(60)

    using clock = new DisposableStack()
    clock.defer(() => setSystemTime())
    setSystemTime(Date.now() + 61_000)

    // A new sign-in of its own: the person is asked again.
    const again = signIns.run(request, new AbortController().signal)
    await Bun.sleep(5)
    expect(asked).toHaveLength(2)
    answers[1]?.({ choice: "yes", account: 0 })
    expect((await again).status).toBe("signed_in")
  })
})
