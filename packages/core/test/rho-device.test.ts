import type { Fetch } from "../src/rho/device"
import { describe, expect, test } from "bun:test"
import { awaitDeviceApproval, startBrowserSignIn, pollDeviceSignIn, startDeviceSignIn } from "../src/rho/device"

describe("RHOBEAR device sign-in", () => {
  test("starts a phone approval using the configured cloud", async () => {
    const calls: { url: string; body: unknown }[] = []
    const fetcher: Fetch = async (input, init) => {
      calls.push({ url: String(input), body: JSON.parse(String(init?.body)) })
      return Response.json({ code: "ABCD-2345", poll: "synthetic_poll_handle_12345", expiresAt: "2030-01-01T00:00:00.000Z" })
    }
    const result = await startDeviceSignIn("https://example.test", { email: "person@example.test", label: "Studio", client: "rho" }, fetcher)
    expect(calls).toEqual([{ url: "https://example.test/v1/auth/device/start", body: { email: "person@example.test", label: "Studio", client: "rho" } }])
    expect(result.code).toBe("ABCD-2345")
  })

  test("rejects unsafe URLs and untrusted terminal control codes", async () => {
    const fetcher: Fetch = async () => Response.json({ code: "OK\u001b[2J", poll: "synthetic_poll_handle_12345", expiresAt: "2030-01-01T00:00:00.000Z" })
    await expect(startDeviceSignIn("http://example.test", { email: "a", label: "b", client: "rho" }, fetcher)).rejects.toThrow()
    await expect(startDeviceSignIn("https://example.test", { email: "a", label: "b", client: "rho" }, fetcher)).rejects.toThrow()
  })

  test("polls the original cloud and returns approval without displaying the token", async () => {
    let requestBody: unknown
    const fetcher: Fetch = async (input, init) => {
      expect(String(input)).toBe("https://example.test/v1/auth/device/poll")
      requestBody = JSON.parse(String(init?.body))
      return Response.json({ status: "approved", token: "synthetic-session" })
    }
    const result = await pollDeviceSignIn("https://example.test", "synthetic_poll_handle_12345", fetcher)
    expect(requestBody).toEqual({ poll: "synthetic_poll_handle_12345" })
    expect(result).toEqual({ status: "approved", token: "synthetic-session" })
  })

  test("rejects malformed or unknown approval states", async () => {
    const fetcher: Fetch = async () => Response.json({ status: "approved", token: "" })
    await expect(pollDeviceSignIn("https://example.test", "synthetic_poll_handle_12345", fetcher)).rejects.toThrow()
  })

  test("waits through pending and rate limiting before approval", async () => {
    let time = Date.parse("2029-12-31T23:59:00Z")
    const waits: number[] = []
    const replies = [Response.json({ status: "pending" }), new Response("", { status: 429 }), Response.json({ status: "approved", token: "synthetic-session" })]
    const fetcher: Fetch = async () => replies.shift()!
    const answer = await awaitDeviceApproval("https://example.test", { code: "ABCD-2345", poll: "synthetic_poll_handle_12345", expiresAt: "2030-01-01T00:00:00Z" }, {
      now: () => time,
      sleep: async (ms) => { waits.push(ms); time += ms },
      fetch: fetcher,
    })
    expect(answer).toEqual({ status: "approved", token: "synthetic-session" })
    expect(waits).toEqual([3000, 3000, 10000])
  })

  test("waits through a temporary network outage, then expires on schedule", async () => {
    let time = Date.parse("2029-12-31T23:59:00Z")
    let calls = 0
    const fetcher: Fetch = async () => { calls++; throw new TypeError("offline") }
    const answer = await awaitDeviceApproval("https://example.test", { code: "ABCD-2345", poll: "synthetic_poll_handle_12345", expiresAt: "2030-01-01T00:00:00Z" }, {
      now: () => time,
      sleep: async (ms) => { time += ms },
      fetch: fetcher,
    })
    expect(answer).toEqual({ status: "expired" })
    expect(calls).toBe(19)
  })

  test("never polls beyond the cloud's expiry", async () => {
    let time = Date.parse("2030-01-01T00:00:00Z")
    let calls = 0
    const result = await awaitDeviceApproval("https://example.test", { code: "ABCD-2345", poll: "synthetic_poll_handle_12345", expiresAt: "2030-01-01T00:00:04Z" }, {
      now: () => time,
      sleep: async (ms) => { time += ms },
      fetch: async () => { calls++; return Response.json({ status: "pending" }) },
    })
    expect(result).toEqual({ status: "expired" })
    expect(time).toBe(Date.parse("2030-01-01T00:00:04Z"))
    expect(calls).toBe(1)
  })


  test("does not poll after sign-in is cancelled", async () => {
    const controller = new AbortController()
    let calls = 0
    let time = Date.parse("2030-01-01T00:00:00Z")
    await expect(awaitDeviceApproval("https://example.test", { code: "ABCD-2345", poll: "synthetic_poll_handle_12345", expiresAt: "2030-01-01T00:01:00Z" }, {
      now: () => time,
      sleep: async (ms) => { time += ms; controller.abort() },
      signal: controller.signal,
      fetch: async () => { calls++; return Response.json({ status: "pending" }) },
    })).rejects.toThrow()
    expect(calls).toBe(0)
  })

  test("a refused run of sign-in mails is told to the person in words", async () => {
    const send = async () => Response.json({ error: "too_many_sign_in_emails" }, { status: 429 })
    await expect(startBrowserSignIn("https://example.test", { method: "email", port: 1, label: "Studio", email: "a@example.test" }, send))
      .rejects.toThrow("Too many sign-ins in a row. Use another way to sign in, or try again later.")
  })

  test("at the mail limit the person reads the cloud's own words, with the real wait", async () => {
    const answer = (body: unknown): Fetch => async () => Response.json(body, { status: 429 })
    const ask = (body: unknown) =>
      startBrowserSignIn("https://example.test", { method: "email", port: 1, label: "Studio", email: "a@example.test" }, answer(body))
    const words = "Too many sign-in emails. Try again in 3 hours, or use Google, GitHub or Apple."
    await expect(ask({ error: "too_many_sign_in_emails", message: words, retry_after: 7711 })).rejects.toThrow(words)
    // Anything that isn't one plain, short line of that answer keeps our own words.
    const own = "Too many sign-ins in a row. Use another way to sign in, or try again later."
    await expect(ask({ error: "other", message: "Something else" })).rejects.toThrow(own)
    await expect(ask({ error: "too_many_sign_in_emails", message: "bad\u001b[31m words" })).rejects.toThrow(own)
    await expect(ask({ error: "too_many_sign_in_emails", message: "x".repeat(201) })).rejects.toThrow(own)
    await expect(ask(null)).rejects.toThrow(own)
  })
})
