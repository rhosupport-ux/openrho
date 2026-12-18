import { createMemo, untrack, type Accessor } from "solid-js"

/**
 * A value made only while OpenRho's frame shows: made once each time the frame opens, never again for what making it
 * reads, and disposed (its cleanups run) when the frame closes, since the memo owns what `make` creates.
 */
export function whileFrame<T>(open: Accessor<boolean>, make: () => T): Accessor<T | undefined> {
  return createMemo(() => (open() ? untrack(make) : undefined))
}
