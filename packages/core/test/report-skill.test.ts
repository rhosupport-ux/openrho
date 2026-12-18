import { expect, test } from "bun:test"
import { ReportContent } from "../src/plugin/skill"

// A bug report from OpenRho goes to RHOBEAR support. It never files an issue on, or reads from, OpenCode's GitHub.
test("the report skill sends reports to RHOBEAR support, never to OpenCode's GitHub", () => {
  expect(ReportContent).not.toMatch(/anomalyco|opencode\.ai|gh issue|gh release|--repo/i)
  expect(ReportContent).toContain("https://rhobear.ai/support")
  expect(ReportContent).toContain("support@rhobear.ai")
})
