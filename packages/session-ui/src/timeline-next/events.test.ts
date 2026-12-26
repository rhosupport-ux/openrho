import { expect, test } from "bun:test"
import { noticeEvent } from "./events"

const notice = (state: string) =>
  noticeEvent({
    id: "msg_1",
    type: "synthetic",
    text: "",
    description: "Look for prices",
    metadata: { source: "subagent", childID: "ses_child", agent: "explore", state },
    time: { created: 0 },
  })

test("a helper that is only quiet has not finished", () => {
  expect(notice("completed")).toMatchObject({ verb: "finished", failed: false })
  expect(notice("quiet")).toBeUndefined()
})
