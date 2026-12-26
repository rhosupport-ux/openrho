import { useRhoLook } from "../component/rho-look"
import { Prompt, type PromptRef } from "../component/prompt"
import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show, untrack } from "solid-js"
import type { OptimizedBuffer } from "@opentui/core"
import { useRenderer, useTerminalDimensions } from "@opentui/solid"
import { Logo } from "../component/logo"
import { useArgs } from "../context/args"
import { useRouteData } from "../context/route"
import { usePromptRef } from "../context/prompt"
import { useLocal } from "../context/local"
import { useEditorContext } from "../context/editor"
import { useData } from "../context/data"
import { useLocation } from "../context/location"
import { FormPrompt } from "./session/form"
import { Slot } from "../plugin/render"
import { useTheme } from "../context/theme"
import { useUpdateNotification } from "../context/update-notification"
import { useExit } from "../context/exit"
import { FadeInText } from "../component/fade-in-text"
import { orbPalette, orbTier, supportsBraille, type HomeWatermarkRenderable } from "../component/home-watermark"
import { useConfig } from "../config"
import { useTuiPaths } from "../context/runtime"
import { truncateFilePath } from "../ui/file-path"
import { placeLine } from "../util/path-format"

const hints = [
  ["/", "commands"],
  ["@", "files"],
  ["!", "shell"],
  ["tab", "agent"],
] as const

const placeholder = {
  normal: ["Fix the failing tests", "Explain this project", "Make a change"],
  shell: ["ls -la", "git status", "pwd"],
}

export function Home() {
  const route = useRouteData("home")
  const promptRef = usePromptRef()
  const [ref, setRef] = createSignal<PromptRef | undefined>()
  const [startup, setStartup] = createSignal<string>()
  const args = useArgs()
  const local = useLocal()
  const editor = useEditorContext()
  const data = useData()
  const location = useLocation()
  const theme = useTheme()
  const config = useConfig().data
  const braille = supportsBraille(process.platform, process.env)
  const pane = useTerminalDimensions()
  const watermark = createMemo(() =>
    braille && config.orb_watermark !== false ? orbTier(pane().width, pane().height) : undefined,
  )
  const look = useRhoLook()
  const palette = createMemo(() => orbPalette(theme.background.base, theme.text.base, look.orb))
  const renderer = useRenderer()
  let orb: HomeWatermarkRenderable | undefined
  const clearAround = (buffer: OptimizedBuffer) => orb?.clearAround(buffer)
  renderer.addPostProcessFn(clearAround)
  onCleanup(() => renderer.removePostProcessFn(clearAround))
  const [logoWidth, setLogoWidth] = createSignal(0)
  // Global MCP elicitations can arrive without a session route, so keep them reachable from Home.
  const currentLocation = () => route.location ?? data.location.default()
  const forms = createMemo(() => data.session.form.list("global", currentLocation()) ?? [])
  let sent = false
  const paths = useTuiPaths()
  const place = createMemo(() => {
    const at = location.ref ?? data.location.default()
    if (!at) return
    const line = placeLine(at.directory, paths.home, data.location.vcs.info(at)?.branch.current)
    return truncateFilePath(line, Math.max(1, pane().width - 4))
  })

  // Track only the route location and (when absent) the default location; location.set
  // reads other signals internally and tracking them would re-assert the route location
  // after the user overrides it with /cd. Copy the fields: navigating Home to Home reconciles
  // the route's location object in place, so tracking the object alone misses the change.
  createEffect(() => {
    const target = { ...currentLocation() }
    untrack(() => location.set(target))
  })

  onMount(() => {
    editor.clearSelection()
  })

  const bind = (r: PromptRef | undefined) => {
    setRef(r)
    promptRef.set(r)
    if (!r || route.prompt) return
    const text = args.takePrompt()
    if (!text) return
    r.set({ text, files: [], agents: [], pasted: [] })
    setStartup(text)
  }

  createEffect(() => {
    const composer = ref()
    const prompt = route.prompt
    if (!composer || prompt?.text === undefined) return
    untrack(() => composer.set(prompt))
  })

  // Wait for everything submit needs before auto-submitting --prompt; it runs once.
  createEffect(() => {
    const r = ref()
    const text = startup()
    if (sent) return
    if (!r || !text) return
    if (!local.model.ready || !local.model.catalogReady) return
    if (!local.agent.current() || !local.model.current()) return
    if (r.current.text !== text) return
    sent = true
    r.submit()
  })

  return (
    <box position="relative" flexGrow={1} minHeight={0}>
      <Show when={watermark()}>
        <box position="absolute" width="100%" height="100%">
          <rho_home_watermark
            ref={(value: HomeWatermarkRenderable) => (orb = value)}
            id="home.orb-watermark"
            width="100%"
            height="100%"
            tier={watermark()?.name ?? "compact"}
            palette={palette()}
            animate={config.animations !== false}
          />
        </box>
      </Show>
      <box flexGrow={1} alignItems="center" paddingLeft={1} paddingRight={1} zIndex={1}>
        <box flexGrow={1} minHeight={0} />
        <box height={1} minHeight={0} flexShrink={1} />
        <box
          flexShrink={0}
          onSizeChange={function () {
            setLogoWidth(this.width)
          }}
        >
          <Logo />
        </box>
        <Show when={place()}>
          {(line) => (
            <text
              id="home.place"
              flexShrink={0}
              fg={theme.text.muted}
              bg={watermark() ? theme.background.base : undefined}
              wrapMode="none"
            >
              {line()}
            </text>
          )}
        </Show>
        <box height={1} flexShrink={0} />
        <UpdateNotification width={logoWidth()} />
        <box width="100%" maxWidth={75} zIndex={1000} paddingTop={1} flexShrink={0} position="relative">
          <Prompt ref={bind} placeholders={placeholder} transparent={!!watermark()} disabled={forms().length > 0} />
        </box>
        <box width="100%" maxWidth={75} flexDirection="row" gap={3}>
          <For each={hints}>
            {([key, word]) => (
              <text fg={theme.text.muted} bg={watermark() ? theme.background.base : undefined} wrapMode="none">
                <span style={{ fg: theme.text.base, bold: true }}>{key}</span> {word}
              </text>
            )}
          </For>
        </box>
        <box flexGrow={1} minHeight={0} />
      </box>
      <box width="100%" flexShrink={0} zIndex={1}>
        <Slot path="home.footer" />
      </box>
      <Show when={forms()[0]?.id} keyed>
        {(_) => {
          const form = forms()[0]
          return form ? (
            <box position="absolute" zIndex={2000} left={0} right={0} bottom={1} paddingLeft={2} paddingRight={2}>
              <box width="100%">
                <FormPrompt form={form} />
              </box>
            </box>
          ) : null
        }}
      </Show>
    </box>
  )
}

