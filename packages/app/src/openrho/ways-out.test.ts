import { describe, expect, test } from "bun:test"
import fs from "node:fs"
import path from "node:path"

/**
 * Nothing in the app leads to another company. Every address in the app's own code that is not ours
 * stands here with the reason it may. A new one is red until it has a reason, or is written as plain words.
 *
 * Seen here: addresses written in the code. Not seen: an address a server, a connector or the person's own work brings
 * along at run time, as a pull request's page or a sign-in page does.
 */
const PACKAGES = ["app", "desktop", "gui-plugins", "session-ui", "tui", "ui"]

const REASONS = {
  /** Our own page at another company. */
  ours: "our own page there",
  /** Nothing opens it: the program itself reads or fetches from it, or it is the connector's own address. */
  read: "the program reads it, nobody is sent there",
  /** An example in an empty field, or a name that leads nowhere. */
  example: "an example, not a link",
  notice: "a license notice",
  /** The page of the maker whose key, plan or account the person is using here. */
  account: "the person's own account there",
  /** A free program the person must have first; we may not ship it. */
  program: "a program the person needs first",
  /** Steps only the maker's own page can give. */
  steps: "steps only the maker's page has",
  /** What the person searches or opens in the built-in browser. */
  browser: "the built-in browser's own",
} as const

type Allowed = Record<string, Partial<Record<string, keyof typeof REASONS>>>

const REASONED = {
  "app/src/marketplace/catalog.json": {
    "context7.com": "steps",
    "developers.figma.com": "steps",
    "developers.notion.com": "steps",
    "docs.stripe.com": "steps",
    "github.com": "steps",
    "linear.app": "steps",
    "mcp.sentry.dev": "steps",
    "vercel.com": "steps",
    "mcp.context7.com": "read",
    "mcp.figma.com": "read",
    "mcp.linear.app": "read",
    "mcp.notion.com": "read",
    "mcp.stripe.com": "read",
    "mcp.vercel.com": "read",
  },
  "app/src/marketplace/connect-apps.ts": {
    "composio.dev": "account",
    "connect.composio.dev": "read",
    "mcp.zapier.com": "read",
    "zapier.com": "account",
  },
  "app/src/marketplace/your-apps-live.ts": { "dashboard.composio.dev": "account" },
  "app/src/openrho/named-models.tsx": {
    "openrouter.ai": "account",
  },
  "app/src/openrho/first-minute/model.ts": { "connect.composio.dev": "read" },
  "app/src/openrho/first-minute/slides/setup.tsx": { "lmstudio.ai": "program", "ollama.com": "program" },
  "app/src/openrho/git-page/page.tsx": { "cli.github.com": "program" },
  "app/src/openrho/market/other-agents.tsx": { "claude.ai": "account" },
  "app/src/openrho/market/own-connector.tsx": { "mcp.example.com": "example" },
  "app/src/openrho/paste-key.tsx": { "lmstudio.ai": "program", "ollama.com": "program" },
  // A locked model asks for the person's own yes to its maker's terms.
  "app/src/openrho/places/local.tsx": { "huggingface.co": "account" },
  "app/src/openrho/places/own-address.tsx": { "my-app.modal.run": "example" },
  "app/src/openrho/places/pulls.tsx": { "cli.github.com": "program" },
  "app/src/openrho/places/skills.tsx": { "github.com": "example" },
  "app/src/openrho/repos.tsx": { "cli.github.com": "program", "github.com": "example" },
  "app/src/providers/connect/chatgpt-usage-limit.tsx": { "chatgpt.com": "account" },
  "app/src/providers/connect/chatgpt-welcome.tsx": { "chatgpt.com": "account" },
  "app/src/providers/connect/dialog.tsx": { "code.claude.com": "program" },
  "app/src/providers/models/select-dialog.tsx": { "chatgpt.com": "account" },
  "app/src/runtime/i18n/en.ts": { "github.com": "example", "my-app.modal.run": "example" },
  "app/src/runtime/server/client.tsx": { host: "example" },
  "app/src/secrets/find.ts": { host: "example" },
  "app/src/settings/about/notices/crates.ts": {
    "core-math.gitlabpages.inria.fr": "notice",
    "github.com": "notice",
    "www.apache.org": "notice",
    "www.musl-libc.org": "notice",
  },
  "app/src/settings/about/notices/fonts.ts": { "github.com": "notice", "www.adobe.com": "notice" },
  // The LGPL notice links libsecret and its source. desktop/script/linux-secret.ts also fetches the packages from
  // archive.ubuntu.com at build time, each pinned by sha256; this test reads the src folders only, not that script.
  "app/src/settings/about/notices/notices.ts": {
    "archive.ubuntu.com": "notice",
    "github.com": "notice",
    "gitlab.gnome.org": "notice",
  },
  "app/src/settings/meet/meet.tsx": {
    "github.com": "ours",
    "www.instagram.com": "ours",
    "www.tiktok.com": "ours",
    "www.youtube.com": "ours",
    "x.com": "ours",
  },
  "gui-plugins/src/browser/address.ts": { "www.google.com": "browser" },
  "gui-plugins/src/browser/github-pr.ts": { "api.github.com": "read" },
  "gui-plugins/src/browser/history/page.ts": { "github.com": "example" },
  "gui-plugins/src/browser/passwords/section.tsx": { "example.com": "example" },
  "gui-plugins/src/browser/profile/extensions.ts": { "clients2.google.com": "read", "edge.microsoft.com": "read" },
  "gui-plugins/src/debug/main.ts": { "ui.perfetto.dev": "example" },
  "gui-plugins/src/pairing/i18n/en.ts": { "computer.example.com": "example" },
  "gui-plugins/src/pairing/machine.ts": { "tailscale.com": "program" },
  "gui-plugins/src/whiteboard/scene.ts": { "excalidraw.com": "read" },
  "tui/src/mini/demo.ts": { "example.com": "example" },
  "tui/src/parsers-config.ts": { "github.com": "read", "raw.githubusercontent.com": "read" },
  "tui/src/routes/session/form.tsx": { "example.com": "example" },
  "ui/src/theme/desktop-theme.schema.json": { "json-schema.org": "read" },
} satisfies Allowed

