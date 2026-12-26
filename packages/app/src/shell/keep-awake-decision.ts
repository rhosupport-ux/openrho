import type { SessionSidebarStatus } from "@/shell/layout/project-avatar-state"

/**
 * The chat statuses that keep the computer awake. Only a chat that is working does: one that waits on you, has a new
 * reply, failed, or rests lets the computer sleep.
 */
export function statusKeepsComputerAwake(status: SessionSidebarStatus): boolean {
  return status === "running"
}

/** Only work done on this computer needs it awake: an agent on another machine goes on whether this one sleeps or not. */
export function onThisComputer<Server extends { readonly key: string; readonly here: boolean }>(
  servers: readonly Server[],
) {
  return new Set(servers.flatMap((server) => (server.here ? [server.key] : [])))
}

/** Whether work is going on that a sleeping computer would interrupt: a working chat, or an automation mid-run. */
export function workKeepsComputerAwake(input: {
  readonly chats: readonly SessionSidebarStatus[]
  readonly automationsRunning: number
}): boolean {
  return input.chats.some(statusKeepsComputerAwake) || input.automationsRunning > 0
}
