import { expect, test } from "bun:test"
import type { Fetch } from "../src/rho/device"
import { inlinePage, MAX_PAGE_BYTES, pageShare, pagesShared, pageTakeBack } from "../src/rho/pages"

// The contract with our server (POST/PUT/GET/DELETE /v1/pages). Red until src/rho/pages.ts is there.
const cloud = "https://cloud.example.test"
const page = {
  id: "Qm9vX2xvbmdfaWRfMTIzNDU2",
  url: "https://made.example.test/Qm9vX2xvbmdfaWRfMTIzNDU2",
  title: "Bill",
  sizeBytes: 9,
  createdAt: "2026-12-24T00:00:00Z",
  updatedAt: "2026-12-24T00:00:00Z",
}

const answers = (status: number, body: unknown) => {
  const calls: { url: string; method: string; body: unknown }[] = []
  const send: Fetch = async (input, init) => {
    calls.push({
      url: String(input),
      method: init?.method ?? "GET",
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    })
    expect(init?.redirect).toBe("error")
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer session")
    return Response.json(body, { status })
  }
  return { calls, send }
}

test("sharing sends the page once and gives its link", async () => {
  const { calls, send } = answers(201, { page })
  expect(await pageShare(cloud, "session", { title: "Bill", html: "<p>hello" }, send)).toMatchObject({
    id: page.id,
    url: page.url,
  })
  expect(calls).toEqual([{ url: `${cloud}/v1/pages`, method: "POST", body: { title: "Bill", html: "<p>hello" } }])
})

test("sharing again puts the new version behind the same link", async () => {
  const { calls, send } = answers(200, { page })
  await pageShare(cloud, "session", { id: page.id, title: "Bill", html: "<p>new" }, send)
  expect(calls[0]).toMatchObject({ url: `${cloud}/v1/pages/${page.id}`, method: "PUT" })
})

test("a link that is not https is never shown", async () => {
  const { send } = answers(201, { page: { ...page, url: "javascript:alert(1)" } })
  await expect(pageShare(cloud, "session", { title: "Bill", html: "x" }, send)).rejects.toThrow()
})

test("taken back counts only when the server says so; after a 404 the account's own list decides", async () => {
  expect(await pageTakeBack(cloud, "session", page.id, answers(200, {}).send)).toBe(true)
  // A route that is not there answers 404 to everything: the link may still work.
  expect(await pageTakeBack(cloud, "session", page.id, answers(404, {}).send)).toBe(false)
  const after = (rows: unknown[]) => async (_input: string | URL | Request, init?: RequestInit) =>
    init?.method === "DELETE" ? new Response("{}", { status: 404 }) : Response.json({ pages: rows })
  expect(await pageTakeBack(cloud, "session", page.id, after([page]))).toBe(false)
  expect(await pageTakeBack(cloud, "session", page.id, after([]))).toBe(true)
  expect(await pageTakeBack(cloud, "session", page.id, answers(500, {}).send)).toBe(false)
})

test("the list of shared pages leaves out what it cannot read", async () => {
  expect(await pagesShared(cloud, "session", answers(200, { pages: [page, { id: 7 }] }).send)).toHaveLength(1)
})

test("pictures, styles and scripts beside the page go into it; nothing outside its folder is ever read", async () => {
  const asked: string[] = []
  const read = async (path: string) => {
    asked.push(path)
    return { "img/a.png": new Uint8Array([1, 2]), "s.css": new TextEncoder().encode("p{color:red}") }[path]
  }
  const html = await inlinePage(
    `<link rel="stylesheet" href="s.css"><img src="img/a.png"><img src="../secret.png"><img src="/etc/passwd"><img src="file:///etc/passwd"><img src="https://example.test/x.png"><img src="img/%2e%2e/%2e%2e/secret.png">`,
    read,
  )
  expect(html).toContain("data:image/png;base64,AQI=")
  expect(html).toContain("p{color:red}")
  expect(html).toContain("https://example.test/x.png")
  expect(asked.sort()).toEqual(["img/a.png", "s.css"])
})

test("a page over the limit is refused before anything is sent", async () => {
  const { calls, send } = answers(201, { page })
  await expect(
    pageShare(cloud, "session", { title: "x", html: "a".repeat(MAX_PAGE_BYTES + 1) }, send),
  ).rejects.toThrow()
  expect(calls).toHaveLength(0)
})