const ALLOWED = new Map<string, Allowed[string]>(Object.entries(REASONED))

const root = path.join(import.meta.dir, "../../..")

// Tests, labs and their stand-ins are not in the app. Every other language stands beside the
// English words, whose addresses are read here.
const OUTSIDE =
  /\.(test|lab|fixture|d)\.tsx?$|fixtures\.|\/(lab|mocks|test|assets|storybook)\/|playground|lab-model|\/i18n\/(?!en\.ts)/

const own = (host: string) => host === "rhobear.ai" || host.endsWith(".rhobear.ai")

/** This computer, an address on the person's own network, a name that can never exist, and the drawing format's own. */
const nowhere = (host: string) =>
  /^(localhost|127\.|0\.0\.0\.0|10\.|192\.168\.|www\.w3\.org$)/.test(host) || host.endsWith(".invalid")

const hosts = (text: string) =>
  [...text.matchAll(/\bhttps?:\/\/(?:[^\s/@"'`]+@)?([a-z0-9][a-z0-9.-]*)/gi)].flatMap((found) => {
    const host = found[1]!.toLowerCase().replace(/\.$/, "")

    return own(host) || nowhere(host) ? [] : [host]
  })

const files = PACKAGES.flatMap((name) =>
  fs
    .readdirSync(path.join(root, name, "src"), { recursive: true, encoding: "utf8" })
    .map((file) => `${name}/src/${file.replaceAll("\\", "/")}`)
    .filter((file) => /\.(tsx?|json|html)$/.test(file) && !OUTSIDE.test(file)),
)

const found = new Map(
  files.flatMap((file) => {
    const list = new Set(hosts(fs.readFileSync(path.join(root, file), "utf8")))

    return list.size ? [[file, list] as const] : []
  }),
)

describe("ways out of the app", () => {
  test("every address of another company has a reason to stand in the app", () => {
    const strangers = [...found].flatMap(([file, list]) =>
      [...list].flatMap((host) => (ALLOWED.get(file)?.[host] ? [] : [`${file}: ${host}`])),
    )

    expect(strangers).toEqual([])
  })

  test("the list names no address that is gone", () => {
    const gone = [...ALLOWED].flatMap(([file, list]) =>
      Object.keys(list).flatMap((host) => (found.get(file)?.has(host) ? [] : [`${file}: ${host}`])),
    )

    expect(gone).toEqual([])
  })

  test("an address in new code is seen", () => {
    expect(hosts('openExternal("https://openrouter.ai/rankings")')).toEqual(["openrouter.ai"])
    expect(hosts("see https://api.rhobear.ai/buy and http://localhost:4096")).toEqual([])
    // Ours is ours only at the end of the name.
    expect(hosts("https://rhobear.ai.example.net")).toEqual(["rhobear.ai.example.net"])
  })
})
