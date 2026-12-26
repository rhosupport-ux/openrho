import { Plugin } from "@openrho/plugin/tui"
import { createMemo, Match, Show, Switch } from "solid-js"
import { useTerminalDimensions } from "@opentui/solid"
import { usePlugin } from "../../plugin/context"
import { Slot } from "../../plugin/render"
import { rhoProviderName } from "../../component/rho-look"

function Mcp(props: { context: Plugin.Context }) {
  const list = createMemo(() => props.context.data.location.mcp.server.list(props.context.location) ?? [])
  const failed = createMemo(() => list().filter((item) => item.status.status === "failed").length)
  const count = createMemo(() => list().filter((item) => item.status.status === "connected").length)

  return (
    <Show when={list().length}>
      <box gap={1} flexDirection="row" flexShrink={0} onMouseUp={() => props.context.keymap.dispatch("mcp.list")}>
        <text fg={props.context.theme.text.base}>
          <Switch>
            <Match when={failed()}>
              <span style={{ fg: props.context.theme.text.feedback.error.base }}>● </span>
              {failed()} MCP failed
            </Match>
            <Match when={true}>
              <span
                style={{
                  fg: count() > 0 ? props.context.theme.text.feedback.success.base : props.context.theme.text.muted,
                }}
              >
                ●{" "}
              </span>
              {count()} MCP
            </Match>
          </Switch>
        </text>
      </box>
    </Show>
  )
}

function Plugins(props: { context: Plugin.Context }) {
  const dimensions = useTerminalDimensions()

  const plugins = usePlugin()
  const failed = createMemo(
    () =>
      plugins.list().filter((item) => item.status === "failed").length +
      plugins.server().filter((item) => item.state.status === "failed").length,
  )

  return (
    <Show when={failed()}>
      <box gap={1} flexDirection="row" flexShrink={0} onMouseUp={() => props.context.keymap.dispatch("plugins.list")}>
        <text fg={props.context.theme.text.base}>
          <span style={{ fg: props.context.theme.text.feedback.error.base }}>⊙ </span>
          {failed()} plugin{failed() === 1 ? "" : "s"} failed
        </text>
        <Show when={dimensions().width >= 80}>
          <text fg={props.context.theme.text.muted}>/plugins</text>
        </Show>
      </box>
    </Show>
  )
}

/** The right end of the status line: the balance once signed in ("$18.42 credit"), else how to sign in. */
export function rhoAccountLabel(
  account: { id: string; connections: readonly { type: string; status?: unknown }[] } | undefined,
  providers: readonly { integrationID?: string; name: string }[],
) {
  if (!account) return undefined
  if (!account.connections.some((item) => item.type === "credential" && !item.status)) return "RHOBEAR · Sign in"
  const provider = providers.find((item) => item.integrationID === account.id)
  return (provider && rhoProviderName(provider.name).credit) ?? "RHOBEAR · Signed in"
}

export function RhoStatus(props: { context: Plugin.Context }) {
  const account = createMemo(() =>
    (props.context.data.location.integration.list(props.context.location) ?? []).find((item) => item.id === "rhobear"),
  )
  const accountLabel = createMemo(() =>
    rhoAccountLabel(account(), props.context.data.location.provider.list(props.context.location) ?? []),
  )

  return (
    <box flexDirection="row" gap={2} flexShrink={0}>
      <Mcp context={props.context} />
      <Show when={account()}>
        <text
          fg={props.context.theme.text.muted}
          wrapMode="none"
          flexShrink={0}
          onMouseUp={() => props.context.keymap.dispatch("rho.account")}
        >
          {accountLabel()}
        </text>
      </Show>
    </box>
  )
}

function View(props: { context: Plugin.Context }) {
  const dimensions = useTerminalDimensions()

  return (
    <Show when={dimensions().height >= 14 && dimensions().width >= 44}>
      <box
        width="100%"
        paddingTop={dimensions().height < 16 ? 0 : 1}
        paddingBottom={dimensions().height < 16 ? 0 : 1}
        paddingLeft={1}
        paddingRight={1}
        flexDirection="row"
        flexShrink={0}
        gap={2}
      >
        <Show when={props.context.location}>
          {(location) => (
            <text fg={props.context.theme.text.muted} wrapMode="none" truncate flexShrink={1}>
              {props.context.ui.format.path(location().directory)}
              {props.context.data.location.vcs.info(location())?.branch.current
                ? ` · ${props.context.data.location.vcs.info(location())?.branch.current}`
                : ""}
            </text>
          )}
        </Show>
        {/* One row high before there is a word in it: what stands above is centred and would jump. */}
        <box flexGrow={1} height={1} />
        <Plugins context={props.context} />
        <Slot path="home.footer.status" />
        <RhoStatus context={props.context} />
      </box>
    </Show>
  )
}

export default Plugin.define({
  id: "openrho.home.footer",
  setup(context) {
    // Root takeover: an external plugin replacing home.footer wins (last-
    // enabled) and this builtin shows as suppressed, not silently gone.
    // Append keeps the path open to additive plugin claims; an external
    // replace still takes the boundary over.
    context.ui.slot({ append: "home.footer", render: () => <View context={context} /> })
  },
})
