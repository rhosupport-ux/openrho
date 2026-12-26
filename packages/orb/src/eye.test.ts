import { expect, test } from "bun:test"
import { createEye, type Answer } from "./eye"

function rig(answers: Answer[], see = async () => "data:image/jpeg;base64,AAAA") {
  const asked: number[] = []
  let kept = false
  const eye = createEye({
    ask: async () => (asked.push(1), answers.shift() ?? "no"),
    always: { read: () => kept, write: (value) => (kept = value) },
    see,
  })
  return { eye, asked, kept: () => kept }
}

test("it asks the first time, and a yes for this talk holds until the talk ends", async () => {
  const { eye, asked } = rig(["talk", "no"])
  expect(await eye.look()).toEqual({ picture: "data:image/jpeg;base64,AAAA" })
  await eye.look()
  expect(asked.length).toBe(1)
  eye.end()
  expect(await eye.look()).toHaveProperty("refused")
  expect(asked.length).toBe(2)
})

test("always is kept past the talk, until it is turned off", async () => {
  const { eye, asked, kept } = rig(["always"])
  await eye.look()
  eye.end()
  await eye.look()
  expect(asked.length).toBe(1)
  expect(kept()).toBe(true)
  eye.off()
  expect(kept()).toBe(false)
  expect(await eye.look()).toHaveProperty("refused")
  expect(asked.length).toBe(1)
})

test("a no is not asked again in the same talk, and two looks at once share one question", async () => {
  const refused = rig(["no"])
  await refused.eye.look()
  await refused.eye.look()
  expect(refused.asked.length).toBe(1)

  const both = rig(["talk"])
  await Promise.all([both.eye.look(), both.eye.look()])
  expect(both.asked.length).toBe(1)
})

test("turned off while it was looking, the picture is not handed on; a failed look says why", async () => {
  let done = (_: string) => {}
  const slow = rig(["talk"], () => new Promise<string>((resolve) => (done = resolve)))
  const look = slow.eye.look()
  await Bun.sleep(1)
  slow.eye.off()
  done("data:image/jpeg;base64,AAAA")
  expect(await look).toHaveProperty("refused")

  const broken = rig(["talk"], async () => Promise.reject(new Error("DriveRho is not installed.")))
  expect(await broken.eye.look()).toEqual({ refused: "DriveRho is not installed." })
})
