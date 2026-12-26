import { expect, test } from "bun:test"
import { deepLinkArguments, startLinks } from "./launch-args"

test("the orb's --call becomes a link of the app's own, which the computer cannot send it", () => {
  expect(deepLinkArguments(["openrho", "--call"])).toEqual(["rho-menu://call"])
  expect(deepLinkArguments(["openrho"])).toEqual([])
  // The same words handed over as a link are not read at all.
  expect(deepLinkArguments(["openrho", "rho-menu://call"])).toEqual([])
})

test("a start that carries a link is a link's start: no call is slipped in beside it", () => {
  expect(deepLinkArguments(["openrho", "openrho://session/ses_a", "--call"])).toEqual(["openrho://session/ses_a"])
})

test("a relaunch keeps the start's arguments and environment: the call they asked for is placed once", () => {
  const env: Record<string, string | undefined> = {}
  expect(startLinks(["openrho", "--call"], env)).toEqual(["rho-menu://call"])
  expect(startLinks(["openrho", "--call"], env)).toEqual([])
  // A second start that asks for a call still reaches the open app.
  expect(deepLinkArguments(["openrho", "--call"])).toEqual(["rho-menu://call"])
  // A start that asked for none marks nothing.
  const plain: Record<string, string | undefined> = {}
  startLinks(["openrho"], plain)
  expect(plain).toEqual({})
})
