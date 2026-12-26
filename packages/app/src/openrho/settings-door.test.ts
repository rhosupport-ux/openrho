import { expect, test } from "bun:test"
import { settingsDoor } from "./settings-door"

test("a settings address names the page of Settings it opens", () => {
  expect(settingsDoor("/settings/appearance")).toEqual({ type: "root", tab: "appearance" })
  expect(settingsDoor("/settings/general/settings-language")).toEqual({
    type: "root",
    tab: "general",
    target: "settings-language",
  })
  expect(settingsDoor("/settings")).toEqual({ type: "root", tab: "general" })
})

test("every other link stays with the app's own handlers", () => {
  for (const link of [
    "https://example.com/settings/appearance",
    "//example.com/settings",
    "src/app.ts",
    "settings",
    "./settings",
    "mailto:hello@example.invalid",
    "/settings-other",
    "/settings/nginx.conf",
    "/settings/nothing",
  ])
    expect([link, settingsDoor(link)]).toEqual([link, undefined])
})
