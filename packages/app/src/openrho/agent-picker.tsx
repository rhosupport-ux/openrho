import { createSignal, For, onCleanup, Show } from "solid-js"
import { Portal } from "solid-js/web"
import { useCommand } from "@/shell/commands/command"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useServer } from "@/runtime/server/current"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useMachineName } from "./frame"
import { machinePick, SERVERS_URL } from "./model"
import machinesIcon from "../../vendor/rhobear-design/parts/place-signs/rb-sign-machines.svg"
import shellIcon from "../../vendor/rhobear-design/parts/place-signs/rb-sign-running.svg"
import spacesIcon from "../../vendor/rhobear-design/parts/place-signs/rb-sign-servers.svg"

/**
 * "rho on <machine>" (builds-2-3): who the chat talks to. Lists the machines this app reaches, then adds one or rents a
 * server. Another machine opens OpenRho's own location picker, which moves the chat to that server.
 */
export function OpenRhoAgentPicker() {
  const language = useLanguage()
  const command = useCommand()
  const platform = usePlatform()
  const servers = useServers()
  const server = useServer()
  const machine = useMachineName()
  // Where the menu stands: above the pill, in a portal, since the composer's row scrolls and clips.
  const [open, setOpen] = createSignal<{ left: number; bottom: number }>()
  let root: HTMLDivElement | undefined
  let menu: HTMLDivElement | undefined
  let pill: HTMLButtonElement | undefined

  const toggle = () => {
    if (open() || !pill) return setOpen(undefined)
    const rect = pill.getBoundingClientRect()
    setOpen({ left: rect.left, bottom: window.innerHeight - rect.top + 10 })
  }

  const close = (event: PointerEvent | KeyboardEvent) => {
    if (event instanceof KeyboardEvent) return event.key === "Escape" && setOpen(undefined)
    const target = event.target as Node

    if (!root?.contains(target) && !menu?.contains(target)) setOpen(undefined)
  }

  document.addEventListener("pointerdown", close)
  document.addEventListener("keydown", close)
  onCleanup(() => {
    document.removeEventListener("pointerdown", close)
    document.removeEventListener("keydown", close)
  })

  const label = (conn: ServerConnection.Any) =>
    language.t("openrho.agentOn", { agent: language.t("openrho.agent.rho"), machine: machine(conn) })

  const current = (conn: ServerConnection.Any) => ServerConnection.key(conn) === server.key

  const pick = (conn: ServerConnection.Any) => {
    setOpen(undefined)

    if (machinePick(current(conn)) === "move") command.trigger("session.location.select")
  }

  const go = (run: () => void) => {
    setOpen(undefined)
    run()
  }

  return (
    <div ref={root} data-component="openrho-agent-picker">
      <button
        type="button"
        class="rb-chat-picker"
        aria-haspopup="menu"
        ref={pill}
        aria-expanded={!!open()}
        onClick={toggle}
      >
        {label(server.conn)}
      </button>
      <Show when={open()}>
        {(at) => (
          <Portal mount={root?.closest<HTMLElement>('[data-component="openrho-shell"]') ?? document.body}>
            <div
              ref={menu}
              role="menu"
              class="rb-card openrho-agent-menu"
              style={{ left: `${at().left}px`, bottom: `${at().bottom}px` }}
            >
              <span class="rb-note openrho-agent-menu-title">{language.t("openrho.agentPicker.title")}</span>
              <For each={servers.visible}>
                {(conn) => (
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={current(conn)}
                    class="openrho-agent-row"
                    onClick={() => pick(conn)}
                  >
                    <img src={shellIcon} alt="" class="rb-ic" />
                    <span class="rb-grow">
                      <b>{label(conn)}</b>
                      <small>
                        {language.t(current(conn) ? "openrho.agentPicker.ready" : "openrho.agentPicker.connected")}
                      </small>
                    </span>
                    <Show when={current(conn)}>
                      <svg
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      >
                        <path d="M5 12.5l4.5 4.5L19 7.5" />
                      </svg>
                    </Show>
                  </button>
                )}
              </For>
              <hr />
              <button
                type="button"
                role="menuitem"
                class="openrho-agent-row"
                onClick={() => go(() => command.trigger("settings.open"))}
              >
                <img src={machinesIcon} alt="" class="rb-ic" />
                <span class="rb-grow">
                  <b>{language.t("openrho.agentPicker.add")}</b>
                  <small>{language.t("openrho.agentPicker.add.note")}</small>
                </span>
              </button>
              <button
                type="button"
                role="menuitem"
                class="openrho-agent-row"
                onClick={() => go(() => platform.openExternal(SERVERS_URL))}
              >
                <img src={spacesIcon} alt="" class="rb-ic" />
                <span class="rb-grow">
                  <b>{language.t("openrho.agentPicker.rent")}</b>
                  <small>{language.t("openrho.agentPicker.rent.note")}</small>
                </span>
              </button>
            </div>
          </Portal>
        )}
      </Show>
    </div>
  )
}
