import { afterEach, expect, test } from "bun:test"
import { createRequire } from "node:module"
import { createComponent, createSignal } from "solid-js"
import { render } from "solid-js/web"

// Bun cannot compile Solid JSX for components. Replace the shared hyperscript preload with the real compiler, and
// import the parts after it is in place. This file runs with --isolate, so clearing the plugins touches no other file.
const require = createRequire(import.meta.url)

const solid = createRequire(require.resolve("vite-plugin-solid"))

const { transformSync } = solid("@babel/core")

Bun.plugin.clearAll()

Bun.plugin({
  name: "project-notes-offer-solid",
  setup(build) {
    build.onLoad({ filter: /\.tsx$/ }, async (args) => ({
      contents: transformSync(await Bun.file(args.path).text(), {
        filename: args.path,
        presets: [solid.resolve("babel-preset-solid"), solid.resolve("@babel/preset-typescript")],
      }).code,
      loader: "js",
    }))
    build.onLoad({ filter: /\.css$/ }, () => ({ contents: "", loader: "js" }))
  },
})

const { LanguageProvider } = await import("@/runtime/i18n/language")

const { PlatformProvider } = await import("@/runtime/platform/platform")

const { serverContext } = await import("@/runtime/server/current-context")

const { MarkdownProvider } = await import("@openrho/session-ui/context/markdown")

const { lookAtPushed } = await import("../pushed")

const { ProjectNotesOffer } = await import("./offer")

type ListInput = { location?: { directory?: string }; path?: string }

type Entry = { path: string; type: "file" | "directory" }

let lists: ListInput[] = []

// The real message list is a Solid store; a signal makes the fake notify its readers the same way.
const [current, setCurrent] = createSignal<unknown[]>([])

let listed: Entry[] = []

let flags = true

const sdk = {
  scope: "local",
  api: {
    vcs: { pushed: async () => ({ access: "ready", items: [] }) },
    experimental: {
      github: { pulls: async () => ({ items: [] }) },
      location: { instructions: async () => ({ readable: true }) },
    },
    location: { get: async () => ({ directory: "/p/app", project: { id: "p1", directory: "/p" } }) },
    file: {
      list: async (input: ListInput) => {
        lists.push(input)

        return { location: { directory: "/p/app" }, data: listed }
      },
    },
    session: { command: async () => undefined },
  },
}

const data = {
  session: {
    message: { list: () => current() },
    form: { list: () => [] },
    permission: { list: () => [] },
    sequence: <T,>(_id: string, send: () => Promise<T>) => send(),
  },
  location: { flag: () => flags },
}

const ctx = {
  data,
  sdk,
  isLocal: true,
  sync: { data: { path: { home: "/home/me" } } },
  projects: {},
}

const conn = { type: "http" as const, http: { url: "http://localhost:1", password: "x" } }

const cleanups: (() => void)[] = []

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.()
})

// Solid runs effects in a microtask, and the offer's folder question is a promise; let both land.
const settle = async () => {
  for (let index = 0; index < 20; index++) await Promise.resolve()

  await new Promise((resolve) => setTimeout(resolve, 30))

  for (let index = 0; index < 20; index++) await Promise.resolve()
}

async function mount(options: {
  messages: unknown[]
  there?: (path: string) => boolean
  files?: Entry[]
  flag?: boolean
}) {
  setCurrent(options.messages)
  lists = []
  listed = options.files ?? []
  flags = options.flag ?? true

  // SAFETY: the offer reads only the scope and the calls this fake answers.
  await lookAtPushed(sdk as never, "s1")

  const container = document.createElement("div")

  document.body.append(container)

  // SAFETY: the fake server and providers supply only the fields the offer reads.
  const dispose = render(
    () =>
      createComponent(serverContext.provider, {
        conn: conn as never,
        ctx: ctx as never,
        health: () => undefined,
        get children() {
          // SAFETY: the platform provider reads only the name and openExternal this fake sets.
          return createComponent(PlatformProvider, {
            value: { platform: "web", openExternal() {} } as never,
            get children() {
              return createComponent(LanguageProvider, {
                locale: "en",
                get children() {
                  return createComponent(MarkdownProvider, {
                    localFileExists: options.there ?? (() => false),
                    get children() {
                      return createComponent(ProjectNotesOffer, {
                        sessionID: "s1",
                        directory: "/p/app",
                        project: "p1",
                        helper: false,
                        working: false,
                      })
                    },
                  })
                },
              })
            },
          })
        },
      }),
    container,
  )

  cleanups.push(() => {
    dispose()
    container.remove()
  })

  await settle()

  return container.querySelector('[data-component="openrho-notes"]')?.textContent ?? "none"
}

