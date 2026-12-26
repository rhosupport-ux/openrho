import { describe, expect, test } from "bun:test"
import { MachineHealth } from "@openrho/core/rho/machine-health"

/** Two processors that have been busy for `busy` and idle for `idle` milliseconds each since they started. */
const cores = (busy: number, idle: number) =>
  [0, 1].map(() => ({ times: { user: busy, nice: 0, sys: 0, irq: 0, idle } }))

describe("how busy the processors are", () => {
  test("says nothing on the first ask, then the share since the ask before", () => {
    const busy = MachineHealth.meter()
    expect(busy(1_000, cores(0, 0))).toBeUndefined()
    expect(busy(3_000, cores(500, 1_500))).toBe(0.25)
  })

  test("keeps the value for asks that follow at once, so a window of milliseconds is never measured", () => {
    const busy = MachineHealth.meter()
    busy(1_000, cores(0, 0))
    busy(3_000, cores(500, 1_500))
    expect(busy(3_200, cores(700, 1_500))).toBe(0.25)
    expect(busy(4_000, cores(1_500, 1_500))).toBe(1)
  })

  test("starts over after a minute of silence, because an average over it says nothing about now", () => {
    const busy = MachineHealth.meter()
    busy(1_000, cores(0, 0))
    expect(busy(100_000, cores(500, 1_500))).toBeUndefined()
    expect(busy(102_000, cores(500, 3_500))).toBe(0)
  })
})
