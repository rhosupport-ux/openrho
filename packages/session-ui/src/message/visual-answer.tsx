import {
  createEffect,
  createMemo,
  createResource,
  Index,
  Match,
  on,
  onCleanup,
  onMount,
  Show,
  Switch,
  untrack,
  type Component,
} from "solid-js"
import { useI18n } from "@openrho/ui/context/i18n"
import { useTheme } from "@openrho/ui/theme/context"
import type { AnswerPart, Widget } from "../../../app/public/visual-widgets/parse.mjs"

type WidgetRenderer = {
  splitAnswer: (text: string) => AnswerPart[]
  embedWidget: (widget: Widget, options: { theme: "light" | "night"; imageFrame?: URL }) => HTMLIFrameElement
  registerWidget: (frame: HTMLIFrameElement) => void
}

let renderer: Promise<WidgetRenderer | undefined> | undefined
let failed = 0

function configuredImageFrame() {
  const value = import.meta.env.VITE_RHOBEAR_VISUAL_WIDGET_FRAME_URL

  if (!value || !URL.canParse(value)) return
  const url = new URL(value)

  if (url.protocol === "https:" && !url.username && !url.password) return url
}

function loadRenderer() {
  const url = new URL(import.meta.env.BASE_URL + "visual-widgets/embed.mjs", location.href)

  // A browser keeps a failed import for its address and never asks again, so the next try has an address of its own.
  if (failed) url.searchParams.set("try", String(failed))
  renderer ??= import(/* @vite-ignore */ url.href).catch(() => {
    renderer = undefined
    failed += 1

    return undefined
  })

  return renderer
}

/** The answer without its panels, for as long as nothing can draw them. One that is still being written ends at the end. */
function wordsOnly(text: string) {
  return text.replace(/^ {0,3}(`{3,}|~{3,})[ \t]*widget[ \t]*\r?$[\s\S]*?(?:^ {0,3}\1[`~]*[ \t]*\r?$|(?![\s\S]))/gm, "")
}

function sameWidget(before: AnswerPart | undefined, now: AnswerPart) {
  return (
    before?.kind === "widget" && now.kind === "widget" && JSON.stringify(before.widget) === JSON.stringify(now.widget)
  )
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
  const [widgets] = createResource(() => fence() >= 0, loadRenderer)
  const visual = createMemo(() => (fence() >= 0 && widgets.state === "ready" ? widgets.latest : undefined))

  // While the answer still comes, a panel is drawn as soon as it is whole. It keeps its frame when more text follows.
  const parts = createMemo<AnswerPart[]>((before) => {
    const next = visual()?.splitAnswer(props.text) ?? []

    return next.map((part, index) => (sameWidget(before[index], part) ? before[index]! : part))
  }, [])

  return (
    <Show
      when={visual() && parts().length}
      fallback={
        <>
          <props.markdown
            text={fence() < 0 ? props.text : wordsOnly(props.text)}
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
                {(value) => (
                  <props.markdown
                    text={value()}
                    cacheKey={props.cacheKey + "-" + index}
                    streaming={props.streaming && index === parts().length - 1}
                    media
                  />
                )}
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
              <Match when={part().kind === "invalid" || (part().kind === "pending" && !props.streaming)}>
                <span>{i18n.t("ui.message.visualUnavailable")}</span>
              </Match>
            </Switch>
          )
        }}
      </Index>
    </Show>
  )
}

/** The house colours a panel is drawn with. */
const COLOURS =
  "ground ground-2 card press hover field line glass glass-edge ink muted soft on-accent accent fill fill-hover fill-press fill-off fill-off-ink ring focus picked accent-soft blue blue-soft green green-soft amber amber-soft red red-soft ramp-1 ramp-2 ramp-3 ramp-4 ramp-5 ramp-6 ramp-7".split(
    " ",
  )

function WidgetFrame(props: { widget: Widget; renderer: WidgetRenderer; imageFrame?: URL }) {
  const theme = useTheme()
  const mode = () => (theme.mode() === "dark" ? "night" : "light")
  let container: HTMLDivElement | undefined
  let frame: HTMLIFrameElement | undefined

  // A panel wears the colours of the chat around it and changes with them; what the person typed in it stays.
  const wear = () => {
    const page = frame?.contentDocument?.documentElement

    if (!container || !page) return
    const around = getComputedStyle(container)
    page.dataset.theme = mode()
    COLOURS.forEach((name) => page.style.setProperty(`--rb-${name}`, around.getPropertyValue(`--rb-${name}`)))
  }

  onMount(() => {
    frame = props.renderer.embedWidget(props.widget, { theme: untrack(mode), imageFrame: props.imageFrame })
    frame.addEventListener("load", wear)
    container?.replaceChildren(frame)
    props.renderer.registerWidget(frame)
  })

  createEffect(
    on([mode, theme.themeId], () => {
      const next = requestAnimationFrame(wear)
      onCleanup(() => cancelAnimationFrame(next))
    }),
  )

  return <div ref={container} data-slot="answer-panel" style={{ margin: "12px 0" }} />
}
