import { afterEach, expect, setSystemTime, test } from "bun:test"
import type { JobInfo } from "@openrho/client/promise"
import { createRoot } from "solid-js"
import { createStore } from "solid-js/store"
import { Persist, persisted, removePersisted } from "@/runtime/persistence/storage"
import type { Platform } from "@/runtime/platform/platform"
import { INITIAL, NAME_KEEP_MS, Names, jobNamesFrom, renameTerminal, type NamesState } from "./names"

afterEach(() => {
  setSystemTime()
  removePersisted(Persist.global("job-names"))
})

const laptop = "http://laptop.example:4096"

const desktop = "http://desktop.example:4096"

function shell(id: string, command: string, sessionID = "ses_one"): JobInfo {
  // SAFETY: the fixture supplies every job field read by the names.
  return {
    kind: "shell",
    id,
    sessionID,
    status: "running",
    shellID: `shell_${id}`,
    command,
    time: { started: 1 },
  } as JobInfo
}

function localNames() {
  const [store, setStore] = createStore<NamesState>(structuredClone(INITIAL))

  return jobNamesFrom(store, setStore)
}

// SAFETY: a web window needs no picker or native app; the store reads the test's own localStorage.
const platform = {
  platform: "web",
  openExternal: () => {},
  restart: async () => {},
  notify: async () => {},
} as Platform

/** The real persisted store, as the app builds it, under the platform it reads. */
function storedNames<Value>(body: (names: ReturnType<typeof jobNamesFrom>) => Value): Value {
  return createRoot((dispose) => {
    const [store, setStore] = persisted(Persist.global("job-names"), Names, INITIAL, platform)
    const value = body(jobNamesFrom(store, setStore))

    dispose()

    return value
  })
}

test("a name given to a job is shown for that job alone", () => {
  const names = localNames()
  const row = shell("job_one", "bun --watch src")

  names.rename(laptop, row, "Deploy watch")

  expect(names.nameFor(laptop, row)).toBe("Deploy watch")
  expect(names.nameFor(desktop, row)).toBeUndefined()
  expect(names.nameFor(laptop, shell("job_two", "bun --watch src"))).toBeUndefined()
})

test("an empty name gives the first name back", () => {
  const names = localNames()
  const row = shell("job_one", "bun --watch src")

  names.rename(laptop, row, "Deploy watch")
  names.rename(laptop, row, "   ")

  expect(names.nameFor(laptop, row)).toBeUndefined()
  expect(names.offer(laptop, row)).toBeUndefined()
})

test("a job started again with the same command in the same chat is offered the name again", () => {
  const names = localNames()

  names.rename(laptop, shell("job_one", "bun --watch src", "ses_one"), "Deploy watch")

  expect(names.offer(laptop, shell("job_two", "bun --watch src", "ses_one"))).toBe("Deploy watch")
  expect(names.offer(laptop, shell("job_three", "bun --watch src", "ses_two"))).toBeUndefined()
  expect(names.offer(laptop, shell("job_four", "bun test", "ses_one"))).toBeUndefined()
  expect(names.offer(desktop, shell("job_five", "bun --watch src", "ses_one"))).toBeUndefined()
  expect(names.nameFor(laptop, shell("job_two", "bun --watch src", "ses_one"))).toBeUndefined()
})

test("two computers keep their own name for the same job id", () => {
  const names = localNames()
  const row = shell("job_one", "bun --watch src")

  names.rename(laptop, row, "Deploy watch")
  names.rename(desktop, row, "Watch the build")

  expect(names.nameFor(laptop, row)).toBe("Deploy watch")
  expect(names.nameFor(desktop, row)).toBe("Watch the build")
})

test("a name goes 30 days after its job was last listed", () => {
  const names = localNames()
  const row = shell("job_one", "bun --watch src")
  const started = Date.parse("2026-01-01T00:00:00Z")

  setSystemTime(started)
  names.rename(laptop, row, "Deploy watch")

  setSystemTime(started + NAME_KEEP_MS - 1)
  names.keep([])
  expect(names.nameFor(laptop, row)).toBe("Deploy watch")

  setSystemTime(started + NAME_KEEP_MS + 1)
  names.keep([])
  expect(names.nameFor(laptop, row)).toBeUndefined()
})

test("a name stays while its job is still listed", () => {
  const names = localNames()
  const row = shell("job_one", "bun --watch src")
  const started = Date.parse("2026-01-01T00:00:00Z")

  setSystemTime(started)
  names.rename(laptop, row, "Deploy watch")

  setSystemTime(started + NAME_KEEP_MS + 1)
  names.keep([{ server: laptop, row }])

  expect(names.nameFor(laptop, row)).toBe("Deploy watch")
  // The command's offer is kept alive by the same list.
  expect(names.offer(laptop, shell("job_two", "bun --watch src"))).toBe("Deploy watch")
})

test("a name survives a reload", () => {
  const row = shell("job_one", "bun --watch src")

  storedNames((names) => names.rename(laptop, row, "Deploy watch"))

  expect(storedNames((names) => names.nameFor(laptop, row))).toBe("Deploy watch")
})

test("a terminal's name goes through the engine's own update", async () => {
  const calls: unknown[] = []

  const api = {
    update: async (input: { ptyID: string; title: string | null }) => {
      calls.push(input)

      return {}
    },
  }

  await renameTerminal(api, "pty_one", "  Deploy  ")
  await renameTerminal(api, "pty_one", "   ")

  expect(calls).toEqual([
    { ptyID: "pty_one", title: "Deploy" },
    { ptyID: "pty_one", title: null },
  ])
})
