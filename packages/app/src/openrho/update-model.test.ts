import { expect, test } from "bun:test"
import { updateKind } from "./update-model"

const ready = { status: "ready", version: "2.6.1" } as const

const calm = { working: false, waiting: false, failed: false }

test("shows a button only once an update can be installed", () => {
  const states = [
    undefined,
    { status: "disabled" },
    { status: "idle" },
    { status: "checking" },
    { status: "downloading", version: "2.6.1" },
    { status: "up-to-date" },
    { status: "error", message: "offline" },
  ] as const

  expect(states.map((state) => updateKind({ ...calm, state }))).toEqual(states.map(() => undefined))
  expect(updateKind({ ...calm, state: ready })).toBe("ready")
  expect(updateKind({ ...calm, state: { status: "download-required", version: "2.6.1" } })).toBe("download")
  expect(updateKind({ ...calm, state: { status: "installing", version: "2.6.1" } })).toBe("now")
})

test("never cuts a working chat off: it offers to wait, also after a failed try", () => {
  expect(updateKind({ ...calm, state: ready, working: true })).toBe("busy")
  expect(updateKind({ ...calm, state: ready, working: true, failed: true })).toBe("busy")
  expect(updateKind({ ...calm, state: ready, working: true, waiting: true })).toBe("wait")
  expect(updateKind({ ...calm, state: ready, failed: true })).toBe("failed")
})
