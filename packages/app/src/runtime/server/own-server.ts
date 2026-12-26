import { usePlatform } from "@/runtime/platform/platform"
import { createApiForServer, type ServerApi } from "./api"
import { ServerConnection, useServers } from "./registry"

/** The API of the engine this app runs itself, for what belongs to this computer and not to the server in view. */
export function useOwnServer(): () => ServerApi | undefined {
  const servers = useServers()
  const platform = usePlatform()

  return () => {
    const own =
      servers.list.find((conn) => conn.type === "sidecar") ?? servers.list.find((conn) => servers.current(conn))

    const http = own && ServerConnection.http(own)

    return http && createApiForServer({ server: http, fetch: platform.fetch })
  }
}
