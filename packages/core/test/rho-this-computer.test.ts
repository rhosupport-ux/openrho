import { describe, expect, test } from "bun:test"
import { ThisComputer } from "@openrho/core/rho/this-computer"
import { description, Input } from "@openrho/core/tool/plugin/this-computer"
import { Schema } from "effect"

const gb = (value: number) => value * 1024 ** 3
const model = (value: number) => value * 1e9

const facts = (memoryGb: number, graphicsGb?: number): ThisComputer.Facts => ({
  memory: { totalBytes: gb(memoryGb), freeBytes: gb(memoryGb / 2) },
  cores: 8,
  diskFreeBytes: gb(100),
  ...(graphicsGb === undefined ? {} : { graphics: { name: "RTX", memoryBytes: gb(graphicsGb) } }),
})

const judge = (
  kind: ThisComputer.Kind,
  input: { fileSizeBytes?: number; memoryBytes?: number },
  on: ThisComputer.Facts,
  platform: NodeJS.Platform = "linux",
) => ThisComputer.verdict({ kind, ...input }, on, platform)

describe("the verdict", () => {
  test("a language model is judged by its file, by the rule local models use", () => {
    const level = (file: number, memory: number) =>
      judge("language_model", { fileSizeBytes: model(file) }, facts(memory)).level
    expect(level(4.7, 16)).toBe("well")
    expect(level(6, 16)).toBe("tight")
    expect(level(12, 16)).toBe("no")
    expect(level(4.7, 8)).toBe("no")
    expect(judge("language_model", {}, facts(16))).toEqual({ level: "not_known" })
  })

  test("what it says it needs is always more than what a too weak computer has", () => {
    for (const file of [8, 10, 12, 40]) {
      const said = judge("language_model", { fileSizeBytes: model(file) }, facts(16))
      expect(said.level).toBe("no")
      expect(said.needsBytes!).toBeGreaterThan(said.hasBytes!)
    }
    const tight = judge("language_model", { fileSizeBytes: model(6) }, facts(16))
    expect(tight.needsBytes!).toBeGreaterThan(tight.hasBytes!)
  })

  test("the two numbers a card shows never read the same: the need always reads higher", () => {
    const shown = (verdict: ThisComputer.Verdict, computer = facts(16)) => {
      const text = ThisComputer.sentence({ computer, verdict, ours: { state: "no_tool" } })
      const [needs, has] = /about ([\d.]+) GB (?:of graphics memory|of memory)[;,] this computer has ([\d.]+) GB/.exec(text)!.slice(1)
      return { needs: Number(needs), has: Number(has) }
    }

    // A file within the rounding step of the memory, a need just above the memory, and a picture just above the card.
    const tight = judge("language_model", { fileSizeBytes: model(5.2) }, facts(16))
    const no = judge("language_model", { fileSizeBytes: model(7.7) }, facts(16))
    const picture = judge("picture", { memoryBytes: 24.1 * gb(1) }, facts(64, 24))
    expect([tight.level, no.level, picture.level]).toEqual(["tight", "no", "no"])
    expect(shown(tight)).toEqual({ needs: 16.4, has: 16 })
    expect(shown(no)).toEqual({ needs: 16.2, has: 16 })
    expect(shown(picture, facts(64, 24))).toEqual({ needs: 24.1, has: 24 })
  })

  test("pictures, video and 3D go by the graphics card's own memory, not by the computer's", () => {
    expect(judge("video", { memoryBytes: gb(24) }, facts(64, 8))).toEqual({
      level: "no",
      needsBytes: gb(24),
      hasBytes: gb(8),
      graphics: true,
    })
    expect(judge("picture", { memoryBytes: gb(8) }, facts(16, 12)).level).toBe("well")
    expect(judge("3d", { memoryBytes: gb(11) }, facts(64, 12)).level).toBe("tight")
  })

  test("a card whose memory nobody says is not known, unless even all of the memory is too little", () => {
    expect(judge("video", { memoryBytes: gb(24) }, facts(64), "win32")).toEqual({ level: "not_known" })
    expect(judge("video", { memoryBytes: gb(24) }, facts(16), "win32").level).toBe("no")
    // Apple's chips share the memory, so there it does count.
    expect(judge("video", { memoryBytes: gb(24) }, facts(64), "darwin").level).toBe("well")
  })

  test("sound and other work go by the memory their own page asks for, or are not known", () => {
    expect(judge("speech_to_text", { memoryBytes: gb(16) }, facts(16)).level).toBe("tight")
    expect(judge("other", { memoryBytes: gb(4) }, facts(16)).level).toBe("well")
    expect(judge("other", { memoryBytes: gb(32) }, facts(16)).level).toBe("no")
    expect(judge("speech_to_text", {}, facts(16))).toEqual({ level: "not_known" })
  })

  test("sizes are read as people and models write them", () => {
    expect(ThisComputer.bytes("4.7 GB")).toBe(4_700_000_000)
    expect(ThisComputer.bytes("4.7 GiB")).toBe(Math.round(4.7 * 1024 ** 3))
    expect(ThisComputer.bytes("4700000000")).toBe(4_700_000_000)
    expect(ThisComputer.bytes(4_700_000_000)).toBe(4_700_000_000)
    expect(ThisComputer.bytes("24 MB")).toBe(24_000_000)
    expect(ThisComputer.bytes("4.7")).toBeUndefined()
    expect(ThisComputer.bytes("0 GB")).toBeUndefined()
    expect(ThisComputer.bytes("lots")).toBeUndefined()
    expect(ThisComputer.bytes(4.7)).toBeUndefined()
    expect(ThisComputer.bytes("9".repeat(400))).toBeUndefined()
    expect(ThisComputer.bytes(`${"9".repeat(400)} GB`)).toBeUndefined()
  })

  test("memory is read as a person means RAM, not a model file's decimal size", () => {
    expect(ThisComputer.memoryBytes("24 GB")).toBe(24 * 1024 ** 3)
    expect(ThisComputer.memoryBytes("512 MB")).toBe(512 * 1024 ** 2)
    expect(ThisComputer.memoryBytes("1.5 GiB")).toBe(Math.round(1.5 * 1024 ** 3))
    expect(ThisComputer.memoryBytes(24_000_000_000)).toBe(24_000_000_000)
    // 24 of what is not known; as bytes it would have made every computer strong enough.
    expect(ThisComputer.memoryBytes("24")).toBeUndefined()
    expect(ThisComputer.memoryBytes(24)).toBeUndefined()
    expect(ThisComputer.memoryBytes("lots")).toBeUndefined()
  })
})

