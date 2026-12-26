import type { SessionMessageAssistantTool } from "@openrho/client/promise"
import { ToolDisplay } from "@openrho/session-ui/message-part"
import {
  currentToolError,
  currentToolImages,
  currentToolInput,
  currentToolMetadata,
  currentToolOutput,
} from "@openrho/session-ui/message/tool-state"

/** Everything one call sent and got back so far, opened: OpenRho's own view of it. */
export function ToolView(props: { tool: SessionMessageAssistantTool; onSizeChange?: () => void }) {
  return (
    <ToolDisplay
      id={props.tool.id}
      tool={props.tool.name}
      input={currentToolInput(props.tool)}
      metadata={currentToolMetadata(props.tool)}
      output={currentToolOutput(props.tool)}
      images={currentToolImages(props.tool)}
      status={props.tool.state.status}
      error={currentToolError(props.tool)}
      defaultOpen
      deferContent
      virtualizeDiff={false}
      onContentRendered={props.onSizeChange}
    />
  )
}
