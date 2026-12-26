import { describe, expect, test } from "bun:test"
import { gunzipSync, gzipSync } from "node:zlib"
import type { Protocol } from "devtools-protocol"
import { Browser } from "@openrho/plugin-browser/rpc"
import { createDiagnostics } from "../diagnostics"
import type { Cdp } from "../cdp"
import { createTestPasswords } from "./test-store"
import { createUsedPasswords } from "./used"

const PASSWORD = 'Som&mer 1!"'

describe("used passwords", () => {
  test("one counts from the moment it leaves the safe", async () => {
    const { store } = createTestPasswords()
    await store.save({ site: "https://shop.test", path: "/", username: "anna", password: PASSWORD })
    expect(store.used.text(PASSWORD)).toBe(PASSWORD)
    await store.open(store.on("https://shop.test")[0]?.id ?? "")
    expect(store.used.text(`x ${PASSWORD} x`)).toBe("x [REDACTED:PASSWORD] x")
  })

  test("struck out however a page writes it", () => {
    const used = createUsedPasswords()
    used.add(PASSWORD)

    for (const written of [
      new URLSearchParams({ pass: PASSWORD }).toString(),
      `?pass=${encodeURIComponent(PASSWORD)}`,
      `?back=${encodeURIComponent(`/in?pass=${encodeURIComponent(PASSWORD)}`)}`,
      JSON.stringify({ pass: PASSWORD }),
      btoa(PASSWORD),
      "<input value='Som&amp;mer 1!&quot;'>",
      "<p>Som&amp;mer 1!\"</p>",
    ]) {
      expect(used.text(written)).toContain("[REDACTED:PASSWORD]")
      expect(used.carries(written)).toBe(true)
    }

    expect(JSON.stringify(used.value({ list: [{ [PASSWORD]: PASSWORD }] }))).toBe('{"list":[{"[REDACTED:PASSWORD]":"[REDACTED:PASSWORD]"}]}')
  })

  test("struck out when a page writes a space as a non-breaking one, or writes the characters as entities", () => {
    const used = createUsedPasswords()
    used.add("Sommer-1! & more")

    for (const written of [
      "Sommer-1! &amp; more",
      "Sommer-1!&nbsp;&amp;&nbsp;more",
      "Sommer-1! &#38; more",
      "Sommer-1! &#x26; more",
      "Sommer-1!\u00a0&\u00a0more",
    ])
      expect(used.text(written)).toBe("[REDACTED:PASSWORD]")

    // The picture guard reads the page as it renders, where a non-breaking space stays one.
    expect(used.visible()).toContain("Sommer-1!\u00a0&\u00a0more")
  })

  test("a file keeps its length, a packed one stays packed, a picture stays as it is", () => {
    const used = createUsedPasswords()
    const file = Buffer.from(`["a","sommer-22","b"]`)
    expect(used.file(file, "application/json")).toBe(file)
    used.add("sommer-22")
    expect(Buffer.from(used.file(file, "application/json")).toString()).toBe(`["a","*********","b"]`)
    expect(gunzipSync(used.file(gzipSync(file), "application/gzip")).toString()).toBe(`["a","*********","b"]`)
    expect(Buffer.from(used.file(Buffer.from("not packed"), "application/gzip")).toString()).toBe("not packed")
  })

  test("struck out behind every way to write a quotation mark, and as a browser sends name and password", () => {
    const used = createUsedPasswords()
    used.add("Sommer's \"1\"/x", "anna")

    for (const written of [
      "<p>Sommer&#39;s \"1\"/x</p>",
      "<p>Sommer&#x27;s &quot;1&quot;/x</p>",
      "<p>Sommer&#039;s &#34;1&#34;/x</p>",
      "<p>Sommer&#39;s &quot;1&quot;&#x2F;x</p>",
      `Basic ${btoa("anna:Sommer's \"1\"/x")}`,
    ])
      expect(used.text(written)).toContain("[REDACTED:PASSWORD]")
  })

  test("an address loses the password and still opens", () => {
    const used = createUsedPasswords()
    expect(used.address("https://anna@shop.test/in?a=1#b")).toBe("https://anna@shop.test/in?a=1#b")
    used.add("Sommer-1!")
    expect(used.address("https://shop.test/session?user=anna&pass=Sommer-1%21&next=%2Fhome#top")).toBe("https://shop.test/session?user=anna&next=%2Fhome#top")
    expect(used.address("https://shop.test/in?pass=Sommer-1!")).toBe("https://shop.test/in")
    expect(used.address("https://shop.test/login/Sommer-1!/go?a=1")).toBe("https://shop.test/login/?a=1")
    expect(used.address("https://anna:Sommer-1!@shop.test/in")).toBe("https://shop.test/in")
    expect(used.address("about:blank")).toBe("about:blank")
    expect(used.address("data:text/html,<b>hi</b>")).toBe("data:text/html,<b>hi</b>")
    expect(used.address("file:///home/anna/a.html?x=1")).toBe("file:///home/anna/a.html?x=1")
  })

  test("a short number is no needle in ordinary numbers and addresses", () => {
    const used = createUsedPasswords()
    used.add("123456")
    expect(used.text("Order 123456 shipped")).toBe("Order 123456 shipped")
    expect(used.addressed("https://shop.test/search?q=123456&hl=en")).toBe(false)
    expect(used.address("https://shop.test/search?q=123456&hl=en")).toBe("https://shop.test/search?q=123456&hl=en")
    expect(used.address("https://shop.test/orders/123456?x=1")).toBe("https://shop.test/orders/123456?x=1")
    expect(used.visible()).toEqual([])
    // The sign-in's own field still loses it, and a request that carries it is still not kept.
    expect(used.addressed("https://shop.test/session?user=anna&pass=123456")).toBe(true)
    expect(used.address("https://shop.test/session?user=anna&pass=123456")).toBe("https://shop.test/session?user=anna")
    expect(used.carries("pin=123456")).toBe(true)
  })

  test("a word somebody searches for stays in the address, and in a password field it goes", () => {
    const used = createUsedPasswords()
    used.add("google")
    expect(used.address("https://shop.test/search?q=google&hl=en")).toBe("https://shop.test/search?q=google&hl=en")
    expect(used.address("https://shop.test/session?pass=google")).toBe("https://shop.test/session")
  })

  test("a word stays in the site and the path", () => {
    const used = createUsedPasswords()
    used.add("google")
    expect(used.address("https://google.test/google")).toBe("https://google.test/google")
    expect(used.address("https://google.test/in?pass=google#google")).toBe("https://google.test/in")
  })

  test("a short one is not struck out of ordinary words, and its request is still known", () => {
    const used = createUsedPasswords()
    used.add("1234")
    expect(used.text("room 1234")).toBe("room 1234")
    expect(used.carries("pin=1234")).toBe(true)
    expect(used.carries('{"pin":"1234"}')).toBe(true)
    expect(used.carries("room=12345")).toBe(false)
  })

  test("one of stars alone is struck out of a file, and that ends", () => {
    const used = createUsedPasswords()
    used.add("******")
    expect(new TextDecoder().decode(used.file(new TextEncoder().encode("a ****** b ******"), "text/plain"))).toBe("a ****** b ******")
  })

  test("an address that carries one is known, a word somebody looks for is not", () => {
    const used = createUsedPasswords()
    used.add("google")
    used.add("sommer 22")
    expect(used.addressed("https://shop.test/in?user=anna&pass=sommer+22")).toBe(true)
    expect(used.addressed("https://shop.test/find?q=google")).toBe(false)
    expect(used.addressed("https://shop.test/in?user=anna&pass=google")).toBe(true)
  })
})

