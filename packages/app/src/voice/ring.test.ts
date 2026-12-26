import { expect, test } from "bun:test"
import { answerRing, ringCame, ringGone, rings } from "./ring"

const ring = (id: string, kind = "ring") => ({
  id,
  sessionID: "ses_1",
  title: "Why",
  metadata: { kind, who: "build", why: "Why " + id },
})

test("rings wait in the order they came, other forms never ring, and a settled one is gone", () => {
  const reply = async () => {}
  ringCame("local", ring("frm_q", "question"), reply)
  ringCame("local", ring("frm_1"), reply)
  ringCame("local", ring("frm_2"), reply)
  ringCame("local", ring("frm_1"), reply)
  expect(rings().map((item) => [item.id, item.who, item.why])).toEqual([
    ["frm_1", "build", "Why frm_1"],
    ["frm_2", "build", "Why frm_2"],
  ])
  ringGone("frm_1")
  expect(rings().map((item) => item.id)).toEqual(["frm_2"])
  ringGone("frm_2")
})

test("the card stays when an answer did not get through, and goes once the ring is over", async () => {
  const fails = (error: unknown) => () => Promise.reject(error)
  ringCame("local", ring("frm_3"), fails(new TypeError("fetch failed")))
  expect(await answerRing(rings()[0]!, "yes")).toBe(false)
  expect(rings().map((item) => item.id)).toEqual(["frm_3"])
  ringGone("frm_3")
  ringCame("local", ring("frm_4"), fails({ _tag: "FormAlreadySettledError", id: "frm_4", message: "over" }))
  expect(await answerRing(rings()[0]!, "yes")).toBe(true)
  expect(rings()).toEqual([])
})
