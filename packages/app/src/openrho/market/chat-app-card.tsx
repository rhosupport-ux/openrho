import { createEffect, createSignal, Show } from "solid-js"
import { useTheme } from "@openrho/ui/theme/context"
import { apps } from "@/marketplace/connect-apps"
import { createPlugins, type PluginsRuntime } from "@/marketplace/live"
import type { YourApp } from "@/marketplace/your-apps-model"
import { Button } from "../kit"
import { useT } from "../use-t"
import { AppCard } from "./app-card"

const [runner] = apps

type Asked = {
  app: YourApp
  /** What the agent will do with it, in its own words. */
  reason?: string
  /** Lets the job go on. */
  done: (status: "connected" | "skipped") => Promise<void>
}

/** The Marketplace's card for one app, in the chat, where a job waits for it. */
export function LiveChatAppCard(props: Asked & { directory: string }) {
  // Made once here: as a prop expression it would run again on every read.
  const { runtime } = createPlugins("chat", () => props.directory, [props.app])

  return <ChatAppCard {...props} runtime={runtime} />
}

export function ChatAppCard(
  props: Asked & { runtime: Pick<PluginsRuntime, "apps" | "state" | "error" | "ready" | "busy"> },
) {
  const t = useT()
  const theme = useTheme()
  const [answer, setAnswer] = createSignal<"sent" | "failed">()
  const connected = () => props.runtime.apps.state(props.app) === "connected"

  const done = (status: "connected" | "skipped") => {
    if (answer() === "sent") return
    setAnswer("sent")
    void props.done(status).catch(() => setAnswer("failed"))
  }

  // Connected is all the job waits for, so nobody has to say so. A failed answer waits for their click instead.
  createEffect(() => {
    if (connected() && answer() === undefined) done("connected")
  })

  return (
    <section
      class="rb-app or-app-chat"
      data-theme={theme.mode() === "dark" ? "night" : "light"}
      aria-label={t("openrho.conn.app.title", { name: props.app.name })}
    >
      <p>
        {t("openrho.apps.needs", { name: props.app.name })}
        <Show when={props.reason}>{(reason) => <> {reason()}</>}</Show>
      </p>
      <AppCard
        app={props.app}
        state={props.runtime.apps.state(props.app)}
        signedIn={props.runtime.state(runner) === "connected"}
        busy={!props.runtime.ready() || !!props.runtime.busy()}
        connect={() => props.runtime.apps.connect(props.app)}
        reopen={() => props.runtime.apps.reopen(props.app)}
        cancel={() => props.runtime.apps.cancel(props.app)}
        disconnect={() => props.runtime.apps.disconnect(props.app)}
      />
      <Show when={answer() === "failed" ? t("openrho.apps.unsent") : (props.runtime.apps.error() ?? props.runtime.error())}>
        {(error) => (
          <p class="or-bad" role="alert">
            {error()}
          </p>
        )}
      </Show>
      <div class="or-row">
        <Button
          small
          kind="plain"
          disabled={answer() === "sent"}
          onClick={() => done(connected() ? "connected" : "skipped")}
        >
          {connected() ? t("openrho.apps.on") : t("openrho.apps.without", { name: props.app.name })}
        </Button>
        <span class="rb-note">{t("openrho.apps.runs", { runner: runner.name })}</span>
      </div>
    </section>
  )
}
