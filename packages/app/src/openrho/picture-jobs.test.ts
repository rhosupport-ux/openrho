import { describe, expect, test } from "bun:test"
import { type PictureJob, picturesShown, savedPicture } from "./picture-jobs"

const job = (id: string, status: PictureJob["status"], started: number, output?: string): PictureJob => ({
  kind: "image",
  id,
  sessionID: "ses_1",
  status,
  path: "/tmp/images/image_1",
  model: "p/m",
  time: { started },
  output,
})

describe("the picture a chat waits for", () => {
  test("its file is the one the engine says it saved", () => {
    const words = (file: string, model: string) =>
      `Image request finished. Saved image: ${file} (${model}).\nUse the read tool on this path to view the image.`

    expect(savedPicture(job("a", "completed", 1, words("/tmp/a.png", "p/m")))).toBe("/tmp/a.png")
    expect(savedPicture(job("a", "completed", 1, words("/home/x/My Pictures (2)/a.png", "p/m#hd")))).toBe(
      "/home/x/My Pictures (2)/a.png",
    )
    expect(savedPicture(job("a", "completed", 1, words("C:\\Users\\x\\a.webp", "p/m")))).toBe("C:\\Users\\x\\a.webp")
    expect(savedPicture(job("a", "running", 1))).toBeUndefined()
    expect(savedPicture(job("a", "error", 1))).toBeUndefined()
  })

  test("those being made stay, those made show until the person writes again, the failed leave", () => {
    const jobs = [
      job("old", "completed", 10),
      job("new", "completed", 30),
      job("still", "running", 5),
      job("broke", "error", 40),
      job("stopped", "cancelled", 40),
    ]

    expect(picturesShown(jobs, 20).map((item) => item.id)).toEqual(["still", "new"])
    expect(picturesShown(jobs, 0).map((item) => item.id)).toEqual(["still", "old", "new"])
  })
})
