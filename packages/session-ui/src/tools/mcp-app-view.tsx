import { Button } from "@openrho/ui/button"
import { Icon } from "@openrho/ui/icon"
import { useI18n } from "@openrho/ui/context/i18n"
import { TextShimmer } from "@openrho/ui/text-shimmer"
import { useTheme } from "@openrho/ui/theme/context"
import { makeEventListener } from "@solid-primitives/event-listener"
import { Option } from "effect"
import { createEffect, createMemo, createSignal, For, Match, on, onCleanup, onMount, Show, Switch } from "solid-js"
import type { SessionMessageAssistantTool } from "@openrho/client/promise"
import { useData, type McpAppSource } from "../context"
import { currentToolInput, currentToolMetadata } from "../message/current-tool-state"
import { McpAppAsk } from "./mcp-app-ask"
import {
  createMcpAppBridge,
  decodeMcpAppMessage,
  MCP_APP_MAX_HEIGHT,
  mcpAppDocument,
  mcpAppErrorMessage,
  mcpAppToolResult,
  mcpAppViews,
  withFirst,
  type McpAppCall,
  type McpAppDocument,
} from "./mcp-app"
import { guardKeyboard, keysElsewhere, panelTeller } from "./mcp-app-keyboard"
import { McpAppPanel, type McpAppPanelView } from "./mcp-app-panel"
import {
  createMcpAppState,
  transitionMcpApp,
  viewMcpApp,
  type McpAppEffect,
  type McpAppEvent,
  type McpAppStop,
} from "./mcp-app-machine"
import { McpAppYes } from "./mcp-app-yes"
import type { ToolProps } from "./tool-renderer"

/**
 * The MCP App a finished call of an MCP tool shows under its row, when the server attached a view to the tool and the
 * host can show it (`mcp_apps`). A Code Mode script shows the views of the MCP tools it called. A view moved to the side
 * panel leaves a placeholder that brings it back.
 */
export function ToolMcpApp(props: ToolProps) {
  const data = useData()
  const views = createMemo(() => mcpAppViews(props))
  // Keyed: a running script's metadata is replaced on every update, which must not reload the views it shows.
  const keys = createMemo(() => [...views().keys()])
  const sessionID = () => props.sessionID ?? data.sessionID
  const source = () => (data.flag("mcp_apps") ? data.mcpApp : undefined)

  const panelID = (key: number) => `${props.id}-${key}`

  // The view as the side panel shows it, when the app has one and the call has an id to key its tab by.
  const panelView = (key: number): McpAppPanelView | undefined => {
    const view = views().get(key)
    const app = source()
    const session = sessionID()

    if (!view || !app || !session || !props.id || !McpAppPanel.available()) return undefined

    return { id: panelID(key), sessionID: session, ...view, source: app }
  }

  const move = (key: number) => {
    const target = panelView(key)

    if (target) McpAppPanel.open(target)
  }

  return (
    <Show when={source()} keyed>
      {(source) => (
        <Show when={sessionID()} keyed>
          {(sessionID) => (
            <For each={keys()}>
              {(key) => (
                <Show when={views().get(key)}>
                  {(view) => (
                    <Show
                      when={!McpAppPanel.has(panelID(key))}
                      fallback={<McpAppMoved server={connector(source, view().call.server)} id={panelID(key)} />}
                    >
                      <McpApp
                        call={view().call}
                        source={source}
                        sessionID={sessionID}
                        input={view().input}
                        onContentRendered={props.onContentRendered}
                        onPanel={panelView(key) ? () => move(key) : undefined}
                      />
                    </Show>
                  )}
                </Show>
              )}
            </For>
          )}
        </Show>
      )}
    </Show>
  )
}

/** The connector's name as the app says it everywhere, never one the panel gives itself. */
const connector = (source: McpAppSource, server: string) => source.name?.(server) ?? server

/** Where a view moved to the side panel was: shows its tab, or brings it back. */
function McpAppMoved(props: { server: string; id: string }) {
  const i18n = useI18n()

  return (
    <div data-slot="mcp-app-moved">
      <Icon name="layout-right" size="small" />
      <span data-slot="mcp-app-moved-label">{i18n.t("ui.mcpApp.moved", { server: props.server })}</span>
      <Button size="small" variant="ghost" onClick={() => McpAppPanel.show(props.id)}>
        {i18n.t("ui.mcpApp.show")}
      </Button>
      <Button size="small" variant="ghost" icon="outline-undo" onClick={() => McpAppPanel.close(props.id)}>
        {i18n.t("ui.mcpApp.return")}
      </Button>
    </div>
  )
}

/** A view in the side panel, filling it, so it stays put while the timeline scrolls. */
export function McpAppPanelContent(props: { view: McpAppPanelView }) {
  return (
    <McpApp
      call={props.view.call}
      source={props.view.source}
      sessionID={props.view.sessionID}
      input={props.view.input}
      fill
    />
  )
}

/**
 * The MCP Apps of a group's calls, under the group, so a view shows whether the group is open or not, as the calls'
 * images do. Calls drawn inside the group leave their view to it (`grouped`).
 */
