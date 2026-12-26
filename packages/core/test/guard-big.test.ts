import { describe, expect, test, spyOn } from "bun:test"
import { Schema } from "effect"
import { Guard } from "@openrho/schema/guard"
import { GuardBig } from "../src/guard/big"
import { GuardPurse } from "../src/guard/purse"
import * as RhoAccount from "../src/rho/account"
import * as RhoSession from "../src/rho/session"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { Effect } from "effect"
import { credentialFile, rhoHome } from "../src/rho/session"

const local = { id: "ollama/qwen3", local: true }
const account = { id: "rhobear/glm-5.3-flash" }

describe("a big job", () => {
  test("four helpers are everyday work, five are a question", () => {
    expect(GuardBig.when({ helpers: { size: 4, model: account } })).toBe(false)
    expect(GuardBig.when({ helpers: { size: 5, model: account } })).toBe(true)
    expect(GuardBig.when({ helpers: { size: 40, model: account } })).toBe(true)
  })

  test("helpers in a loop are a question, because nobody knows how many there will be", () => {
    expect(GuardBig.when({ helpers: { size: "unknown", model: account } })).toBe(true)
  })

  test("a model on the person's own computer never asks, however many helpers it starts", () => {
    expect(GuardBig.when({ helpers: { size: 8, model: local } })).toBe(false)
    expect(GuardBig.when({ helpers: { size: "unknown", model: local } })).toBe(false)
  })

  test("five pictures are a question, one picture at four cents is not", () => {
    expect(GuardBig.when({ paid: { makes: "picture", size: 5, price: 0.04 } })).toBe(true)
    expect(GuardBig.when({ paid: { makes: "picture", size: 4, price: 0.04 } })).toBe(false)
    expect(GuardBig.when({ paid: { makes: "picture", size: 1, price: 0.04 } })).toBe(false)
  })

  test("a tool whose own price passes a dollar asks even for one piece", () => {
    expect(GuardBig.when({ paid: { makes: "video", size: 1, price: 1.5 } })).toBe(true)
    expect(GuardBig.when({ paid: { makes: "video", size: 1, price: 1 } })).toBe(false)
    expect(GuardBig.when({ paid: { makes: "video", size: 1 } })).toBe(false)
  })

  test("nothing it will use is no question: a chat step, a read, a search", () => {
    expect(GuardBig.when({})).toBe(false)
    expect(GuardBig.when({ helpers: { size: 0 } })).toBe(false)
    expect(GuardBig.when({ paid: { makes: "picture", size: 0 } })).toBe(false)
  })

  test("the same job after a yes is not asked again", () => {
    const job: GuardBig.Job = { helpers: { size: 8, model: account } }
    expect(GuardBig.again(GuardBig.agreed(job), job)).toBe(false)
  })

  test("a job that grows to more than twice what was said asks again", () => {
    const was = GuardBig.agreed({ helpers: { size: 8, model: account }, paid: { makes: "picture", size: 12 } })
    expect(was).toEqual({ helpers: 8, model: "rhobear/glm-5.3-flash", pieces: 12, makes: "picture" })
    expect(GuardBig.again(was, { helpers: { size: 16, model: account }, paid: { makes: "picture", size: 12 } })).toBe(
      false,
    )
    expect(GuardBig.again(was, { helpers: { size: 17, model: account }, paid: { makes: "picture", size: 12 } })).toBe(
      true,
    )
    expect(GuardBig.again(was, { helpers: { size: 8, model: account }, paid: { makes: "picture", size: 25 } })).toBe(
      true,
    )
  })

  test("a job that spends on something nobody heard about asks again", () => {
    expect(GuardBig.again({ helpers: 8 }, { helpers: { size: 8 }, paid: { makes: "picture", size: 6 } })).toBe(true)
    expect(GuardBig.again({ pieces: 6 }, { helpers: { size: 8 } })).toBe(true)
    // A yes to a loop holds for the next loop too; a yes to eight does not, for a loop could run more often.
    expect(GuardBig.again(GuardBig.agreed({ helpers: { size: "unknown" } }), { helpers: { size: "unknown" } })).toBe(
      false,
    )
    expect(GuardBig.again(GuardBig.agreed({ helpers: { size: "unknown" } }), { helpers: { size: 40 } })).toBe(false)
    expect(GuardBig.again({ helpers: 8 }, { helpers: { size: "unknown" } })).toBe(true)
  })

  test("a dearer job of the same kind is asked again after a local-helper mixed yes", () => {
    const was = GuardBig.agreed({
      helpers: { size: 8, model: { id: "ollama/qwen3", local: true } },
      paid: { makes: "picture", size: 12, price: 0.04 },
    })
    expect(was.price).toBe(0.48)
    expect(
      GuardBig.again(was, {
        helpers: { size: 8, model: { id: "ollama/qwen3", local: true } },
        paid: { makes: "picture", size: 12, price: 0.5 },
      }),
    ).toBe(true)
  })

  test("a yes to helpers on one model or purse does not cover another", () => {
    expect(
      GuardBig.again({ helpers: 8, model: "rhobear/a" }, { helpers: { size: 8, model: { id: "rhobear/b" } } }),
    ).toBe(true)
    expect(
      GuardBig.again(
        { helpers: 8, purse: "plan" },
        { helpers: { size: 8 }, purse: { kind: "key", provider: "openai" } },
      ),
    ).toBe(true)
    expect(
      GuardBig.again(
        { helpers: 8, model: "rhobear/a", purse: "plan" },
        { helpers: { size: 8, model: { id: "rhobear/a" } }, purse: { kind: "plan", left: 1 } },
      ),
    ).toBe(false)
  })

  test("a yes to one kind of paid piece does not cover another kind", () => {
    const was = GuardBig.agreed({ paid: { makes: "voice", size: 1, price: 1.5 } })
    expect(was).toEqual({ pieces: 1, makes: "voice", price: 1.5 })
    // The same count of another kind is spend nobody heard about.
    expect(GuardBig.again(was, { paid: { makes: "video", size: 1, price: 1.5 } })).toBe(true)
    expect(GuardBig.again(was, { paid: { makes: "voice", size: 1, price: 1.5 } })).toBe(false)
    // A job that now makes two kinds where the yes was for one is spend nobody heard about too.
    expect(GuardBig.again(was, { paid: { makes: "voice", size: 1 }, also: [{ makes: "video", size: 1 }] })).toBe(true)
  })
})

