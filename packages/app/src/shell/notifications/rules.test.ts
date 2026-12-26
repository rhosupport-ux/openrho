import { expect, test } from "bun:test"
import type { NoticeRulesRules } from "@openrho/client/promise"
import { createRoot, createSignal } from "solid-js"
import { callHeld, callSound, createNoticeRules } from "./rules"

const night: NoticeRulesRules = {
  agents: [],
  kinds: { call: { on: true }, note: { on: true } },
  quiet: { on: true, from: 0, to: 0 },
}

test("a read that fails keeps the quiet hours that were known", async () => {
  const answers = [() => Promise.resolve(night), () => Promise.reject(new Error("no answer"))]
  const asked: Promise<unknown>[] = []

  const get = () => {
    const answer = answers[Math.min(asked.length, 1)]!()
    asked.push(answer.catch(() => undefined))

    return answer
  }

  // SAFETY: the rules read these members of a server and no others.
  const server = {
    connection: { status: () => "connected" },
    event: { on: () => () => {} },
    api: { experimental: { noticeRules: { get } } },
  } as never

  await createRoot(async (dispose) => {
    const [sdk] = createSignal(server)
    const store = createNoticeRules(sdk)
    await Bun.sleep(0)
    expect(store.quiet()).toBe(true)
    store.refetch()
    await Bun.sleep(0)
    expect(asked).toHaveLength(2)
    expect(store.rules()).toEqual(night)
    expect(store.quiet()).toBe(true)
    dispose()
  })
})

test("a call is held in the quiet hours and while calls are off, and rings where no rules are known", () => {
  const day = { ...night, quiet: { ...night.quiet, on: false } }
  expect(callHeld(undefined)).toBe(false)
  expect(callHeld(day)).toBe(false)
  expect(callHeld(night)).toBe(true)
  expect(callHeld({ ...day, kinds: { ...day.kinds, call: { on: false } } })).toBe(true)
})

test("a call sounds as chosen, else as a question does, and is silent where a question is", () => {
  const sounds = (on: boolean) => ({ questionsEnabled: () => on, questions: () => "alert-02" })
  const chosen = { ...night, kinds: { ...night.kinds, call: { on: true, sound: "alert-05" } } }
  expect(callSound(chosen, sounds(false))).toBe("alert-05")
  expect(callSound(night, sounds(true))).toBe("alert-02")
  expect(callSound(undefined, sounds(false))).toBe("none")
})
