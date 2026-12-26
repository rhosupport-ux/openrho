import { describe, expect, test } from "bun:test"
import { readPasswords } from "./csv"
import { createPasswordStore, passwordSite } from "./store"
import { createTestPasswords as setup, testSafe as safe } from "./test-store"

const anna = { site: "https://shop.example", path: "/login", username: "anna", password: "Sommer-1!" }

describe("where a password may be saved and filled", () => {
  test("https, or this computer itself, and nothing else", () => {
    expect(passwordSite("https://shop.example/login?next=/a#b")).toBe("https://shop.example")
    expect(passwordSite("http://localhost:3000/login")).toBe("http://localhost:3000")

    for (const address of ["http://shop.example/", "file:///etc/passwd", "chrome-extension://abc/x.html", "https://a:b@shop.example/", "about:blank", "", "http://localhost.evil.example/", "http://127.0.0.1.evil.example/"])
      expect(passwordSite(address)).toBeUndefined()
  })
})

describe("the store", () => {
  test("keeps a sign-in over a restart, and no password can be read in the file or in the state", async () => {
    const { store, disk } = setup()
    await store.save(anna)
    expect(new TextDecoder().decode(disk.value)).not.toContain("Sommer")
    expect(new TextDecoder().decode(disk.value)).not.toContain("anna")
    expect(JSON.stringify(store.state())).not.toContain("Sommer")

    const next = setup({}, disk).store
    await next.prepare()
    expect(next.state().items).toEqual([{ id: expect.any(String), site: anna.site, username: "anna", agent: false }])
    expect(await next.open(next.state().items[0]!.id)).toEqual({ site: anna.site, address: "https://shop.example/login", username: "anna", password: anna.password })
  })

  test("asks for the agent by default, and a site's yes stays with its sign-in when the password changes", async () => {
    const { store } = setup()
    await store.save(anna)
    expect(store.state().agent).toBe("ask")
    await store.allow(store.state().items[0]!.id, true)
    expect(await store.weigh({ ...anna, password: "Winter-2!" })).toBe("changed")
    await store.save({ ...anna, password: "Winter-2!" })
    expect(store.state().items).toHaveLength(1)
    expect(store.state().items[0]!.agent).toBe(true)
    expect(await store.weigh({ ...anna, password: "Winter-2!" })).toBe("known")
    // A page that remembers the name sends the password alone.
    expect(await store.weigh({ ...anna, username: "", password: "Winter-2!" })).toBe("known")
    expect(await store.weigh({ ...anna, username: "", password: "Another-3!" })).toBe("new")
  })

  test("another site never gets it: not a lookalike, not a subdomain, not http, not another port", async () => {
    const { store } = setup()
    await store.save(anna)

    for (const site of ["https://shop.example.evil.example", "https://www.shop.example", "http://shop.example", "https://shop.example:8443", "https://xn--shp-qna.example"])
      expect(store.on(site)).toEqual([])
  })

  test("the agent is offered the sign-in of the same domain, with the site it belongs to", async () => {
    const { store } = setup()
    await store.save({ ...anna, site: "https://accounts.shop.example" })
    expect(store.near("https://mail.shop.example")).toMatchObject([{ site: "https://accounts.shop.example" }])
    expect(store.near("https://other.example")).toEqual([])
    // Another port is another service, and it would get the same cookies.
    expect(store.near("https://accounts.shop.example:8443")).toEqual([])
    expect(store.near("https://mail.shop.example:8443")).toEqual([])
    await store.save({ ...anna, site: "https://alice.github.io" })
    expect(store.near("https://bob.github.io")).toEqual([])
    // A password of a program on this computer is the person's alone: the pane still has it, the agent never does.
    await store.save({ ...anna, site: "http://localhost:3000" })
    expect(store.on("http://localhost:3000")).toMatchObject([{ site: "http://localhost:3000", username: "anna" }])
    expect(store.near("http://localhost:3000")).toEqual([])

    for (const site of ["https://localhost:3000", "https://127.0.0.1:3000", "https://[::1]:3000", "https://app.localhost"]) {
      await store.save({ ...anna, site })
      expect(store.on(site)).toHaveLength(1)
      expect(store.near(site)).toEqual([])
    }

    expect(store.near("https://localhost.elsewhere.example")).toEqual([])
    await store.save({ ...anna, site: "https://localhost.elsewhere.example" })
    expect(store.near("https://localhost.elsewhere.example")).toHaveLength(1)
  })

  test("stays silent where the person said never, and asks again when told to", async () => {
    const { store } = setup()
    await store.hush(anna.site)
    expect(await store.weigh(anna)).toBe("quiet")
    await store.ask()
    expect(await store.weigh(anna)).toBe("new")
    await store.settings({ offer: false })
    expect(await store.weigh(anna)).toBe("quiet")
  })

  test("without a safe nothing is written", async () => {
    const { store, seen } = setup({ available: async () => false })
    await store.prepare()
    expect(store.state().safe).toBe("missing")
    await expect(store.save(anna)).rejects.toThrow()
    expect(await store.weigh(anna)).toBe("quiet")
    expect(seen.writes).toBe(0)
  })

  test("a file the safe cannot open is left as it is until the person deletes it", async () => {
    const disk = { value: new Uint8Array([1, 2, 3]) }
    const { store } = setup({}, disk)
    await store.prepare()
    expect(store.state().safe).toBe("locked")
    await expect(store.save(anna)).rejects.toThrow()
    expect(disk.value).toEqual(new Uint8Array([1, 2, 3]))
    await store.clear()
    expect(store.state().safe).toBe("ready")
    await store.save(anna)
    expect(store.state().items).toHaveLength(1)
  })

  test("two changes at once both stay, and a write that fails changes nothing", async () => {
    const { store } = setup()
    await Promise.all([store.save(anna), store.save({ ...anna, username: "ben" })])
    expect(store.state().items.map((item) => item.username)).toEqual(["anna", "ben"])

    const broken = createPasswordStore({ safe, passkeysHere: false, changed: () => undefined, file: { read: async () => undefined, write: async () => Promise.reject(new Error("full")), remove: async () => undefined } })
    await expect(broken.save(anna)).rejects.toThrow("full")
    expect(broken.state().items).toEqual([])
  })

  test("delete means delete", async () => {
    const { store, disk } = setup()
    await store.save(anna)
    await store.settings({ agent: "never" })
    await store.hush("https://news.example")
    await store.clear()
    // The sites never to ask about are a choice, not a sign-in: they stay, and "Ask again" beside them ends it.
    expect(store.state()).toMatchObject({ items: [], agent: "never", quiet: 1 })
    const next = setup({}, disk).store
    await next.prepare()
    expect(next.state()).toMatchObject({ items: [], agent: "never", quiet: 1 })
  })
})