describe("what a big job costs", () => {
  test("pieces with a price of their own", () => {
    expect(GuardBig.cost({ paid: { makes: "picture", size: 12, price: 0.05 } })).toEqual({ usd: 0.6, known: true })
  })

  test("helpers priced by what they used in this chat so far", () => {
    expect(GuardBig.cost({ helpers: { size: 8, costEach: 0.075 } })).toEqual({ usd: 0.6, known: true })
  })

  test("no history and no price: not known, never guessed", () => {
    expect(GuardBig.cost({ helpers: { size: 8 } })).toEqual({ usd: 0, known: false })
    expect(GuardBig.cost({})).toBeUndefined()
  })

  test("one part without a price makes the sum the least it costs", () => {
    expect(GuardBig.cost({ helpers: { size: 8 }, paid: { makes: "picture", size: 12, price: 0.05 } })).toEqual({
      usd: 0.6,
      known: false,
    })
  })

  test("a local helper is free, so a mixed job's price is known", () => {
    expect(
      GuardBig.cost({
        helpers: { size: 8, model: { id: "ollama/qwen3", local: true } },
        paid: { makes: "picture", size: 12, price: 0.04 },
      }),
    ).toEqual({ usd: 0.48, known: true })
  })

  test("a price is the one our connector lists for the tool, never one from here", () => {
    expect(GuardBig.listed({ rhobear: { available: true, price_usd: 0.04 } })).toBe(0.04)
    expect(GuardBig.listed({ rhobear: { available: true, price_usd: 0 } })).toBe(0)
    expect(GuardBig.listed({ rhobear: { available: true } })).toBeUndefined()
    expect(GuardBig.listed({ rhobear: { price_usd: "0.04" } })).toBeUndefined()
    expect(GuardBig.listed(undefined)).toBeUndefined()
  })

  test("four pieces that pass a dollar together are a question", () => {
    expect(GuardBig.when({ paid: { makes: "part", size: 4, price: 0.5 } })).toBe(true)
    expect(GuardBig.when({ paid: { makes: "part", size: 2, price: 0.5 } })).toBe(false)
  })

  test("dollars in one shape everywhere", () => {
    expect(GuardBig.dollars(0.6)).toBe("$0.60")
    expect(GuardBig.dollars(0.04)).toBe("$0.040")
    expect(GuardBig.dollars(12.4)).toBe("$12.40")
  })
})

describe("what the card says", () => {
  test("how many, and the model when the job names one", () => {
    const job = { helpers: { size: 8, model: account } }
    const found = GuardBig.finding({ job, purse: { kind: "credit" }, key: "job" })
    expect(found.kind).toBe("big")
    expect(found.say).toBe("big")
    expect(found.big).toEqual({ helpers: 8, model: "rhobear/glm-5.3-flash", purse: "credit" })
    expect(found.title).toBe("start a big job: 8 helpers")
    expect(GuardBig.says({ job })).toBe("Started 8 helpers, price not known")
  })

  test("a loop says as many as it finds", () => {
    const found = GuardBig.finding({ job: { helpers: { size: "unknown" } }, purse: { kind: "credit" }, key: "job" })
    expect(found.big).toEqual({ loop: true, purse: "credit" })
    expect(found.title).toBe("start a big job: as many helpers as it finds")
  })

  test("the price of the whole job, and that it is the least when one part has none", () => {
    const found = GuardBig.finding({
      job: { helpers: { size: 8 }, paid: { makes: "picture", size: 12, price: 0.05 } },
      purse: { kind: "credit", left: 12.4, unit: "dollars" },
      key: "job",
    })
    expect(found.big).toEqual({
      helpers: 8,
      makes: "picture",
      pieces: 12,
      price: 0.6,
      atLeast: true,
      purse: "credit",
      left: 12.4,
      unit: "dollars",
    })
  })

  test("a job that makes two kinds says both, and what both cost", () => {
    const found = GuardBig.finding({
      job: { paid: { makes: "picture", size: 4, price: 0.04 }, also: [{ makes: "video", size: 1, price: 1.5 }] },
      purse: { kind: "credit", left: 10.2, unit: "dollars" },
      key: "job",
    })
    expect(found.big).toMatchObject({
      makes: "picture",
      pieces: 4,
      also: [{ makes: "video", pieces: 1 }],
      price: 1.66,
    })
    expect(found.title).toBe("start a big job: 4 pictures and 1 video")
    expect(
      GuardBig.says({
        job: { paid: { makes: "picture", size: 4, price: 0.04 }, also: [{ makes: "video", size: 1, price: 1.5 }] },
      }),
    ).toBe("Started 4 pictures and 1 video, about $1.66")
  })

  test("each purse says where the money comes from and what is left there", () => {
    const plan = GuardBig.purseFacts({ kind: "plan", left: 3212, calls: 5000, unit: "calls" })
    expect(plan).toEqual({ purse: "plan", left: 3212, calls: 5000, unit: "calls" })
    expect(GuardBig.purseFacts({ kind: "key", provider: "openai" })).toEqual({ purse: "key", provider: "openai" })
    expect(GuardBig.purseFacts({ kind: "local" })).toEqual({ purse: "local" })
  })
})

