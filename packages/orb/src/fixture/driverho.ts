import { fromJsonSchema, McpServer } from "@modelcontextprotocol/server"
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio"

// Stands in for `driverho mcp`: the same tool name and answer shape, a made-up picture.
const server = new McpServer({ name: "driverho", version: "0.0.0" })
server.registerTool(
  "computer",
  {
    description: "Screen",
    inputSchema: fromJsonSchema<{ action: string }>({
      type: "object",
      properties: { action: { type: "string" } },
      required: ["action"],
    }),
  },
  async ({ action }) =>
    process.env.FIXTURE_REFUSES
      ? { isError: true, content: [{ type: "text", text: "The owner pressed Esc." }] }
      : {
          content: [
            { type: "text", text: action },
            { type: "image", data: "AAAA", mimeType: "image/jpeg" },
          ],
        },
)
await server.connect(new StdioServerTransport())
