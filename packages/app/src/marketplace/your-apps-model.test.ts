import { expect, test } from "bun:test"
import { appState } from "./your-apps-model"

test("only the connector's own yes is Connected", () => {
  expect(appState(undefined, false)).toBe("off")
  expect(appState({ app: "gmail", status: "initiated" }, false)).toBe("waiting")
  expect(appState({ app: "gmail", status: "initiated" }, true)).toBe("unfinished")
  expect(appState({ app: "gmail", status: "failed" }, true)).toBe("refused")
  expect(appState({ app: "gmail", status: "active" }, false)).toBe("connected")
})
