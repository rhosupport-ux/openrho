import { afterEach, describe, expect, test } from "bun:test"
import { LocalModels } from "@openrho/core/rho/local-models"
import { totalmem } from "node:os"

const GB = 1e9
const real = globalThis.fetch
afterEach(() => void (globalThis.fetch = real))

/** Answers by the start of the address; everything else is not there. */
const serve = (answers: Record<string, (body: unknown) => Response | Promise<Response>>) => {
  const asked: { url: string; body: unknown }[] = []
  globalThis.fetch = Object.assign(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      const body: unknown = typeof init?.body === "string" ? JSON.parse(init.body) : undefined
      asked.push({ url, body })
      const found = Object.keys(answers).find((start) => url.startsWith(start))
      if (!found) throw new TypeError("connection refused")
      return answers[found]!(body)
    },
    { preconnect: real.preconnect },
  )
  return asked
}

const repo = (...files: [string, number][]) => ({ siblings: files.map(([rfilename, size]) => ({ rfilename, size })) })
const settled = async (id: string) => {
  for (;;) {
    const found = (await LocalModels.state()).downloads.find((item) => item.id === id)
    if (found?.state !== "running") return found
    await Bun.sleep(5)
  }
}

describe("local models", () => {
  test("a model needs a third more than its file, and leaves room for everything else", () => {
    expect([4.7, 7, 7.2].map((size) => LocalModels.fit(size * GB, 16 * GB))).toEqual(["well", "tight", "no"])
  })

  test("adds up the parts of a size, leaves helper files out, and marks the one to take", () => {
    const value = repo(
      ["README.md", 100],
      ["mmproj-F16.gguf", GB],
      ["MTP/mtp-Big-Q4_K_M.gguf", GB],
      ["Big-Q8_0.gguf", 9 * GB],
      ["Big-Q4_K_M.gguf", 4 * GB],
      ["Big-UD-Q2_K_XL.gguf", 2 * GB],
      ["BF16/Big-BF16-00001-of-00002.gguf", 10 * GB],
      ["BF16/Big-BF16-00002-of-00002.gguf", 6 * GB],
    )
    const all = LocalModels.versions(value, 16 * GB)
    expect(all.map((item) => [item.size, item.bytes / GB, item.parts, item.fit, item.best])).toEqual([
      ["UD-Q2_K_XL", 2, 1, "well", false],
      ["Q4_K_M", 4, 1, "well", true],
      ["Q8_0", 9, 1, "no", false],
      ["BF16", 16, 2, "no", false],
    ])
    expect(LocalModels.versions(value, 7 * GB).find((item) => item.best)?.size).toBe("UD-Q2_K_XL")
    expect(LocalModels.versions(value, 2 * GB).some((item) => item.best)).toBe(false)
  })

  test("names who made the model, not who packed it, and leaves out what cannot talk", () => {
    const item = {
      id: "unsloth/gpt-oss-20b-GGUF",
      gated: false,
      downloads: 5,
      pipeline_tag: "text-generation",
      tags: ["base_model:quantized:openai/gpt-oss-20b", "base_model:openai/gpt-oss-20b", "license:apache-2.0"],
      gguf: { total: 20 * GB, context_length: 131072, chat_template: "{% if tools %}" },
    }
    expect(LocalModels.entry(item, 64 * GB)).toEqual({
      model: "unsloth/gpt-oss-20b-GGUF",
      name: "gpt-oss-20b",
      maker: "openai",
      by: "unsloth",
      downloads: 5,
      locked: false,
      images: false,
      tools: true,
      license: "apache-2.0",
      context: 131072,
      bytes: 12 * GB,
      fit: "well",
    })
    expect(LocalModels.entry({ ...item, pipeline_tag: "feature-extraction" }, 64 * GB)).toBeUndefined()
    expect(LocalModels.entry({ ...item, id: "a/b/../c" }, 64 * GB)).toBeUndefined()
  })

  test("the first list leaves out what nobody asked for by name; a search finds it", async () => {
    const chat = (id: string) => ({ id, pipeline_tag: "text-generation" })
    serve({
      "https://huggingface.co/api/models": () => Response.json([chat("a/Good-GGUF"), chat("b/Good-Uncensored-GGUF")]),
    })
    expect((await LocalModels.search(" ")).map((item) => item.name)).toEqual(["Good"])
    expect(await LocalModels.search("good")).toHaveLength(2)
  })

  test("where nothing of the first list runs well here, it is asked again for what this memory holds", async () => {
    const model = (id: string, total: number, license = "apache-2.0") =>
      ({ id, pipeline_tag: "image-text-to-text", tags: [`license:${license}`], gguf: { total, chat_template: "{% if tools %}" } })
    const list = "https://huggingface.co/api/models?filter=gguf&sort=downloads&direction=-1&limit=40&search="
    const asked = serve({
      [`${list}&num_parameters=max:`]: () =>
        Response.json([
          model("stranger/Odd-9B-GGUF", 3e6),
          model("Qwen/Small-GGUF", 2e6),
          model("unsloth/Small-GGUF", 2e6),
          model("Qwen/Closed-GGUF", 1.5e6, "other"),
          model("unsloth/Small-Uncensored-GGUF", 1.2e6),
          model("unsloth/Smaller-GGUF", 1e6),
        ]),
      [list]: () => Response.json([model("unsloth/Big-GGUF", 1e13)]),
    })
    expect((await LocalModels.search("")).map((item) => item.model)).toEqual([
      "Qwen/Small-GGUF",
      "unsloth/Smaller-GGUF",
      "unsloth/Big-GGUF",
    ])
    const largest = Number(/num_parameters=max:(\d+)/.exec(asked[1]!.url)?.[1])
    expect(LocalModels.fit(Math.round(largest * 0.6), totalmem())).toBe("well")
    expect(LocalModels.fit(Math.round(largest * 0.61), totalmem())).not.toBe("well")
  })

  test("a first list with a model that runs well is asked for once", async () => {
    const asked = serve({
      "https://huggingface.co/api/models": () =>
        Response.json([{ id: "a/Good-GGUF", pipeline_tag: "text-generation", gguf: { total: 1e6, chat_template: "{% if tools %}" } }]),
    })
    await LocalModels.search("")
    expect(asked).toHaveLength(1)
  })

  test("Ollama fetches it, and the state says how far it is and when it is here", async () => {
    const asked = serve({
      "https://huggingface.co/": () => Response.json(repo(["Tiny-Q4_K_M.gguf", 1000])),
      "http://127.0.0.1:11434/api/tags": () => Response.json({ models: [{}] }),
      "http://127.0.0.1:11434/api/pull": () =>
        new Response(
          ['{"status":"pulling manifest"}', '{"digest":"a","total":1000,"completed":400}', '{"status":"success"}'].join(
            "\n",
          ),
        ),
    })
    const first = await LocalModels.download({ runner: "ollama", model: "me/Tiny-GGUF", size: "Q4_K_M" })
    expect(first).toMatchObject({ state: "running", total: 1000 })
    expect(await settled(first.id)).toMatchObject({ state: "done", done: 1000 })
    expect(asked.find((item) => item.url.endsWith("/api/pull"))?.body).toEqual({ model: "hf.co/me/Tiny-GGUF:Q4_K_M" })
    expect((await LocalModels.state()).runners[0]).toMatchObject({ id: "ollama", state: "running", models: 1 })
    LocalModels.stop(first.id)
    expect((await LocalModels.state()).downloads.some((item) => item.id === first.id)).toBe(false)
  })

  test("says what went wrong: Ollama's own words, a cut line, a model in parts, no room", async () => {
    const pull = { answer: '{"error":"pull model manifest: 403"}' }
    serve({
      "https://huggingface.co/api/models/me/Parts": () =>
        Response.json(repo(["A-Q4_K_M-00001-of-00002.gguf", 10], ["A-Q4_K_M-00002-of-00002.gguf", 10])),
      "https://huggingface.co/api/models/me/Huge": () => Response.json(repo(["A-Q4_K_M.gguf", 1e18])),
      "https://huggingface.co/": () => Response.json(repo(["A-Q4_K_M.gguf", 1000])),
      "http://127.0.0.1:11434/api/tags": () => Response.json({ models: [] }),
      "http://127.0.0.1:11434/api/pull": () => new Response(pull.answer),
    })
    const get = (model: string) => LocalModels.download({ runner: "ollama", model, size: "Q4_K_M" })
    expect(await settled((await get("me/A")).id)).toMatchObject({
      state: "failed",
      reason: "Ollama says: pull model manifest: 403",
    })
    pull.answer = '{"digest":"a","total":1000,"completed":400}'
    expect((await settled((await get("me/A")).id))?.reason).toContain("goes on where it was")
    await expect(get("me/Parts")).rejects.toThrow("several files")
    await expect(get("me/Huge")).rejects.toThrow("Not enough room")
    await expect(get("../../whoami")).rejects.toThrow("not a model's name")
  })

  test("stopping a download at Ollama ends it as stopped, not as failed", async () => {
    serve({
      "https://huggingface.co/": () => Response.json(repo(["A-Q4_K_M.gguf", 1000])),
      "http://127.0.0.1:11434/api/tags": () => Response.json({ models: [] }),
      "http://127.0.0.1:11434/api/pull": () => new Promise(() => {}),
    })
    const wait = globalThis.fetch
    globalThis.fetch = Object.assign(
      (input: string | URL | Request, init?: RequestInit) =>
        Promise.race([
          wait(input, init),
          new Promise<never>((_, reject) =>
            init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))),
          ),
        ]),
      { preconnect: real.preconnect },
    )
    const job = await LocalModels.download({ runner: "ollama", model: "me/Stopped", size: "Q4_K_M" })
    LocalModels.stop(job.id)
    expect((await settled(job.id))?.state).toBe("stopped")
  })

  test("LM Studio fetches it by its link, and is asked how far it is", async () => {
    const asked = serve({
      "https://huggingface.co/": () => Response.json(repo(["A-Q4_K_M.gguf", 1000])),
      "http://127.0.0.1:1234/api/v1/models/download/status/job_1": () =>
        Response.json({ job_id: "job_1", status: "completed", downloaded_bytes: 1000 }),
      "http://127.0.0.1:1234/api/v1/models/download": () => Response.json({ job_id: "job_1", status: "downloading" }),
      "http://127.0.0.1:1234/api/v1/models": () => Response.json({ models: [] }),
    })
    const job = await LocalModels.download({ runner: "lmstudio", model: "me/A-GGUF", size: "Q4_K_M" })
    expect(await settled(job.id)).toMatchObject({ state: "done" })
    expect(asked.find((item) => item.url.endsWith("/download"))?.body).toEqual({
      model: "https://huggingface.co/me/A-GGUF",
      quantization: "Q4_K_M",
    })
  })

  test("knows where each program lives, by system", () => {
    expect(LocalModels.places("lmstudio", "linux", "/home/a")[0]).toBe("/home/a/.lmstudio/bin/lms")
    expect(LocalModels.places("ollama", "darwin", "/Users/a")[0]).toContain("/Applications/Ollama.app")
    expect(totalmem()).toBeGreaterThan(0)
  })
})
