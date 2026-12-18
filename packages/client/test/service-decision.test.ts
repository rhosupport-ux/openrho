import { expect, test } from "bun:test"
import { decide, type LocalService } from "../src/service-probe"
import { notOlderThan } from "../src/service-version"

const protocolError =
  "Background service uses an incompatible health protocol. Update this client or explicitly restart the service."

function service(input: Pick<LocalService, "state" | "compatible" | "version">) {
  return {
    info: { url: "http://127.0.0.1:4096", pid: 4242, version: input.version },
    endpoint: { url: "http://127.0.0.1:4096" },
    ...input,
  } satisfies LocalService
}

test("a missing health endpoint fails unless the caller requires a different version", () => {
  const missing = service({ version: "2.0.0", state: "ready", compatible: false })
  expect(decide(missing, {})).toEqual({ _tag: "fail", error: new Error(protocolError) })
  expect(decide(missing, { version: "2.0.0" })).toEqual({ _tag: "fail", error: new Error(protocolError) })
  expect(decide(missing, { version: (version) => version?.startsWith("2.") === true })).toEqual({
    _tag: "fail",
    error: new Error(protocolError),
  })
  expect(decide(missing, { version: "3.0.0" })).toEqual({ _tag: "replace", pty: "handoff" })
  expect(decide(service({ state: "ready", compatible: false }), { version: "3.0.0" })).toEqual({
    _tag: "replace",
    pty: "handoff",
  })
})

test("a compatible service is reused when ready, awaited while starting, and fails when it failed", () => {
  expect(decide(service({ version: "2.0.0", state: "ready", compatible: true }), {})).toEqual({ _tag: "reuse" })
  expect(decide(service({ version: "2.0.0", state: "waiting", compatible: true }), { version: "2.0.0" })).toEqual({
    _tag: "wait",
  })
  expect(decide(service({ version: "2.0.0", state: "failed", compatible: true }), {})).toEqual({
    _tag: "fail",
    error: new Error("Background service failed to start"),
  })
})

test("a version mismatch replaces the service, handing off terminals only when it is ready", () => {
  expect(decide(service({ version: "1.0.0", state: "ready", compatible: true }), { version: "2.0.0" })).toEqual({
    _tag: "replace",
    pty: "handoff",
  })
  expect(decide(service({ version: "1.0.0", state: "waiting", compatible: true }), { version: "2.0.0" })).toEqual({
    _tag: "replace",
    pty: "clear",
  })
  expect(decide(service({ version: "1.0.0", state: "failed", compatible: true }), { version: "2.0.0" })).toEqual({
    _tag: "replace",
    pty: "clear",
  })
})

// A service that reports no version is not known to be older, so a client that replaces only an
// older service never replaces it. An exact requirement still does, as before.
test("a service with no version is never replaced for being older; an exact requirement still replaces it", () => {
  const unversioned = (compatible: boolean) => service({ state: "ready", compatible })
  expect(decide(unversioned(false), { version: notOlderThan("2.0.0") })).toEqual({
    _tag: "fail",
    error: new Error(protocolError),
  })
  expect(decide(unversioned(true), { version: notOlderThan("2.0.0") })).toEqual({ _tag: "reuse" })
  expect(decide(unversioned(true), { version: "2.0.0" })).toEqual({ _tag: "replace", pty: "handoff" })
  expect(
    decide(service({ version: "1.0.0", state: "ready", compatible: false }), { version: notOlderThan("2.0.0") }),
  ).toEqual({ _tag: "replace", pty: "handoff" })
})
