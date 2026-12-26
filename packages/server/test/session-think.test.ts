import fs from "node:fs/promises"
import path from "node:path"
import { expect } from "bun:test"
import { Effect } from "effect"
import { tmpdir } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { startServer } from "./fixture/server"

type Asked = { effort?: string; last: string }

/** A model that thinks without end at "high", and answers at once at any lower level. */
const model = () => {
  const asked: Asked[] = []
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    idleTimeout: 60,
    fetch: async (request) => {
      const body = (await request.json()) as { reasoning_effort?: string; messages: { content: unknown }[] }
      asked.push({ effort: body.reasoning_effort, last: JSON.stringify(body.messages.at(-1)?.content) })
      const encode = (delta: object, finish: string | null = null) =>
        new TextEncoder().encode(
          `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`,
        )
      let gone = false
      return new Response(
        new ReadableStream({
          async start(controller) {
            controller.enqueue(encode({ role: "assistant" }))
            while (body.reasoning_effort === "high" && !gone) {
              controller.enqueue(encode({ reasoning_content: "hm " }))
              await Bun.sleep(20)
            }
            if (gone) return
            controller.enqueue(encode({ content: "Here it is." }))
            controller.enqueue(encode({}, "stop"))
            controller.enqueue(new TextEncoder().encode("data: [DONE]\n\n"))
            controller.close()
          },
          cancel: () => void (gone = true),
        }),
        { headers: { "content-type": "text/event-stream" } },
      )
    },
  })
  return { asked, url: `http://127.0.0.1:${server.port}/v1`, stop: () => server.stop(true) }
}

it.live(
  "a thought that takes too long can be cut short for one answer, or made shorter from then on",
  () =>
    Effect.gen(function* () {
      const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("openrho-think-")))
      const global = path.join(tmp.path, "global")
      const project = path.join(tmp.path, "project")
      const llm = yield* Effect.acquireRelease(Effect.sync(model), (made) => Effect.sync(made.stop))
      yield* Effect.promise(async () => {
        await Promise.all([fs.mkdir(global, { recursive: true }), fs.mkdir(project, { recursive: true })])
        await fs.writeFile(
          path.join(global, "openrho.jsonc"),
          JSON.stringify({
            model: "slow/thinker",
            providers: {
              slow: {
                package: "@ai-sdk/openai-compatible",
                settings: { baseURL: llm.url, apiKey: "none" },
                models: {
                  thinker: {
                    capabilities: { reasoning: { supported: true, effort: ["none", "low", "medium", "high"] } },
                  },
                },
              },
            },
          }),
        )
      })
      const server = yield* startServer(global)
      const call = async (method: string, route: string, body?: unknown) => {
        const response = await fetch(new URL(route, server.base), {
          method,
          headers: { ...server.headers, "content-type": "application/json" },
          body: body === undefined ? undefined : JSON.stringify(body),
        })
        const text = await response.text()
        expect({ route, ok: response.ok, text }).toMatchObject({ ok: true })
        return text ? JSON.parse(text) : undefined
      }
      const until = async (what: string, done: () => boolean | Promise<boolean>) => {
        const end = Date.now() + 8_000
        while (Date.now() < end) {
          if (await done()) return
          await Bun.sleep(30)
        }
        throw new Error(`never: ${what}`)
      }

      yield* Effect.promise(async () => {
        const high = { providerID: "slow", id: "thinker", variant: "high" }
        const chat = (await call("POST", "/api/session", { location: { directory: project }, model: high })).data
        const at = `/api/session/${chat.id}`
        const level = async () => (await call("GET", at)).data.model.variant
        const last = async () => (await call("GET", `${at}/message?order=desc&limit=1`)).data[0]
        const thinking = async () => {
          const message = await last()
          return message?.type === "assistant" && message.content.at(-1)?.type === "reasoning" && !message.time.completed
        }
        // Changing the level back is a message of its own, so the answer is not always the last one.
        const answers = async (count: number) =>
          JSON.stringify((await call("GET", `${at}/message?limit=50`)).data).split("Here it is.").length - 1 === count
        const think = async (how: string) => (await call("POST", `${at}/interrupt?think=${how}`)).interrupted
        const turns = () => llm.asked.filter((item) => /Go|now|less/.test(item.last))

        expect(await think("answer")).toBe(false)

        await call("POST", `${at}/prompt`, { text: "Go" })
        await until("the first thought", thinking)
        expect(await think("answer")).toBe(true)
        await until("the quick answer", () => answers(1))
        expect(turns().at(-1)).toMatchObject({ effort: "none", last: expect.stringContaining("Answer now") })
        await until("the old level is back", async () => (await level()) === "high")

        // Nothing is thinking any more, so nothing is sent.
        expect(await think("less")).toBe(false)

        await call("POST", `${at}/prompt`, { text: "Go again" })
        await until("the second thought", thinking)
        expect(await think("less")).toBe(true)
        await until("the shorter answer", () => answers(2))
        expect(turns().at(-1)).toMatchObject({ effort: "medium", last: expect.stringContaining("Think less") })
        await Bun.sleep(200)
        expect(await level()).toBe("medium")
      })
    }),
  { timeout: 40_000 },
)
