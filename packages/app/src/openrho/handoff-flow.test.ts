import { expect, test } from "bun:test"
import { createHandoffController, handoffPrompt, type HandoffJob, type HandoffModel } from "./handoff"

const job = { folder: "/work/site", branch: "fix/login", commit: "abc1234", summary: "Finish login tests" }

const rho = { providerID: "rhobear", id: "rho", name: "Rho", enabled: true }

const other = { ...rho, id: "other" }

function fixture() {
  let next = 0
  let endpoint = "old"
  let catalog: HandoffModel[] = [rho]
  let listError = false
  let createError = false
  let promptError = false
  let pause: Promise<void> | undefined
  const events: unknown[][] = []
  const accepted = new Set<string>()
  const sessions = new Set(["original"])

  const flow = createHandoffController<string, string, HandoffModel>(() => {
    next++

    return { sessionID: "session-" + next, promptID: "prompt-" + next }
  })

  const getApi = () => {
    const client = endpoint

    return {
      list: async () => {
        events.push(["list", client])

        if (listError) throw Error("catalog unavailable")

        return catalog
      },
      create: async (id: string, draft: HandoffJob, model: HandoffModel) => {
        events.push(["create", client, id, draft.folder, model.id])
        sessions.add(id)

        if (pause) await pause

        if (createError) throw Error("lost create response")

        return id
      },
      prompt: async (sessionID: string, id: string, text: string) => {
        events.push(["prompt", client, sessionID, id, text])
        accepted.add(sessionID + ":" + id)

        if (promptError) throw Error("lost prompt response")
      },
    }
  }

  const finish = {
    add: (id: string) => {
      events.push(["tab", id])

      return id
    },
    remember: (tab: string, id: string) => {
      expect(tab).toBe(id)
      events.push(["route", id])
    },
    close: () => {
      events.push(["close"])
      flow.dismiss()
    },
    select: (tab: string) => {
      events.push(["select", tab])
    },
  }

  return {
    flow,
    events,
    accepted,
    sessions,
    start: (draft = job, model = rho) => flow.start(draft, model, getApi, finish),
    reconnect: () => {
      endpoint = "new"
    },
    setCatalog: (value: HandoffModel[]) => {
      catalog = value
    },
    failList: (value: boolean) => {
      listError = value
    },
    failCreate: (value: boolean) => {
      createError = value
    },
    failPrompt: (value: boolean) => {
      promptError = value
    },
    hold: (value: Promise<void>) => {
      pause = value
    },
  }
}

test("approval creates and prompts only a separate session, then routes and selects its tab", async () => {
  const f = fixture()
  expect(f.events).toEqual([])
  expect(await f.start()).toMatchObject({ kind: "started" })
  expect(f.events).toEqual([
    ["list", "old"],
    ["create", "old", "session-1", job.folder, rho.id],
    ["prompt", "old", "session-1", "prompt-1", handoffPrompt(job)],
    ["tab", "session-1"],
    ["route", "session-1"],
    ["close"],
    ["select", "session-1"],
  ])
  expect([...f.sessions]).toEqual(["original", "session-1"])
  expect(f.flow.pending()).toBeUndefined()
})

test("catalog rejection leaves draft editable and returns refreshed choices without allocating a session", async () => {
  const f = fixture()
  f.setCatalog([other])
  expect(await f.start()).toMatchObject({ kind: "preflight", models: [other] })
  expect(f.flow.pending()).toBeUndefined()
  expect(f.events).toEqual([["list", "old"]])
  const edited = { ...job, summary: "Changed draft" }
  expect(await f.start(edited, other)).toMatchObject({ kind: "started" })
  expect(f.events).toContainEqual(["prompt", "old", "session-1", "prompt-1", handoffPrompt(edited)])
})

test("unreachable catalog is preflight, not uncertain admission", async () => {
  const f = fixture()
  f.failList(true)
  expect(await f.start()).toMatchObject({ kind: "preflight" })
  expect(f.flow.pending()).toBeUndefined()
  expect(f.events).toEqual([["list", "old"]])
})

test("lost create response retries the original immutable IDs after reconnect", async () => {
  const f = fixture()
  f.failCreate(true)
  expect(await f.start()).toMatchObject({ kind: "uncertain" })
  expect(f.flow.pending()?.job).toEqual(job)
  f.reconnect()
  f.failCreate(false)
  expect(await f.start({ ...job, summary: "wrong" }, other)).toMatchObject({ kind: "started" })
  expect(f.events).toContainEqual(["create", "new", "session-1", job.folder, rho.id])
  expect(f.events).toContainEqual(["prompt", "new", "session-1", "prompt-1", handoffPrompt(job)])
  expect([...f.sessions]).toEqual(["original", "session-1"])
})

test("lost prompt response survives dismissal; retries same prompt even if catalog changes", async () => {
  const f = fixture()
  expect(f.flow.open()).toBe(true)
  f.failPrompt(true)
  expect(await f.start()).toMatchObject({ kind: "uncertain" })
  f.flow.dismiss()
  f.reconnect()
  f.setCatalog([other])
  f.failPrompt(false)
  expect(f.flow.open()).toBe(true)
  expect(f.flow.pending()?.model).toEqual(rho)
  expect(await f.start()).toMatchObject({ kind: "started" })
  expect(f.events.filter((event) => event[0] === "create")).toHaveLength(1)
  expect(f.events).toContainEqual(["prompt", "new", "session-1", "prompt-1", handoffPrompt(job)])
  expect(f.accepted.size).toBe(1)
})

test("dismiss while submitting blocks a second open/start and uses new transport for the next request", async () => {
  const f = fixture()
  let release!: () => void
  f.hold(
    new Promise<void>((resolve) => {
      release = resolve
    }),
  )
  expect(f.flow.open()).toBe(true)
  const running = f.start()
  await Promise.resolve()
  f.flow.dismiss()
  expect(f.flow.open()).toBe(false)
  expect(await f.start()).toMatchObject({ kind: "busy" })
  f.reconnect()
  release()
  expect(await running).toMatchObject({ kind: "started" })
  expect(f.events).toContainEqual(["prompt", "new", "session-1", "prompt-1", handoffPrompt(job)])
  expect(f.accepted.size).toBe(1)
})
