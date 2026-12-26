import { expect, test } from "bun:test"
import { createYourApps } from "./your-apps-live"
import { yourApps, type Answer, type YourApp } from "./your-apps-model"

const [gmail, calendar] = yourApps

if (!gmail || !calendar) throw new Error("the apps are missing")

const url = "https://connect.composio.dev/link/1"

/** A connector with these apps connected. Starting one gives a page; the test says yes by adding it to `connected`. */
function setup(input: { connected?: string[]; joined?: boolean; refuse?: boolean; apps?: YourApp[] } = {}) {
  const connected = new Set(input.connected)
  const looked: string[][] = []
  const started: string[] = []
  const opened: string[] = []
  const connector = { joined: input.joined ?? true }
  const steps: string[] = []

  const live = createYourApps({
    apps: input.apps ?? yourApps,
    joined: () => connector.joined,
    join: async () => {
      connector.joined = true

      return true
    },
    ask: async (slugs, start) => {
      if (!start) {
        looked.push([...slugs])

        return slugs.map((app): Answer => ({ app, status: connected.has(app) ? "active" : "none" }))
      }

      started.push(...slugs)

      return slugs.map((app): Answer => (input.refuse ? { app, status: "failed" } : { app, status: "initiated", url }))
    },
    open: (link) => opened.push(link),
    note: (app, step) => steps.push(`${app}: ${step}`),
  })

  return { live, steps, connected, looked, started, opened, connector }
}

test("opening the page only looks: it never starts a connection", async () => {
  const page = setup({ connected: ["googlecalendar"] })

  await page.live.refresh()
  expect(page.started).toEqual([])
  expect(page.live.state(gmail)).toBe("off")
  expect(page.live.state(calendar)).toBe("connected")
  expect(page.looked).toEqual([yourApps.map((app) => app.slug)])
})

test("connecting opens the app's page, waits, and is Connected only after the connector says so", async () => {
  const page = setup({ joined: false })

  await page.live.connect(gmail)
  expect(page.started).toEqual(["gmail"])
  expect(page.opened).toEqual([url])
  expect(page.live.state(gmail)).toBe("waiting")

  await page.live.returned()
  expect(page.live.state(gmail)).toBe("unfinished")
  await page.live.reopen(gmail)
  expect(page.opened).toEqual([url, url])
  expect(page.live.state(gmail)).toBe("waiting")

  page.connected.add("gmail")
  await page.live.returned()
  expect(page.live.state(gmail)).toBe("connected")
  expect(page.started).toEqual(["gmail"])

  // Nothing is open any more, but coming back still looks at every app, so one connected elsewhere is noticed.
  const before = page.looked.length

  await page.live.returned()
  expect(page.looked).toHaveLength(before + 1)
  expect(page.looked.at(-1)).toEqual(yourApps.map((app) => app.slug))
})

test("an app connected elsewhere already is Connected at once, with nothing started", async () => {
  const page = setup({ connected: ["gmail"] })

  await page.live.connect(gmail)
  expect(page.started).toEqual([])
  expect(page.opened).toEqual([])
  expect(page.live.state(gmail)).toBe("connected")
})

test("a connection that is turned down says so", async () => {
  const page = setup({ refuse: true })

  await page.live.connect(gmail)
  expect(page.live.state(gmail)).toBe("refused")
  expect(page.opened).toEqual([])
})

test("without the connector's sign-in nothing is asked; when it lands the clicked app goes on, once", async () => {
  const page = setup({ joined: false })

  page.live.connector.join = async () => true

  await page.live.connect(gmail)
  expect(page.looked).toEqual([])
  expect(page.live.state(gmail)).toBe("joining")
  expect(page.live.state(calendar)).toBe("off")

  page.connector.joined = true
  await page.live.joined()
  await page.live.joined()
  expect(page.started).toEqual(["gmail"])
})

