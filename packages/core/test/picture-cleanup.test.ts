import { describe, expect, test } from "bun:test"
import { Media, Message } from "@openrho/ai/effect"
import { DateTime, Schema } from "effect"
import { Agent } from "../src/agent.js"
import { measureMedia } from "../src/session/model-request.js"
import { SessionMessage } from "../src/session/message.js"
import { SessionPictureCleanup } from "../src/session/picture-cleanup.js"

const user = (text: string, names: string[] = []) =>
  SessionMessage.User.make({
    id: SessionMessage.ID.create(),
    type: "user",
    text,
    files: names.map((name) => ({
      data: "AAAA",
      mime: "image/png",
      source: { type: "inline" as const },
      name,
    })),
    time: { created: DateTime.makeUnsafe(0) },
  })

const screenshot = (name: string, text: string) =>
  Schema.decodeUnknownSync(SessionMessage.Assistant)({
    id: SessionMessage.ID.create(),
    type: "assistant",
    agent: Agent.defaultID,
    model: { id: "vision", providerID: "test" },
    content: [
      {
        type: "tool",
        id: `call_${name}`,
        name: "screenshot",
        state: {
          status: "completed",
          input: {},
          content: [
            { type: "file", uri: "data:image/png;base64,AAAA", mime: "image/png", name },
            { type: "text", text },
          ],
        },
        time: { created: 0 },
      },
    ],
    time: { created: 0, completed: 0 },
  })

const checkpoint = (pictures: number) =>
  SessionMessage.CompactionCompleted.make({
    id: SessionMessage.ID.create(),
    type: "compaction",
    status: "completed",
    reason: "auto",
    summary: "## Objective\n- keep going",
    metadata: {
      pictureCleanup: true,
      pictures: Array.from({ length: pictures }, (_, index) => ({
        mime: "image/png",
        name: `kept-${index}.png`,
        data: "AAAA",
      })),
    },
    time: { created: DateTime.makeUnsafe(0) },
  })

describe("SessionPictureCleanup", () => {
  test("cleans at 20 pictures, not at 19", () => {
    expect(
      SessionPictureCleanup.due(
        SessionPictureCleanup.count(Array.from({ length: 19 }, (_, i) => user(`look ${i}`, [`${i}.png`]))),
        SessionPictureCleanup.CLEAN_AT,
      ),
    ).toBe(false)
    expect(
      SessionPictureCleanup.due(
        SessionPictureCleanup.count(Array.from({ length: 20 }, (_, i) => user(`look ${i}`, [`${i}.png`]))),
        SessionPictureCleanup.CLEAN_AT,
      ),
    ).toBe(true)
    expect(
      SessionPictureCleanup.due(
        SessionPictureCleanup.count(Array.from({ length: 45 }, (_, i) => user(`look ${i}`, [`${i}.png`]))),
        SessionPictureCleanup.CLEAN_AT,
      ),
    ).toBe(true)
  })

  test("counts pictures a tool brought, and pictures carried by an earlier clean-up", () => {
    expect(SessionPictureCleanup.count([screenshot("shot.png", "Image read successfully")])).toBe(1)
    expect(SessionPictureCleanup.count([checkpoint(2), user("one more")])).toBe(2)
  })

  test("a maker's learned limit of 16 wins over the house's 20", () => {
    expect(SessionPictureCleanup.threshold(16)).toBe(16)
    expect(SessionPictureCleanup.threshold(32)).toBe(20)
    expect(SessionPictureCleanup.due(15, SessionPictureCleanup.threshold(16))).toBe(false)
    expect(SessionPictureCleanup.due(16, SessionPictureCleanup.threshold(16))).toBe(true)
  })

  test("a limit at or below the two kept pictures never cleans up twice", () => {
    expect(SessionPictureCleanup.due(1, 1)).toBe(false)
    expect(SessionPictureCleanup.due(2, 2)).toBe(false)
    expect(SessionPictureCleanup.due(3, 2)).toBe(true)
  })

  test("keeps the newest two pictures and turns every older one into one line of words", () => {
    const messages = Array.from({ length: 45 }, (_, index) =>
      Message.user([
        { type: "text", text: `look at this ${index + 1}` },
        { type: "media", media: Media.base64("AAAA", "image/png"), filename: `${index + 1}.png` },
      ]),
    )
    const cleaned = SessionPictureCleanup.clean(messages)

    expect(cleaned.pictures.map((picture) => picture.name)).toEqual(["44.png", "45.png"])
    expect(cleaned.words).toHaveLength(43)
    expect(cleaned.words[0]).toBe("[Picture: 1.png — look at this 1]")
    expect(measureMedia(cleaned.messages).counts.image).toBe(2)
    expect(Message.text(cleaned.messages[0]!)).toContain("[Picture: 1.png — look at this 1]")
    expect(Message.text(cleaned.messages[42]!)).toContain("[Picture: 43.png — look at this 43]")
    expect(Message.text(cleaned.messages[43]!)).not.toContain("[Picture:")
  })

  test("tool pictures become words too, and the newest two stay pictures", () => {
    const messages = [
      Message.tool({
        id: "call_old",
        name: "screenshot",
        result: {
          type: "content",
          value: [
            { type: "file", uri: "data:image/png;base64,AAAA", mime: "image/png", name: "old.png" },
            { type: "text", text: "Image read successfully" },
          ],
        },
      }),
      Message.tool({
        id: "call_second",
        name: "screenshot",
        result: {
          type: "content",
          value: [{ type: "file", uri: "data:image/png;base64,BBBB", mime: "image/png", name: "second.png" }],
        },
      }),
      Message.tool({
        id: "call_new",
        name: "screenshot",
        result: {
          type: "content",
          value: [{ type: "file", uri: "data:image/png;base64,CCCC", mime: "image/png", name: "new.png" }],
        },
      }),
    ]
    const cleaned = SessionPictureCleanup.clean(messages)

    expect(cleaned.pictures.map((picture) => picture.name)).toEqual(["second.png", "new.png"])
    expect(cleaned.words).toEqual(["[Picture: old.png (from screenshot) — Image read successfully]"])
    expect(measureMedia(cleaned.messages).counts.image).toBe(2)
    const old = cleaned.messages[0]!.content[0]!
    expect(old.type).toBe("tool-result")
    if (old.type !== "tool-result" || old.result.type !== "content") throw new Error("expected tool result")
    expect(old.result.value[0]).toEqual({
      type: "text",
      text: "[Picture: old.png (from screenshot) — Image read successfully]",
    })
  })

  test("after a clean-up the count starts at two, so the next message does not clean up again", () => {
    const after = [checkpoint(2), user("one more message")]
    const count = SessionPictureCleanup.count(after)
    expect(count).toBe(2)
    expect(SessionPictureCleanup.due(count, SessionPictureCleanup.CLEAN_AT)).toBe(false)
    expect(
      SessionPictureCleanup.due(
        SessionPictureCleanup.count([...after, user("a new picture", ["new.png"])]),
        SessionPictureCleanup.CLEAN_AT,
      ),
    ).toBe(false)
  })
})
