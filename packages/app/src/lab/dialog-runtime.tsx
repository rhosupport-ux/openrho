import type { IntegrationInfo, PluginInfo, UsageLimitsInfo } from "@opencode/client/promise"
import { QueryClient, QueryClientProvider } from "@tanstack/solid-query"
import type { ParentProps } from "solid-js"
import { LocalProvider } from "@/providers/models/selection"
import { ModelsProvider } from "@/providers/models/models"
import { PlatformProvider, type Platform } from "@/runtime/platform/platform"
import { PluginRoot } from "@/runtime/plugin/root"
import { ServerProvider } from "@/runtime/server/current"
import { GlobalProvider } from "@/runtime/server/runtime"
import { ServerConnection, ServersProvider } from "@/runtime/server/registry"
import { SettingsProvider } from "@/settings/model"
import { CommandProvider } from "@/shell/commands/command"
import { ProjectIconsProvider } from "@/shell/layout/project-icons"
import { TabsProvider } from "@/shell/tabs/tabs"
import { LocationProvider } from "@/workspaces/location"

const LAB_SERVER_URL = "http://localhost:0"

const LAB_UNAUTHORIZED_URL = "http://locked.opencode.local:4096"

const LAB_HOME = "/Users/alex"

export const LAB_DIRECTORY = "/Users/alex/work/opencode"

export const LAB_SERVER: ServerConnection.Http = {
  type: "http",
  displayName: "This computer",
  http: { url: LAB_SERVER_URL },
}

export const LAB_LOCKED_SERVER: ServerConnection.Http = {
  type: "http",
  displayName: "Staging server",
  http: { url: LAB_UNAUTHORIZED_URL },
}

type DirectoryEntry = {
  name: string
  type: "file" | "directory"
}

const directoryTree = {
  "/": [{ name: "Users", type: "directory" }],
  "/Users": [{ name: "alex", type: "directory" }],
  [LAB_HOME]: [
    { name: "work", type: "directory" },
    { name: "notes", type: "directory" },
  ],
  "/Users/alex/work": [
    { name: "opencode", type: "directory" },
    { name: "docs", type: "directory" },
    { name: "website", type: "directory" },
  ],
  [LAB_DIRECTORY]: [
    { name: ".git", type: "directory" },
    { name: "apps", type: "directory" },
    { name: "docs", type: "directory" },
    { name: "packages", type: "directory" },
    { name: "package.json", type: "file" },
    { name: "README.md", type: "file" },
  ],
  [`${LAB_DIRECTORY}/apps`]: [
    { name: "desktop", type: "directory" },
    { name: "web", type: "directory" },
  ],
  [`${LAB_DIRECTORY}/docs`]: [
    { name: "architecture.md", type: "file" },
    { name: "dialogs.md", type: "file" },
  ],
  [`${LAB_DIRECTORY}/packages`]: [
    { name: "app", type: "directory" },
    { name: "core", type: "directory" },
    { name: "ui", type: "directory" },
  ],
  "/Users/alex/work/docs": [
    { name: ".git", type: "directory" },
    { name: "guides", type: "directory" },
  ],
  "/Users/alex/work/website": [
    { name: ".git", type: "directory" },
    { name: "src", type: "directory" },
  ],
} satisfies Record<string, DirectoryEntry[]>

export const LAB_PROJECTS = [
  {
    id: "prj_opencode",
    worktree: LAB_DIRECTORY,
    canonical: LAB_DIRECTORY,
    name: "opencode",
    vcs: "git" as const,
    sandboxes: ["/Users/alex/work/opencode-dialogs"],
    time: { created: Date.UTC(2026, 8, 1), updated: Date.UTC(2026, 9, 28), active: Date.UTC(2026, 9, 28) },
  },
  {
    id: "prj_docs",
    worktree: "/Users/alex/work/docs",
    canonical: "/Users/alex/work/docs",
    name: "docs",
    vcs: "git" as const,
    sandboxes: [],
    time: { created: Date.UTC(2026, 8, 5), updated: Date.UTC(2026, 9, 20), active: Date.UTC(2026, 9, 20) },
  },
  {
    id: "prj_website",
    worktree: "/Users/alex/work/website",
    canonical: "/Users/alex/work/website",
    name: "website",
    vcs: "git" as const,
    sandboxes: [],
    time: { created: Date.UTC(2026, 8, 10), updated: Date.UTC(2026, 9, 15), active: Date.UTC(2026, 9, 15) },
  },
]

const defaultProviders = [
  { id: "opencode-go", name: "OpenCode Go", package: "opencode-go", activation: "enabled" },
  { id: "opencode", name: "OpenCode Zen", package: "opencode", activation: "enabled" },
  { id: "anthropic", name: "Anthropic", package: "anthropic", activation: "enabled" },
]

const releasedRecent = Date.UTC(2026, 9, 1)

const releasedOlder = Date.UTC(2025, 1, 1)

