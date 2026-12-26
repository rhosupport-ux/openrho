import { expect, test } from "bun:test"
import { watchBattery } from "./battery"

const cell = (level: number, charging: boolean) => Object.assign(new EventTarget(), { level, charging })

test("low is a fifth or less, and only without the cable", async () => {
  const battery = cell(0.5, false)
  const said: boolean[] = []

  const stop = watchBattery({ getBattery: async () => battery }, (low) => said.push(low))

  await Promise.resolve()
  battery.level = 0.2
  battery.dispatchEvent(new Event("levelchange"))
  battery.charging = true
  battery.dispatchEvent(new Event("chargingchange"))
  expect(said).toEqual([false, true, false])

  stop()
  battery.charging = false
  battery.dispatchEvent(new Event("chargingchange"))
  expect(said).toEqual([false, true, false])
})

test("nothing is said after the end, or where the computer tells nothing about a battery", async () => {
  const said: boolean[] = []

  watchBattery({ getBattery: async () => cell(0.1, false) }, (low) => said.push(low))()
  watchBattery({ getBattery: () => Promise.reject(new Error("not allowed")) }, (low) => said.push(low))
  watchBattery({}, (low) => said.push(low))
  await new Promise((done) => setTimeout(done))
  expect(said).toEqual([])
})