describe("a Code Mode script, read before it runs", () => {
  const picture: GuardBig.PaidTool = {
    names: ["rhobear.image_generate", "rhobear_image_generate"],
    makes: "picture",
    price: 0.04,
  }

  const video: GuardBig.PaidTool = {
    names: ["rhobear.video_make", "rhobear_video_make"],
    makes: "video",
    price: 1.5,
  }

  test("five calls to agent() are five helpers", () => {
    const job = GuardBig.reads({
      code: ["await agent('a')", "await agent('b')", "await agent('c')", "await agent('d')", "await agent('e')"].join(
        "\n",
      ),
      paid: [],
    })
    expect(job.helpers?.size).toBe(5)
    expect(GuardBig.when(job)).toBe(true)
  })

  test("four calls are four helpers, and not a question", () => {
    const job = GuardBig.reads({
      code: "await agent('a'); await agent('b'); await agent('c'); await agent('d')",
      paid: [],
    })
    expect(job.helpers?.size).toBe(4)
    expect(GuardBig.when(job)).toBe(false)
  })

  test("helpers in a for loop, a .map and Promise.all are unknown", () => {
    for (const code of [
      "for (const item of items) { await agent(item) }",
      "await Promise.all(items.map(async (item) => { return agent(item) }))",
      "for (const item of items) await agent(item)",
      "let n = 0; while (n < 10) { await agent(String(n)); n++ }",
    ])
      expect(GuardBig.reads({ code, paid: [] }).helpers?.size).toBe("unknown")
  })

  test("a script too big to read closely says unknown rather than stalling", () => {
    // 300 loops over two written helpers would be 600; past the cap the reader says unknown, which asks anyway.
    const code = Array.from({ length: 300 }, () => "await Promise.all(['a', 'b'].map((x) => agent(x)))").join("\n")
    expect(GuardBig.reads({ code, paid: [] }).helpers?.size).toBe("unknown")
  })

  test("a helper started by a worker handle counts too", () => {
    const job = GuardBig.reads({ code: "const w = await agent.start({})\nawait w.ask('x')", paid: [] })
    expect(job.helpers?.size).toBe(1)
  })

  test("a name in a comment or a string is not a call", () => {
    const job = GuardBig.reads({
      code: ["// await agent('a')", "const text = \"agent('b')\"", "await agent('c')"].join("\n"),
      paid: [],
    })
    expect(job.helpers?.size).toBe(1)
  })

  test("a helper passed as a value is counted once for each item of the list", () => {
    const size = (code: string) => GuardBig.reads({ code, paid: [] }).helpers?.size
    expect(size("const files = [1,2,3,4,5,6,7,8]\nawait Promise.all(files.map(agent))")).toBe(8)
    expect(size("await Promise.all(Array.from({ length: 6 }, agent))")).toBe(6)
    // A plain reference, as when the script gives the helper another name, is still one helper.
    expect(size("const go = agent\nawait go('a')")).toBe(1)
  })

  test("a helper called inside a template's ${...} is counted", () => {
    const size = (code: string) => GuardBig.reads({ code, paid: [] }).helpers?.size
    expect(size("const text = `Report:\n${await agent('a')}`")).toBe(1)
    expect(
      size("const files = [1,2,3,4,5,6,7,8]\nconst text = `${await Promise.all(files.map((f) => agent(f)))}`"),
    ).toBe(8)
    // The braces of an object inside the interpolation do not end it early.
    expect(size("const t = `x ${ { a: 1 }.a } y`\nawait agent('real')")).toBe(1)
  })

  test("helpers that name more than one model say so, so nobody calls them free", () => {
    const two =
      'await Promise.all([1,2,3].map(() => agent("a", { model: "openai/gpt" }))); await Promise.all([1,2,3].map(() => agent("b", { model: "anthropic/x" })))'
    const job = GuardBig.reads({ code: two, paid: [] })
    expect(job.helpers).toEqual({ size: 6, mixed: true })
    expect(GuardBig.when(job)).toBe(true)
    // One model, or none, is not mixed: the chat's own model pays for helpers that name none.
    expect(GuardBig.reads({ code: "await agent('a', { model: 'openai/gpt' })", paid: [] }).helpers).toEqual({
      size: 1,
      model: { id: "openai/gpt", local: false },
    })
    expect(GuardBig.reads({ code: "await agent('a')", paid: [] }).helpers).toEqual({ size: 1 })
    // Two models, both on this computer: still free, so still no question.
    const here = GuardBig.reads({
      code: 'await agent("a", { model: "ollama/qwen3" }); await agent("b", { model: "lmstudio/llama" })',
      paid: [],
    })
    expect(here.helpers).toEqual({ size: 2, mixed: true, local: true })
    expect(GuardBig.when(here)).toBe(false)
  })

  test("a long document in a template literal is read once, not line by line", () => {
    const code = [
      "const text = `",
      ...Array.from({ length: 4000 }, (_, i) => `line ${i} of a long document that names no tool`),
      "`",
      "await write({ path: 'doc.md', content: text })",
    ].join("\n")
    const at = performance.now()
    expect(GuardBig.reads({ code, paid: [] })).toEqual({})
    // The square of the lines took seconds; a single pass takes milliseconds.
    expect(performance.now() - at).toBeLessThan(1000)
  })

  test("pictures the script asks for, with the tool's own price", () => {
    const job = GuardBig.reads({
      code: "for (const p of prompts) { await tools.rhobear.image_generate({ prompt: p }) }",
      paid: [picture],
    })
    expect(job.paid).toEqual({ makes: "picture", size: "unknown", price: 0.04 })
    expect(GuardBig.when(job)).toBe(true)
  })

  test("one picture by its flattened name is not a question", () => {
    const job = GuardBig.reads({ code: "await tools.rhobear_image_generate({ prompt: 'a cat' })", paid: [picture] })
    expect(job.paid).toEqual({ makes: "picture", size: 1, price: 0.04 })
    expect(GuardBig.when(job)).toBe(false)
  })

  test("a tool whose price passes a dollar is a question on its own", () => {
    const job = GuardBig.reads({
      code: "await tools.rhobear.video_make({ prompt: 'a cat' })",
      paid: [{ names: ["rhobear.video_make"], makes: "video", price: 1.2 }],
    })
    expect(GuardBig.when(job)).toBe(true)
  })

  test("a paid tool called by its bracket name is counted", () => {
    const job = GuardBig.reads({
      code: [
        "const prompts = [1,2,3,4,5,6,7,8,9,10,11,12]",
        'await Promise.all(prompts.map((p) => tools.rhobear["image_generate"]({ prompt: p })))',
      ].join("\n"),
      paid: [picture],
    })
    expect(job.paid).toEqual({ makes: "picture", size: 12, price: 0.04 })
    expect(GuardBig.when(job)).toBe(true)
  })

  test("a paid tool called by both bracket names is counted", () => {
    const job = GuardBig.reads({
      code: [
        "const prompts = [1,2,3,4,5,6,7,8,9,10,11,12]",
        'await Promise.all(prompts.map((p) => tools["rhobear"]["image_generate"]({ prompt: p })))',
      ].join("\n"),
      paid: [picture],
    })
    expect(job.paid).toEqual({ makes: "picture", size: 12, price: 0.04 })
    expect(GuardBig.when(job)).toBe(true)
  })

  test("a script that makes two kinds of paid piece prices them together", () => {
    const code = [
      "await Promise.all([1, 2, 3, 4].map(() => tools.rhobear.image_generate({ prompt: 'x' })))",
      "await tools.rhobear.video_make({ prompt: 'y' })",
    ].join("\n")
    const job = GuardBig.reads({ code, paid: [picture, video] })
    // $0.16 of pictures and $1.50 of video: over a dollar together, though neither kind is.
    expect(job.paid).toEqual({ makes: "picture", size: 4, price: 0.04 })
    expect(job.also).toEqual([{ makes: "video", size: 1, price: 1.5 }])
    expect(GuardBig.cost(job)).toEqual({ usd: 1.66, known: true })
    expect(GuardBig.when(job)).toBe(true)
    expect(GuardBig.says({ job })).toBe("Started 4 pictures and 1 video, about $1.66")
  })

  test("two tools that make the same thing at different prices are priced together", () => {
    const edit: GuardBig.PaidTool = { names: ["rhobear.image_edit"], makes: "picture", price: 0.5 }
    const code = [
      "await Promise.all([1, 2].map(() => tools.rhobear.image_generate({ prompt: 'x' })))",
      "await Promise.all([1, 2].map(() => tools.rhobear.image_edit({ prompt: 'y' })))",
    ].join("\n")
    const job = GuardBig.reads({ code, paid: [picture, edit] })
    // 2 x $0.04 and 2 x $0.50: a dollar and eight cents, with no one price for a picture.
    expect(job.paid).toEqual({ makes: "picture", size: 4, usd: 1.08 })
    expect(GuardBig.cost(job)).toEqual({ usd: 1.08, known: true })
    expect(GuardBig.when(job)).toBe(true)
  })

  test("helpers over a list the script writes out are counted", () => {
    const size = (code: string) => GuardBig.reads({ code, paid: [] }).helpers?.size
    expect(size("await Promise.all([agent('a'), agent('b')])")).toBe(2)
    expect(size("await Promise.all(['a', 'b', 'c'].map((x) => agent(x)))")).toBe(3)
    expect(size("const files = ['a', 'b,c',]\nawait Promise.all(files.map((f) => agent(f)))")).toBe(2)
    expect(size("for (const f of ['a', 'b']) { await agent(f); await agent(f) }")).toBe(4)
    expect(size("for (let i = 0; i < 6; i++) await agent('x')")).toBe(6)
    expect(size("await Promise.all(Array.from({ length: 8 }).map(() => agent('x')))")).toBe(8)
    // Array.from's own mapper is the loop; this is how an agent writes a fan-out in one line.
    expect(size("await Promise.all(Array.from({ length: 8 }, (_, i) => agent(String(i))))")).toBe(8)
    expect(size("await Promise.all(Array.from({ length: 4 }, (_, i) => agent(String(i))))")).toBe(4)
    // A list that grows, or one that comes from somewhere else, is not known.
    expect(size("const files = ['a']\nfiles.push(more)\nawait Promise.all(files.map((f) => agent(f)))")).toBe("unknown")
    expect(size("await Promise.all([...found, 'b'].map((f) => agent(f)))")).toBe("unknown")
  })

  test("a loop over a list with an empty fallback still counts", () => {
    const size = (code: string) => GuardBig.reads({ code, paid: [] }).helpers?.size
    expect(size(["const files = [1,2,3,4,5,6,7,8]", "for (const f of files ?? []) await agent(f)"].join("\n"))).toBe(8)
    expect(size(["const files = [1,2,3,4,5,6,7,8]", "for (const f of files || []) await agent(f)"].join("\n"))).toBe(8)
  })

  test("a paid tool in a loop with an empty fallback is counted", () => {
    const job = GuardBig.reads({
      code: [
        "const prompts = [1,2,3,4,5,6,7,8,9,10,11,12]",
        "for (const p of prompts ?? []) await tools.rhobear.image_generate({ prompt: p })",
      ].join("\n"),
      paid: [picture],
    })
    expect(job.paid?.size).toBe(12)
    expect(GuardBig.when(job)).toBe(true)
  })

  test("a loop over an optional index is not one item", () => {
    const job = GuardBig.reads({
      code: ["const batches = [[1,2,3,4,5,6,7,8]]", "for (const f of batches?.[0]) await agent(f)"].join("\n"),
      paid: [],
    })
    expect(job.helpers?.size).toBe("unknown")
  })

  test("a shadowed list name does not make a bigger list look smaller", () => {
    const job = GuardBig.reads({
      code: [
        "const files = [1,2,3,4]",
        "async function run(files) { for (const f of files) await agent(f) }",
        "await run([1,2,3,4,5,6,7,8])",
      ].join("\n"),
      paid: [],
    })
    expect(job.helpers?.size).toBe("unknown")
  })

  test("a huge loop bound does not become Infinity", () => {
    const bound = "9".repeat(400)
    const job = GuardBig.reads({ code: "for (let i = 0; i < " + bound + "; i++) await agent(i)", paid: [] })
    expect(job.helpers?.size).toBe("unknown")
    expect(GuardBig.when(job)).toBe(true)
    const found = GuardBig.finding({ job, key: "huge" })
    expect(found.big?.loop).toBe(true)
    expect(() => Schema.encodeSync(Guard.Finding)(found)).not.toThrow()
  })

  test("a helper started by the script's own function counts as often as that is used", () => {
    const size = (code: string) => GuardBig.reads({ code, paid: [] }).helpers?.size
    expect(size("const review = async (f) => agent(f)\nawait Promise.all(files.map(review))")).toBe("unknown")
    expect(size("async function review(f) {\n  return await agent(f)\n}\nawait review('a')\nawait review('b')")).toBe(2)
    expect(size("const review = (f) => agent(f)\nawait Promise.all(['a','b','c','d','e'].map(review))")).toBe(5)
    expect(size("const go = async (n) => { await agent('x'); if (n) await go(n - 1) }\nawait go(9)")).toBe("unknown")
  })

  test("the model the script names for its helpers, and only when all have the same", () => {
    const model = (code: string) => GuardBig.reads({ code, paid: [] }).helpers?.model
    expect(model("await agent('a', { model: 'openai/gpt-5.6#low' })")).toEqual({ id: "openai/gpt-5.6", local: false })
    expect(model("await agent('a', { model: \"ollama/qwen3\" })")).toEqual({ id: "ollama/qwen3", local: true })
    expect(model("await agent('a', { model: 'openai/gpt-5.6' }); await agent('b')")).toBeUndefined()
    expect(model("await agent('a')")).toBeUndefined()
    expect(model("await agent.start({ model: 'openai/gpt-5.6' })")).toEqual({ id: "openai/gpt-5.6", local: false })
  })

  test("a model name in the prompt is not the helpers' model", () => {
    const job = GuardBig.reads({
      code: [
        "const files = [1,2,3,4,5,6,7,8]",
        "await Promise.all(files.map((f) => agent('Use the setting model: \"ollama/qwen3\" for ' + f, { model: 'openai/gpt-5.6' })))",
      ].join("\n"),
      paid: [],
    })
    expect(job.helpers?.size).toBe(8)
    expect(job.helpers?.model).toEqual({ id: "openai/gpt-5.6", local: false })
    expect(GuardBig.when(job)).toBe(true)
  })

  test("a model name in a label or a schema is not the helpers' model", () => {
    const job = GuardBig.reads({
      code: [
        "const files = [1,2,3,4,5,6,7,8]",
        'await Promise.all(files.map((f) => agent(f, { label: \'model: "ollama/qwen3"\', schema: { type: "object", properties: { model: { type: "string" } } }, model: "openai/gpt-5.6" })))',
      ].join("\n"),
      paid: [],
    })
    expect(job.helpers?.model).toEqual({ id: "openai/gpt-5.6", local: false })
    expect(GuardBig.when(job)).toBe(true)
  })

  test("our own connector's tools are the paid ones, by the names it lists them", () => {
    expect(GuardBig.makes("rhobear", "image.generate")).toBe("picture")
    expect(GuardBig.makes("rhobear", "image_generate")).toBe("picture")
    expect(GuardBig.makes("rhobear", "video.transcode")).toBe("video")
    expect(GuardBig.makes("rhobear", "shaperho.make")).toBe("part")
    expect(GuardBig.makes("rhobear", "asset3d.draft")).toBe("part")
    expect(GuardBig.makes("rhobear", "voices.sample")).toBe("voice")
    expect(GuardBig.makes("rhobear", "speech.transcribe")).toBe("transcript")
    // What it lists at nothing makes nothing paid.
    expect(GuardBig.makes("rhobear", "voices.list", 0)).toBeUndefined()
    expect(GuardBig.noun("picture", 1)).toBe("picture")
    expect(GuardBig.noun("picture", 12)).toBe("pictures")
    expect(GuardBig.noun("part", 3)).toBe("3D parts")
    expect(GuardBig.makes("composio", "image_generate")).toBeUndefined()
    expect(GuardBig.makes("rhobear", "web.search")).toBeUndefined()
  })
})

