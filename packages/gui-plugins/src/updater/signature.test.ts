import { expect, test } from "bun:test"
import { patient } from "./signature"

function check(...answers: (string | null | Error)[]) {
  const asked: string[] = []

  const verify = patient(async (names, file) => {
    asked.push(`${names} ${file}`)
    const answer = answers.shift()

    if (answer instanceof Error) throw answer

    return answer ?? null
  })

  return { asked, answer: () => verify(["us"], "update.exe") }
}

test("a check that ran out of time is tried again", async () => {
  const slow = check(new Error("timed out"), new Error("timed out"), null)
  expect(await slow.answer()).toBeNull()
  expect(slow.asked).toEqual(["us update.exe", "us update.exe", "us update.exe"])
})

test("a wrong signature is refused at once", async () => {
  const wrong = check("signed by somebody else", null)
  expect(await wrong.answer()).toBe("signed by somebody else")
  expect(wrong.asked).toHaveLength(1)
})

test("an update nobody could check is not installed", async () => {
  const never = check(new Error("1"), new Error("2"), new Error("3"), null)
  await expect(never.answer()).rejects.toThrow("3")
})