function modelRecord(input: {
  id: string
  providerID: string
  name: string
  inputCost: number
  outputCost: number
  released?: number
  variants?: string[]
  input?: string[]
  unpriced?: boolean
  tools?: boolean
}) {
  return {
    id: input.id,
    modelID: input.id,
    providerID: input.providerID,
    name: input.name,
    capabilities: {
      tools: input.tools ?? true,
      reasoning: true,
      input: input.input ?? ["text", "image"],
      output: ["text"],
    },
    variants: (input.variants ?? []).map((id) => ({ id, settings: {} })),
    time: { released: input.released ?? releasedRecent },
    cost: input.unpriced ? [] : [{ input: input.inputCost, output: input.outputCost, cache: { read: 0, write: 0 } }],
    status: "active",
    enabled: true,
    limit: { context: 200_000, output: 64_000 },
  }
}

// The RHOBEAR catalog a signed-in account sees: a text-only model, one that sees pictures, one that hears, and one the
// catalog gives no price and no tools.
const rhobearModels = [
  modelRecord({
    id: "deepseek-v4.1-flash",
    providerID: "rhobear",
    name: "DeepSeek V4.1 Flash",
    inputCost: 0.24,
    outputCost: 0.72,
    input: ["text"],
  }),
  modelRecord({ id: "qwen3-vl-30b", providerID: "rhobear", name: "Qwen3 VL 30B", inputCost: 0.18, outputCost: 0.72 }),
  modelRecord({
    id: "voxtral-small",
    providerID: "rhobear",
    name: "Voxtral Small",
    inputCost: 0.1,
    outputCost: 0.3,
    // As RHOBEAR's provider gives every model: text in, plus pictures only for a vision model.
    input: ["text"],
  }),
  modelRecord({
    id: "embed-v2",
    providerID: "rhobear",
    name: "Embed v2",
    inputCost: 0,
    outputCost: 0,
    input: ["text"],
    unpriced: true,
    tools: false,
  }),
]

const defaultModels = [
  modelRecord({
    id: "deepseek-v4-pro",
    providerID: "opencode-go",
    name: "DeepSeek V4 Pro",
    inputCost: 1,
    outputCost: 3,
    released: releasedOlder,
  }),
  modelRecord({
    id: "glm-5",
    providerID: "opencode-go",
    name: "GLM-5",
    inputCost: 1,
    outputCost: 2,
    released: releasedOlder,
  }),
  modelRecord({
    id: "kimi-k3",
    providerID: "opencode-go",
    name: "Kimi K3",
    inputCost: 1,
    outputCost: 3,
    variants: ["fast", "thinking"],
  }),
  modelRecord({
    id: "big-pickle",
    providerID: "opencode",
    name: "Big Pickle",
    inputCost: 0,
    outputCost: 0,
  }),
  modelRecord({
    id: "claude-opus-5-5",
    providerID: "opencode",
    name: "Claude Opus 5.5",
    inputCost: 5,
    outputCost: 25,
    variants: ["high", "max"],
  }),
  modelRecord({
    id: "gpt-5-6",
    providerID: "opencode",
    name: "GPT-5.6",
    inputCost: 2.5,
    outputCost: 10,
    released: releasedOlder,
  }),
  modelRecord({
    id: "claude-sonnet-5",
    providerID: "anthropic",
    name: "Claude Sonnet 5",
    inputCost: 3,
    outputCost: 15,
    variants: ["thinking"],
  }),
]