describe("a script's functions, in every form it may write them", () => {
  const files = "const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']"
  const prompts = "const prompts = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l']"
  const picture: GuardBig.PaidTool = {
    names: ["rhobear.image_generate", "rhobear_image_generate"],
    makes: "picture",
    price: 0.04,
  }
  const helpers = (code: string) => GuardBig.reads({ code, paid: [] }).helpers?.size

  test("a named function expression used as a mapper is counted", () => {
    const code = [
      "const run = async function inner(f) { return await agent(f) }",
      "await Promise.all(" + files + ".map(run))",
    ]
    expect(helpers(code.join("\n"))).toBe(8)
  })

  test("an anonymous function expression used as a mapper is counted", () => {
    const code = [
      "const run = async function (f) { return await agent(f) }",
      "await Promise.all(" + files + ".map(run))",
    ]
    expect(helpers(code.join("\n"))).toBe(8)
  })

  test("an object method used as a mapper is counted", () => {
    const code = [
      "const shop = { run: async function (f) { return await agent(f) } }",
      "await Promise.all(" + files + ".map((f) => shop.run(f)))",
    ]
    expect(helpers(code.join("\n"))).toBe(8)
  })

  test("a class method used as a mapper is counted", () => {
    const code = [
      "class Shop { async run(f) { return await agent(f) } }",
      "const shop = new Shop()",
      "await Promise.all(" + files + ".map((f) => shop.run(f)))",
    ]
    expect(helpers(code.join("\n"))).toBe(8)
  })

  test("a static class method used as a mapper is counted", () => {
    const code = [
      "class Reviewer { static async review(file) { return await agent(file) } }",
      files,
      "await Promise.all(files.map((f) => Reviewer.review(f)))",
    ]
    expect(helpers(code.join("\n"))).toBe(8)
  })

  test("a helper stored in an object shorthand is counted", () => {
    const code = [
      "function review(file) { return agent(file) }",
      "const helpers = { review }",
      files,
      "await Promise.all(files.map((f) => helpers.review(f)))",
    ]
    expect(helpers(code.join("\n"))).toBe(8)
  })

  test("a quoted or computed property key is counted like a plain one", () => {
    const quoted = [
      'const shop = { "run": async (f) => agent(f) }',
      "await Promise.all(" + files + ".map((f) => shop.run(f)))",
    ]
    expect(helpers(quoted.join("\n"))).toBe(8)
    const computed = [
      'const shop = { ["run"]: async (f) => agent(f) }',
      "await Promise.all(" + files + ".map((f) => shop.run(f)))",
    ]
    expect(helpers(computed.join("\n"))).toBe(8)
  })

  test("a quoted function inside a template literal is not counted", () => {
    const code = ["const text = `", '{ "run": async (f) => agent(f) }', "`", "await agent('real')"].join("\n")
    expect(helpers(code)).toBe(1)
  })

  test("a function stored under its own name is counted like a shorthand", () => {
    const code = [
      "function review(file) { return agent(file) }",
      "const helpers = { review: review }",
      files,
      "await Promise.all(files.map((f) => helpers.review(f)))",
    ]
    expect(helpers(code.join("\n"))).toBe(8)
  })

  test("a fan-out through Array.fromAsync is counted", () => {
    expect(helpers("await Array.fromAsync({ length: 8 }, (_, i) => agent(String(i)))")).toBe(8)
  })

  test("a method called before it is written is counted", () => {
    const code = [
      "class Shop {",
      "  first() { return Promise.all(" + files + ".map((f) => this.run(f))) }",
      "  async run(f) { return await agent(f) }",
      "}",
      "const shop = new Shop()",
      "await shop.first()",
    ]
    expect(helpers(code.join("\n"))).toBe(8)
  })

  test("a class field arrow used as a mapper is counted", () => {
    const code = [
      "class Shop { run = async (f) => agent(f) }",
      "const shop = new Shop()",
      "await Promise.all(" + files + ".map((f) => shop.run(f)))",
    ]
    expect(helpers(code.join("\n"))).toBe(8)
  })

  test("a property arrow used as a mapper is counted", () => {
    const code = [
      "const shop = { run: async (f) => agent(f) }",
      "await Promise.all(" + files + ".map((f) => shop.run(f)))",
    ]
    expect(helpers(code.join("\n"))).toBe(8)
  })

  test("a paid tool called through a named function expression is counted", () => {
    const job = GuardBig.reads({
      code: [
        "const make = async function inner(p) { return await tools.rhobear.image_generate({ prompt: p }) }",
        "await Promise.all(" + prompts + ".map(make))",
      ].join("\n"),
      paid: [picture],
    })
    expect(job.paid).toEqual({ makes: "picture", size: 12, price: 0.04 })
    expect(GuardBig.when(job)).toBe(true)
  })

  test("an apostrophe in an input block does not hide the helpers after it", () => {
    const code = [
      "// @input: brief <<'END'",
      "The shop's best seller",
      "END",
      ...Array.from({ length: 8 }, (_, i) => "await agent('h" + i + "')"),
    ].join("\n")
    expect(helpers(code)).toBe(8)
  })

  test("a quote inside a regex literal does not hide the helpers after it", () => {
    const code = [
      'const clean = (s) => s.replace(/\'/g, "")',
      "const odd = (s) => { return /'/.test(s) }",
      "const half = (n) => n / 2",
      ...Array.from({ length: 8 }, (_, i) => "await agent('h" + i + "')"),
    ].join("\n")
    expect(helpers(code)).toBe(8)
  })

  test("a deep chain of functions is capped rather than expanded without end", () => {
    const chain = Array.from({ length: 22 }, (_, i) =>
      i === 0
        ? "const f0 = async () => { await agent('x') }"
        : "const f" + i + " = async () => { await f" + (i - 1) + "(); await f" + (i - 1) + "() }",
    )
    expect(helpers([...chain, "await f21()"].join("\n"))).toBe("unknown")
  })
})

