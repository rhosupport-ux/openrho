import path from "node:path"
import { app } from "electron"

/**
 * The line another agent on this computer starts OpenRho's own MCP server with. The program beside the app keeps its
 * place over updates, unlike the copy the engine runs from. An AppImage lies somewhere else at every start.
 */
export function shareCommand() {
  if (!app.isPackaged || process.env.APPIMAGE) return undefined
  const program = path.join(process.resourcesPath, process.platform === "win32" ? "openrho-cli.exe" : "openrho-cli")

  return `"${program}" mcp serve`
}