/** What a test says of a request the debugger tells of. */
type Sent = Partial<Omit<Protocol.Network.RequestWillBeSentEvent, "type" | "request" | "redirectResponse">> & {
  readonly type?: string
  readonly request?: Partial<Protocol.Network.Request>
  readonly redirectResponse?: Partial<Protocol.Network.Response>
}

const tabID = Browser.TabID.make("tab_11111111-1111-1111-1111-111111111111")

/** The log of a tab whose debugger says what `say` is told. */
function log(used = createUsedPasswords()) {
  const heard = new Map<string, (event: Sent, sessionID?: string) => void>()
  // SAFETY: the log only listens here; a test never enables it or asks for an answer's body.
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- see SAFETY above
  const cdp = { on: (name: string, listener: (event: Sent) => void) => void heard.set(name, listener), send: async () => ({}) } as unknown as Cdp
  const diagnostics = createDiagnostics(cdp, (url) => url, () => true, used)
  let next = 0

  return {
    used,
    diagnostics,
    send(type: string, postData?: string, more: Sent = {}) {
      heard.get("Network.requestWillBeSent")?.({
        requestId: `r${++next}`,
        loaderId: "l",
        documentURL: "https://shop.test/",
        type,
        timestamp: next,
        wallTime: next,
        initiator: { type: "other" },
        request: { url: "https://shop.test/in", method: "POST", headers: {}, hasPostData: postData !== undefined, postData, postDataEntries: postData ? [{ bytes: btoa(postData) }] : undefined },
        ...more,
      })
    },
    bodies: async () => {
      const { requests } = diagnostics.list({ type: "network.list", tabID })

      return Promise.all(requests.map(async (request) => (await diagnostics.get({ type: "network.get", tabID, id: request.id, includeBody: true, includeResponseBody: false })).requestBody))
    },
  }
}