describe("which purse pays", () => {
  test("pieces are always paid from the account, whatever model the chat runs on", () => {
    expect(GuardPurse.payer({ provider: "ollama", pieces: true })).toBe("account")
    expect(GuardPurse.payer({ provider: "openai", pieces: true })).toBe("account")
    expect(GuardPurse.payer({ provider: "ollama", pieces: false })).toBe("local")
    expect(GuardPurse.payer({ provider: "openai", pieces: false })).toBe("key")
    expect(GuardPurse.payer({ provider: "rhobear", pieces: false })).toBe("account")
    expect(GuardPurse.payer({ pieces: false })).toBe("account")
  })
})

describe("who pays, by what the plan covers", () => {
  const signedIn = (left: number | null, credit = 10) => {
    const spies = [
      spyOn(RhoSession, "readCloudCredential").mockResolvedValue({
        url: "http://cloud",
        token: `token-${left}-${Math.random()}`,
      } as never),
      spyOn(RhoAccount, "planCredits").mockResolvedValue(left === null ? null : { left, walletAfterPlan: true }),
      spyOn(RhoAccount, "accountCredit").mockResolvedValue({ balanceUsd: credit }),
      // An old pack of calls: the server no longer counts against it, so it must not count here.
      spyOn(RhoAccount, "mcpUsage").mockResolvedValue({
        pack: { label: "old", calls: 5000, used: 100, left: 4900, renews: true },
        tools: [],
      } as never),
    ]
    return () => spies.forEach((spy) => spy.mockRestore())
  }
  const kind = async (left: number | null, pieces: boolean, price?: { usd: number; known: boolean }, credit?: number) => {
    const restore = signedIn(left, credit)
    try {
      GuardPurse.forget()
      return (await Effect.runPromise(GuardPurse.read({ provider: "rhobear", pieces, ...(price ? { price } : {}) })))
        ?.kind
    } finally {
      restore()
    }
  }
  const sixty = { usd: 0.6, known: true }

  test("paid pieces are the plan's only when its credits cover the whole price", async () => {
    expect(await kind(100, true, sixty)).toBe("credit")
    expect(await kind(5000, true, sixty)).toBe("plan")
    expect(await kind(null, true, sixty)).toBe("credit")
    expect(await kind(5000, true, { usd: 0.6, known: false })).toBe("credit")
    expect(await kind(5000, true)).toBe("credit")
  })

  test("without a known price it is credit, unless the account has no credit to spend", async () => {
    expect(await kind(5000, false)).toBe("credit")
    expect(await kind(1, false)).toBe("credit")
    expect(await kind(5000, false, undefined, 0)).toBe("plan")
    expect(await kind(5000, true, { usd: 0.6, known: false }, 0)).toBe("plan")
    expect(await kind(100, false, sixty, 0)).toBe("credit")
    expect(await kind(0, false, undefined, 0)).toBe("credit")
    expect(await kind(null, false, undefined, 0)).toBe("credit")
  })

  test("helpers with no price on a plan with credit behind it are said to start on the plan", async () => {
    const facts = async (left: number | null, pieces: boolean) => {
      const restore = signedIn(left)
      try {
        GuardPurse.forget()
        return await Effect.runPromise(GuardPurse.read({ provider: "rhobear", pieces }))
      } finally {
        restore()
      }
    }
    expect(await facts(5000, false)).toMatchObject({ kind: "credit", left: 10, planFirst: true })
    expect((await facts(0, false))?.planFirst).toBeUndefined()
    expect((await facts(null, false))?.planFirst).toBeUndefined()
    expect((await facts(5000, true))?.planFirst).toBeUndefined()
  })
})

