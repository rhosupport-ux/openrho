// The orb's eyes are DriveRho, our own program for seeing the screen: it asks its owner, shows its glow and stops on
// Esc by itself. The orb only asks it for one picture.
import { Client } from "@modelcontextprotocol/client"
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio"

export function createDriveRho(command: string[], env?: Record<string, string>) {
  let connected: Promise<Client> | undefined

  async function connect() {
    const client = new Client({ name: "Rho orb", version: "0.1.0" })
    client.onclose = () => (connected = undefined)
    await client.connect(new StdioClientTransport({ command: command[0]!, args: command.slice(1), env }))
    return client
  }

  return {
    async see() {
      const client = await (connected ??= connect()).catch(() => {
        connected = undefined
        throw new Error("DriveRho is not on this computer, so I cannot see the screen.")
      })
      const result = await client.callTool({
        name: "computer",
        arguments: { action: "screenshot", maxdim: 1600, format: "jpeg" },
      })
      const image = result.content.find((part) => part.type === "image")
      if (image) return `data:${image.mimeType};base64,${image.data}`
      const words = result.content.find((part) => part.type === "text")
      throw new Error(words?.text ?? "DriveRho gave no picture.")
    },
    async close() {
      const open = connected
      connected = undefined
      await (await open?.catch(() => undefined))?.close()
    },
  }
}