describe("a password file", () => {
  test("from Chrome, Firefox, Bitwarden and 1Password", () => {
    const files = [
      "name,url,username,password,note\nshop.example,https://shop.example/login,anna,Sommer-1!,",
      '"url","username","password","httpRealm"\r\n"https://shop.example/login","anna","Sommer-1!",""\r\n',
      "folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\n,,login,Shop,,,0,\"https://shop.example/login,https://www.shop.example\",anna,Sommer-1!,",
      "\ufeffTitle,Url,Username,Password\nShop,https://shop.example/login,anna,Sommer-1!\n",
    ]

    for (const file of files) expect(readPasswords(file)).toEqual({ found: [anna], skipped: 0 })
  })

  test("quotes, commas and line breaks in a password stay", () => {
    expect(readPasswords('url,username,password\nhttps://a.example/,x,"a,""b""\nc"')?.found[0]?.password).toBe('a,"b"\nc')
  })

  test("skips what has no safe address, and is no password file without the columns", () => {
    expect(readPasswords("url,username,password\nhttp://a.example/,x,y\nandroid://x@app,x,y\nhttps://b.example,x,")).toEqual({ found: [], skipped: 3 })
    expect(readPasswords("a,b,c\n1,2,3")).toBeUndefined()
    expect(readPasswords("")).toBeUndefined()
  })
})

describe("what the attack on saved passwords found", () => {
  test("a file whose safe does not answer is locked, and can be deleted", async () => {
    const disk = { value: new Uint8Array([1, 2, 3]) } satisfies { value?: Uint8Array }
    const { store } = setup({ available: async () => false }, disk)
    await store.prepare()
    expect(store.state().safe).toBe("locked")
    await store.clear()
    expect(disk.value).toBeUndefined()
    // The safe still does not work here, so nothing may be sealed with it.
    expect(store.state().safe).toBe("missing")
    expect(store.save(anna)).rejects.toThrow("unavailable")
  })

  test("one too short to be hidden from an agent is not kept, whichever way it comes", async () => {
    const { store } = setup()
    const short = { ...anna, password: "1234" }
    await store.prepare()
    expect(await store.weigh(short)).toBe("quiet")
    expect(store.save(short)).rejects.toThrow("short")
    expect(await store.add([short, { ...anna, username: "ben" }])).toBe(1)
    expect(readPasswords("url,username,password\nhttps://a.example/,x,12345\nhttps://a.example/,y,123456")).toMatchObject({ found: [{ username: "y" }], skipped: 1 })
  })

  test("a password file keeps no address too long to open, and ends", () => {
    const head = "url,username,password\n"
    expect(readPasswords(`${head}https://shop.example/${"a".repeat(5_000)},anna,Sommer-1!`)).toEqual({ found: [], skipped: 1 })
    const many = Array.from({ length: 10_001 }, (_, index) => `https://site${index}.example,u,Sommer-1!`).join("\n")
    expect(readPasswords(head + many)).toMatchObject({ skipped: 1 })
  })
})
