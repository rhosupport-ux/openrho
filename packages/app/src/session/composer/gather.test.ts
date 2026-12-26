import { expect, test } from "bun:test"
import { createGather } from "./gather"

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

test("messages sent in a row push the running command aside once, after the last one", async () => {
  const pushed: string[] = []
  const gather = createGather(100)
  const push = (name: string) => async () => void pushed.push(name)

  await gather.send(push("second thing"))
  await sleep(50)
  await gather.send(push("third thing"))
  await sleep(65)
  expect(pushed).toEqual([])
  await sleep(80)
  expect(pushed).toEqual(["third thing"])
})

test("typing the next message holds the push; typing with nothing sent does nothing", async () => {
  const pushed: string[] = []
  const gather = createGather(100)

  gather.typed()
  await gather.send(async () => void pushed.push("one"))
  await sleep(65)
  gather.typed()
  await sleep(65)
  expect(pushed).toEqual([])
  await sleep(80)
  expect(pushed).toEqual(["one"])
  gather.typed()
  await sleep(130)
  expect(pushed).toEqual(["one"])
})