function UpdateNotification(props: { width: number }) {
  const update = useUpdateNotification()
  const exit = useExit()
  const theme = useTheme()
  const [hovered, setHovered] = createSignal(false)
  const backdrop = () => (hovered() ? theme.background.action.primary.hovered : theme.background.base)
  createEffect(() => {
    update.notification()
    setHovered(false)
  })

  return (
    <Show when={update.notification()} keyed>
      {(state) => {
        const remote = state.source === "server" && state.remote
        return (
          <Show when={!remote || state.type === "available"}>
            <box
              flexShrink={0}
              flexDirection="row"
              justifyContent="center"
              width={props.width}
              maxWidth="100%"
              gap={1}
              backgroundColor={hovered() ? theme.background.action.primary.hovered : undefined}
              onMouseOver={() => setHovered(true)}
              onMouseOut={() => setHovered(false)}
              onMouseUp={() => {
                if (remote) return update.dismiss()
                if (state.type === "installed") return exit()
                update.open?.("notification")
              }}
            >
              <FadeInText fg={theme.text.muted} backdrop={backdrop()}>
                <Show when={!remote}>
                  <span style={{ fg: theme.text.action.primary.selected }}>
                    {state.type === "installed" ? "/exit" : "/update"}
                  </span>
                </Show>
                {remote
                  ? "remote server update available"
                  : state.type === "installed"
                    ? ` restart to use v${state.version}`
                    : ` to install v${state.version}`}
              </FadeInText>
            </box>
          </Show>
        )
      }}
    </Show>
  )
}
