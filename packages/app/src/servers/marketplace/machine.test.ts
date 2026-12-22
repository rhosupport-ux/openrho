import { expect, test } from "bun:test"
import { transitionCatalog, type CatalogState } from "./machine"

test("loads once, handles slow responses and retries after a failure", () => {
  const active = transitionCatalog({ type: "idle" }, { type: "load" })

  expect(active).toEqual({ type: "loading", attempt: 1, slow: false })
  expect(transitionCatalog(active, { type: "load" })).toBe(active)
  expect(transitionCatalog(active, { type: "slow", attempt: 1 })).toEqual({
    type: "loading",
    attempt: 1,
    slow: true,
  })

  const failed = transitionCatalog(active, { type: "failed", attempt: 1 })

  expect(failed).toEqual({ type: "error", attempt: 1 })

  const retry = transitionCatalog(failed, { type: "load" })

  expect(retry).toEqual({ type: "loading", attempt: 2, slow: false })
  expect(transitionCatalog(retry, { type: "loaded", attempt: 1, rows: [], partial: false })).toBe(retry)
  expect(transitionCatalog(retry, { type: "loaded", attempt: 2, rows: [], partial: false })).toEqual({
    type: "ready",
    attempt: 2,
    rows: [],
    partial: false,
  })
})

test("offline and dismissal discard an unfinished request", () => {
  const active: CatalogState = { type: "loading", attempt: 1, slow: false }
  const offline = transitionCatalog(active, { type: "offline" })

  expect(offline).toEqual({ type: "offline", attempt: 1 })
  expect(transitionCatalog(offline, { type: "failed", attempt: 1 })).toBe(offline)
  expect(transitionCatalog(offline, { type: "load" })).toEqual({ type: "loading", attempt: 2, slow: false })

  const disposed = transitionCatalog(active, { type: "disposed" })

  expect(disposed).toEqual({ type: "disposed" })
  expect(transitionCatalog(disposed, { type: "loaded", attempt: 1, rows: [], partial: false })).toBe(disposed)
})
