import { describe, expect, test } from "bun:test"
import { parseTailscaleCheck, parseTailscaleLogin, parseTailscaleServe, parseTailscaleError } from "./tailscale"

describe("a tailscale status answer", () => {
  test("the machine's own state, machine-readable", () => {
    expect(parseTailscaleCheck('{"BackendState":"Running","Self":{"HostName":"computer"}}')).toEqual({
      status: "ready",
    })
    expect(parseTailscaleCheck('{"BackendState":"NeedsLogin","AuthURL":""}')).toEqual({ status: "login-needed" })
    expect(parseTailscaleCheck('{"BackendState":"Stopped"}')).toEqual({ status: "login-needed" })
    expect(parseTailscaleCheck("not json at all")).toEqual({ status: "login-needed" })
  })

  test("a machine that is not installed never reaches the check's answer", () => {
    const error = Object.assign(new Error("spawn tailscale ENOENT"), { code: "ENOENT" })

    expect(parseTailscaleError(error)).toEqual({ status: "not-installed" })
  })
})

describe("a tailscale up answer", () => {
  test("the sign-in URL is the one click, or the machine reports itself ready", () => {
    expect(
      parseTailscaleLogin('{"BackendState":"NeedsLogin","AuthURL":"https://login.tailscale.com/a/abc"}'),
    ).toEqual({ status: "login", url: "https://login.tailscale.com/a/abc" })
    expect(parseTailscaleLogin('{"BackendState":"Running","Self":{"HostName":"computer"}}')).toEqual({
      status: "ready",
    })
  })

  test("a state with neither the URL nor readiness answers nothing, so the call fails", () => {
    expect(parseTailscaleLogin('{"BackendState":"NeedsLogin","AuthURL":""}')).toBeUndefined()
    expect(parseTailscaleLogin("not json at all")).toBeUndefined()
  })
})

describe("a tailscale serve answer", () => {
  test("the HTTPS name it proxies, as an origin the address field takes", () => {
    expect(
      parseTailscaleServe("Available within your tailnet:\n  https://computer.tail1234.ts.net\n\n|-- / proxy http://127.0.0.1:4096\n"),
    ).toEqual({ status: "served", address: "https://computer.tail1234.ts.net" })
  })

  test("a tailnet with HTTPS off answers Tailscale's own link that turns it on", () => {
    expect(
      parseTailscaleServe("Serve requested but HTTPS is not enabled on this tailnet.\nTo enable, visit: https://login.tailscale.com/admin/dns?a=c  \n"),
    ).toEqual({ status: "https-off", url: "https://login.tailscale.com/admin/dns?a=c" })
  })

  test("an answer with neither answers nothing, so the call fails", () => {
    expect(parseTailscaleServe("serve: another error")).toBeUndefined()
  })
})

describe("a tailscale command that failed", () => {
  test("a missing Tailscale install is its own answer", () => {
    const error = Object.assign(new Error("spawn tailscale ENOENT"), { code: "ENOENT" })

    expect(parseTailscaleError(error)).toEqual({ status: "not-installed" })
    expect(parseTailscaleError(new Error("Failed to connect to local Tailscale daemon"))).toBeUndefined()
  })
})
