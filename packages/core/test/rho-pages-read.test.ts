import { expect, test } from "bun:test"
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  inlinePage,
  loadHtmlPage,
  MAX_PAGE_BYTES,
  pagesFor,
  readBeside,
  readPageBook,
  sharePageAt,
  takeBackPageFrom,
  changePageBook,
  type PageRecord,
} from "../src/rho/pages"

const temporary = () => mkdtemp(join(tmpdir(), "rho-page-read-"))

test("a real file beside the page is read; a symbolic link or a path out of the folder never is", async () => {
  const root = await temporary()
  try {
    await writeFile(join(root, "real.css"), "secret")
    try {
      await symlink("real.css", join(root, "link.css"))
    } catch (error) {
      // Windows without the right to make a link: the rest of this test still says what it can.
      if ((error as NodeJS.ErrnoException).code !== "EPERM") throw error
    }

    const read = readBeside(root, "real.css", { left: MAX_PAGE_BYTES })
    expect("bytes" in read).toBe(true)
    if ("bytes" in read) expect(new TextDecoder().decode(read.bytes)).toBe("secret")

    expect(readBeside(root, "link.css", { left: MAX_PAGE_BYTES })).toEqual({ missing: true })
    for (const path of [
      "../secret",
      "a/../../secret",
      "/etc/passwd",
      "C:/Windows/win.ini",
      "file:///etc/passwd",
      "//host/secret",
      "%2e%2e/secret",
      "%252e%252e/secret",
      "a/%2e%2e/%2e%2e/secret",
      "..\\secret",
    ])
      expect(readBeside(root, path, { left: MAX_PAGE_BYTES })).toEqual({ missing: true })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a page takes its neighbours into itself and leaves a path out of its folder alone", async () => {
  const root = await temporary()
  try {
    await mkdir(join(root, "img"))
    await writeFile(join(root, "img", "a.png"), Buffer.from([1, 2]))
    await writeFile(join(root, "100%.png"), Buffer.from([1, 2]))
    await writeFile(join(root, "s.css"), "p{color:red}")
    await writeFile(
      join(root, "page.html"),
      `<title>Bill &amp; Co</title><link rel="stylesheet" href="s.css"><img src="img/a.png"><img src="100%25.png"><img src="../secret.png">`,
    )

    const loaded = await loadHtmlPage(join(root, "page.html"))
    expect(loaded.ok).toBe(true)
    if (!loaded.ok) return
    expect(loaded.title).toBe("Bill & Co")
    expect(loaded.html).toContain("data:image/png;base64,AQI=")
    expect(loaded.html).toContain("p{color:red}")
    expect(loaded.html).not.toContain("100%25.png")
    expect(loaded.html).toContain("../secret.png")
    expect(loaded.hash).toMatch(/^[a-f0-9]{64}$/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("styles and scripts beside the page go in, and a script's own strings are not read as tags", async () => {
  const files = new Map<string, Uint8Array>([
    ["s.css", new TextEncoder().encode("body{background:url(img/a.png)}")],
    ["img/a.png", new Uint8Array([1, 2])],
    ["a.js", new TextEncoder().encode(`const x = '</script>'; const y = '<img src="img/a.png">'`)],
  ])
  const asked: string[] = []
  const read = async (path: string) => {
    asked.push(path)
    return files.get(path)
  }

  const html = await inlinePage(`<link rel="stylesheet" href="s.css"><script src="a.js"></script>`, read)
  expect(html).toContain("data:image/png;base64,AQI=")
  expect(html).toContain("<\\/script>")
  expect(html).toContain(`const y = '<img src="img/a.png">'`)
  expect(asked.sort()).toEqual(["a.js", "img/a.png", "s.css"])
})

test("a base tag, a scheme and a path that leaves the folder are left alone and never asked for", async () => {
  const asked: string[] = []
  const read = async (path: string) => {
    asked.push(path)
    return new Uint8Array([1])
  }

  const based = await inlinePage(`<base href="https://example.test/"><img src="a.png">`, read)
  expect(based).toContain(`src="a.png"`)
  expect(asked).toEqual([])

  const html = await inlinePage(
    `<img src="../a.png"><img src="%2e%2e/a.png"><img src="/a.png"><img src="file:///a.png"><img src="C:/a.png"><img src="//host/a.png"><img src="javascript:alert(1)"><img src="a.png">`,
    read,
  )
  expect(asked).toEqual(["a.png"])
  for (const ref of [
    "../a.png",
    "%2e%2e/a.png",
    "/a.png",
    "file:///a.png",
    "C:/a.png",
    "//host/a.png",
    "javascript:alert(1)",
  ])
    expect(html).toContain(ref)
})

test("the record of which file has which page is per account and leaves other accounts as they were", async () => {
  const home = await temporary()
  try {
    const first: PageRecord = {
      path: "/a/page.html",
      realPath: "/a/page.html",
      id: "id-1",
      url: "https://made.example.test/id-1",
      title: "A",
      hash: "a".repeat(64),
    }
    changePageBook(home, "account-a", () => [first])
    changePageBook(home, "account-b", () => [{ ...first, id: "id-2", url: "https://made.example.test/id-2" }])
    expect(readPageBook(home, "account-a")).toEqual([first])
    expect(readPageBook(home, "account-b")[0]?.id).toBe("id-2")

    changePageBook(home, "account-a", () => [])
    expect(readPageBook(home, "account-a")).toEqual([])
    expect(readPageBook(home, "account-b")[0]?.id).toBe("id-2")
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test("a page over the limit is refused before anything beside it is read", async () => {
  const root = await temporary()
  try {
    await writeFile(join(root, "big.html"), "a".repeat(MAX_PAGE_BYTES + 1))
    expect(await loadHtmlPage(join(root, "big.html"))).toEqual({ ok: false, reason: "tooBig" })
    await writeFile(join(root, "page.txt"), "x")
    expect(await loadHtmlPage(join(root, "page.txt"))).toEqual({ ok: false, reason: "notHtml" })
    expect(await loadHtmlPage(join(root, "missing.html"))).toEqual({ ok: false, reason: "unread" })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("the files beside one page share one 5 MB budget", async () => {
  const root = await temporary()
  try {
    await writeFile(join(root, "a.png"), Buffer.alloc(3 * 1024 * 1024))
    await writeFile(join(root, "b.png"), Buffer.alloc(3 * 1024 * 1024))
    const budget = { left: MAX_PAGE_BYTES }
    expect("bytes" in readBeside(root, "a.png", budget)).toBe(true)
    expect(readBeside(root, "b.png", budget)).toEqual({ tooBig: true })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
test("a percent sign in a file's name is decoded once, and a script's $ is not a replacement pattern", async () => {
  const root = await temporary()
  try {
    await writeFile(join(root, "100%.png"), Buffer.from([1, 2]))
    const read = readBeside(root, "100%25.png", { left: MAX_PAGE_BYTES })
    expect("bytes" in read).toBe(true)

    const html = await inlinePage(`<script src="a.js"></script>`, async () =>
      new TextEncoder().encode(`const a = "$&"; const b = "$1";`),
    )
    expect(html).toContain(`const a = "$&"; const b = "$1";`)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

const cloud = "https://cloud.example.test"
const row = (id = "page-1") => ({
  id,
  url: `https://made.example.test/${id}`,
  title: "Bill",
  sizeBytes: 9,
  createdAt: "2026-12-24T00:00:00Z",
  updatedAt: "2026-12-24T00:00:00Z",
})

test("sharing the same file again keeps its link, and an edit is seen as changed", async () => {
  const home = await temporary()
  try {
    const calls: { method: string; url: string }[] = []
    const send = async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ method: init?.method ?? "GET", url: String(input) })
      return init?.method === "POST" ? Response.json({ page: row() }, { status: 201 }) : Response.json({ page: row() })
    }
    const file = join(home, "bill.html")
    await writeFile(file, "<title>Bill</title><p>one")

    const first = await sharePageAt(cloud, "session", "account", home, file, send)
    expect(first?.page).toMatchObject({ id: "page-1", path: file, changed: false })

    await writeFile(file, "<title>Bill</title><p>two")
    const listed = await pagesFor(cloud, "session", "account", home, async () => Response.json({ pages: [row()] }))
    expect(listed.pages[0]).toMatchObject({ id: "page-1", path: file, changed: true })

    const second = await sharePageAt(cloud, "session", "account", home, file, send)
    expect(second?.page).toMatchObject({ id: "page-1", path: file, changed: false })
    expect(calls).toEqual([
      { method: "POST", url: `${cloud}/v1/pages` },
      { method: "PUT", url: `${cloud}/v1/pages/page-1` },
    ])
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test("a remembered page the cloud no longer has is made again under a new link", async () => {
  const home = await temporary()
  try {
    const calls: string[] = []
    let posts = 0
    const send = async (input: string | URL | Request, init?: RequestInit) => {
      calls.push(`${init?.method ?? "GET"} ${String(input)}`)
      if (init?.method === "PUT") return Response.json({ error: "not_found" }, { status: 404 })
      posts++
      return Response.json({ page: row(posts === 1 ? "page-1" : "page-2") }, { status: 201 })
    }
    const file = join(home, "bill.html")
    await writeFile(file, "<title>Bill</title><p>one")
    await sharePageAt(cloud, "session", "account", home, file, send)

    const again = await sharePageAt(cloud, "session", "account", home, file, send)
    expect(again?.page?.id).toBe("page-2")
    expect(calls).toEqual([`POST ${cloud}/v1/pages`, `PUT ${cloud}/v1/pages/page-1`, `POST ${cloud}/v1/pages`])
    expect(readPageBook(home, "account")[0]?.id).toBe("page-2")
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test("only what a page is made of goes into it: a page that names other files gets nothing of them", async () => {
  const root = await temporary()
  try {
    await mkdir(join(root, ".git"))
    for (const name of [
      ".env",
      ".hidden.png",
      ".git/a.png",
      "customers.json",
      "bill.pdf",
      "keys",
      "notes.txt",
      "clip.mp4",
    ])
      await writeFile(join(root, name), "secret")
    await writeFile(join(root, "s.css"), "p{background:url(customers.json)}b{background:url(.env)}")
    await writeFile(
      join(root, "a.html"),
      `<link rel="stylesheet" href="s.css"><script src="customers.json"></script><script src=".env"></script>` +
        ["%2eenv", ".hidden.png", ".git/a.png", "bill.pdf", "keys", "notes.txt", "clip.mp4"]
          .map((name) => `<img src="${name}">`)
          .join(""),
    )
    const page = await loadHtmlPage(join(root, "a.html"))
    if (!page.ok) throw new Error(page.reason)
    expect(page.html).toContain("p{background:")
    expect(page.html).not.toContain("secret")
    expect(page.html).not.toContain(Buffer.from("secret").toString("base64"))
    expect(readBeside(root, "customers.json", { left: MAX_PAGE_BYTES })).toEqual({ missing: true })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("each cloud refusal is a word, and no internet is its own", async () => {
  const home = await temporary()
  try {
    const file = join(home, "bill.html")
    await writeFile(file, "<title>Bill</title>")
    for (const [status, reason] of [
      [413, "413"],
      [409, "409"],
      [422, "422"],
      [503, "503"],
    ] as const) {
      const answer = await sharePageAt(cloud, "session", "account", home, file, async () =>
        Response.json({ error: "no" }, { status }),
      )
      expect(answer).toEqual({ page: null, reason })
    }
    // The server's own names for these, from its cloud/src/pages.mjs.
    for (const [status, error, reason] of [
      [400, "page_picture_kind", "pictures"],
      [400, "page_too_many_pictures", "pictures"],
      [413, "page_too_much_text", "413"],
      [409, "page_taken_down", "takenDown"],
      [403, "pages_blocked", "blocked"],
      [413, "pages_no_room", "room"],
      [429, "slow_down", "slow"],
    ] as const)
      expect(
        await sharePageAt(cloud, "session", "account", home, file, async () => Response.json({ error }, { status })),
      ).toEqual({ page: null, reason })
    const slow = async () => {
      throw new DOMException("too long", "TimeoutError")
    }
    expect(await sharePageAt(cloud, "session", "account", home, file, slow)).toEqual({ page: null, reason: "503" })
    const offline = async () => {
      throw new TypeError("fetch failed")
    }
    expect(await sharePageAt(cloud, "session", "account", home, file, offline)).toEqual({
      page: null,
      reason: "offline",
    })
    expect(await sharePageAt(cloud, "session", "account", home, join(home, "bill.txt"), offline)).toEqual({
      page: null,
      reason: "notHtml",
    })
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test("a take-back is forgotten only when the server confirms it", async () => {
  const home = await temporary()
  try {
    const file = join(home, "bill.html")
    await writeFile(file, "<title>Bill</title>")
    const send = async (input: string | URL | Request, init?: RequestInit) => {
      if (init?.method === "POST") return Response.json({ page: row() }, { status: 201 })
      if (init?.method === "DELETE") return new Response("", { status: 200 })
      return Response.json({ pages: [row()] })
    }
    await sharePageAt(cloud, "session", "account", home, file, send)
    expect(readPageBook(home, "account")).toHaveLength(1)

    expect(await takeBackPageFrom(cloud, "session", "account", home, "page-1", send)).toEqual({ taken: true })
    expect(readPageBook(home, "account")).toEqual([])

    const again = async (input: string | URL | Request, init?: RequestInit) => {
      if (init?.method === "POST") return Response.json({ page: row() }, { status: 201 })
      if (init?.method === "DELETE") return new Response("", { status: 500 })
      return Response.json({ pages: [row()] })
    }
    await sharePageAt(cloud, "session", "account", home, file, again)
    expect(await takeBackPageFrom(cloud, "session", "account", home, "page-1", again)).toEqual({ taken: false })
    expect(readPageBook(home, "account")).toHaveLength(1)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test("a page the cloud no longer lists is forgotten, so the card does not claim it is shared", async () => {
  const home = await temporary()
  try {
    const file = join(home, "bill.html")
    await writeFile(file, "<title>Bill</title>")
    await sharePageAt(cloud, "session", "account", home, file, async () =>
      Response.json({ page: row() }, { status: 201 }),
    )
    expect(await pagesFor(cloud, "session", "account", home, async () => Response.json({ pages: [] }))).toEqual({
      pages: [],
    })
    expect(readPageBook(home, "account")).toEqual([])
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test("a quoted > inside another attribute does not stop the src from being read", async () => {
  const html = await inlinePage(`<img alt="a > b" src="a.png">`, async () => new Uint8Array([1]))
  expect(html).toContain("data:image/png;base64,AQ==")
  expect(html).toContain(`alt="a > b"`)
})

test("a changed neighbour is a changed page, and the same page again is not", async () => {
  const home = await temporary()
  try {
    const file = join(home, "bill.html")
    await writeFile(file, `<title>Bill</title><link rel="stylesheet" href="s.css"><p>one`)
    await writeFile(join(home, "s.css"), "p{color:black}")
    await sharePageAt(cloud, "session", "account", home, file, async () =>
      Response.json({ page: row() }, { status: 201 }),
    )
    const listed = () => pagesFor(cloud, "session", "account", home, async () => Response.json({ pages: [row()] }))
    expect((await listed()).pages[0]?.changed).toBe(false)
    await writeFile(join(home, "s.css"), "p{color:blue}")
    expect((await listed()).pages[0]?.changed).toBe(true)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test("two shares at once are both remembered, and one file shared twice at once has one link", async () => {
  const home = await temporary()
  try {
    let made = 0
    const calls: string[] = []
    const send = async (_: string | URL | Request, init?: RequestInit) => {
      calls.push(init?.method ?? "GET")
      const id = init?.method === "POST" ? `page-${++made}` : "page-1"
      await Bun.sleep(5)
      return Response.json({ page: row(id) }, { status: init?.method === "POST" ? 201 : 200 })
    }
    for (const name of ["a.html", "b.html", "c.html"]) await writeFile(join(home, name), `<title>${name}</title>`)
    const share = (name: string) => sharePageAt(cloud, "session", "account", home, join(home, name), send)
    await Promise.all([share("a.html"), share("b.html")])
    expect(
      readPageBook(home, "account")
        .map((record) => record.id)
        .toSorted(),
    ).toEqual(["page-1", "page-2"])
    calls.length = 0
    await Promise.all([share("c.html"), share("c.html")])
    expect(calls).toEqual(["POST", "PUT"])
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test("a page shared while the list was on its way stays remembered; where sharing is off nothing is listed", async () => {
  const home = await temporary()
  try {
    const file = join(home, "bill.html")
    await writeFile(file, "<title>Bill</title>")
    const post = async () => Response.json({ page: row() }, { status: 201 })
    await pagesFor(cloud, "session", "account", home, async () => {
      await sharePageAt(cloud, "session", "account", home, file, post)
      return Response.json({ pages: [] })
    })
    expect(readPageBook(home, "account")).toHaveLength(1)
    const off = async () => Response.json({ error: "pages_unavailable" }, { status: 503 })
    expect(await pagesFor(cloud, "session", "account", home, off)).toEqual({ pages: [] })
    // A cloud that has no pages yet says 404: nothing is shared there, and nothing is forgotten.
    const older = async () => Response.json({ error: "not_found" }, { status: 404 })
    expect(await pagesFor(cloud, "session", "account", home, older)).toEqual({ pages: [] })
    expect(readPageBook(home, "account")).toHaveLength(1)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test("a title with an odd sign in it stays the title", async () => {
  const home = await temporary()
  try {
    await writeFile(join(home, "a.html"), "<title>A &constructor; B &amp; C</title>")
    expect(await loadHtmlPage(join(home, "a.html"))).toMatchObject({ title: "A &constructor; B & C" })
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test("a page the cloud still lists but this app cannot read stays remembered, and sharing it again keeps its link", async () => {
  const home = await temporary()
  try {
    const file = join(home, "bill.html")
    await writeFile(file, "<title>Bill</title>")
    await sharePageAt(cloud, "session", "account", home, file, async () =>
      Response.json({ page: row() }, { status: 201 }),
    )
    expect(readPageBook(home, "account")).toHaveLength(1)
    const listed = await pagesFor(cloud, "session", "account", home, async () =>
      Response.json({ pages: [{ ...row(), url: "http://made.example.test/page-1" }] }),
    )
    expect(listed.pages).toHaveLength(0)
    expect(readPageBook(home, "account")).toHaveLength(1)
    const calls: string[] = []
    const again = await sharePageAt(cloud, "session", "account", home, file, async (_input, init) => {
      calls.push(init?.method ?? "GET")
      return Response.json({ page: row() })
    })
    expect(calls).toEqual(["PUT"])
    expect(again?.page?.id).toBe("page-1")
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test("a share before the pages route is live says sharing is off, not that the link failed", async () => {
  const home = await temporary()
  try {
    const file = join(home, "bill.html")
    await writeFile(file, "<title>Bill</title>")
    expect(
      await sharePageAt(cloud, "session", "account", home, file, async () => new Response("", { status: 404 })),
    ).toEqual({ page: null, reason: "503" })
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test("a take-back the cloud answers with 404 is not a confirmed take-back", async () => {
  const home = await temporary()
  try {
    const file = join(home, "bill.html")
    await writeFile(file, "<title>Bill</title>")
    await sharePageAt(cloud, "session", "account", home, file, async () =>
      Response.json({ page: row() }, { status: 201 }),
    )
    expect(
      await takeBackPageFrom(
        cloud,
        "session",
        "account",
        home,
        "page-1",
        async () => new Response("", { status: 404 }),
      ),
    ).toEqual({ taken: false })
    expect(readPageBook(home, "account")).toHaveLength(1)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test("a picture's <source> does not keep a picture from this computer", async () => {
  const html = await inlinePage(
    '<picture><source srcset="a.png 1x, b.png 2x"><img src="b.png"></picture>',
    async (path) => (path === "b.png" ? new Uint8Array([3, 4]) : new Uint8Array([1, 2])),
  )
  expect(html).toContain("data:image/png;base64,AwQ=")
  expect(html).not.toContain("srcset")
})

test("a stylesheet's @import comes into the page, under its media query", async () => {
  const files = new Map<string, Uint8Array>([
    ["s.css", new TextEncoder().encode('@import "other.css"; @import url(print.css) print; p{color:blue}')],
    ["other.css", new TextEncoder().encode("b{background:url(c.png)}")],
    ["print.css", new TextEncoder().encode("p{color:black}")],
    ["c.png", new Uint8Array([1, 2])],
  ])
  const html = await inlinePage('<link rel="stylesheet" href="s.css">', async (path) => files.get(path))
  expect(html).not.toContain("@import")
  expect(html).toContain('b{background:url("data:image/png;base64,AQI=")}')
  expect(html).toContain("@media print{p{color:black}}")
})

test("a deferred script is inlined at the end of the body, where it still runs once the page is parsed", async () => {
  const html = await inlinePage('<head><script defer src="a.js"></script></head><body><h1>Hi</h1></body>', async () =>
    new TextEncoder().encode("document.body.dataset.ready = 'yes'"),
  )
  expect(html).not.toContain("defer")
  expect(html.indexOf("document.body.dataset.ready")).toBeGreaterThan(html.indexOf("</head>"))
  expect(html.indexOf("document.body.dataset.ready")).toBeLessThan(html.indexOf("</body>"))
})

test("a page whose module script imports a file beside it is not shared as one page", async () => {
  const home = await temporary()
  try {
    await writeFile(join(home, "b.js"), "export const b = 1")
    await writeFile(join(home, "a.js"), "import './b.js'")
    await writeFile(join(home, "page.html"), '<script type="module" src="a.js"></script>')
    const calls: string[] = []
    const send = async (_input: string | URL | Request, init?: RequestInit) => {
      calls.push(init?.method ?? "GET")
      return Response.json({ page: row() }, { status: 201 })
    }
    expect(await sharePageAt(cloud, "session", "account", home, join(home, "page.html"), send)).toEqual({
      page: null,
      reason: "imports",
    })
    expect(calls).toEqual([])
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test("a redirect is a plain failure, not an offline computer", async () => {
  const home = await temporary()
  try {
    const file = join(home, "bill.html")
    await writeFile(file, "<title>Bill</title>")
    const answer = await sharePageAt(cloud, "session", "account", home, file, async () => {
      const error = new TypeError("fetch failed")
      Object.assign(error, { cause: { message: "unexpected redirect" } })
      throw error
    })
    expect(answer).toEqual({ page: null, reason: "failed" })
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test("a damaged book is put aside whole, and the next share is remembered again", async () => {
  const home = await temporary()
  try {
    const file = join(home, "pages.json")
    await writeFile(file, "{not json")
    await writeFile(join(home, "bill.html"), "<title>Bill</title>")
    const answer = await sharePageAt(cloud, "session", "account", home, join(home, "bill.html"), async () =>
      Response.json({ page: row() }, { status: 201 }),
    )
    expect(answer?.page?.id).toBe("page-1")
    expect(await Bun.file(`${file}.damaged`).text()).toBe("{not json")
    expect(readPageBook(home, "account")).toHaveLength(1)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test("a deferred script goes to the page's own end, not to one written in another script", async () => {
  const html = await inlinePage(
    '<head><script defer src="a.js"></script></head><body><script>w.write("<body></body>")</script><p>Hi</p></body></html>',
    async () => new TextEncoder().encode("ready()"),
  )
  expect(html).toContain('w.write("<body></body>")')
  expect(html).toMatch(/<p>Hi<\/p><script\s*>ready\(\)<\/script><\/body><\/html>$/)
})

test("an @import in a comment stays a comment", async () => {
  const css = '/* @import "old.css"; */ p{color:blue}'
  const html = await inlinePage(`<style>${css}</style>`, async () => new TextEncoder().encode("/* old */ b{color:red}"))
  expect(html).toBe(`<style>${css}</style>`)
})

test("a module that imports a file beside it is seen however it is written; one that needs nothing is shared", async () => {
  const home = await temporary()
  const share = async (script: string) => {
    await writeFile(join(home, "page.html"), `<script type="module">${script}</script>`)
    const answer = await sharePageAt(cloud, "session", "account", home, join(home, "page.html"), async () =>
      Response.json({ page: row() }),
    )
    return answer?.reason ?? "shared"
  }
  try {
    for (const script of [
      'import{a as b}from"./b.js";b()',
      'import"./b.js"',
      "import * as b from '../b.js'",
      "import {\n  a,\n  b,\n} from './b.js'",
      'export*from"./b.js"',
      "const b = await import('./b.js')",
      'import b from "/b.js"',
    ])
      expect([script, await share(script)]).toEqual([script, "imports"])
    for (const script of [
      "const from = './b.js'; show(from)",
      "important('./b.js')",
      'export const a = 1; show("./b.js")',
      "show(import.meta.url, './b.js')",
    ])
      expect([script, await share(script)]).toEqual([script, "shared"])
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test("a page that is itself a link to a file somewhere else is not shared", async () => {
  const home = await temporary()
  try {
    await mkdir(join(home, "private"))
    await writeFile(join(home, "private", "letter.html"), "<title>Private</title>")
    if (process.platform === "win32") return
    await symlink(join(home, "private", "letter.html"), join(home, "page.html"))
    const calls: string[] = []
    const answer = await sharePageAt(
      cloud,
      "session",
      "account",
      home,
      join(home, "page.html"),
      async (_input, init) => {
        calls.push(init?.method ?? "GET")
        return Response.json({ page: row() }, { status: 201 })
      },
    )
    expect(answer).toEqual({ page: null, reason: "unread" })
    expect(calls).toEqual([])
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test("a page reached through a linked folder is not shared; a chat folder that is itself a link is fine", async () => {
  if (process.platform === "win32") return
  const home = await temporary()
  try {
    await mkdir(join(home, "private"))
    await mkdir(join(home, "chat"))
    await writeFile(join(home, "private", "letter.html"), "<title>Private</title>")
    await writeFile(join(home, "chat", "page.html"), "<title>Mine</title>")
    await symlink(join(home, "private"), join(home, "chat", "link"))
    await symlink(join(home, "chat"), join(home, "project"))
    const share = async (path: string, folder: string) => {
      const answer = await sharePageAt(
        cloud,
        "session",
        "account",
        home,
        path,
        async () => Response.json({ page: row() }),
        folder,
      )
      return answer?.reason ?? "shared"
    }
    expect(await share(join(home, "chat", "link", "letter.html"), join(home, "chat"))).toBe("unread")
    expect(await share(join(home, "chat", "page.html"), "")).toBe("unread")
    expect(await share(join(home, "chat", "page.html"), join(home, "chat"))).toBe("shared")
    expect(await share(join(home, "project", "page.html"), join(home, "project"))).toBe("shared")
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test("a picture comes along wherever the page names it: in a style, an svg, a film's poster, the page's own icon", async () => {
  const asked: string[] = []
  const missing: string[] = []
  const html = await inlinePage(
    `<link rel="icon" href="i.png"><div style="background-image:url('hero.png')"></div>` +
      `<p style="background:url(&quot;b.png&quot;)"></p><svg><image href="s.png"/><image xlink:href='x.png'/></svg>` +
      `<video poster="p.png"></video><img src="a&amp;b.png">`,
    async (path) => {
      asked.push(path)
      return new Uint8Array([1])
    },
    { missing: (name) => missing.push(name) },
  )
  expect(asked).toEqual(["i.png", "hero.png", "b.png", "s.png", "x.png", "p.png", "a&b.png"])
  expect(html).not.toMatch(/(?:i|hero|b|s|x|p)\.png/)
  expect(html.match(/data:image\/png;base64,AQ==/g)).toHaveLength(7)
  expect(html).toContain('style="background-image:url(&quot;data:image/png;base64,AQ==&quot;)"')
  expect(missing).toEqual([])
})

test("what does not come along is named: a second page, a film, a lost picture, a file a script loads", async () => {
  const folder = await temporary()
  try {
    await writeFile(
      join(folder, "index.html"),
      `<a href="about.html#us">About</a><a href="index.html">Here</a><a href="#top">Up</a><a href="https://example.test/x.html">Out</a>` +
        `<a href="mailto:a@example.test">Write</a><video src="film.mp4"></video><img src="gone.png"><img src="//cdn.test/a.png">` +
        `<style>b{background:url(lost.png)}</style><script>i.src="late.png"; fetch('data/prices.json'); say("not.here")</script>`,
    )
    await mkdir(join(folder, "data"))
    await writeFile(join(folder, "late.png"), "x")
    await writeFile(join(folder, "data", "prices.json"), "{}")
    const send = async () => Response.json({ page: row() }, { status: 201 })
    const answer = await sharePageAt(cloud, "session", "account", folder, join(folder, "index.html"), send)
    expect(answer?.missing).toEqual(["about.html", "film.mp4", "gone.png", "lost.png", "late.png", "data/prices.json"])

    await writeFile(join(folder, "whole.html"), `<h1>Hi</h1><img src="late.png">`)
    const whole = await sharePageAt(cloud, "session", "account", folder, join(folder, "whole.html"), send)
    expect(whole?.page).toBeTruthy()
    expect(whole?.missing).toBeUndefined()
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
})

test("a script written inside a comment is only words, and the picture after it comes along", async () => {
  const html = await inlinePage(
    `<!-- <script src="old.js"> --><img src="a.png"><script>let a = "<img src='b.png'>"</script>`,
    async () => new Uint8Array([1]),
  )
  expect(html).toBe(
    `<!-- <script src="old.js"> --><img src="data:image/png;base64,AQ=="><script>let a = "<img src='b.png'>"</script>`,
  )
})

test("a page that breaks off never holds up the engine", async () => {
  for (const piece of ["<script ", "<script>", '<img a="', "<style>", "<!--", "<a href='", "<title>"]) {
    const page = piece.repeat(200_000)
    const began = performance.now()
    expect(await inlinePage(page, async () => undefined)).toBe(page)
    expect(performance.now() - began).toBeLessThan(1_500)
  }
})

test("a picture the cloud cannot check stays out and is named, whatever its ending says; a lost icon is not", async () => {
  const files: Record<string, string> = {
    "photo.png": "\0\0\0\x20ftypavif",
    "old.png": "BM\x01\0\0\0",
    "logo.svg": `<!DOCTYPE svg [<!ENTITY ns "x">]><svg/>`,
    "wide.svg": "\xff\xfe<\0s\0v\0g\0",
    "good.svg": "<svg/>",
  }
  const missing: string[] = []
  const page =
    `<link rel="icon" href="favicon.ico"><link rel="icon" href="gone.png"><img src="photo.png"><img src="old.png">` +
    `<img src="logo.svg"><img src="wide.svg"><img src="new.avif"><style>b{background:url(photo.png)}</style>`
  const html = await inlinePage(
    page + `<img src="good.svg">`,
    (path) => (path in files ? new Uint8Array(Buffer.from(files[path]!, "latin1")) : undefined),
    { missing: (name) => missing.push(name) },
  )
  expect(html).toBe(page + `<img src="data:image/svg+xml;base64,${btoa("<svg/>")}">`)
  expect(missing).toEqual(["photo.png", "old.png", "logo.svg", "wide.svg", "new.avif", "photo.png"])
})

/** A page and the files beside it, as they go out: the page, and what is told as missing. */
const goesOut = async (page: string, files: Record<string, string> = {}) => {
  const missing: string[] = []
  const html = await inlinePage(
    page,
    (path) => (path in files ? new Uint8Array(Buffer.from(files[path]!)) : undefined),
    { missing: (name) => missing.push(name) },
  )
  return { html, missing }
}

test("a base tag without an address stops nothing; under a folder the names are told, under another address not", async () => {
  const files = { "a.svg": "<svg/>" }
  const picture = `src="data:image/svg+xml;base64,${btoa("<svg/>")}"`

  expect(await goesOut(`<base target="_blank"><img src="a.svg">`, files)).toEqual({
    html: `<base target="_blank"><img ${picture}>`,
    missing: [],
  })
  for (const here of ["", "./"]) expect((await goesOut(`<base href="${here}"><img src="a.svg">`, files)).html).toContain(picture)
  const beside = `<base href="files/"><img src="a.svg"><style>@import "s.css";</style>`
  expect(await goesOut(beside, files)).toEqual({ html: beside, missing: ["a.svg", "s.css"] })
  const far = `<base href="https://example.test/"><img src="a.svg">`
  expect(await goesOut(far, files)).toEqual({ html: far, missing: [] })
})

test("an @import without url() that cannot come along is told, and one into a layer comes along", async () => {
  const files = { "b.css": "p{color:red}" }

  for (const css of [`@import "../base.css";`, `@import "../last.css"`, `@import "b.css" supports(display:grid);`, `@import "gone.css" layer(x);`])
    expect((await goesOut(`<style>${css}</style>`, files)).missing).toEqual([css.split('"')[1]!])

  for (const [css, out] of [
    [`@import "b.css"`, "p{color:red}"],
    [`@import "b.css" layer(x);`, "@layer x{p{color:red}}"],
    [`@import url(b.css) layer print;`, "@media print{@layer {p{color:red}}}"],
  ])
    expect(await goesOut(`<style>${css}</style>`, files)).toEqual({ html: `<style>${out}</style>`, missing: [] })
  expect((await goesOut(`<style>@import "https://example.test/x.css";</style>`)).missing).toEqual([])
})

test("a word like an attribute inside another one's value is no attribute", async () => {
  const { html } = await goesOut(`<img alt="write src=x here" src="a.svg" title="a srcset=y b">`, { "a.svg": "<svg/>" })
  expect(html).toBe(
    `<img alt="write src=x here" src="data:image/svg+xml;base64,${btoa("<svg/>")}" title="a srcset=y b">`,
  )
})

test("a drawing taken out of another file and a picture named in image-set() are told", async () => {
  expect((await goesOut(`<svg><use href="icons.svg#a"/><use href="#here"/></svg>`)).missing).toEqual(["icons.svg"])
  expect(
    (await goesOut(`<style>b{background:image-set("a.png" 1x, url(b.png) 2x, "c.avif" type("image/avif"))}</style>`))
      .missing,
  ).toEqual(["a.png", "c.avif", "b.png"])
})

test("a style that breaks off never holds up the engine", async () => {
  for (const piece of ["url(", "/* ", '@import "x" ', "image-set("]) {
    const page = `<style>${piece.repeat(80_000)}</style>`
    const began = performance.now()
    await inlinePage(page, () => undefined)
    expect(performance.now() - began).toBeLessThan(1_500)
  }
})

test("what a style two folders down lacks is told, never taken from the folder above", async () => {
  const files = { "css/s.css": `@import "in/t.css";`, "css/in/t.css": "b{background:url(x.svg)}", "css/x.svg": "<svg/>" }
  expect(await goesOut(`<link rel="stylesheet" href="css/s.css">`, files)).toEqual({
    html: "<style>b{background:url(x.svg)}</style>",
    missing: ["x.svg"],
  })
})

test("the words of a title are no attributes of its tag", async () => {
  const page = `<title>style="background:url(a.svg)"</title><textarea>style='background:url(a.svg)'</textarea>`
  expect(await goesOut(page, { "a.svg": "<svg/>" })).toEqual({ html: page, missing: [] })
})
