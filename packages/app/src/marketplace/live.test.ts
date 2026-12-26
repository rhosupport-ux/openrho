import { ClientError } from "@openrho/client"
import type { ConfigEntry, McpServer } from "@openrho/client/promise"
import { expect, mock, test } from "bun:test"
import { createRoot } from "solid-js"
import { catalog, serverName } from "@/marketplace/catalog"
import { connector, families, familiesPatch, hostedApp } from "@/marketplace/plugins-model"
import { stateOf } from "@/openrho/market/plugin-facts"
import { yourConnectors } from "@/openrho/market/yours"

const at = (path: string) => new URL("../" + path, import.meta.url).pathname

type Document = Extract<ConfigEntry, { type: "document" }>

type Servers = NonNullable<NonNullable<Document["info"]["mcp"]>["servers"]>

type ServerConfig = Servers[string]

type Patch = {
  mcp?: { servers?: Record<string, ServerConfig | boolean | null> }
  permissions?: NonNullable<Document["info"]["permissions"]>
}

const saved: Document[] = [
  { type: "document", writable: true, path: "/work/openrho.json", info: { mcp: { servers: {} }, permissions: [] } },
]

let entries: McpServer[] = []

let credentials: string[] = []

let saveFails = true

let failure: Error = new Error("save failed")

// A save that is still going: it ends when the test lets it.
let held: Promise<void> | undefined

// A settings file whose write is refused, as a read-only project file is.
let refusedPath: string | undefined

const sdk = {
  connection: { status: () => "connected" },
  api: {
    config: { get: async () => saved },
    mcp: { list: async () => ({ data: entries }) },
    integration: {
      get: async () => ({
        data: {
          connections: entries.some((entry) => entry.integrationID) ? [{ type: "credential", id: "cred_notion" }] : [],
        },
      }),
    },
    credential: {
      remove: async (input: { credentialID: string }) => {
        credentials.push(input.credentialID)

        return {}
      },
    },
    experimental: {
      config: {
        takeOut: async (input: { path: string; kind: string; id: string }) => {
          if (input.path === refusedPath) throw new ClientError("UnexpectedStatus", { detail: "503" })
          const document = saved.find((entry) => entry.path === input.path)
          const servers = document?.info.mcp?.servers

          if (!document || !servers?.[input.id]) throw new Error(`${input.id} is not in ${input.path}`)

          delete servers[input.id]
          // The server reads its settings again: a connector taken out of them is gone from its list too.
          entries = entries.filter((entry) => entry.name !== input.id)

          return { copy: `${input.path}.bak` }
        },
        save: async (input: { entry: { kind: "connector"; id: string; config: ServerConfig } }) => {
          const { id, config } = input.entry
          const info = saved[0].info
          // As the real save does: an "off" from Connectors' Toggle is lifted when the connector is added again.
          info.policies = (info.policies ?? []).filter(
            (rule) => !(rule.action === "mcp.use" && rule.resource === id),
          )
          const unchanged = JSON.stringify(info.mcp?.servers?.[id]) === JSON.stringify(config)
          info.mcp = { servers: { ...(info.mcp?.servers ?? {}), [id]: config } }

          // As the real server does: a connector whose settings did not change is left as it is, failed or not.
          if (unchanged && entries.some((entry) => entry.name === id)) return
          entries = [
            ...entries.filter((entry) => entry.name !== id),
            { name: id, status: { status: "connected" }, tools: 3 },
          ]
        },
        update: async (patch: Patch) => {
          await held

          if (saveFails) throw failure

          const info = saved[0].info
          const servers = patch.mcp?.servers ?? {}
          info.mcp = { servers: { ...(info.mcp?.servers ?? {}) } }

          for (const [name, value] of Object.entries(servers)) {
            if (value === null) {
              delete info.mcp.servers![name]
              continue
            }

            if (value === true || value === false) {
              info.policies = (info.policies ?? []).filter(
                (rule) => !(rule.action === "mcp.use" && rule.resource === name),
              )

              if (!value) info.policies.push({ action: "mcp.use", resource: name, effect: "deny" })
              continue
            }

            info.mcp.servers![name] = value
          }

          if (patch.permissions) info.permissions = [...(info.permissions ?? []), ...patch.permissions]
          entries = [
            ...entries.filter((entry) => entry.name !== "rhobear"),
            { name: "rhobear", status: { status: "connected" }, tools: 1 },
          ]
        },
      },
      mcp: {
        add: async (input: { server: string }) => {
          if (!entries.some((entry) => entry.name === input.server))
            entries = [...entries, { name: input.server, status: { status: "disabled" } }]
        },
        connect: async (input: { server: string }) => {
          entries = entries.map((entry) =>
            entry.name === input.server ? { ...entry, status: { status: "connected" } } : entry,
          )
        },
        remove: async (input: { server: string }) => {
          entries = entries.filter((entry) => entry.name !== input.server)
        },
      },
    },
  },
}