describe("the system's own answer, or not known", () => {
  // The macOS and Windows texts are the commands' real output shapes. The Linux line is recorded on this computer.
  const appleSilicon = JSON.stringify({
    SPDisplaysDataType: [
      {
        _name: "Apple M1 Pro",
        sppci_model: "Apple M1 Pro",
        sppci_bus: "spdisplays_builtin",
        spdisplays_ndrvs: [{ _name: "Color LCD", spdisplays_connection_type: "spdisplays_internal" }],
      },
    ],
  })
  const intelMac = JSON.stringify({
    SPDisplaysDataType: [
      {
        _name: "AMD Radeon Pro 5500M",
        spdisplays_vendor: "AMD (0x1002)",
        spdisplays_vram: "4 GB",
        spdisplays_vram_shared: "4 GB",
      },
    ],
  })
  const nvidia = "NVIDIA GeForce RTX 3060, 12288"
  const lspci =
    '00:01.0 "VGA compatible controller" "Red Hat, Inc." "Virtio 1.0 GPU" -r01 -p00 "Red Hat, Inc." "Virtio 1.0 GPU"'

  test("macOS names the chip and keeps its VRAM when it says it", () => {
    expect(ThisComputer.macGraphics(appleSilicon)).toEqual({ name: "Apple M1 Pro" })
    expect(ThisComputer.macGraphics(intelMac)).toEqual({ name: "AMD Radeon Pro 5500M", memoryBytes: 4 * 1024 ** 3 })
    expect(ThisComputer.macGraphics("not json")).toBeUndefined()
  })

  test("Windows gives the card's name only: its memory number is wrong from 4 GB on", () => {
    expect(ThisComputer.windowsGraphics("Intel(R) UHD Graphics 630\r\nNVIDIA GeForce RTX 4070\r\n")).toEqual({
      name: "NVIDIA GeForce RTX 4070",
    })
    expect(ThisComputer.windowsGraphics("Intel(R) UHD Graphics 630\r\n")).toEqual({ name: "Intel(R) UHD Graphics 630" })
    expect(ThisComputer.windowsGraphics("\r\n")).toBeUndefined()
  })

  test("Linux takes nvidia-smi when it answers, otherwise lspci's name", () => {
    expect(ThisComputer.nvidiaGraphics(nvidia)).toEqual({
      name: "NVIDIA GeForce RTX 3060",
      memoryBytes: 12_884_901_888,
    })
    expect(ThisComputer.lspciGraphics(lspci)).toEqual({ name: "Red Hat, Inc. Virtio 1.0 GPU" })
    expect(ThisComputer.lspciGraphics(lspci, gb(8))).toEqual({
      name: "Red Hat, Inc. Virtio 1.0 GPU",
      memoryBytes: gb(8),
    })
    expect(
      ThisComputer.lspciGraphics(
        '00:00.0 "Host bridge" "Intel Corporation" "82G33/G31/P35/P31 Express DRAM Controller"',
      ),
    ).toBeUndefined()
  })
})