const fixtureIntegrations = [
  {
    id: "anthropic",
    name: "Anthropic",
    methods: [{ type: "key", label: "API key" }],
    connections: [
      {
        type: "credential",
        id: "cred_anthropic_work",
        method: "key",
        label: "Work account",
      },
    ],
  },
  {
    id: "opencode",
    name: "OpenCode Console",
    methods: [
      { type: "oauth", id: "console", label: "OpenCode Console account" },
      { type: "key", label: "API key (service account)" },
    ],
    connections: [],
  },
  {
    id: "opencode-go",
    name: "OpenCode Go",
    methods: [{ type: "oauth", id: "go", label: "Sign in with OpenCode" }],
    connections: [],
  },
  {
    id: "openai",
    name: "OpenAI",
    methods: [
      { type: "oauth", id: "chatgpt", label: "ChatGPT Plus / Pro" },
      { type: "key", label: "API key" },
    ],
    connections: [],
  },
  {
    id: "github-copilot",
    name: "GitHub Copilot",
    methods: [{ type: "oauth", id: "copilot", label: "Sign in with GitHub" }],
    connections: [],
  },
  {
    id: "xai",
    name: "xAI",
    methods: [
      { type: "oauth", id: "device", label: "SuperGrok Subscription" },
      { type: "key", label: "Manually enter API Key" },
    ],
    connections: [],
  },
  {
    id: "gitlab",
    name: "GitLab",
    methods: [
      {
        type: "oauth",
        id: "pkce",
        label: "Login with GitLab (OAuth)",
        form: [
          {
            key: "instanceUrl",
            type: "string",
            title: "GitLab instance URL",
            description: "Use gitlab.com, or the URL of your self-managed instance.",
            placeholder: "https://gitlab.com",
          },
        ],
      },
    ],
    connections: [],
  },
  {
    id: "snowflake-cortex",
    name: "Snowflake Cortex",
    methods: [
      {
        type: "oauth",
        id: "browser",
        label: "Login with Snowflake (External Browser)",
        form: [
          { key: "account", type: "string", title: "Snowflake account", placeholder: "org-account", required: true },
        ],
      },
    ],
    connections: [],
  },
  {
    id: "amazon-bedrock",
    name: "Amazon Bedrock",
    methods: [
      { type: "key", label: "Bedrock API key" },
      {
        type: "external",
        id: "aws-profile",
        label: "AWS profile (SSO or named profile)",
        form: [
          {
            key: "profile",
            type: "string",
            title: "AWS profile",
            description: "Profiles from ~/.aws/config.",
            required: true,
            custom: true,
            options: [
              { value: "default", label: "default" },
              { value: "work-sso", label: "work-sso", description: "SSO · us-east-1" },
            ],
          },
        ],
      },
    ],
    connections: [],
  },
  {
    id: "acme-search",
    name: "Acme Search",
    methods: [
      {
        type: "key",
        label: "API key",
        form: [
          {
            key: "sources",
            type: "multiselect",
            title: "Sources to search",
            minItems: 1,
            custom: true,
            options: [
              { value: "web", label: "Web" },
              { value: "news", label: "News", description: "Articles from the last 30 days" },
              { value: "code", label: "Code" },
            ],
          },
          { key: "safe", type: "boolean", title: "Use safe search?", default: true },
        ],
      },
    ],
    connections: [],
  },
  {
    id: "acme-cloud",
    name: "Acme Cloud",
    methods: [
      {
        type: "oauth",
        id: "browser",
        label: "Sign in",
        form: [
          {
            key: "terms",
            type: "external",
            url: "https://acme.example/terms",
            title: "Accept the Acme terms",
            description: "Open the link, accept the terms, then come back.",
          },
        ],
      },
    ],
    connections: [],
  },
  {
    id: "acme-cli",
    name: "Acme CLI",
    methods: [{ type: "command", id: "login", label: "Log in", command: ["acme", "login"] }],
    connections: [],
  },
  {
    id: "acme-code",
    name: "Acme Code",
    methods: [{ type: "oauth", id: "code", label: "Acme account" }],
    connections: [],
  },
  {
    id: "acme-broken",
    name: "Acme Broken",
    methods: [{ type: "oauth", id: "browser", label: "Sign in" }],
    connections: [],
  },
  {
    id: "claude-agent",
    name: "Claude Agent",
    methods: [{ type: "external", id: "claude-login", label: "Claude Code login (claude auth login)" }],
    connections: [],
  },
  {
    id: "google",
    name: "Google",
    methods: [{ type: "key", label: "API key" }],
    connections: [],
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    methods: [{ type: "key", label: "API key" }],
    connections: [],
  },
] satisfies IntegrationInfo[]

function jsonResponse<T>(body: T, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  })
}

function errorResponse(tag: string, message: string, status: number) {
  // SAFETY: the server's HTTP wire body for a tagged error, decoded at the OpenCode client boundary.
  // oxlint-disable-next-line anti-slop-effect/no-manual-tagged-construction -- see SAFETY above
  return jsonResponse({ _tag: tag, message }, status)
}

function noContentResponse() {
  return new Response(null, { status: 204 })
}

function locationEnvelope(directory: string) {
  const project =
    LAB_PROJECTS.find(
      (item) =>
        directory === item.worktree || directory.startsWith(`${item.worktree}/`) || item.sandboxes.includes(directory),
    ) ?? LAB_PROJECTS[0]

  return {
    directory,
    project: {
      id: project.id,
      directory: project.worktree,
      canonical: project.canonical,
    },
  }
}

const directoryEntries = new Map<string, DirectoryEntry[]>(Object.entries(directoryTree))

function listDirectoryEntries(root: string, path: string) {
  const clean = path === "/" ? "/" : path.replace(/\/+$/, "")

  const items = directoryEntries.get(clean)

  if (!items) return undefined
  const base = root === "/" ? "" : root.replace(/\/+$/, "")

  return items.map((entry) => {
    const absolute = clean === "/" ? `/${entry.name}` : `${clean}/${entry.name}`

    const relative = base && absolute.startsWith(`${base}/`) ? absolute.slice(base.length + 1) : absolute

    return {
      name: entry.name,
      path: relative,
      absolute,
      type: entry.type,
      ignored: false,
    }
  })
}

// The lab's RHOBEAR accounts, as core names them: opaque ids.
const LAB_ACCOUNT_ID = "1".repeat(32)

const LAB_OTHER_ACCOUNT = "2".repeat(32)

function findMatchingPaths(root: string, query: string, type: string | null) {
  const text = query.trim().toLowerCase()

  const base = root === "/" ? "" : root.replace(/\/+$/, "")

  return [...directoryEntries.entries()].flatMap(([parent, entries]) =>
    entries.flatMap((entry) => {
      if (entry.name === ".git") return []

      if (type && entry.type !== type) return []
      const absolute = parent === "/" ? `/${entry.name}` : `${parent}/${entry.name}`

      if (base && !absolute.startsWith(`${base}/`)) return []
      const relative = base ? absolute.slice(base.length + 1) : absolute.slice(1)

      if (text && !relative.toLowerCase().includes(text) && !entry.name.toLowerCase().includes(text)) return []

      return [
        {
          name: entry.name,
          path: relative,
          absolute,
          type: entry.type,
          ignored: false,
        },
      ]
    }),
  )
}