const data = {
  location: {
    default: () => ({ directory: "/work" }),
    config: { invalidate: () => {} },
    mcp: {
      server: { list: () => entries, sync: async () => {}, invalidate: () => {} },
      resource: { sync: async () => {}, invalidate: () => {} },
    },
  },
}

const client = await import(at("runtime/server/client.tsx"))

const current = await import(at("runtime/server/current.tsx"))

const mcp = await import(at("providers/connect/mcp.tsx"))

const integrations = await import(at("providers/catalog/integrations.ts"))

const platform = await import(at("runtime/platform/platform.tsx"))

// Registered from a call, not at the top level: Bun hoists a top-level mock above the real modules it spreads.
function mocks() {
  mock.module(at("runtime/platform/platform.tsx"), () => ({
    ...platform,
    usePlatform: () => ({ openExternal: () => {} }),
  }))
  mock.module(at("runtime/server/client.tsx"), () => ({ ...client, useServerSDK: () => sdk }))
  mock.module(at("runtime/server/current.tsx"), () => ({ ...current, useData: () => data }))
  mock.module(at("providers/connect/mcp.tsx"), () => ({
    ...mcp,
    useMcpController: () => ({ controller: () => ({ toggle: async () => true }) }),
  }))
  mock.module(at("providers/catalog/integrations.ts"), () => ({
    ...integrations,
    useIntegrations: () => ({ list: () => [] }),
  }))
}

mocks()

const { createPlugins } = await import(at("marketplace/live.tsx"))

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

test("a failed change is dropped when its page is left, and the same change can be run again", async () => {
  let market!: ReturnType<typeof createPlugins>

  const dispose = createRoot((stop) => {
    market = createPlugins("market")

    return stop
  })

  try {
    await tick()
    await tick()
    expect(market.runtime.ready()).toBe(true)

    const imagine = families.find((item) => item.id === "imagine")!
    await market.runtime.addFamily(imagine)
    expect(market.runtime.error()).toBe("save failed")
    expect(market.runtime.family(imagine)).toBe("off")

    // What a page does when it is left: the words go, the settings do not change.
    market.runtime.clearError()
    expect(market.runtime.error()).toBeUndefined()
    expect(market.runtime.family(imagine)).toBe("off")

    // What the banner's Try again does: the same change, once it can be kept.
    saveFails = false
    await market.runtime.addFamily(imagine)
    expect(market.runtime.error()).toBeUndefined()
    expect(market.runtime.family(imagine)).toBe("connected")
  } finally {
    dispose()
  }
})

const opened = async () => {
  let market!: ReturnType<typeof createPlugins>

  const dispose = createRoot((stop) => {
    market = createPlugins("market")

    return stop
  })

  await tick()
  await tick()

  return { market, dispose }
}

const family = (id: string) => families.find((item) => item.id === id)!

// The connector is there from the test above, so the settings could be blamed for anything that did not happen.
test("a save that fails says so in plain words, and not as something the project's settings did", async () => {
  const { market, dispose } = await opened()

  try {
    saveFails = true
    failure = new ClientError("UnexpectedStatus", { detail: "500" })
    await market.runtime.addFamily(family("search"))
    expect(market.runtime.error()).toBe("That didn’t go through. Try again.")

    failure = new Error("This name is taken.")
    await market.runtime.addFamily(family("search"))
    expect(market.runtime.error()).toBe("This name is taken.")
  } finally {
    saveFails = false
    dispose()
  }
})

test("a change asked for while another is still going says so instead of doing nothing", async () => {
  const { market, dispose } = await opened()
  let release!: () => void

  held = new Promise<void>((resolve) => (release = resolve))

  try {
    const first = market.runtime.addFamily(family("vision"))
    await tick()
    await market.runtime.addFamily(family("voice"))
    expect(market.runtime.error()).toBe("Another change is still being made here. Try again when it is done.")
    release()
    await first
  } finally {
    held = undefined
    dispose()
  }
})

const notion = () => {
  const listing = catalog.find((item) => item.id === "notion")!

  return { listing, app: hostedApp(listing) }
}

// A settings file that is not the one OpenRho writes, as a project's openrho.json is; without a path, one no
// settings write can reach.
const projectDocument = (path: string | undefined): Document => {
  const { app } = notion()

  return {
    type: "document",
    writable: false,
    path,
    info: { mcp: { servers: { [app.server]: { type: "remote", url: app.url } } }, permissions: [] },
  }
}