const none = { state: "unavailable", reason: "notCaptured" } as const

describe("the log of a tab somebody signed in with", () => {
  test("an ordinary tab keeps what it sends", async () => {
    const tab = log()
    tab.send("Fetch", "color=blue")
    expect(await tab.bodies()).toEqual([{ state: "text", text: "color=blue", truncated: false }])
  })

  for (const type of ["Document", "Fetch", "XHR", "Ping"])
    test(`a password in a ${type} request is never kept, nor any body before or after it`, async () => {
      const tab = log()
      tab.used.add("sommer-22")
      tab.send("Fetch", "color=blue")
      tab.send(type, "user=anna&pass=sommer-22")
      tab.send(type, "hashed=9f86d081")
      expect(await tab.bodies()).toEqual([none, none, none])
      expect(tab.diagnostics.withheld()).toBe(true)
    })

  test("a redirect that passes the form on keeps nothing either", async () => {
    const tab = log()
    tab.used.add("sommer-22")
    tab.send("Document", "pass=sommer-22", { requestId: "same" })
    tab.send("Document", "pass=sommer-22", { requestId: "same", redirectResponse: { url: "https://shop.test/", status: 307, headers: {}, mimeType: "" } })
    expect(await tab.bodies()).toEqual([none, none])
  })

  test("a passkey's answer counts as well", async () => {
    const tab = log()
    tab.send("Fetch", JSON.stringify({ response: { clientDataJSON: Buffer.from('{"type":"webauthn.get","challenge":"x"}').toString("base64url") } }))
    expect(await tab.bodies()).toEqual([none])
  })

  test("a sign-in sent in the address marks the tab as well", async () => {
    const tab = log()
    tab.used.add("sommer-22")
    tab.send("Document", undefined, { request: { url: "https://shop.test/in?pass=sommer-22", method: "GET", headers: {} } })
    expect(tab.diagnostics.withheld()).toBe(true)
  })

  test("marked late, as when the page says so after it sent: what stood there goes", async () => {
    const tab = log()
    tab.send("Document", "pass=typed-by-hand")
    tab.diagnostics.withhold()
    expect(await tab.bodies()).toEqual([none])
    tab.diagnostics.clear()
    tab.send("Document", "pass=typed-by-hand")
    expect(await tab.bodies()).toEqual([none])
  })
})