type DialogLabRuntimeOptions = {
  servers?: ServerConnection.Any[]
  platform?: Platform
  /** Replaces fixture integrations with the same id. */
  integrations?: IntegrationInfo[]
  /** The Console usage limits the location reports; signed out (`null`) by default. */
  usageLimits?: UsageLimitsInfo | null
  /** A fresh install: no integration has a connection and only the keyless OpenCode catalog is on. */
  fresh?: boolean
  /** The RHOBEAR account the OpenRho frame and panels read: signed in (its provider carries the credit left, three
   * keys of which one is this app's), or signed out. */
  account?: LabAccount
  /** How a started sign-in ends: still waiting (the default), or done on its first check, connecting the integration. */
  signIn?: "pending" | "completes"
  /** Each account read (credit, keys, MCP plan, servers) and this computer's MCP list fails the first time it is asked. */
  failsOnce?: boolean
  /** Providers whose last answer refused this computer's account. */
  refused?: { providerID: string; reason: "key" | "credit" }[]
}

/** The RHOBEAR integration as core registers it, with one of its methods; enough to show its page and sign in. */
export const LAB_RHOBEAR: IntegrationInfo = {
  id: "rhobear",
  name: "RHOBEAR",
  methods: [{ type: "oauth", id: "email", label: "Email me a sign-in link" }],
  connections: [],
}

const LAB_PRICES = {
  models: [
    ["glm-5.3-flash", "GLM 5.3 Flash", "Z.ai", 0.18, 0.6, null, "1M tokens"],
    ["google/gemma-3-4b-it", "Gemma 3 4B", "Google", 0.02, 0.04, null, "1M tokens"],
    ["rhobear-tts-standard", "Standard voice", "RHOBEAR", null, null, 12, "1M characters"],
  ].map(([id, name, maker, inputPerM, outputPerM, unitPrice, unit]) => ({
    id,
    name,
    maker,
    inputPerM,
    outputPerM,
    unitPrice,
    unit,
  })),
}

const labServer = (id: string, vcpu: number, memoryGb: number, priceMonthly: number, inStock = true) => ({
  id,
  provider: "hetzner",
  model: id,
  city: "Helsinki",
  country: "Finland",
  countryCode: "FI",
  locationNote: "",
  vcpu,
  memoryGb,
  storageGb: 80,
  transfer: { allowanceTb: 20 },
  arch: "x86",
  priceMonthly,
  inStock,
  orderable: inStock,
})

const LAB_SERVER_CATALOG = {
  live: true,
  sources: { hetzner: "ok", servury: "ok", hostwinds: "ok" },
  ordering: { hetzner: true, servury: true, hostwinds: true },
  configs: [labServer("big", 8, 16, 42), labServer("small", 2, 4, 9), labServer("gone", 1, 2, 5, false)],
}

/** Signed in with a plan, four keys and a server; the same with its MCP plan used up; a new account with no plan, keys,
 * servers or MCP servers on this computer; or signed out. */
export type LabAccount = "signed-in" | "spent" | "new-account" | "signed-out"

const REDIRECT_PASTE = ["openai", "gitlab", "snowflake-cortex"]

/** Package plugins for the Plugins tab: two with a newer version, so its update controls show. */
const labPlugins: PluginInfo[] = [
  {
    id: "wakatime",
    source: { type: "package", target: "opencode-wakatime@latest", version: "1.2.0", outdated: true },
    features: { server: true },
    state: { status: "active" },
  },
  {
    id: "notifier",
    source: { type: "package", target: "opencode-notifier@latest", version: "0.4.1", outdated: true },
    features: { server: true, tui: true },
    state: { status: "active" },
  },
  {
    id: "review",
    source: { type: "package", target: "@acme/opencode-review@latest", version: "2.0.3" },
    features: { server: true },
    state: { status: "active" },
  },
]

