import { NoticeRules } from "@openrho/schema/notice-rules"
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, OpenApi } from "effect/http-api"

const annotations = (name: string, summary: string, description: string) =>
  OpenApi.annotations({
    identifier: `experimental.noticeRules.${name}`,
    summary,
    description: `${description} Experimental: may change without compatibility guarantees.`,
    transform: (operation) => ({ ...operation, tags: ["experimental"] }),
  })

/** How agents may reach the person. Each door is for a person's own choice; no tool of an agent leads here. */
export const NoticeRulesGroup = HttpApiGroup.make("server.noticeRules")
  .add(
    HttpApiEndpoint.get("noticeRules.get", "/api/experimental/notice-rules", {
      success: NoticeRules.Rules,
    }).annotateMerge(
      annotations(
        "get",
        "Read how agents may reach the person",
        "Who may ring, what is on and with which sound, and the quiet hours.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.put("noticeRules.agent", "/api/experimental/notice-rules/agent", {
      payload: Schema.Struct({
        agent: Schema.String.check(Schema.isMinLength(1)),
        ring: NoticeRules.Ring.pipe(Schema.optional),
      }),
      success: NoticeRules.Rules,
    }).annotateMerge(
      annotations(
        "agent",
        "Say how one agent may reach the person",
        "Calls, only notes, or neither. Without `ring` the person is asked about this agent again.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.put("noticeRules.kind", "/api/experimental/notice-rules/kind/:kind", {
      params: { kind: NoticeRules.Kind },
      payload: NoticeRules.KindRule,
      success: NoticeRules.Rules,
    }).annotateMerge(annotations("kind", "Switch calls or notes", "On or off for every agent, and with which sound.")),
  )
  .add(
    HttpApiEndpoint.put("noticeRules.quiet", "/api/experimental/notice-rules/quiet", {
      payload: NoticeRules.Quiet,
      success: NoticeRules.Rules,
    }).annotateMerge(
      annotations(
        "quiet",
        "Set the quiet hours",
        "In minutes of the day on this computer's clock. A call is a note then.",
      ),
    ),
  )
  .annotateMerge(OpenApi.annotations({ title: "noticeRules", description: "How agents may reach the person." }))
