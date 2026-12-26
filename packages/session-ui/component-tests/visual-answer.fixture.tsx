import { DialogProvider } from "@openrho/ui/context/dialog"
import { ThemeProvider } from "@openrho/ui/theme/context"
import { createSignal } from "solid-js"
import { render } from "solid-js/web"
import { PacedMarkdown } from "../src/message/message-content"
import { VisualAnswer } from "../src/message/visual-answer"

export function mountVisualAnswer(start: string) {
  const host = document.createElement("div")
  host.dataset.testid = "visual-answer-fixture"
  document.body.appendChild(host)
  const [text, setText] = createSignal(start)
  const [streaming, setStreaming] = createSignal(true)

  render(
    () => (
      <ThemeProvider>
        <DialogProvider>
          <VisualAnswer text={text()} cacheKey="answer" streaming={streaming()} markdown={PacedMarkdown} />
        </DialogProvider>
      </ThemeProvider>
    ),
    host,
  )

  return { setText, setStreaming }
}