describe("what RHOBEAR really has", () => {
  // As our connector lists it: the name with a dot, the price in `_meta.rhobear`.
  const picture = { name: "image.generate", meta: { rhobear: { available: true, price_usd: 0.4 } } }
  const offer = (
    kind: ThisComputer.Kind,
    tools: ThisComputer.ConnectorTool[],
    more: { signedIn?: boolean; models?: ThisComputer.ModelLike[] } = {},
  ) => ThisComputer.offer(kind, { signedIn: more.signedIn ?? true, tools, models: more.models ?? [] })

  test("a tool it lists for this work, at the price it lists", () => {
    expect(offer("picture", [picture])).toEqual({ state: "ready", tool: "image.generate", priceUsd: 0.4 })
    expect(offer("picture", [{ name: "image.generate" }])).toEqual({ state: "ready", tool: "image.generate" })
    expect(offer("3d", [{ name: "asset3d.draft" }, { name: "shaperho.make" }])).toEqual({
      state: "ready",
      tool: "shaperho.make",
    })
    expect(offer("speech_to_text", [{ name: "speech.transcribe" }]).state).toBe("ready")
  })

  test("nothing is claimed for a tool that is off, missing, or does something else", () => {
    expect(offer("picture", [{ name: "image.generate", meta: { rhobear: { available: false } } }]).state).toBe(
      "no_tool",
    )
    expect(offer("picture", []).state).toBe("no_tool")
    // It turns one video file into another; it makes none.
    expect(offer("video", [{ name: "video.transcode" }]).state).toBe("no_tool")
    expect(offer("other", [picture]).state).toBe("no_tool")
    expect(offer("video", [], { signedIn: false }).state).toBe("no_tool")
  })

  test("signing in is asked only of a person who is not signed in", () => {
    expect(offer("picture", [], { signedIn: false }).state).toBe("signed_out")
    expect(offer("picture", [], { signedIn: true }).state).toBe("no_tool")
  })

  test("a language model that is too big here can be one of ours", () => {
    const models = [{ providerID: "rhobear", id: "glm", name: "GLM" }]
    expect(offer("language_model", [], { models }).state).toBe("models")
    expect(offer("language_model", []).state).toBe("no_tool")
    expect(offer("language_model", [], { signedIn: false }).state).toBe("signed_out")
  })
})

describe("the person's own way comes first", () => {
  const models = [
    { providerID: "rhobear", id: "rhobear-video", name: "RHOBEAR video", type: "video" },
    { providerID: "ollama", id: "llama", name: "Llama", type: "chat" },
    { providerID: "openai", id: "gpt-5", name: "GPT-5", type: "chat" },
    { providerID: "opencode", id: "free-video", name: "Free video", type: "video" },
    { providerID: "google", id: "veo", name: "Veo", type: "video" },
  ]

  test("a model on their own key that does this work is named, never ours or one running here", () => {
    expect(ThisComputer.ownModel("video", models)).toEqual({ provider: "google", model: "veo", name: "Veo" })
    expect(ThisComputer.ownModel("picture", models)).toBeUndefined()
    // Another language model is not the one they wanted to run.
    expect(ThisComputer.ownModel("language_model", models)).toBeUndefined()
  })

  test("the sentence for the agent: the facts, the verdict, their own key, then RHOBEAR", () => {
    const computer = facts(64, 8)
    const text = ThisComputer.sentence({
      computer,
      verdict: judge("picture", { memoryBytes: gb(24) }, computer),
      ours: { state: "ready", tool: "image.generate", priceUsd: 0.4 },
      ownModel: { provider: "google", model: "imagen", name: "Imagen" },
    })
    expect(text).toContain("too weak. It needs about 24 GB of graphics memory; this computer has 8 GB")
    expect(text.indexOf("google/imagen")).toBeGreaterThan(-1)
    expect(text.indexOf("google/imagen")).toBeLessThan(text.indexOf("RHOBEAR"))
    expect(text).toContain("image.generate for up to $0.40.")
  })
})

describe("the tool's description", () => {
  test("stays short, as it goes with every request", () => {
    expect(description.split(/\s+/).length).toBeLessThanOrEqual(90)
  })

  test("the input takes a kind with its file or its memory", () => {
    const decode = Schema.decodeUnknownSync(Input)
    expect(decode({ kind: "language_model", fileSize: "4.7 GB" })).toEqual({
      kind: "language_model",
      fileSize: "4.7 GB",
    })
    expect(decode({ kind: "3d", memory: "24 GB" })).toEqual({ kind: "3d", memory: "24 GB" })
    expect(() => decode({ kind: "drawing" })).toThrow()
  })
})

test("reading this computer takes at most three seconds, and keeps every fact it can", async () => {
  const started = Date.now()
  const read = await ThisComputer.hardware()
  expect(Date.now() - started).toBeLessThan(3_500)
  expect(read.memory.totalBytes).toBeGreaterThan(0)
  expect(read.memory.freeBytes).toBeGreaterThan(0)
  expect(read.cores).toBeGreaterThan(0)
  expect(read.diskFreeBytes).toBeGreaterThan(0)
})