test("disconnecting is done on the connector's page; back here the card says what is true and starts nothing", async () => {
  const page = setup({ connected: ["gmail"] })

  await page.live.refresh()
  page.live.disconnect(gmail)
  expect(page.opened).toEqual(["https://dashboard.composio.dev/"])

  await page.live.returned()
  expect(page.live.state(gmail)).toBe("connected")

  page.connected.delete("gmail")
  await page.live.returned()
  expect(page.live.state(gmail)).toBe("off")
  expect(page.started).toEqual([])
})

test("two quick clicks start one connection, and the card says the page is opening", async () => {
  const page = setup()
  const first = page.live.connect(gmail)

  expect(page.live.state(gmail)).toBe("opening")
  await Promise.all([first, page.live.connect(gmail)])
  expect(page.started).toEqual(["gmail"])
  expect(page.opened).toEqual([url])
  expect(page.live.state(gmail)).toBe("waiting")
})

test("a sign-in at the connector that never opened, or was given up, leaves nothing waiting", async () => {
  const page = setup({ joined: false })

  page.live.connector.join = async () => false
  await page.live.connect(gmail)
  expect(page.live.state(gmail)).toBe("off")

  page.live.connector.join = async () => true
  await page.live.connect(gmail)
  page.live.cancel(gmail)
  expect(page.live.state(gmail)).toBe("off")

  // It lands after all: nobody asked for the app any more.
  page.connector.joined = true
  await page.live.joined()
  expect(page.started).toEqual([])
  expect(page.opened).toEqual([])
})

test("back from the connector without a sign-in the card offers to finish, and a late sign-in still goes on", async () => {
  const page = setup({ joined: false })
  let asked = 0

  page.live.connector.join = async () => {
    asked++

    return true
  }

  await page.live.connect(gmail)
  // Focus comes back more than once; it is said once.
  await page.live.returned()
  await page.live.returned()
  expect(page.live.state(gmail)).toBe("unfinished")
  expect(page.steps).toEqual(["gmail: sign-in opened", "gmail: came back without a sign-in"])

  await page.live.reopen(gmail)
  expect(asked).toBe(2)
  expect(page.live.state(gmail)).toBe("joining")

  // Three minutes later.
  await page.live.returned()
  page.connector.joined = true
  await page.live.joined()
  expect(page.live.state(gmail)).toBe("waiting")
  expect(page.opened).toEqual([url])
})

test("a page that never comes is said, and nothing is waited for", async () => {
  // SAFETY: both are hand-written Answer rows: none at all, and one that says no page came.
  for (const answer of [[], [{ app: "gmail", status: "none" }]] as Answer[][]) {
    const page = setup()

    page.live.connector.ask = async (_slugs, start) => (start ? answer : [])
    await expect(page.live.connect(gmail)).rejects.toThrow()
    expect(page.live.state(gmail)).toBe("off")
    expect(page.steps).toEqual(["gmail: no page came"])
  }
})

test("the app was closed meanwhile: opening it again shows what is true", async () => {
  const before = setup()

  await before.live.connect(gmail)
  const yes = setup({ connected: ["gmail"] })
  const no = setup()

  await yes.live.refresh()
  await no.live.refresh()
  expect(yes.live.state(gmail)).toBe("connected")
  expect(no.live.state(gmail)).toBe("off")
})

test("coming back notices an app connected in another window", async () => {
  const page = setup()

  await page.live.returned()
  expect(page.live.state(gmail)).toBe("off")

  page.connected.add("gmail")
  await page.live.returned()
  expect(page.live.state(gmail)).toBe("connected")
})

test("a full refresh clears an app the connector no longer speaks of", async () => {
  const page = setup({ connected: ["gmail"] })

  await page.live.refresh()
  expect(page.live.state(gmail)).toBe("connected")

  // The search says nothing about Gmail any more, as after a disconnect at the connector.
  page.live.connector.ask = async () => []
  await page.live.refresh()
  expect(page.live.state(gmail)).toBe("off")
  expect(page.steps).toEqual(["gmail: disconnected"])
})

