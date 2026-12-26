export * as WatcherRoom from "./watcher-room.bun.js"

import { dlopen } from "bun:ffi"
import { lazy } from "../util/lazy.js"

/** The C library the process runs on already: glibc, or musl by its own name. */
const libc = lazy(() => {
  for (const name of ["libc.so.6", `libc.musl-${process.arch === "arm64" ? "aarch64" : "x86_64"}.so.1`])
    try {
      return dlopen(name, {
        inotify_init: { args: [], returns: "i32" },
        dup: { args: ["i32"], returns: "i32" },
        close: { args: ["i32"], returns: "i32" },
      }).symbols
    } catch {}
})

/**
 * Whether Linux still gives this process what Parcel's watcher takes when it starts: an inotify instance (a person has
 * 128 for all their programs together) and two more handles for its pipe. When one is refused, Parcel 2.5.1 and 2.6.0
 * wait forever on the calling thread, so the whole engine would stop answering.
 */
export function inotify() {
  const c = libc()
  if (!c) return true
  const first = c.inotify_init()
  const handles = first < 0 ? [first] : [first, c.dup(first), c.dup(first)]
  for (const handle of handles) if (handle >= 0) c.close(handle)
  return handles.every((handle) => handle >= 0)
}