describe("an account that cannot be read", () => {
  test("is not called your credit: who pays is not known", async () => {
    // Signed in as far as the session file says, but the account itself cannot be reached.
    mkdirSync(rhoHome(), { recursive: true })
    writeFileSync(
      credentialFile(),
      JSON.stringify({ url: "http://127.0.0.1:9", email: "a@b.c", signedInAt: "now", sessionId: "none" }),
    )
    try {
      expect(await Effect.runPromise(GuardPurse.read({ pieces: true }))).toBeUndefined()
      expect(await Effect.runPromise(GuardPurse.read({ provider: "rhobear", pieces: false }))).toBeUndefined()
    } finally {
      rmSync(credentialFile(), { force: true })
    }
  })
})

describe("a paid tool whose name is broken over lines", () => {
  const paid = [{ names: ["rhobear.image_generate", "rhobear_image_generate"], makes: "picture" as const, price: 0.04 }]

  for (const [how, call] of [
    ["a line break", "tools.rhobear\n      .image_generate"],
    ["a comment", "tools.rhobear /* ours */\n  // the maker\n  .image_generate"],
    ["a break after the dot", "tools.\n  rhobear.\n  image_generate"],
  ] as const)
    test(`is still counted with ${how}`, () => {
      const job = GuardBig.reads({
        code: `for (let i = 0; i < 100; i++) {\n  await ${call}({ prompt: "a" })\n}`,
        paid,
      })
      expect(job.paid).toMatchObject({ makes: "picture", size: 100 })
    })
})

