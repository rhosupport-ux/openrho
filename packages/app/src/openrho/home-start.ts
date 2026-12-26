import type { Side } from "./chat-side-model"

/**
 * What the start address shows. In OpenRho's frame the app always starts on the new chat ("What should we build?");
 * OpenRho's project list shows there only when the person asked for all chats, or when no folder is known to start in.
 * Chat has no folder of its own to choose, so it always starts on its new chat, in the folder the server runs in.
 */
export function homeStart(input: {
  /** The window is wide enough for OpenRho's frame. */
  frame: boolean
  /** The person asked for all chats. */
  all: boolean
  /** The open chats are restored. */
  ready: boolean
  /** The server's folders are still loading. */
  loading: boolean
  desktop: boolean
  /** The folder last used here. */
  project?: string
  /** The folder the server runs in, for a browser that used none yet. */
  fallback?: string
  /** The side the person is on. Without the frame there is only the work side. */
  side?: Side
}) {
  if (!input.frame || input.all) return { show: "home" } as const

  if (!input.ready) return { show: "wait" } as const

  if (input.side === "chat") {
    if (input.fallback) return { show: "chat", directory: input.fallback } as const

    if (input.loading) return { show: "wait" } as const

    return { show: "home" } as const
  }

  if (input.project) return { show: "chat", directory: input.project } as const

  if (input.loading) return { show: "wait" } as const

  // The desktop app makes its own first folder on first launch, then opens the new chat in it.
  if (!input.desktop && input.fallback) return { show: "chat", directory: input.fallback } as const

  return { show: "home" } as const
}

/** The address that shows all chats in OpenRho's frame, where "/" is the new chat. */
export const ALL_CHATS = "/?chats=all"

type Folder = { readonly worktree: string }

/**
 * The folder the app starts in: the one picked, else the last used, else any other this person used. Never just the
 * server's first: the engine lists folders of its own there, such as the one with its settings.
 */
export function startFolder(
  projects: { list: () => readonly Folder[]; used: () => readonly Folder[]; last: () => Folder | undefined },
  picked: string | undefined,
) {
  return (projects.list().find((item) => item.worktree === picked) ?? projects.last() ?? projects.used()[0])?.worktree
}
