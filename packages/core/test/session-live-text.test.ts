import { describe, expect, test } from "bun:test"
import { Agent } from "@openrho/core/agent"
import { Model } from "@openrho/core/model"
import { Provider } from "@openrho/core/provider"
import { SessionMessage } from "@openrho/core/session/message"
import { LiveText } from "@openrho/core/session/runner/live-text"
import { DateTime } from "effect"

const id = SessionMessage.ID.create()

const text = (value: string) => SessionMessage.AssistantText.make({ type: "text", text: value })

const message = (...content: SessionMessage.AssistantContent[]) =>
  SessionMessage.Assistant.make({
    id,
    type: "assistant",
    agent: Agent.ID.make("build"),
    model: { id: Model.ID.make("model"), providerID: Provider.ID.make("provider") },
    content,
    time: { created: DateTime.makeUnsafe(0) },
  })

describe("LiveText.overlay", () => {
  test("adds the text streamed so far to the open text part until it ends", () => {
    const running = message(text(""))
    LiveText.start("text", id)
    LiveText.append("text", id, "Hel")
    expect(LiveText.overlay(running)).toMatchObject({ content: [{ type: "text", text: "Hel" }] })
    LiveText.append("text", id, "lo")
    expect(LiveText.overlay(running)).toMatchObject({ content: [{ type: "text", text: "Hello" }] })

    LiveText.end("text", id)
    expect(LiveText.overlay(running)).toEqual(running)
  })

  test("overlays only the last text part", () => {
    const running = message(text("First"), text(""))
    LiveText.start("text", id)
    LiveText.append("text", id, "Second")
    expect(LiveText.overlay(running)).toMatchObject({
      content: [
        { type: "text", text: "First" },
        { type: "text", text: "Second" },
      ],
    })

    LiveText.end("text", id)
    expect(LiveText.overlay(running)).toEqual(running)
  })

  test("a thought still being written is read as far as it is, beside the text", () => {
    const running = message(
      SessionMessage.AssistantReasoning.make({ type: "reasoning", text: "First." }),
      SessionMessage.AssistantReasoning.make({ type: "reasoning", text: "" }),
    )
    LiveText.start("reasoning", id)
    LiveText.append("reasoning", id, "The rules")
    expect(LiveText.overlay(running)).toMatchObject({ content: [{ text: "First." }, { text: "The rules" }] })

    LiveText.end("reasoning", id)
    expect(LiveText.overlay(running)).toEqual(running)
  })
})
