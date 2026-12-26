import { createSignal, Show } from "solid-js"
import { Button } from "@openrho/ui/button"
import { Dialog, DialogBody, DialogHeader, DialogTitleGroup } from "@openrho/ui/dialog"
import { Loader } from "@openrho/ui/loader"
import { RedirectPasteForm } from "@openrho/ui/redirect-paste"
import day from "../../assets/film/claw.webm"
import night from "../../assets/film/claw-night.webm"
import type { createMcpSignIn, McpSignInFailure } from "./mcp-sign-in"
import "./mcp-sign-in-dialog.css"

/**
 * The window that waits for an MCP sign-in in the browser, the same from every place that starts one. It also accepts
 * the redirect URL pasted from the browser, for when the browser cannot reach the machine running the server (SSH, a
 * remote desktop connection, a container); that stays behind "It didn't come back".
 */
export function McpSignInDialog(props: {
  signIn: ReturnType<typeof createMcpSignIn>
  failure: (value: McpSignInFailure) => string
  words: { title: string; back: string; lost: string; openBrowser: string; retry: string }
}) {
  const view = props.signIn.view
  const dispatch = props.signIn.dispatch
  const [lost, setLost] = createSignal(false)

  return (
    <Dialog size="normal">
      <DialogHeader>
        <DialogTitleGroup title={props.words.title} />
      </DialogHeader>
      <DialogBody>
        <div class="flex flex-col gap-4 px-3 pb-3 text-[13px] font-[440] leading-5 tracking-[-0.04px] text-v2-text-text-muted">
          <Show when={!view().failure}>
            <video
              class="mcp-sign-in-film mcp-sign-in-day"
              src={day}
              autoplay
              loop
              muted
              playsinline
              aria-hidden="true"
            />
            <video
              class="mcp-sign-in-film mcp-sign-in-night"
              src={night}
              autoplay
              loop
              muted
              playsinline
              aria-hidden="true"
            />
          </Show>
          <Show
            when={view().failure}
            fallback={
              <div class="flex items-center gap-2">
                <Loader class="size-4 shrink-0 text-v2-icon-icon-muted" />
                <span role="status">{props.words.back}</span>
              </div>
            }
          >
            {(current) => (
              <div role="alert" class="text-v2-state-fg-danger">
                {props.failure(current())}
              </div>
            )}
          </Show>
          <Show when={view().canRetry}>
            <Button variant="neutral" class="self-start" onClick={() => dispatch({ type: "retry.requested" })}>
              {props.words.retry}
            </Button>
          </Show>
          <Show
            when={lost() || view().entryError || view().value}
            fallback={
              <Show when={view().showForm || view().showOpenBrowser}>
                <button type="button" class="mcp-sign-in-lost" onClick={() => setLost(true)}>
                  {props.words.lost}
                </button>
              </Show>
            }
          >
            <Show when={view().showOpenBrowser}>
              <Button
                variant="neutral"
                class="self-start"
                icon="arrow-up-right"
                onClick={() => dispatch({ type: "browser.open" })}
              >
                {props.words.openBrowser}
              </Button>
            </Show>
            <Show when={view().showForm}>
              <RedirectPasteForm
                value={view().value}
                error={view().entryError}
                locked={view().locked}
                submitting={view().submitting}
                autofocus
                onInput={(value) => dispatch({ type: "paste.changed", value })}
                onSubmit={() => dispatch({ type: "paste.submitted" })}
              />
            </Show>
          </Show>
        </div>
      </DialogBody>
    </Dialog>
  )
}
