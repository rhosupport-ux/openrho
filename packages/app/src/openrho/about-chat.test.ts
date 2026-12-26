import { expect, test } from "bun:test"
import { chatModelName } from "./about-chat"

const list = [{ id: "deepseek-v4.1", providerID: "rhobear", name: "DeepSeek V4.1 Flash" }]

test("a chat names its model from its folder's model list", () => {
  expect(chatModelName(list, { id: "deepseek-v4.1", providerID: "rhobear" })).toBe("DeepSeek V4.1 Flash")
})

test("without a model, or before its list has answered, the id stands in", () => {
  expect(chatModelName(list, undefined)).toBeUndefined()
  expect(chatModelName(undefined, { id: "deepseek-v4.1", providerID: "rhobear" })).toBe("deepseek-v4.1")
  expect(chatModelName(list, { id: "another-model", providerID: "rhobear" })).toBe("another-model")
})