test("Remove on a hosted connector another settings file defines takes it off, and its sign-in with it", async () => {
  const { app } = notion()
  const project = projectDocument("/work/project/openrho.json")

  saved.push(project)
  entries = [{ name: app.server, status: { status: "connected" }, integrationID: "int_notion", tools: 4 }]
  credentials = []
  saveFails = false

  const { market, dispose } = await opened()

  try {
    expect(market.runtime.state(app)).toBe("connected")

    await market.runtime.remove(app)

    expect(market.runtime.error()).toBeUndefined()
    expect(market.runtime.state(app)).toBe("off")
    expect(project.info.mcp?.servers?.[app.server]).toBeUndefined()
    // The connector is gone, so its token must not be left behind.
    expect(credentials).toEqual(["cred_notion"])
  } finally {
    dispose()
    saved.pop()
    entries = []
    credentials = []
  }
})

test("Remove of the last family keeps its sign-in when a project's settings keep the connector", async () => {
  const imagine = family("imagine")
  const rules = familiesPatch([imagine]).permissions
  const server = { type: "remote" as const, url: connector.url }

  const project: Document = {
    type: "document",
    writable: false,
    path: "/work/project/openrho.json",
    info: { mcp: { servers: { [connector.server]: server } }, permissions: rules },
  }

  saved[0].info = { mcp: { servers: { [connector.server]: server } }, permissions: rules }
  saved.push(project)
  entries = [{ name: connector.server, status: { status: "connected" }, integrationID: "int_rhobear", tools: 1 }]
  credentials = []
  saveFails = false

  const { market, dispose } = await opened()

  try {
    expect(market.runtime.family(imagine)).toBe("connected")

    await market.runtime.removeFamily(imagine)

    // The project's settings keep it on, so the page says so and its sign-in stays.
    expect(market.runtime.error()).toBe("This project’s own settings keep Imagine on.")
    expect(credentials).toEqual([])
  } finally {
    dispose()
    saved.pop()
    saved[0].info = { mcp: { servers: {} }, permissions: [] }
    entries = []
    credentials = []
  }
})

test("Remove on a hosted connector no settings file can change keeps it and its sign-in, and says so", async () => {
  const { app } = notion()
  const project = projectDocument(undefined)

  saved.push(project)
  entries = [{ name: app.server, status: { status: "connected" }, integrationID: "int_notion", tools: 4 }]
  credentials = []
  saveFails = false

  const { market, dispose } = await opened()

  try {
    expect(market.runtime.state(app)).toBe("connected")

    await market.runtime.remove(app)

    // It stayed defined, so its sign-in must stay too, and the page must not look as if the Remove worked.
    expect(market.runtime.error()).toBeDefined()
    expect(market.runtime.state(app)).toBe("connected")
    expect(credentials).toEqual([])
  } finally {
    dispose()
    saved.pop()
    entries = []
    credentials = []
  }
})

test("Remove of a hosted connector in a settings file OpenRho cannot write says why it stays", async () => {
  const { app } = notion()
  const project = projectDocument("/work/project/openrho.json")

  // It also stands in the file OpenRho writes, so one removal succeeds and the other is refused.
  saved[0].info = { mcp: { servers: { [app.server]: { type: "remote", url: app.url } } }, permissions: [] }
  saved.push(project)
  refusedPath = project.path
  entries = [{ name: app.server, status: { status: "connected" }, integrationID: "int_notion", tools: 4 }]
  credentials = []
  saveFails = false

  const { market, dispose } = await opened()

  try {
    await market.runtime.remove(app)

    // The writable file let it go; the refused one still defines it, so it stays and its sign-in stays.
    expect(saved[0].info.mcp?.servers?.[app.server]).toBeUndefined()
    expect(project.info.mcp?.servers?.[app.server]).toBeDefined()
    expect(credentials).toEqual([])
    // The page must say why, not "That didn’t go through. Try again." for a retry that can never work.
    expect(market.runtime.error()).toBe(
      "This connector is set in a settings file OpenRho cannot change, so it stays.",
    )
  } finally {
    dispose()
    saved.pop()
    saved[0].info = { mcp: { servers: {} }, permissions: [] }
    refusedPath = undefined
    entries = []
    credentials = []
  }
})

test("Remove takes out our connector only, not a person's own one under the same name", async () => {
  const { app } = notion()
  const theirs = { type: "remote" as const, url: "https://example.test/their-own-notion" }

  // Lower than ours, so ours is the one in use.
  const lower: Document = {
    type: "document",
    writable: false,
    path: "/home/me/.config/other.json",
    info: { mcp: { servers: { [app.server]: theirs } }, permissions: [] },
  }

  saved.unshift(lower)
  saved[1].info = { mcp: { servers: { [app.server]: { type: "remote", url: app.url } } }, permissions: [] }
  entries = [{ name: app.server, status: { status: "connected" }, integrationID: "int_notion", tools: 4 }]
  credentials = []
  saveFails = false

  const { market, dispose } = await opened()

  try {
    await market.runtime.remove(app)

    expect(lower.info.mcp?.servers?.[app.server]).toEqual(theirs)
    expect(saved[1].info.mcp?.servers?.[app.server]).toBeUndefined()
    expect(credentials).toEqual(["cred_notion"])
  } finally {
    dispose()
    saved.shift()
    saved[0].info = { mcp: { servers: {} }, permissions: [] }
    entries = []
    credentials = []
  }
})

