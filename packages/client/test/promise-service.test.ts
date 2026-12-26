import { expect, test } from "bun:test"
import { Service, type EnsureReason } from "../src/promise/service"
import { expectNotListening, serviceFixture, stopSignal } from "./fixture/service-fixture"
import { accelerate } from "./fixture/service-timing"

const ensure = accelerate(Service.ensure)
const stop = accelerate(Service.stop)

test("discovers a registered service", async () => {
  await using fixture = await serviceFixture()
  const registration = fixture.registration
  fixture.spawn("graceful")
  await fixture.waitForFile()

  expect(await Service.discover({ file: registration, version: "test" })).toEqual(
    expect.objectContaining({ url: expect.stringMatching(/^http:\/\//) }),
  )
  expect(await Service.discover({ file: registration, version: "other" })).toBeUndefined()
})

test("discovers a compatible registered service", async () => {
  await using fixture = await serviceFixture()
  const registration = fixture.registration
  fixture.spawn("compatible")
  await fixture.waitForFile()

  expect(await Service.discover({ file: registration, version: "2.1.0" })).toBeUndefined()
  expect(await Service.discover({ file: registration, version: "2.1.0-next.1" })).toEqual(
    expect.objectContaining({ url: expect.stringMatching(/^http:\/\//) }),
  )
  expect(await Service.discover({ file: registration, version: (version) => version.startsWith("2.") })).toEqual(
    expect.objectContaining({ url: expect.stringMatching(/^http:\/\//) }),
  )
  expect(await Service.discover({ file: registration, version: (version) => version.startsWith("3.") })).toBeUndefined()
})

test("ensures a missing service with native promises", async () => {
  await using fixture = await serviceFixture()
  const registration = fixture.registration
  const starts: EnsureReason[] = []

  const endpoint = await ensure(
    {
      file: registration,
      version: "test",
      command: fixture.command("coordinated"),
      onStart: (reason) => starts.push(reason),
    },
    { spawnDelay: 50 },
  )
  const info = await Bun.file(registration).json()
  fixture.track(info.pid)

  expect(endpoint.url).toBe(info.url)
  expect(starts).toEqual(["missing"])
})

test("starts at once when the registration names a dead process", async () => {
  await using fixture = await serviceFixture()
  const crashed = fixture.spawn("graceful")
  await fixture.waitForFile()
  crashed.kill("SIGKILL")
  await crashed.exited

  const endpoint = await ensure(
    { file: fixture.registration, version: "test", command: fixture.command("delayed", "10") },
    { spawnDelay: 60_000 },
  )
  const replacement = await Bun.file(fixture.registration).json()
  fixture.track(replacement.pid)

  expect(replacement.pid).not.toBe(crashed.pid)
  expect(endpoint.url).toBe(replacement.url)
})

test("adds configured environment variables with native promises", async () => {
  await using fixture = await serviceFixture()
  const registration = fixture.registration
  const endpoint = await ensure({
    file: registration,
    version: "test",
    command: fixture.command("environment"),
    env: { OPENRHO_SERVICE_ENV_TEST: "configured" },
  })
  const info = await Bun.file(registration).json()
  fixture.track(info.pid)

  expect(endpoint.url).toBe(info.url)
  expect(await Bun.file(registration + ".environment").text()).toBe("configured")
})

test("passes the prepared handoff to the replacement server", async () => {
  await using fixture = await serviceFixture()
  const registration = fixture.registration
  fixture.spawn("handoff")
  await fixture.waitForFile()
  await ensure({
    file: registration,
    version: "test",
    command: fixture.command("environment"),
    env: { OPENRHO_PTY_HANDOFF: "must-not-inherit" },
  })
  const replacement = await Bun.file(registration).json()
  fixture.track(replacement.pid)

  expect(await Bun.file(registration + ".handoff").json()).toEqual(await Bun.file(registration + ".prepared").json())
  expect(await Bun.file(registration + ".pty-handoff").exists()).toBe(false)
})

test("replaces a registered service whose start failed", async () => {
  await using fixture = await serviceFixture()
  const registration = fixture.registration
  const failed = fixture.spawn("failed-owner")
  await fixture.waitForFile()

  const endpoint = await ensure({ file: registration, version: "test", command: fixture.command("delayed", "10") })
  const info = await Bun.file(registration).json()
  fixture.track(info.pid)

  expect(endpoint.url).toBe(info.url)
  expect(info.pid).not.toBe(failed.pid)
})

test("reports a service that fails to start twice", async () => {
  await using fixture = await serviceFixture()
  const registration = fixture.registration
  fixture.spawn("failed-owner")
  await fixture.waitForFile()

  await expect(
    ensure({ file: registration, version: "test", command: fixture.command("failed-owner") }),
  ).rejects.toThrow("Background service failed to start")
  fixture.track((await Bun.file(registration).json()).pid)
})

// A first start on a slow computer can keep a healthy service too busy to answer for many seconds. Real case, 2.5.9: it was
// ready, went busy, got three unanswered checks, and was killed 8 s after it was ready; the app then showed an error.
test.skipIf(process.platform === "win32")(
  "a busy service that is still running is waited for, not killed",
  async () => {
    await using fixture = await serviceFixture()
    const registration = fixture.registration
    const busy = fixture.spawn("graceful")
    await fixture.waitForFile()
    process.kill(busy.pid, "SIGSTOP")
    const pending = ensure({ file: registration, version: "test", command: fixture.command("delayed", "10") })
    await Bun.sleep(700)
    process.kill(busy.pid, "SIGCONT")

    expect((await pending).url).toBe((await Bun.file(registration).json()).url)
    expect((await Bun.file(registration).json()).pid).toBe(busy.pid)
  },
)

// Checks are 20 times faster here: 3 s of silence stands for a minute on a slow computer, half of what a service gets.
test.skipIf(process.platform === "win32")("a service that is busy for a minute keeps running", async () => {
  await using fixture = await serviceFixture()
  const registration = fixture.registration
  const busy = fixture.spawn("graceful")
  await fixture.waitForFile()
  process.kill(busy.pid, "SIGSTOP")
  const pending = ensure(
    { file: registration, version: "test", command: fixture.command("delayed", "10") },
    { requestTimeout: 100 },
  )
  await Bun.sleep(3000)
  process.kill(busy.pid, "SIGCONT")
  await pending

  expect((await Bun.file(registration).json()).pid).toBe(busy.pid)
})

test("waits past the deadline for a service another program is still starting", async () => {
  await using fixture = await serviceFixture()
  const registration = fixture.registration
  fixture.spawn("starting")
  await fixture.waitForFile()
  // The deadline is under test, not a slow answer: the usual test timing calls 100 ms without an answer "nobody there".
  const pending = ensure({ file: registration, version: "test", command: [] }, { promiseTimeout: 100, requestTimeout: 2_000 })
  await Bun.sleep(600)
  await Bun.write(registration + ".release", "")

  expect((await pending).url).toBe((await Bun.file(registration).json()).url)
})

test("waits past the deadline for a service that is slow to start but alive", async () => {
  await using fixture = await serviceFixture()
  const registration = fixture.registration
  const endpoint = await ensure(
    { file: registration, version: "test", command: fixture.command("delayed", "900") },
    { promiseTimeout: 100 },
  )
  const info = await Bun.file(registration).json()
  fixture.track(info.pid)

  expect(endpoint.url).toBe(info.url)
})

test("retains a contender failure until the deadline while its survivor stalls", async () => {
  await using fixture = await serviceFixture()
  const deadline = 500
  const started = Date.now()
  const pending = ensure(
    { file: fixture.registration, version: "test", command: fixture.command("controlled") },
    { spawnDelay: 50, promiseTimeout: deadline },
  ).catch((error: unknown) => error)
  const [first, second] = await fixture.waitForStarts(2)
  await fixture.release(first, "fail")
  const error = await pending

  expect(Date.now() - started).toBeGreaterThanOrEqual(deadline)
  expect(error).toBeInstanceOf(Error)
  if (!(error instanceof Error)) throw error
  expect(error.message).toContain("Server process exited with code 23")
  expect(error.message).toContain("storage initialization denied")
  expect(await fixture.starts()).toHaveLength(2)
  expect(() => process.kill(second, 0)).not.toThrow()
})

test("recovers when an unresponsive contender is evicted after a prior failure", async () => {
  await using fixture = await serviceFixture()
  const pending = ensure(
    { file: fixture.registration, version: "test", command: fixture.command("controlled") },
    { spawnDelay: 50, unansweredBusy: 2 },
  )
  const [first, second] = await fixture.waitForStarts(2)
  await fixture.release(second, "hang")
  await fixture.waitForFile()
  await fixture.release(first, "fail")
  const [, , third] = await fixture.waitForStarts(3)
  await fixture.release(third, "ready")
  const endpoint = await pending
  fixture.track(third)

  expect((await Service.discover({ file: fixture.registration, version: "test" }))?.url).toBe(endpoint.url)
  expect((await Bun.file(fixture.registration).json()).pid).toBe(third)
})

test("reports a bounded contender stderr tail with native promises", async () => {
  await using fixture = await serviceFixture()
  const registration = fixture.registration
  const error = await Service.ensure({
    file: registration,
    version: "test",
    command: fixture.command("stderr-failed"),
  }).catch((error: unknown) => error)

  expect(error).toBeInstanceOf(Error)
  if (!(error instanceof Error)) throw error
  expect(error.message).toContain("actionable startup failure")
  expect(error.message.length).toBeLessThan(9_000)
}, 10_000)

test("stops the registered service even when terminal handoff fails", async () => {
  await using fixture = await serviceFixture()
  const registration = fixture.registration
  fixture.spawn("handoff-broken")
  await fixture.waitForFile()

  await Service.stop({ file: registration, pty: "handoff" })

  expect(await fixture.signal()).toBe(stopSignal)
  expect(await Bun.file(registration).exists()).toBe(false)
  expect((await Bun.file(registration + ".pty-handoff").json()).handoff).toBeNull()
})

test("stop escalates when the registration disappears before the process exits", async () => {
  await using fixture = await serviceFixture()
  const registration = fixture.registration
  const existing = fixture.spawn("lingering", "5000")
  await fixture.waitForFile()
  const original = await Bun.file(registration).json()

  await stop({ file: registration })

  expect(await fixture.signal()).toBe(stopSignal)
  expect(() => process.kill(original.pid, 0)).toThrow()
  await expectNotListening(original.url)
  expect(await Bun.file(registration).exists()).toBe(false)
  await existing.exited
})
