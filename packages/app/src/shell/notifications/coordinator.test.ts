import { expect, test } from "bun:test"
import { createRoot } from "solid-js"
import { createNotificationCoordinator } from "./coordinator"

test("quiet hours hold back what comes in them, and the next one after them is told", async () => {
  const told: string[] = []
  let quiet = true

  await createRoot(async (dispose) => {
    const coordinator = createNotificationCoordinator(() => quiet)
    await coordinator.sound("quiet-1", () => void told.push("sound in the night"))
    await coordinator.system("quiet-1", () => void told.push("notice in the night"))
    quiet = false
    await coordinator.sound("quiet-1", () => void told.push("late sound"))
    await coordinator.sound("quiet-2", () => void told.push("sound by day"))
    dispose()
  })

  expect(told).toEqual(["sound by day"])
})