describe("a paid tool that is handed over rather than called", () => {
  const paid = [{ names: ["rhobear.image_generate", "rhobear_image_generate"], makes: "picture" as const, price: 0.04 }]
  const reads = (code: string) => GuardBig.reads({ code, paid })

  for (const [how, code] of [
    ["passed to map", `await Promise.all(prompts.map((p) => ({ prompt: p })).map(tools.rhobear.image_generate))`],
    [
      "kept in a variable",
      `const gen = tools.rhobear.image_generate; for (const p of prompts) await gen({ prompt: p })`,
    ],
    [
      "taken out of its namespace",
      `const { image_generate } = tools.rhobear; for (const p of prompts) await image_generate({ prompt: p })`,
    ],
    [
      "taken out under another name",
      `const { video_make, image_generate: gen } = tools.rhobear\nawait Promise.all(prompts.map((p) => gen({ prompt: p })))`,
    ],
    ["taken by its bracket name", `const gen = tools.rhobear["image_generate"]; await Promise.all(prompts.map(gen))`],
  ] as const)
    test(`raises the card when it is ${how}`, () => {
      const job = reads(code)
      expect(job.paid).toMatchObject({ makes: "picture", size: "unknown" })
      expect(GuardBig.when(job)).toBe(true)
    })

  test("leaves a call, a name in a string and another tool's namespace counted as before", () => {
    expect(reads(`await tools.rhobear.image_generate ({ prompt: "rhobear.image_generate" })`).paid?.size).toBe(1)
    expect(reads(`const { image_generate } = results; return image_generate`).paid).toBeUndefined()
    expect(reads(`await tools.rhobear["image_generate"]({ prompt: "a" })`).paid?.size).toBe(1)
    expect(reads(`const { data } = await tools.rhobear.list({})`).paid).toBeUndefined()
  })
})

