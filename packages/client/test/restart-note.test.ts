import { expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { RestartNote } from "../src/restart-note"

test("the note of a restart counts once, and none or a broken one means no restart", async () => {
  const directory = await mkdtemp(join(tmpdir(), "restart-note-"))
  const file = join(directory, "service.json")
  try {
    expect(await RestartNote.take(file)).toBeUndefined()

    const before = Date.now()
    await RestartNote.leave(file)
    expect(await RestartNote.take(file)).toBeGreaterThanOrEqual(before)
    expect(await RestartNote.take(file)).toBeUndefined()

    await Bun.write(`${file}.restart`, "{")
    expect(await RestartNote.take(file)).toBeUndefined()
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
