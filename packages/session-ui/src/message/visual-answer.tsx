import { createMemo, createResource, Index, Match, onMount, Show, Switch, type Component } from "solid-js"
import { useI18n } from "@opencode/ui/context/i18n"
import { useTheme } from "@opencode/ui/theme/context"
import type { AnswerPart, Widget } from "../../../app/public/visual-widgets/parse.mjs"

type WidgetRenderer = {
  splitAnswer: (text: string) => AnswerPart[]
  embedWidget: (widget: Widget, options: { theme: "light" | "night"; imageFrame?: URL }) => HTMLIFrameElement
  registerWidget: (frame: HTMLIFrameElement) => void
}

let renderer: Promise<WidgetRenderer | undefined> | undefined

function configuredImageFrame() {
  const value = import.meta.env.VITE_RHOBEAR_VISUAL_WIDGET_FRAME_URL

  if (!value || !URL.canParse(value)) return
  const url = new URL(value)

  if (url.protocol === "https:" && !url.username && !url.password) return url
}

function loadRenderer() {
  const url = new URL(import.meta.env.BASE_URL + "visual-widgets/embed.mjs", location.href)
  renderer ??= import(/* @vite-ignore */ url.href).catch(() => undefined)

  return renderer
}

export function VisualAnswer(props: {
  text: string
  cacheKey: string
  streaming: boolean
  markdown: Component<{ text: string; cacheKey: string; streaming: boolean; media?: boolean }>
}) {
  const i18n = useI18n()
  const imageFrame = configuredImageFrame()
  const fence = createMemo(() => props.text.search(/^ {0,3}(`{3,}|~{3,})[ \t]*widget[ \t]*(?=\r?$)/m))
  const [widgets] = createResource(() => !props.streaming && fence() >= 0, loadRenderer)
  const visual = createMemo(() => (!props.streaming && fence() >= 0 && widgets.state === "ready" ? widgets.latest : undefined))
  const parts = createMemo(() => visual()?.splitAnswer(props.text) ?? [])

  return (
    <Show
      when={visual() && parts().length}
      fallback={
        <>
          <props.markdown
            text={fence() < 0 ? props.text : props.text.slice(0, fence())}
            cacheKey={props.cacheKey}
            streaming={props.streaming}
            media
          />
          <Show when={fence() >= 0 && !props.streaming && widgets.state === "ready" && !visual()}>
            <span>{i18n.t("ui.message.visualUnavailable")}</span>
          </Show>
        </>
      }
    >
      <Index each={parts()}>
        {(part, index) => {
          const text = () => {
            const value = part()

            return value.kind === "text" ? value.text : undefined
          }

          const widget = () => {
            const value = part()

            return value.kind === "widget" ? value.widget : undefined
          }

          return (
            <Switch>
              <Match when={text()}>
                {(value) => <props.markdown text={value()} cacheKey={props.cacheKey + "-" + index} streaming={false} media />}
              </Match>
              <Match when={widget()} keyed>
                {(value) =>
                  value.type === "images" && !imageFrame ? (
                    <span>{i18n.t("ui.message.picturesHosted")}</span>
                  ) : (
                    <WidgetFrame widget={value} renderer={visual()!} imageFrame={imageFrame} />
                  )
                }
              </Match>
              <Match when={part().kind === "invalid" || part().kind === "pending"}>
                <span>{i18n.t("ui.message.visualUnavailable")}</span>
              </Match>
            </Switch>
          )
        }}
      </Index>
    </Show>
  )
}

function WidgetFrame(props: { widget: Widget; renderer: WidgetRenderer; imageFrame?: URL }) {
  const theme = useTheme()
  let container: HTMLDivElement | undefined
  onMount(() => {
    const frame = props.renderer.embedWidget(props.widget, {
      theme: theme.mode() === "dark" ? "night" : "light",
      imageFrame: props.imageFrame,
    })

    container?.replaceChildren(frame)
    props.renderer.registerWidget(frame)
  })

  return <div ref={container} />
}
