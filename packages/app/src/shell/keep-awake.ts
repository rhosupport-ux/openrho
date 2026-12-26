import { createEffect, createMemo, onCleanup } from "solid-js"
import { useAutomationSource } from "@/automations/source"
import { usePlatform } from "@/runtime/platform/platform"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { projectSettingsKey, useSettings } from "@/settings/model"
import { sessionStatus } from "@/shell/layout/project-avatar-state"
import { thisComputer } from "@/openrho/model"
import { onThisComputer, workKeepsComputerAwake } from "./keep-awake-decision"

/**
 * Tells the desktop app whether a chat or an automation is working here, so it holds the computer awake or lets it
 * sleep. Other platforms have no such setting and do nothing.
 */
export function KeepComputerAwake() {
  const platform = usePlatform()
  const global = useGlobal()
  const servers = useServers()
  const settings = useSettings()
  const automations = useAutomationSource()

  const working = createMemo(() => {
    const here = onThisComputer(
      servers.list.map((conn) => ({
        key: ServerConnection.key(conn),
        here: thisComputer(conn, ServerConnection.http(conn)?.url),
      })),
    )

    const chats = servers.list.flatMap((conn) => {
      if (!here.has(ServerConnection.key(conn))) return []
      const ctx = global.serverCtx(ServerConnection.key(conn))

      if (!ctx) return []
      const known = new Map(ctx.data.session.list().map((info) => [info.id, info]))
      // The engine can report a session it runs before its info arrives.
      const ids = new Set([...known.keys(), ...ctx.data.session.active()])

      return [...ids].map((id) => {
        const info = known.get(id)

        if (!info) return "running" as const

        return sessionStatus(ctx, id, {
          root: !info.parentID,
          autoApprove: settings.permissions.autoApproves(projectSettingsKey(ctx.sdk.scope, info.projectID)),
        })
      })
    })

    return workKeepsComputerAwake({
      chats,
      automationsRunning: automations.entries().filter((entry) => entry.row.running && here.has(entry.server)).length,
    })
  })

  createEffect(() => platform.setWorking?.(working()))
  onCleanup(() => platform.setWorking?.(false))

  return null
}
