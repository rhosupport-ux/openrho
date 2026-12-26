import { expect, test } from "bun:test"
import { removeDevice, timeText, type PairedDevices } from "./devices"

const device = (id: string) => ({ id, name: id, time: { paired: 1 } })

function server(paired: PairedDevices) {
  const calls: string[] = []
  const state = { paired, failAt: "" }

  return {
    calls,
    state,
    client: {
      paired: async () => state.paired,
      unpair: async ({ deviceID }: { deviceID: string }) => {
        if (state.failAt === deviceID) throw new Error("offline")
        calls.push(deviceID)
        state.paired = { devices: state.paired.devices.filter((item) => item.id !== deviceID) }
      },
    },
    password: async () => void calls.push("password"),
  }
}

test("removing one device touches no other", async () => {
  const { calls, client } = server({ devices: [device("a"), device("b")], older: {} })
  await removeDevice({ client, deviceID: "a", signal: new AbortController().signal })
  expect(calls).toEqual(["a"])
})

test("a new password comes last, after every device is off", async () => {
  const { calls, client, password, state } = server({ devices: [device("a"), device("b"), device("c")], older: {} })
  const signal = new AbortController().signal
  state.failAt = "c"
  expect(removeDevice({ client, deviceID: "b", password, signal })).rejects.toThrow("offline")
  await Bun.sleep(0)
  expect(calls).toEqual(["b", "a"])

  state.failAt = ""
  await removeDevice({ client, deviceID: "b", password, signal })
  expect(calls).toEqual(["b", "a", "b", "c", "older", "password"])
})

test("times read as ago, then as a date", () => {
  const now = Date.UTC(2026, 11, 23, 12)
  const ago = (minutes: number) => timeText(now - minutes * 60_000, now, "en")
  expect([ago(0), ago(3), ago(125), ago(60 * 30)]).toEqual(["this minute", "3 minutes ago", "2 hours ago", "yesterday"])
  expect(ago(60 * 24 * 20)).toBe("Dec 3, 2026")
  // A clock that went back must not say "in 5 minutes".
  expect(ago(-5)).toBe("this minute")
})
