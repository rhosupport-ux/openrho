import { expect, test } from "bun:test"
import { createRoot, createSignal } from "solid-js"
import { createTrial } from "@/providers/models/refused"
import { createResend } from "./resend"

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

function waiting(text = "What can you do?") {
  const [ready, setReady] = createSignal(false)
  const [draft, setDraft] = createSignal(text)
  let sent = 0

  const { resend, dispose } = createRoot((dispose) => ({
    resend: createResend({ ready, draft, send: () => void sent++ }),
    dispose,
  }))

  return { resend, setReady, setDraft, sent: () => sent, dispose }
}

test("a message no model could take goes by itself, once, when a model works", async () => {
  const box = waiting()

  box.setReady(true)
  await flush()
  expect(box.sent()).toBe(0)

  box.setReady(false)
  box.resend.hold()
  expect(box.resend.held()).toBe(true)
  await flush()
  expect(box.sent()).toBe(0)

  box.setReady(true)
  await flush()
  expect(box.sent()).toBe(1)
  expect(box.resend.held()).toBe(false)

  box.setReady(false)
  box.setReady(true)
  await flush()
  expect(box.sent()).toBe(1)
  box.dispose()
})

test("a message changed since Send was pressed stays in the box", async () => {
  const box = waiting()

  box.resend.hold()
  box.setDraft("What can you do? And")
  box.setReady(true)
  await flush()
  expect(box.sent()).toBe(0)
  expect(box.resend.held()).toBe(false)
  box.dispose()
})

test("a held message is never sent to a key whose try does not answer, and goes when it says yes", async () => {
  let sent = 0
  const answer = Promise.withResolvers<boolean>()

  const { trying, resend, dispose } = createRoot((dispose) => {
    const trying = createTrial({ target: () => ({ id: "resend-slow", run: () => answer.promise }), limit: 10 })

    return {
      trying,
      resend: createResend({
        ready: () => !trying() && !trying.unproven(),
        draft: () => "Hello",
        send: () => void sent++,
      }),
      dispose,
    }
  })

  expect(resend.waiting()).toBe(false)
  resend.hold()
  expect(resend.waiting()).toBe(true)
  await new Promise((resolve) => setTimeout(resolve, 40))
  // The box is free again, the message is still in it.
  expect(trying()).toBe(false)
  expect(sent).toBe(0)

  answer.resolve(true)
  await flush()
  expect(sent).toBe(1)
  dispose()
})
