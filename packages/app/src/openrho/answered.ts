import type { Resource } from "solid-js"

/** What a request answered last. Reading one that failed throws in Solid, and takes everything around it along. */
export const answered = <T>(request: Resource<T>) => (request.error ? undefined : request.latest)