const memory = catalog.find((item) => item.id === "memory")!

const memoryServer = serverName(memory)

const memoryCommand = ["npx", "-y", `@modelcontextprotocol/server-memory@${memory.version}`]

const resetSaved = () => {
  saved[0].info = { mcp: { servers: {} }, permissions: [] }
  entries = []
  credentials = []
}

test("a local connector added from its page is saved, so it can be removed after a reload", async () => {
  resetSaved()
  saveFails = false

  const first = await opened()

  try {
    await first.market.runtime.addLocal(memory)

    expect(first.market.runtime.error()).toBeUndefined()
    // Saved where the person's other connectors are, without the runtime's "start disabled".
    expect(saved[0].info.mcp?.servers?.[memoryServer]).toEqual({ type: "local", command: memoryCommand })
    expect(first.market.runtime.local(memory)).toBe("connected")
    // What the Connectors page reads: a file holds it, so its Remove is offered.
    expect(yourConnectors(saved, entries).find((item) => item.id === memoryServer)?.paths).toEqual([
      "/work/openrho.json",
    ])
  } finally {
    first.dispose()
  }

  // A new window on the same server: the settings and the running server are what it reads.
  const second = await opened()

  try {
    expect(second.market.runtime.local(memory)).toBe("connected")

    await second.market.runtime.removeLocal(memory)

    expect(second.market.runtime.error()).toBeUndefined()
    expect(saved[0].info.mcp?.servers?.[memoryServer]).toBeUndefined()
    expect(second.market.runtime.local(memory)).toBe("off")
  } finally {
    second.dispose()
    resetSaved()
  }
})

test("Add on a local connector turned off in Connectors turns it back on", async () => {
  resetSaved()
  saved[0].info = {
    mcp: { servers: { [memoryServer]: { type: "local", command: memoryCommand } } },
    permissions: [],
    policies: [{ action: "mcp.use", resource: memoryServer, effect: "deny" }],
  }
  saveFails = false

  const { market, dispose } = await opened()

  try {
    // The deny keeps it out of every list, so the page reads it as off.
    expect(market.runtime.local(memory)).toBe("off")
    // The settings still hold it, so Connectors keeps a tile whose Toggle can bring it back.
    expect(yourConnectors(saved, entries).find((item) => item.id === memoryServer)).toMatchObject({ off: true })

    await market.runtime.addLocal(memory)

    expect(market.runtime.error()).toBeUndefined()
    expect(market.runtime.local(memory)).toBe("connected")
    expect(saved[0].info.policies).toEqual([])
  } finally {
    dispose()
    resetSaved()
  }
})

test("a local connector added from the Connectors page is shown as added on its own page", async () => {
  resetSaved()
  saved[0].info = {
    mcp: { servers: { [memoryServer]: { type: "local", command: memoryCommand } } },
    permissions: [],
  }
  entries = [{ name: memoryServer, status: { status: "connected" }, tools: 3 }]
  saveFails = false

  const { market, dispose } = await opened()

  try {
    expect(stateOf({ kind: "catalog", id: "memory" }, market.runtime)).toBe("connected")

    // A different server under the same reserved name is still someone else's.
    saved[0].info.mcp!.servers![memoryServer] = { type: "local", command: ["node", "theirs.js"] }
    await market.reload()

    expect(stateOf({ kind: "catalog", id: "memory" }, market.runtime)).toBe("taken")
  } finally {
    dispose()
    resetSaved()
  }
})

test("Try again on a local connector that failed starts it again, and keeps what the person set on it", async () => {
  resetSaved()
  const own = { type: "local" as const, command: memoryCommand, environment: { MEMORY_FILE_PATH: "/work/memory.json" } }

  for (const config of [{ type: "local" as const, command: memoryCommand }, own]) {
    saved[0].info = { mcp: { servers: { [memoryServer]: config } }, permissions: [] }
    entries = [{ name: memoryServer, status: { status: "failed", error: "spawn npx ENOENT" } }]
    saveFails = false

    const { market, dispose } = await opened()

    try {
      expect(market.runtime.local(memory)).toBe("failed")

      await market.runtime.addLocal(memory)

      expect(market.runtime.error()).toBeUndefined()
      expect(market.runtime.local(memory)).toBe("connected")
      expect(saved[0].info.mcp?.servers?.[memoryServer]).toEqual(config)
    } finally {
      dispose()
      resetSaved()
    }
  }
})
