import { describe, expect, test } from "bun:test"
import { apps, connect, connectPatch, removePatch, stateOf } from "./connect-apps"

const composio = apps[0]

describe("connect your apps", () => {
  test("offers Composio first and Zapier second, both over https", () => {
    expect(apps.map((app) => app.server)).toEqual(["composio", "zapier"])
    expect(apps.every((app) => app.url.startsWith("https://"))).toBe(true)
  })

  test("a new connection saves the server and no rule: what it may do is asked by what it does", () => {
    expect(connectPatch(composio)).toEqual({
      mcp: { servers: { composio: { type: "remote", url: "https://connect.composio.dev/mcp" } } },
    })
    expect(removePatch(composio)).toEqual({ mcp: { servers: { composio: null } } })
  })

  test("reads the state from what is saved and what the runtime says", () => {
    const saved = { type: "remote", url: composio.url }
    expect(stateOf(composio, undefined, undefined)).toBe("off")
    expect(stateOf(composio, saved, undefined)).toBe("pending")
    expect(stateOf(composio, saved, "needs_auth")).toBe("sign-in")
    expect(stateOf(composio, saved, "connected")).toBe("connected")
    expect(stateOf(composio, saved, "failed")).toBe("failed")
    expect(stateOf(composio, saved, "disabled")).toBe("sign-in")
  })

  test("leaves a server of the same name that points somewhere else alone", () => {
    expect(stateOf(composio, { type: "remote", url: "https://example.com/mcp" }, "connected")).toBe("taken")
    expect(stateOf(composio, { type: "local" }, "connected")).toBe("taken")
  })
})

describe("connect", () => {
  function run(statuses: (string | undefined)[], retried = true) {
    const calls: unknown[] = []
    let reads = 0

    const done = connect(composio, {
      save: async (patch) => void calls.push(["save", patch]),
      status: async () => statuses[Math.min(reads++, statuses.length - 1)],
      signIn: async (status) => {
        calls.push(["signIn", status])

        return retried
      },
      wait: async () => {},
    })

    return { done, calls }
  }

  test("saves, waits for the runtime to try the server, then opens the sign-in", async () => {
    const { done, calls } = run([undefined, "pending", "needs_auth"])
    expect(await done).toBe(true)
    expect(calls).toEqual([
      ["save", connectPatch(composio)],
      ["signIn", "needs_auth"],
    ])
  })

  test("does not open a sign-in for a server that already answers", async () => {
    const { done, calls } = run(["connected"])
    expect(await done).toBe(true)
    expect(calls.length).toBe(1)
  })

  test("tries a failed server again instead of repeating the old failure", async () => {
    const { done, calls } = run(["failed"])
    expect(await done).toBe(true)
    expect(calls).toEqual([
      ["save", connectPatch(composio)],
      ["signIn", "failed"],
    ])
  })

  test("saves the patch it is given", async () => {
    const calls: unknown[] = []
    const patch = { mcp: { servers: {} }, permissions: [] }
    await connect(
      composio,
      {
        save: async (saved) => void calls.push(saved),
        status: async () => "connected",
        signIn: async () => true,
        wait: async () => {},
      },
      patch,
    )
    expect(calls).toEqual([patch])
  })

  test("says so when the retry fails too", async () => {
    expect(await run(["failed"], false).done).toBe(false)
  })

  test("says so when the server never answers", async () => {
    expect(await run([undefined]).done).toBe(false)
  })

  test("gives a cold server the same ten minutes the Connectors sheet gave it", async () => {
    let reads = 0

    const done = connect(composio, {
      save: async () => {},
      status: async () => {
        reads++

        return "pending"
      },
      signIn: async () => true,
      wait: async () => {},
    })

    expect(await done).toBe(false)
    // Ten minutes at the 500 ms live.tsx waits between two reads.
    expect(reads).toBe(1200)
  })
})
