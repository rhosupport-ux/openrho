import { expect, test } from "bun:test"
import theme from "./assets/v2/rhobear.json"

test.each(["base", "light", "dark"] as const)("RHOBEAR %s roles follow the house ramps", (mode) => {
  const roles = theme[mode]
  expect(roles.text.feedback.warning.base).toBe("$hue.orange.400")
  expect(roles.border.base).toBe("$hue.neutral.400")
  expect(roles.scrollbar.base).toBe("$hue.neutral.400")
  for (const [role, hue] of [["added", "green"], ["removed", "red"]] as const) {
    expect(roles.diff.text[role]).toBe(`$hue.${hue}.400`)
    expect(roles.diff.background[role]).toBe(`$hue.${hue}.700`)
    expect(roles.diff.highlight[role]).toBe(`$hue.${hue}.600`)
    expect(roles.diff.lineNumber.background[role]).toBe(`$hue.${hue}.700`)
  }
  expect(roles.markdown.link).toBe("$hue.accent.400")
  expect(roles.markdown.linkText).toBe("$hue.accent.400")
})