export function createLabFetch(
  overrides: IntegrationInfo[] = [],
  usageLimits: UsageLimitsInfo | null = null,
  fresh = false,
  account: LabAccount = "signed-out",
  signIn: "pending" | "completes" = "pending",
  failsOnce = false,
  refusing: { providerID: string; reason: "key" | "credit" }[] = [],
): typeof fetch {
  // Revoking "k-broken", or making a key named "Broken laptop", fails the way the cloud does when it can't be reached;
  // the cloud answers a revoke of "k-stale", a key with no name, with revoked: false; making one named "Signed-out
  // laptop" finds the account signed out.
  const keys: { id: string; label: string; createdAt: string; lastUsedAt?: string; app: boolean }[] =
    account === "new-account"
      ? []
      : [
          { id: "k-app", label: "OpenRho desktop", createdAt: "2026-12-01T10:00:00.000Z", app: true },
          {
            id: "k-ci",
            label: "CI runner",
            createdAt: "2026-11-20T10:00:00.000Z",
            lastUsedAt: "2026-12-10T10:00:00.000Z",
            app: false,
          },
          { id: "k-broken", label: "Old laptop", createdAt: "2026-10-02T10:00:00.000Z", app: false },
          { id: "k-stale", label: "", createdAt: "2026-09-14T10:00:00.000Z", app: false },
        ]

  const failed = new Set<string>()

  const failsNow = (route: string) => failsOnce && !failed.has(route) && !!failed.add(route)

  // This computer's MCP servers, for a signed-in account; "broken-db" fails to start.
  const mcpServers =
    account === "new-account"
      ? []
      : [
          { name: "github", status: { status: "connected" } },
          { name: "figma", status: { status: "disabled" } },
          { name: "broken-db", status: { status: "disabled" } },
        ]

  let models = account === "signed-out" ? defaultModels : [...defaultModels, ...rhobearModels]
  let refused: { providerID: string; reason: "key" | "credit" }[] = refusing

  let integrations = [
    ...overrides,
    ...fixtureIntegrations.filter((item) => !overrides.some((override) => override.id === item.id)),
  ].map((item) => (fresh ? { ...item, connections: [] } : item))

  let providers = [
    ...(fresh ? defaultProviders.filter((provider) => provider.id === "opencode") : defaultProviders),
    ...(account !== "signed-out"
      ? [{ id: "rhobear", name: "RHOBEAR · $12.50 left", package: "rhobear", activation: "enabled" }]
      : []),
  ]

  const encoder = new TextEncoder()

  const handler = async (input: RequestInfo | URL, init?: RequestInit) => {
    const raw = input instanceof Request ? input.url : input

    const url = new URL(raw, LAB_SERVER_URL)

    if (url.origin === new URL(LAB_UNAUTHORIZED_URL).origin) {
      return errorResponse("UnauthorizedError", "Authentication required", 401)
    }

    // The two public lists OpenRho reads with nobody signed in; `openrhoCloudDown` fails them.
    if (url.origin === "https://api.rhobear.ai") {
      // SAFETY: only the component tests set this window field.
      if ((window as Window & { openrhoCloudDown?: boolean }).openrhoCloudDown)
        return errorResponse("ServiceUnavailableError", "The cloud is down", 502)

      if (url.pathname === "/v1/models/prices") return jsonResponse(LAB_PRICES)

      if (url.pathname === "/v1/servers/catalog") return jsonResponse(LAB_SERVER_CATALOG)
    }

    const directory = url.searchParams.get("location[directory]") ?? url.searchParams.get("directory") ?? LAB_DIRECTORY

    const location = locationEnvelope(directory)

    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase()

    const pathname = url.pathname

    if (pathname === "/api/event") {
      const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined)

      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify({ id: "evt_lab_1", type: "server.connected", data: {} })}\n\n`),
          )

          signal?.addEventListener("abort", () => controller.error(signal.reason), { once: true })
        },
      })

      return new Response(stream, {
        status: 200,
        headers: { "cache-control": "no-cache", "content-type": "text/event-stream" },
      })
    }

    if (pathname === "/api/info") {
      return jsonResponse({
        version: "2.0.0",
        pid: 1,
        hostname: "MacBook-Pro",
        urls: [LAB_SERVER_URL],
        paths: { tmp: "/tmp/opencode" },
      })
    }

    if (pathname === "/api/location") return jsonResponse(location)

    if (pathname === "/api/project") return jsonResponse(LAB_PROJECTS)

    if (pathname === "/api/worktree") {
      const projectID = url.searchParams.get("projectID")

      const project = LAB_PROJECTS.find((item) => item.id === projectID) ?? LAB_PROJECTS[0]

      return jsonResponse([
        { directory: project.worktree },
        ...project.sandboxes.map((sandbox) => ({ directory: sandbox, strategy: "git" })),
      ])
    }

    if (pathname === "/api/worktree/refresh") return noContentResponse()

    if (pathname === "/api/fs/list") {
      const path = url.searchParams.get("path") ?? directory

      const items = listDirectoryEntries(directory, path)

      if (!items) return errorResponse("NotFoundError", `Directory not found: ${path}`, 404)

      return jsonResponse({ location, data: items })
    }

    if (pathname === "/api/fs/find") {
      const query = url.searchParams.get("query") ?? ""

      const type = url.searchParams.get("type")

      return jsonResponse({ location, data: findMatchingPaths(directory, query, type) })
    }

    if (pathname.startsWith("/api/experimental/rhobear/")) {
      const route = pathname.slice("/api/experimental/rhobear/".length)

      if (account === "signed-out") return jsonResponse(null)

      // A test signs another RHOBEAR account in with `openrhoSignedInAs = "other"`: it has no keys, and core refuses a
      // revoke bound to the lab's account while it is signed in. Unbound, its cloud answers 404, which core counts as
      // revoked, as the real one does.
      // SAFETY: only the component tests set this window field.
      if ((window as Window & { openrhoSignedInAs?: string }).openrhoSignedInAs === "other") {
        if (route === "keys" && method === "GET")
          return jsonResponse({ account: LAB_OTHER_ACCOUNT, complete: true, keys: [] })

        if (route.startsWith("keys/") && method === "DELETE")
          return jsonResponse(
            url.searchParams.get("account") === LAB_ACCOUNT_ID
              ? { revoked: false, otherAccount: true }
              : { revoked: true },
          )
      }

      if (method === "GET" && failsNow(route))
        return errorResponse("ServiceUnavailableError", "The cloud request failed (HTTP 502)", 503)

      if (route === "keys" && method === "GET") {
        // A test sets `openrhoListAnswer` for the next list only: "down" fails it, and "incomplete" leaves out the newest
        // key, the way core does when the cloud sent a row it could not read.
        // SAFETY: only the component tests set this window field, to one of the two answers below.
        const list = (window as Window & { openrhoListAnswer?: string }).openrhoListAnswer
        Object.assign(window, { openrhoListAnswer: undefined })

        if (list === "down") return errorResponse("ServiceUnavailableError", "The cloud request failed (HTTP 502)", 503)

        if (list === "incomplete")
          return jsonResponse({ account: LAB_ACCOUNT_ID, complete: false, keys: keys.slice(0, -1) })

        return jsonResponse({ account: LAB_ACCOUNT_ID, complete: true, keys })
      }

      if (route === "keys" && method === "POST") {
        const body = init?.body ?? (input instanceof Request ? await input.clone().text() : "{}")

        const label = String(JSON.parse(String(body)).label)

        if (label === "Broken laptop")
          return errorResponse("ServiceUnavailableError", "The cloud request failed (HTTP 502)", 503)

        if (label === "Signed-out laptop") return jsonResponse(null)

        // A slow cloud: the key is made only when the test calls `window.openrhoMakeKey()`.
        if (label === "Slow laptop") await new Promise<void>((done) => Object.assign(window, { openrhoMakeKey: done }))

        keys.push({
          id: `k-${keys.length + 1}`,
          label,
          createdAt: new Date().toISOString(),
          app: false,
        })

        return jsonResponse({
          id: `k-${keys.length}`,
          token: "rho-lab-secret-shown-once",
          baseUrl: "https://api.rhobear.ai/v1",
          account: LAB_ACCOUNT_ID,
        })
      }

      if (route.startsWith("keys/") && method === "DELETE") {
        const id = decodeURIComponent(route.slice("keys/".length))

        if (id === "k-broken")
          return errorResponse("ServiceUnavailableError", "The cloud request failed (HTTP 502)", 503)

        if (id === "k-stale") return jsonResponse({ revoked: false })

        // A test sets `openrhoRevokeAnswer` to fail the next revoke the way the cloud can; the one after goes through.
        // SAFETY: only the component tests set this window field, to one of the five answers below.
        const answer = (window as Window & { openrhoRevokeAnswer?: string }).openrhoRevokeAnswer
        Object.assign(window, { openrhoRevokeAnswer: undefined })

        if (answer === "unreachable")
          return errorResponse("ServiceUnavailableError", "The cloud request failed (HTTP 502)", 503)

        // "switch": the revoke fails, and another account is signed in before anyone reads the list.
        if (answer === "switch") {
          Object.assign(window, { openrhoSignedInAs: "other" })

          return errorResponse("ServiceUnavailableError", "The cloud request failed (HTTP 502)", 503)
        }

        if (answer === "signed-out") return jsonResponse(null)

        if (answer === "refused") return jsonResponse({ revoked: false })

        const at = keys.findIndex((key) => key.id === id)

        // "lost": the cloud revokes the key, but its answer never arrives.
        if (answer === "lost" && at >= 0) {
          keys.splice(at, 1)

          return errorResponse("ServiceUnavailableError", "The cloud request failed (HTTP 502)", 503)
        }

        if (at < 0) return errorResponse("ServiceUnavailableError", "The cloud has no such key", 503)

        keys.splice(at, 1)

        return jsonResponse({ revoked: true })
      }

      if (route === "account") return jsonResponse({ email: "alex@example.test" })

      if (route === "credit") return jsonResponse({ balanceUsd: 12.5 })

      if (account === "new-account") return jsonResponse(route === "mcp" ? { tools: [] } : { servers: [] })

      if (route === "mcp") {
        return jsonResponse({
          pack:
            account === "spent"
              ? { label: "Builder pack", calls: 1000, used: 1000, left: 0, renews: false }
              : { label: "Builder pack", calls: 1000, used: 250, left: 750, renews: true },
          periodEnd: "2026-12-31T00:00:00.000Z",
          tools: [
            { tool: "imagine_generate", bucket: "pack", calls: 200 },
            { tool: "imagine_edit", bucket: "pack", calls: 50 },
            { tool: "search_web", bucket: "credits", calls: 12 },
            // ShapeRho's renders are on the plan; its one print job was paid from credit.
            { tool: "forge.render", bucket: "pack", calls: 23 },
            { tool: "forge.job", bucket: "credits", calls: 1 },
          ],
        })
      }

      if (route === "servers") {
        return jsonResponse({
          servers: [{ id: "srv-ash", tier: "cx22", status: "ready", createdAt: "2026-11-02T10:00:00.000Z" }],
        })
      }
    }

    if (pathname === "/api/provider") return jsonResponse({ location, data: providers })

    if (pathname === "/api/model") return jsonResponse({ location, data: models })

    if (pathname === "/api/mcp" && account !== "signed-out") {
      if (failsNow("local-mcp")) return errorResponse("ServiceUnavailableError", "The MCP list failed", 503)

      return jsonResponse({ location, data: mcpServers })
    }

    const mcpToggle = /^\/api\/experimental\/mcp\/([^/]+)\/(connect|disconnect)$/.exec(pathname)

    if (mcpToggle && account !== "signed-out") {
      const server = mcpServers.find((item) => item.name === decodeURIComponent(mcpToggle[1]))

      if (!server) return errorResponse("NotFoundError", "No such MCP server", 404)

      if (mcpToggle[2] === "connect" && server.name === "broken-db")
        return errorResponse("ServiceUnavailableError", "broken-db did not start", 503)

      server.status = { status: mcpToggle[2] === "connect" ? "connected" : "disabled" }

      return new Response(null, { status: 204 })
    }

    if (pathname === "/api/model/default") {
      return jsonResponse({ location, data: defaultModels.find((item) => item.id === "claude-opus-5-5") ?? null })
    }

    if (pathname === "/api/integration") return jsonResponse({ location, data: integrations })

    if (pathname.startsWith("/api/integration/")) {
      const rest = pathname.slice("/api/integration/".length).split("/")

      const integrationID = decodeURIComponent(rest[0] ?? "")

      if (rest.length === 1 && method === "GET") {
        const found = integrations.find((item) => item.id === integrationID) ?? {
          id: integrationID,
          name: integrationID,
          methods: [{ type: "key" as const, label: "API key" }],
          connections: [],
        }

        return jsonResponse({ location, data: found })
      }

      if (rest[1] === "connect" && rest[2] === "oauth" && rest.length === 3 && method === "POST") {
        const now = Date.now()

        if (integrationID === "acme-broken")
          return errorResponse("InvalidRequestError", "The Acme sign-in service is unavailable. Try again later.", 400)

        return jsonResponse({
          location,
          data: {
            attemptID: "con_lab_1",
            // Device sign-ins show a code; some browser sign-ins also take the redirect URL pasted from another device.
            url:
              integrationID === "github-copilot" || integrationID === "xai"
                ? "https://example.test/device?user_code=KBSC-TK37"
                : integrationID === "opencode"
                  ? "https://opencode.ai/auth/device?user_code=WXYZ-2345"
                  : "https://opencode.ai/auth/authorize",
            instructions: "",
            mode: integrationID === "acme-code" ? "code" : "auto",
            paste: REDIRECT_PASTE.includes(integrationID) ? true : undefined,
            time: { created: now, expires: now + 600_000 },
          },
        })
      }

      // A pasted key: "dead" is one the provider rejects and "empty" one whose account has no credit, both found out
      // by the first message; any other answers. Each brings the provider's one model.
      if (rest[1] === "connect" && rest[2] === "key" && method === "POST") {
        const body = init?.body ?? (input instanceof Request ? await input.clone().text() : "{}")
        const key = String(JSON.parse(String(body)).key)

        const connection = {
          type: "credential" as const,
          id: `cred_${integrationID}_pasted`,
          method: "key" as const,
          label: key.endsWith("dead") ? "dead" : key.endsWith("empty") ? "empty" : "works",
        }

        integrations = integrations.map((item) =>
          item.id === integrationID ? { ...item, connections: [connection, ...item.connections] } : item,
        )

        if (!providers.some((item) => item.id === integrationID))
          providers.push({ id: integrationID, name: integrationID, package: integrationID, activation: "enabled" })

        if (!models.some((item) => item.providerID === integrationID))
          models = [...models, { ...defaultModels[0], id: `${integrationID}-small`, providerID: integrationID }]

        return noContentResponse()
      }

      if (rest[1] === "connect" && rest[2] === "command" && rest.length === 3 && method === "POST") {
        const now = Date.now()

        return jsonResponse({
          location,
          data: { attemptID: "con_lab_cmd", time: { created: now, expires: now + 600_000 } },
        })
      }

      if (rest[1] === "connect" && rest[2] === "command" && rest[3] && method === "GET") {
        const now = Date.now()

        return jsonResponse({
          location,
          data: {
            status: "pending",
            message:
              "$ acme login\nOpening https://acme.example/device in your browser…\nWaiting for you to approve this device.",
            time: { created: now, expires: now + 600_000 },
          },
        })
      }

      if (rest[1] === "connect" && rest[2] === "oauth" && rest[3] && method === "GET") {
        const now = Date.now()

        if (signIn === "completes") {
          const connection = {
            type: "credential" as const,
            id: `cred_${integrationID}_lab`,
            method: "oauth" as const,
            label: "Lab",
          }

          integrations = integrations.map((item) =>
            item.id === integrationID ? { ...item, connections: [...item.connections, connection] } : item,
          )

          return jsonResponse({
            location,
            data: { status: "complete", time: { created: now, expires: now + 600_000 } },
          })
        }

        return jsonResponse({
          location,
          data: { status: "pending", time: { created: now, expires: now + 600_000 } },
        })
      }

      return noContentResponse()
    }

    if (pathname.startsWith("/api/credential/")) {
      const id = decodeURIComponent(pathname.slice("/api/credential/".length))

      if (method === "DELETE") {
        integrations = integrations.map((item) => ({
          ...item,
          connections: item.connections.filter((row) => row.type !== "credential" || row.id !== id),
        }))
        // A pasted key's provider goes with it.
        const provider = id.match(/^cred_(.+)_pasted$/)?.[1]
        providers = providers.filter((item) => item.id !== provider)
        models = models.filter((item) => item.id !== `${provider}-small`)
      }

      return noContentResponse()
    }

    if (pathname === "/api/experimental/provider/refused") return jsonResponse({ data: refused })

    if (pathname === "/api/experimental/generate/text") {
      const body = init?.body ?? (input instanceof Request ? await input.clone().text() : "{}")
      const providerID = String(JSON.parse(String(body)).model.providerID)
      const label = integrations.find((item) => item.id === providerID)?.connections[0]
      const says = label?.type === "credential" ? label.label : ""
      refused = refused.filter((item) => item.providerID !== providerID)

      if (says !== "dead" && says !== "empty") return jsonResponse({ data: { text: "OK" } })
      refused = [...refused, { providerID, reason: says === "dead" ? "key" : "credit" }]

      return errorResponse("ProviderRequestError", "The provider refused the request", 502)
    }

    if (pathname === "/api/experimental/usage/limits") {
      return jsonResponse({ location, data: usageLimits })
    }

    if (pathname === "/api/agent") {
      return jsonResponse({
        location,
        data: [
          {
            id: "build",
            name: "Build",
            mode: "primary",
            hidden: false,
            request: { settings: {}, headers: {}, body: {} },
            permissions: [],
          },
        ],
      })
    }

    if (pathname === "/api/vcs") {
      return jsonResponse({ location, data: { branch: { current: "main", default: "main" } } })
    }

    if (pathname === "/api/vcs/branch") return jsonResponse({ location, data: ["main"] })

    if (pathname === "/api/session") {
      return jsonResponse({ data: [], cursor: {} })
    }

    if (pathname === "/api/session/active") return jsonResponse({ data: {} })

    if (pathname === "/api/plugin") return jsonResponse({ location, data: labPlugins, ready: true })

    if (pathname === "/api/plugin/check") return jsonResponse({ location, data: labPlugins })

    // Long enough to see Updating; the list keeps its flags, as a server whose check has not caught up would.
    if (pathname === "/api/plugin/update")
      return new Promise<Response>((resolve) => setTimeout(() => resolve(noContentResponse()), 1500))

    if (pathname === "/api/config" || pathname === "/api/config/shell") return jsonResponse([])

    if (pathname === "/api/mcp/resource") return jsonResponse({ location, data: { resources: [], templates: [] } })

    if (pathname.startsWith("/api/experimental/media/")) return new Response(null, { status: 404 })

    if (pathname === "/api/experimental/flag") return jsonResponse({ location, data: {} })

    return jsonResponse({ location, data: [] })
  }

  return Object.assign(handler, { preconnect: globalThis.fetch.preconnect })
}

export function createMemoryStorage() {
  const namespaces = new Map<string, Map<string, string>>()

  const bucket = (name = "default") => {
    const existing = namespaces.get(name)

    if (existing) return existing
    const created = new Map<string, string>()
    namespaces.set(name, created)

    return created
  }

  return (name?: string) => {
    const store = bucket(name)

    return {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value)
      },
      removeItem: (key: string) => {
        store.delete(key)
      },
    }
  }
}

// Standalone lab-server fixtures only: web persistence does not honor the storage override.
// Callers use *.standalone.lab.tsx so the in-app lab never mounts these providers.
export function DialogLabRuntime(props: ParentProps<DialogLabRuntimeOptions>) {
  const servers = () => props.servers ?? [LAB_SERVER]

  const platform: Platform = props.platform ?? {
    platform: "web",
    // A test reads the last page the app opened from `openrhoOpened`.
    openExternal: (url) => void Object.assign(window, { openrhoOpened: url }),
    restart: async () => {},
    notify: async () => {},
    storage: createMemoryStorage(),
    fetch: createLabFetch(
      props.integrations,
      props.usageLimits,
      props.fresh,
      props.account,
      props.signIn,
      props.failsOnce,
      props.refused,
    ),
  }

  const client = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        refetchOnReconnect: false,
        refetchOnWindowFocus: false,
      },
      mutations: { retry: false },
    },
  })

  return (
    <PlatformProvider value={platform}>
      <QueryClientProvider client={client}>
        <PluginRoot>
          <ServersProvider canonicalLocalServer={ServerConnection.key(LAB_SERVER)} servers={servers()}>
            <SettingsProvider>
              <TabsProvider>
                <GlobalProvider>
                  <ProjectIconsProvider>
                    <CommandProvider>
                      <ServerProvider conn={servers()[0] ?? LAB_SERVER}>
                        <ModelsProvider directory={LAB_DIRECTORY}>
                          <LocationProvider directory={LAB_DIRECTORY}>
                            <LocalProvider>{props.children}</LocalProvider>
                          </LocationProvider>
                        </ModelsProvider>
                      </ServerProvider>
                    </CommandProvider>
                  </ProjectIconsProvider>
                </GlobalProvider>
              </TabsProvider>
            </SettingsProvider>
          </ServersProvider>
        </PluginRoot>
      </QueryClientProvider>
    </PlatformProvider>
  )
}