export function GroupMcpApps(props: { tools: readonly SessionMessageAssistantTool[]; onContentRendered?: () => void }) {
  const apps = createMemo(() =>
    props.tools.filter(
      (tool) =>
        mcpAppViews({
          tool: tool.name,
          status: tool.state.status,
          input: currentToolInput(tool),
          metadata: currentToolMetadata(tool),
        }).size > 0,
    ),
  )

  return (
    <For each={apps()}>
      {(tool) => (
        <ToolMcpApp
          id={tool.id}
          tool={tool.name}
          status={tool.state.status}
          input={currentToolInput(tool)}
          metadata={currentToolMetadata(tool)}
          onContentRendered={props.onContentRendered}
        />
      )}
    </For>
  )
}

type McpAppProps = {
  call: McpAppCall
  source: McpAppSource
  sessionID: string
  input: ToolProps["input"]
  onContentRendered?: () => void
  /** Puts the view in the side panel; without it, the view has no such action. */
  onPanel?: () => void
  /** Fills its container, as in the side panel, rather than growing with the view. */
  fill?: boolean
}

function McpApp(props: McpAppProps) {
  const maker = () => props.source.maker?.(props.call.server)

  return (
    <Show
      when={maker()?.ours || McpAppYes.said(props.sessionID, props.call.server, maker()?.host)}
      fallback={
        <McpAppAsk
          sessionID={props.sessionID}
          server={props.call.server}
          name={connector(props.source, props.call.server)}
          maker={maker()}
        />
      }
    >
      <McpAppRunning {...props} />
    </Show>
  )
}

function McpAppRunning(props: McpAppProps) {
  const i18n = useI18n()
  const controller = new AbortController()
  const initial = createMcpAppState()
  const [state, setState] = createSignal(initial.state)
  const view = createMemo(() => viewMcpApp(state()))
  const name = () => connector(props.source, props.call.server)
  const [open, setOpen] = createSignal(false)
  // While the person has another panel open for keys, this one is not on the page.
  const panel = Symbol()
  const away = createMemo(() => keysElsewhere(panel))
  // Kept here, so that its place stays as high while it is away.
  const [height, setHeight] = createSignal<number>()
  const tall = () => (props.fill ? "100%" : `${height() ?? MCP_APP_INITIAL_HEIGHT}px`)

  const run = (effect: McpAppEffect) =>
    void props.source
      .read({ sessionID: props.sessionID, server: props.call.server, uri: props.call.resourceUri }, controller.signal)
      .then((content) => {
        // Decoding can throw too, as on a blob that isn't base64, so it fails the card like a failed read.
        const document = mcpAppDocument(content, props.call.resourceUri)
        dispatch(
          document
            ? { type: "loaded", attempt: effect.attempt, document }
            : { type: "failed", attempt: effect.attempt, message: i18n.t("ui.mcpApp.unsupported") },
        )
      })
      .catch((error) => dispatch({ type: "failed", attempt: effect.attempt, message: mcpAppErrorMessage(error) }))

  const dispatch = (event: McpAppEvent) => {
    const next = transitionMcpApp(state(), event)
    setState(next.state)
    next.effects.forEach(run)
  }

  onMount(() => initial.effects.forEach(run))
  onCleanup(() => controller.abort())

  return (
    <div data-component="mcp-app" data-fill={props.fill ? "" : undefined}>
      {/* Always ours and always outside the frame: a panel can draw anything inside it, also something that looks like us. */}
      <div data-slot="mcp-app-bar">
        <span data-slot="mcp-app-letter" aria-hidden="true">
          {[...name()][0]?.toLocaleUpperCase()}
        </span>
        <span data-slot="mcp-app-from">{i18n.t("ui.mcpApp.from", { server: name() })}</span>
        <Show when={view().document && !away()}>
          <span data-slot="mcp-app-hand" data-open={open() ? "" : undefined} role="status">
            {i18n.t(open() ? "ui.mcpApp.open" : "ui.mcpApp.covered")}
          </span>
        </Show>
        <Show when={props.onPanel && view().document}>
          <Button
            size="small"
            variant="ghost"
            icon="outline-arrow-to-corner-top-right"
            onClick={() => props.onPanel?.()}
          >
            {i18n.t("ui.mcpApp.move")}
          </Button>
        </Show>
      </div>
      <Switch>
        <Match when={view().loading}>
          <div data-slot="mcp-app-status">
            <TextShimmer text={i18n.t("ui.mcpApp.loading")} active />
          </div>
        </Match>
        <Match when={view().failure !== undefined}>
          <div data-slot="mcp-app-status" role="status">
            <span>{i18n.t("ui.mcpApp.failed", { server: name() })}</span>
            <Show when={view().failure}>{(message) => <span data-slot="mcp-app-error">{message()}</span>}</Show>
            <Button size="small" variant="ghost" onClick={() => dispatch({ type: "retried" })}>
              {i18n.t("ui.mcpApp.retry")}
            </Button>
          </div>
        </Match>
        <Match when={view().stopped}>
          {(reason) => (
            <div data-slot="mcp-app-status" role="status">
              <span>{i18n.t(reason() === "keyboard" ? "ui.mcpApp.keyboard" : "ui.mcpApp.left")}</span>
              <Button size="small" variant="ghost" onClick={() => dispatch({ type: "retried" })}>
                {i18n.t("ui.mcpApp.again")}
              </Button>
            </div>
          )}
        </Match>
        <Match when={view().document} keyed>
          {(document) => (
            <Show
              when={!away()}
              fallback={
                <div data-slot="mcp-app-away" style={{ height: tall() }}>
                  {i18n.t("ui.mcpApp.away")}
                </div>
              }
            >
              <McpAppFrame
                {...props}
                document={document}
                name={name()}
                panel={panel}
                tall={tall()}
                onHeight={setHeight}
                onOpen={setOpen}
                onStop={(reason) => dispatch({ type: "stopped", reason })}
              />
            </Show>
          )}
        </Match>
      </Switch>
    </div>
  )
}

