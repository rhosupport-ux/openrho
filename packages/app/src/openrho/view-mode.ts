import type { TimelineDetail } from "@openrho/session-ui/timeline/detail"
import type { ThinkingMode } from "@/settings/model"
import { OPENRHO_TIMELINE } from "./model"

/** The thread by the person's choice for the model's thinking. "Results" folds the same steps while they still run. */
export function openrhoTimeline(thinking: ThinkingMode = "folded"): TimelineDetail {
  if (thinking === "folded") return OPENRHO_TIMELINE

  return {
    ...OPENRHO_TIMELINE,
    thinking:
      thinking === "open"
        ? { placement: "grouped", details: "expanded" }
        : { placement: "hidden", details: "collapsed" },
  }
}