let seq = 0

const idle = () => ({ type: "idle" as const, id: `idle-${++seq}`, outcome: "succeeded" as const, time: { created: 1 } })

const read = (path: string) => ({
  type: "tool" as const,
  id: `tool-${++seq}`,
  name: "read",
  state: { status: "completed", input: { path }, content: [{ type: "text", text: "" }] },
  time: { created: 1 },
})

const answer = (...content: unknown[]) => ({
  type: "assistant" as const,
  id: `answer-${++seq}`,
  agent: "build",
  model: { providerID: "test", id: "test" },
  content,
  time: { created: 1 },
})

const user = (text: string) => ({ type: "user" as const, id: `user-${++seq}`, text, time: { created: 1 } })

const execute = {
  type: "tool" as const,
  id: `tool-${++seq}`,
  name: "execute",
  state: { status: "completed", input: { code: "bun test" }, metadata: {}, content: [{ type: "text", text: "ok" }] },
  time: { created: 1 },
}

const ready = [idle(), idle(), idle(), answer(...Array.from({ length: 8 }, (_, index) => read(`/p/app/f${index}.ts`)))]

test("the offer lists every folder through the chat's own Location", async () => {
  const card = await mount({ messages: ready })

  expect(card).not.toBe("none")
  expect(lists.map((list) => list.location?.directory)).toEqual(["/p/app", "/p/app"])
  expect(lists.map((list) => list.path)).toEqual(["/p/app", "/p"])
})

test("the offer waits while the last answer is retrying", async () => {
  const retrying = {
    ...answer(),
    retry: { attempt: 1, at: Date.now(), error: { type: "unknown", message: "rate limited" } },
  }

  expect(await mount({ messages: [...ready, retrying] })).toBe("none")
})

test("the offer shows when the answer names a file that is not there, and not while it is", async () => {
  const messages = [
    ...ready,
    user("run the tests"),
    answer(execute, { type: "text", text: "All tests pass; see README.md for how to run them." }),
  ]

  expect(await mount({ messages, there: () => false })).not.toBe("none")
  expect(await mount({ messages, there: () => true })).toBe("none")
})

test("a script's reads count only with the Code Mode flag, as the timeline counts them", async () => {
  const messages = [
    idle(),
    idle(),
    idle(),
    answer({
      type: "tool",
      id: `tool-${++seq}`,
      name: "execute",
      state: {
        status: "completed",
        input: { code: "..." },
        metadata: {
          toolCalls: Array.from({ length: 8 }, (_, index) => ({
            tool: "read",
            status: "completed",
            input: { path: `/p/app/f${index}.ts` },
          })),
        },
        content: [{ type: "text", text: "" }],
      },
      time: { created: 1 },
    }),
  ]

  expect(await mount({ messages, flag: false })).toBe("none")
  expect(await mount({ messages, flag: true })).not.toBe("none")
})

test("a lowercase agents.md in the folder is not the notes the engine reads", async () => {
  expect(await mount({ messages: ready, files: [{ path: "agents.md", type: "file" }] })).not.toBe("none")
})

test("the offer goes when the notes appear after the folder was listed", async () => {
  expect(await mount({ messages: ready })).not.toBe("none")

  // Another chat, a shell or an editor writes the notes while this chat sits under its last answer.
  listed = [{ path: "AGENTS.md", type: "file" }]
  setCurrent([...ready, answer(read("/p/app/another.ts"))])
  await settle()

  const card = document.body.querySelector('[data-component="openrho-notes"]')
  expect(card?.textContent ?? "none").toBe("none")
  expect(lists.map((list) => list.path)).toEqual(["/p/app", "/p", "/p/app", "/p"])
})