function McpAppFrame(
  props: McpAppProps & {
    document: McpAppDocument
    name: string
    panel: symbol
    /** The frame's height, as CSS. */
    tall: string
    onHeight: (height: number) => void
    onOpen: (open: boolean) => void
    onStop: (reason: McpAppStop) => void
  },
) {
  const i18n = useI18n()
  const theme = useTheme()
  let frame: HTMLIFrameElement | undefined
  let cover: HTMLButtonElement | undefined
  let page: Window | null | undefined

  // Known to our own first line in the panel's page only.
  const secret = crypto.randomUUID()

  const keyboard = guardKeyboard({
    panel: props.panel,
    secret,
    frame: () => frame,
    cover: () => cover,
    stolen: (back) => {
      props.onStop("keyboard")
      back()
    },
  })

  // Only for the person's own click in the panel, and one link for each: a page cannot make a click itself.
  const openLink = (link: string) => {
    if (!keyboard.clicked()) return false
    props.source.openLink(link)

    return true
  }

  createEffect(() => props.onOpen(keyboard.shown()))
  onCleanup(() => props.onOpen(false))

  // The view loads once. The same frame loading again is another page in its place, whose words are not the connector's.
  // Moving the frame in the document starts it anew, with a window of its own.
  const loaded = () => {
    const now = frame?.contentWindow

    if (page && page === now) return props.onStop("left")
    page = now
  }

  const bridge = createMcpAppBridge({
    document: props.document,
    host: {
      call: (name, args) =>
        props.source.call({ sessionID: props.sessionID, server: props.call.server, name, arguments: args }),
      read: (uri) => props.source.read({ sessionID: props.sessionID, server: props.call.server, uri }),
      openLink,
      resize: (value) => props.onHeight(Math.min(Math.max(Math.ceil(value), 0), MCP_APP_MAX_HEIGHT)),
      context: () => ({
        theme: theme.mode(),
        locale: i18n.locale(),
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }),
      version: props.source.version,
    },
    // Tool input and metadata are store proxies, which postMessage cannot clone; a JSON copy is plain data.
    post: (message) => frame?.contentWindow?.postMessage(JSON.parse(JSON.stringify(message)), "*"),
    toolInput: props.input,
    toolResult: mcpAppToolResult(props.call),
  })

  makeEventListener(window, "message", (event) => {
    if (!frame || event.source !== frame.contentWindow) return

    Option.map(decodeMcpAppMessage(event.data), (message) => void bridge.receive(message))
  })
  createEffect(on(theme.mode, (mode) => bridge.contextChanged({ theme: mode }), { defer: true }))
  onMount(() => props.onContentRendered?.())
  onCleanup(() => bridge.teardown())

  return (
    <div data-slot="mcp-app-place" data-open={keyboard.shown() ? "" : undefined}>
      <iframe
        ref={frame}
        data-slot="mcp-app-frame"
        title={i18n.t("ui.mcpApp.title", { server: props.name })}
        onLoad={loaded}
        // srcdoc rather than a blob: URL: the MCP Apps SDK builds a URL from `location`, which a blob: document breaks.
        // No allow-same-origin: the view runs in an opaque origin, away from the app and the server's credentials.
        srcdoc={withFirst(props.document.html, panelTeller(secret))}
        // Tab goes to the cover, not past it into the panel.
        tabIndex={keyboard.open() ? 0 : -1}
        sandbox="allow-scripts allow-forms"
        referrerPolicy="no-referrer"
        style={{ height: props.tall }}
      />
      <Show when={!keyboard.open()}>
        <button
          ref={cover}
          type="button"
          data-slot="mcp-app-cover"
          aria-label={i18n.t("ui.mcpApp.use", { server: props.name })}
          onPointerDown={keyboard.down}
          onClick={keyboard.click}
          onKeyDown={keyboard.key}
        />
      </Show>
    </div>
  )
}

/** How tall a view starts, until it reports its own size. */
const MCP_APP_INITIAL_HEIGHT = 160
