import type { OpenRhoEvent } from "@openrho/client"
import type { SelectedEvent, SubscribeOptions } from "@openrho/client/promise/api"

// Space events go only to event stream subscribers of their space, never to plugins.
type EventType = Exclude<OpenRhoEvent["type"], "server.connected" | `experimental.space.${string}`>

export interface EventDomain {
  readonly subscribe: <Type extends EventType = EventType>(
    options?: SubscribeOptions<Type>,
  ) => AsyncIterable<SelectedEvent<OpenRhoEvent, Type>>
}
