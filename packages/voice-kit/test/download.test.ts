import { describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ChecksumError, ensureFile } from "../src/download"

const text = "the pinned model bytes"
const file = {
  name: "model.onnx",
  url: "https://example.invalid/model.onnx",
  bytes: text.length,
  sha256: createHash("sha256").update(text).digest("hex"),
}
const dir = () => mkdtempSync(join(tmpdir(), "voice-download-"))

// Answers with `body`; records the Range each request asked for.
function server(body: string, status = 200) {
  const ranges: (string | undefined)[] = []
  const fetch = (async (_url: string, init: { headers: Record<string, string> }) => {
    ranges.push(init.headers.range)
    return new Response(body, { status })
  }) as unknown as typeof globalThis.fetch
  return { fetch, ranges }
}

describe("checked download", () => {
  test("keeps a file that matches, and does not fetch it twice", async () => {
    const home = dir()
    const net = server(text)
    const path = await ensureFile(file, home, { fetch: net.fetch })
    await ensureFile(file, home, { fetch: net.fetch })
    expect(readFileSync(path, "utf8")).toBe(text)
    expect(net.ranges).toEqual([undefined])
  })

  test("refuses and deletes a file whose SHA-256 is wrong", async () => {
    const home = dir()
    const net = server("x".repeat(text.length))
    await expect(ensureFile(file, home, { fetch: net.fetch })).rejects.toBeInstanceOf(ChecksumError)
    expect(existsSync(join(home, file.name))).toBe(false)
    expect(existsSync(join(home, `${file.name}.part`))).toBe(false)
  })

  test("refuses a response longer than the pinned size", async () => {
    const home = dir()
    await expect(ensureFile(file, home, { fetch: server(`${text}more`).fetch })).rejects.toBeInstanceOf(ChecksumError)
    expect(existsSync(join(home, `${file.name}.part`))).toBe(false)
  })

  test("keeps a short part and resumes it with a Range request", async () => {
    const home = dir()
    await expect(ensureFile(file, home, { fetch: server(text.slice(0, 5)).fetch })).rejects.toThrow("resume")
    const rest = server(text.slice(5), 206)
    const path = await ensureFile(file, home, { fetch: rest.fetch })
    expect(rest.ranges).toEqual(["bytes=5-"])
    expect(readFileSync(path, "utf8")).toBe(text)
  })

  test("starts over when the server ignores the Range", async () => {
    const home = dir()
    writeFileSync(join(home, `${file.name}.part`), "stale")
    const path = await ensureFile(file, home, { fetch: server(text).fetch })
    expect(readFileSync(path, "utf8")).toBe(text)
  })
})
