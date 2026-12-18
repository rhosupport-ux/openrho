import { expect, test } from "bun:test"
import { decide, type LocalService } from "../src/service-probe"
import { notOlderThan, older } from "../src/service-version"

// The Rust client's rule (packages/cli-rs/crates/service/src/discover.rs `older`), case for case.
test("releases are in order by number, a prerelease with its release; any other build is in no order", () => {
  const releases = ["1.18.35", "2.4.5", "2.4.10", "2.10.0"]
  releases.forEach((a, i) => {
    releases.forEach((b, j) => expect(older(a, b)).toBe(i < j))
    for (const other of ["local", "", "2.4", "0.0.0-dev-1413", "0.0.0-beta-19507"]) {
      expect(older(a, other) || older(other, a)).toBe(false)
    }
  })
  expect(older("2.4.5-next.1", "2.4.5")).toBe(false)
  expect(older("2.4.4", "2.4.5-next.1")).toBe(true)
})

function service(version: string) {
  return {
    info: { url: "http://127.0.0.1:4096", pid: 4242, version },
    endpoint: { url: "http://127.0.0.1:4096" },
    version,
    state: "ready",
    compatible: true,
  } satisfies LocalService
}

// One runtime per person: a client attaches to a service as new as its own server or newer, and replaces only an
// older one, so an older app can never stop the newer service another program started.
test("a client replaces only an older service, and attaches to a newer one or one in no order", () => {
  const mine = { version: notOlderThan("2.4.5") }
  expect(decide(service("2.4.4"), mine)).toEqual({ _tag: "replace", pty: "handoff" })
  expect(decide(service("2.4.5"), mine)).toEqual({ _tag: "reuse" })
  expect(decide(service("2.10.0"), mine)).toEqual({ _tag: "reuse" })
  expect(decide(service("0.0.0-dev-1413"), mine)).toEqual({ _tag: "reuse" })
  expect(decide(service("2.4.4"), { version: notOlderThan("local") })).toEqual({ _tag: "reuse" })
})
