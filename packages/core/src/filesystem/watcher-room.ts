export * as WatcherRoom from "./watcher-room.js"

/** Without `bun:ffi` (the Node build) nothing can ask Linux beforehand, so the watcher just tries. */
export const inotify = () => true