test("a full refresh keeps a page that is still open", async () => {
  const page = setup()

  await page.live.connect(gmail)
  page.live.connector.ask = async () => []
  await page.live.refresh()
  expect(page.live.state(gmail)).toBe("waiting")
})

test("a slow look from before the page opened does not call that page left", async () => {
  const held = Promise.withResolvers<void>()
  const steps: string[] = []
  const connector = { joined: false }

  const live = createYourApps({
    apps: yourApps,
    joined: () => connector.joined,
    join: async () => true,
    ask: async (slugs, start) => {
      if (start) return slugs.map((app): Answer => ({ app, status: "initiated", url }))

      if (slugs.length > 1) await held.promise

      return slugs.map((app): Answer => ({ app, status: "none" }))
    },
    open: () => {},
    note: (app, step) => steps.push(`${app}: ${step}`),
  })

  await live.connect(gmail)
  // The sign-in lands: the Marketplace looks at every app and goes on with the clicked one at the same time.
  connector.joined = true
  const slow = live.refresh()
  await live.joined()
  held.resolve()
  await slow
  expect(live.state(gmail)).toBe("waiting")
  expect(steps).not.toContain("gmail: came back without a yes")
  // A look from after it is about that page.
  await live.returned()
  expect(live.state(gmail)).toBe("unfinished")
})

test("a slow look from before the click does not take away an app found connected since", async () => {
  const held = Promise.withResolvers<void>()

  const live = createYourApps({
    apps: yourApps,
    joined: () => true,
    join: async () => true,
    ask: async (slugs) => {
      if (slugs.length === 1) return [{ app: gmail.slug, status: "active" }]
      await held.promise

      return slugs.map((app): Answer => ({ app, status: "none" }))
    },
    open: () => {},
  })

  const slow = live.refresh()
  await live.connect(gmail)
  held.resolve()
  await slow
  expect(live.state(gmail)).toBe("connected")
})

test("the log has every step, and never an address", async () => {
  const page = setup({ joined: false })

  await page.live.connect(gmail)
  await page.live.returned()
  page.connected.add("gmail")
  await page.live.returned()
  page.live.disconnect(gmail)
  page.connected.delete("gmail")
  await page.live.returned()
  expect(page.steps).toEqual([
    "gmail: sign-in opened",
    "gmail: page opened",
    "gmail: came back without a yes",
    "gmail: connected",
    "gmail: disconnect page opened",
    "gmail: disconnected",
  ])
  expect(page.steps.join()).not.toMatch(/http|composio\.dev/)
})

test("an engine out of reach says nothing about the apps, so a connected one stays", async () => {
  const page = setup({ connected: ["gmail"] })

  await page.live.refresh()
  page.live.connector.ask = async () => undefined
  await page.live.returned()
  expect(page.live.state(gmail)).toBe("connected")
})

test("a card in a chat asks about its own app only", async () => {
  const page = setup({ apps: [gmail] })

  await page.live.refresh()
  await page.live.returned()
  expect(page.looked).toEqual([["gmail"], ["gmail"]])
})

test("a look nobody waits for fails in silence; with a page open it is said", async () => {
  const page = setup()
  const fails = async () => Promise.reject(new Error("offline"))
  const { ask } = page.live.connector

  page.live.connector.ask = fails
  await page.live.returned()
  page.live.connector.ask = ask
  await page.live.connect(gmail)
  page.live.connector.ask = fails
  await expect(page.live.returned()).rejects.toThrow("offline")
})

test("with the connector removed or signed out, no app is called Connected", async () => {
  const page = setup({ connected: ["gmail"] })

  await page.live.refresh()
  expect(page.live.state(gmail)).toBe("connected")

  page.connector.joined = false
  await page.live.returned()
  expect(page.live.state(gmail)).toBe("off")
})
