import type { Resource } from "solid-js"

/**
 * What a resource holds, or nothing until it came. Reading one that is still on its way takes the whole page off the
 * screen until it is there, and with it the caret out of the message box: a small sign must never do that.
 */
export const arrived = <T>(resource: Resource<T>): T | undefined =>
  resource.state === "ready" || resource.state === "refreshing" ? resource.latest : undefined