describe("a paid tool's namespace used other than for its own call", () => {
  const paid = [{ names: ["rhobear.image_generate", "rhobear_image_generate"], makes: "picture" as const, price: 0.04 }]
  const reads = (code: string) => GuardBig.reads({ code, paid })
  const loop = (call: string) => `for (const p of prompts) await ${call}({ prompt: p })`

  for (const [how, code] of [
    ["kept under another name", `const r = tools.rhobear; ${loop("r.image_generate")}`],
    ["renamed while taken out", `const { rhobear: r } = tools; ${loop("r.image_generate")}`],
    ["renamed with its tool", `const { rhobear: { image_generate: g } } = tools; ${loop("g")}`],
    ["asked for with ?.", loop("tools.rhobear?.image_generate")],
    ["indexed by a variable", `const n = "image_generate"; ${loop("tools.rhobear[n]")}`],
    ["indexed by a built name", "const k = 1; " + loop("tools.rhobear[`image_${k}`]")],
    ["kept by its bracket name", `const r = tools["rhobear"]; ${loop("r.image_generate")}`],
    [
      "handed to a function",
      `const run = (r) => r.image_generate({ prompt: "a" }); prompts.map(() => run(tools.rhobear))`,
    ],
    ["taken out and then kept", `const { rhobear } = tools; const r = rhobear; ${loop("r.image_generate")}`],
    ["spread into a copy", `const { ...r } = tools.rhobear; ${loop("r.image_generate")}`],
  ] as const)
    test(`raises the card when the namespace is ${how}`, () => {
      const job = reads(code)
      expect(job.paid).toMatchObject({ makes: "picture", size: "unknown" })
      expect(GuardBig.when(job)).toBe(true)
    })

  for (const [how, code] of [
    ["its own call", `await tools.rhobear.image_generate({ prompt: "a" })`],
    ["a bracket name", `await tools.rhobear["image_generate"]({ prompt: "a" })`],
    ["another tool of the same namespace", `await tools.rhobear.image_generate({}); await tools.rhobear.list({})`],
    ["the namespace taken out under its own name", `const { rhobear } = tools; await rhobear.image_generate({})`],
    ["another tool taken out", `const { list } = tools.rhobear; await list(); await tools.rhobear.image_generate({})`],
    ["a key of the same word", `const o = { rhobear: 1, a: o.rhobear }; await tools.rhobear.image_generate({})`],
    ["the word in a text", `const s = "tools.rhobear"; await tools.rhobear.image_generate({})`],
  ] as const)
    test(`counts the call as one with ${how}`, () => {
      expect(reads(code).paid).toMatchObject({ makes: "picture", size: 1 })
    })
})

describe("work handed to the script's own limiter", () => {
  const paid = [{ names: ["rhobear.image_generate", "rhobear_image_generate"], makes: "picture" as const, price: 0.04 }]
  const reads = (code: string) => GuardBig.reads({ code, paid })
  const pool = "async function pool(items, fn) { for (const one of items) await fn(one) }"
  const call = "tools.rhobear.image_generate({ prompt: f })"

  for (const [how, code] of [
    ["an arrow", `${pool}\nawait pool(files, (f) => ${call})`],
    ["a function", `${pool}\nawait pool(files, async function (f) { return ${call} })`],
    ["a named worker", `${pool}\nconst work = async (f) => ${call}\nawait pool(files, work)`],
    ["handed on once more", `${pool}\nconst run = (fn) => pool(files, fn)\nawait run((f) => ${call})`],
    [
      "a limiter that calls itself",
      `const next = async (items, fn) => { if (items.length) { await fn(items.pop()); await next(items, fn) } }\nawait next(files, (f) => ${call})`,
    ],
    ["a namespace picked by a variable", `for (const f of files) await tools[ns].image_generate({ prompt: f })`],
    ["a tool picked by name in that namespace", `for (const f of files) await tools[ns]["image_generate"]({ prompt: f })`],
    ["both picked by variables", `for (const f of files) await tools[list[0]][name]({ prompt: f })`],
  ] as const)
    test(`raises the card for ${how}`, () => {
      const job = reads(code)
      expect(job.paid).toMatchObject({ makes: "picture", size: "unknown" })
      expect(GuardBig.when(job)).toBe(true)
    })

  for (const [how, code] of [
    ["kept under another name", "const run = agent\nfor (const f of files) await run(f)"],
    ["kept under a second name", "const a = agent\nconst run = a\nfor (const f of files) await run(f)"],
    ["put into another object", "shop.run = agent\nfor (const f of files) await shop.run(f)"],
    ["handed to the limiter", `${pool}\nawait pool(files, agent)`],
    ["called by the limiter's work", `${pool}\nawait pool(files, (f) => agent(f))`],
  ] as const)
    test(`raises the card for a helper ${how}`, () => {
      const job = GuardBig.reads({ code, paid: [] })
      expect(job.helpers).toMatchObject({ size: "unknown" })
      expect(GuardBig.when(job)).toBe(true)
    })

  for (const [how, code] of [
    ["a wrapper that runs it once", `const safe = async (fn) => fn()\nawait safe(() => ${call})`],
    ["a result handed to the limiter", `${pool}\nawait pool(files, await tools.rhobear.image_generate({ prompt: "a" }))`],
    ["another tool through a variable namespace", `await tools[ns].list(); await ${"tools.rhobear.image_generate({})"}`],
  ] as const)
    test(`counts one for ${how}`, () => {
      expect(reads(code).paid).toMatchObject({ size: 1 })
    })
})
