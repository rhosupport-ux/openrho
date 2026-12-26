import { expect, test } from "bun:test"
import { mkdtemp, readdir, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { packVoice } from "./pack-voice"

const pin = (name: string, text: string) => ({
  name,
  url: `https://voice.test/${name}`,
  bytes: text.length,
  sha256: new Bun.CryptoHasher("sha256").update(text).digest("hex"),
})

test("only files that are what they are pinned to be are packed", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "pack-voice-"))
  const files = [pin("good", "good one"), pin("spoiled", "right"), pin("missing", "fetched")]
  await writeFile(path.join(dir, "good"), "good one")
  await writeFile(path.join(dir, "good.sha256"), files[0]!.sha256)
  // The right size and the right marker, and not the file.
  await writeFile(path.join(dir, "spoiled"), "wrong")
  await writeFile(path.join(dir, "spoiled.sha256"), files[1]!.sha256)
  await writeFile(path.join(dir, "older-version.onnx"), "")
  const asked: string[] = []

  // SAFETY: the download calls it with an address and reads the answer's body.
  const answer = (async (url: string) => {
    asked.push(path.basename(url))

    return new Response(url.endsWith("spoiled") ? "right" : "fetched")
  }) as unknown as typeof fetch

  await packVoice(dir, files, answer)
  expect(asked.sort()).toEqual(["missing", "spoiled"])
  expect(await Bun.file(path.join(dir, "spoiled")).text()).toBe("right")
  expect((await readdir(dir)).sort()).toEqual(files.flatMap((file) => [file.name, `${file.name}.sha256`]).sort())
})

test("a host that stumbles is asked again; one that stays down, or sends another file, fails the build", async () => {
  const pack = async (waits: number[], ...answers: Response[]) => {
    const dir = await mkdtemp(path.join(tmpdir(), "pack-voice-"))
    let asked = 0
    // SAFETY: the download calls it with an address and reads the answer.
    const answer = (async () => answers[asked++]!) as unknown as typeof fetch

    const packed = await packVoice(dir, [pin("voice", "right")], answer, waits).then(
      () => true,
      () => false,
    )

    return { packed, asked }
  }

  const down = () => new Response("", { status: 504 })
  expect(await pack([0, 0], down(), new Response("right"))).toEqual({ packed: true, asked: 2 })
  expect(await pack([0, 0], down(), down(), down())).toEqual({ packed: false, asked: 3 })
  expect(await pack([0, 0], new Response("wrong"))).toEqual({ packed: false, asked: 1 })
})
