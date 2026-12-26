import { createEffect, createResource, createSignal, Show } from "solid-js"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { useTabs } from "@/shell/tabs/tabs"
import { arrived } from "../arrived"
import { useMachineName } from "../frame"
import { Choose } from "../kit"
import { useT } from "../use-t"
import { computerKey } from "./model"
import { setRentedNames } from "./names"
import { useMoves } from "./use"
import "./keep.css"

const CHOSEN = "openrho.computer"
const kept = () => {
  try {
    return localStorage.getItem(CHOSEN) ?? ""
  } catch {
    return ""
  }
}
const [chosen, setSignal] = createSignal(kept())
const setChosen = (key: string) => {
  setSignal(key)
  try {
    localStorage.setItem(CHOSEN, key)
  } catch {
    // It holds until the window closes.
  }
}

/** Which computer the left bar shows: all of them, this one, or an always-on server. */
export function useComputerSwitch() {
  const servers = useServers()
  const global = useGlobal()
  const tabs = useTabs()
  // One that left the list shows everything again, not an empty bar.
  const key = () => servers.visible.map(ServerConnection.key).find((item) => item === chosen())

  return {
    key,
    shows: (server: string) => !key() || key() === server,
    /** A new chat stands on the chosen computer, in the folder used there last. False: the usual new chat. */
    newChat() {
      const server = key()
      const conn = servers.list.find((item) => ServerConnection.key(item) === server)

      if (!server || !conn || servers.current(conn)) return false
      const projects = global.serverCtx(server)?.projects
      const directory = (projects?.last() ?? projects?.unique()[0])?.worktree

      if (!directory) return false
      void tabs.newDraft({ server, directory })

      return true
    },
  }
}

/** At the top left once there is more than this computer. */
export function ComputerSwitch() {
  const t = useT()
  const servers = useServers()
  const machine = useMachineName()
  const moves = useMoves()
  const { key } = useComputerSwitch()
  const more = () => servers.visible.length > 1
  // The account's own name for a rented server, shown wherever a computer is named; its computer goes by a number. Asked again when the list changes, as it
  // does with another account.
  const [rented] = createResource(
    () => moves.can() && more() && servers.visible.map(ServerConnection.key).join(),
    async () => (await moves.api()?.servers()) ?? [],
  )
  createEffect(() => {
    const all = arrived(rented)

    if (all) setRentedNames(Object.fromEntries(all.map((server) => [computerKey(server.id), server.name])))
  })

  return (
    <Show when={more()}>
      <div class="openrho-switch">
        <Choose
          label={t("openrho.keep.switch")}
          value={key() ?? ""}
          options={[
            { value: "", label: t("openrho.keep.switch.all") },
            ...servers.visible.map((conn) => ({ value: ServerConnection.key(conn) as string, label: machine(conn) })),
          ]}
          onChange={setChosen}
        />
      </div>
    </Show>
  )
}
