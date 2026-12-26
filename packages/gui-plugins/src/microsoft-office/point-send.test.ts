import { describe, expect, test } from "bun:test"
import { pointSender } from "./point-send"

const slow = () => {
  const sent: string[] = []
  const reads: (() => void)[] = []
  let session = "a"

  const sender = pointSender({
    part: () => new Promise((done) => reads.push(() => done({ label: "A1", subject: "cell A1" }))),
    session: () => session,
    deliver: (_part, comment) => (sent.push(comment), true),
  })

  return {
    sender,
    sent,
    read: () => reads.splice(0).forEach((done) => done()),
    move: (next: string) => (session = next),
  }
}

describe("sending from the bar while the part is still being read", () => {
  test("sends once", async () => {
    const bar = slow()
    const first = bar.sender.put("bold", true)
    const second = bar.sender.put("bold", true)

    bar.read()

    expect(await Promise.all([first, second])).toEqual([true, false])
    expect(bar.sent).toEqual(["bold"])
  })

  test("sends nothing after Escape, and takes the next words at once", async () => {
    const bar = slow()
    const first = bar.sender.put("never mind", true)

    bar.sender.cancel()
    const second = bar.sender.put("italic", true)

    bar.read()

    expect(await Promise.all([first, second])).toEqual([false, true])
    expect(bar.sent).toEqual(["italic"])
  })

  test("sends nothing into another chat", async () => {
    const bar = slow()
    const put = bar.sender.put("bold", true)

    bar.move("b")
    bar.read()

    expect(await put).toBe(false)
    expect(bar.sent).toEqual([])
  })
})
