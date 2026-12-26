import type { OpenRhoEvent } from "@openrho/client"
import { useClient } from "./client"

type EventMetadata = {
  directory: string | undefined
}
type OpenRhoEventMap = { [Type in OpenRhoEvent["type"]]: Extract<OpenRhoEvent, { type: Type }> }

export function useEvent() {
  const client = useClient()

  function subscribe(handler: (event: OpenRhoEvent, metadata: EventMetadata) => void) {
    return client.event.listen(({ details }) => {
      if (details.type === "server.connected") return
      handler(details, { directory: details.location?.directory })
    })
  }

  function on<T extends OpenRhoEvent["type"]>(
    type: T,
    handler: (event: OpenRhoEventMap[T], metadata: EventMetadata) => void,
  ) {
    return client.event.on(type, (event) => {
      handler(event, { directory: event.location?.directory })
    })
  }

  return {
    subscribe,
    on,
  }
}
