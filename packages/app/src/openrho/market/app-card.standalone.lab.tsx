import { createSignal, For, Show } from "solid-js"
import { createStore } from "solid-js/store"
import { useTheme } from "@openrho/ui/theme/context"
import { DialogLabRuntime } from "@/lab/dialog-runtime"
import type { PluginsRuntime } from "@/marketplace/live"
import { yourApps, type AppState, type YourApp } from "@/marketplace/your-apps-model"
import { AppCard } from "./app-card"
import { ChatAppCard } from "./chat-app-card"
import type { Plugins } from "./connectors"
import type { Parts } from "./parts"
import { PluginPage } from "./plugin"

export default { title: "App/Marketplace/Your apps", id: "app-your-apps", parameters: { layout: "fullscreen" } }

type Args = { states: Record<string, AppState>; signedIn: boolean }

/** A connector that answers at once; whoever looks at the scene says yes by reopening. */
function connector(args: Args) {
  const [states, setStates] = createStore<Record<string, AppState | undefined>>({ ...args.states })

  return {
    state: (app: YourApp) => states[app.slug] ?? "off",
    connect: (app: YourApp) => setStates(app.slug, "waiting"),
    reopen: (app: YourApp) => setStates(app.slug, "connected"),
    cancel: (app: YourApp) => setStates(app.slug, "off"),
    disconnect: (app: YourApp) => setStates(app.slug, "off"),
    error: () => undefined,
  } satisfies PluginsRuntime["apps"]
}

function Cards(args: Args) {
  const theme = useTheme()
  const live = connector(args)

  return (
    <DialogLabRuntime>
      <main
        class="rb-app"
        data-theme={theme.mode() === "dark" ? "night" : "light"}
        style={{ padding: "24px", "min-height": "100dvh" }}
      >
        <div class="or-two">
          <For each={yourApps}>
            {(app) => (
              <AppCard
                app={app}
                state={live.state(app)}
                signedIn={args.signedIn}
                connect={() => live.connect(app)}
                reopen={() => live.reopen(app)}
                cancel={() => live.cancel(app)}
                disconnect={() => live.disconnect(app)}
                use={() => {}}
              />
            )}
          </For>
        </div>
      </main>
    </DialogLabRuntime>
  )
}

/** Nothing connected yet: the first one also says who runs the connection. */
export const First = { args: { states: {}, signedIn: false }, render: (args: Args) => <Cards {...args} /> }

export const EveryState = {
  args: {
    states: {
      gmail: "connected",
      googlecalendar: "waiting",
      googledrive: "refused",
      slack: "unfinished",
      notion: "joining",
    },
    signedIn: true,
  },
  render: (args: Args) => <Cards {...args} />,
}

/** In the chat, where a job waits for Gmail. */
export const InTheChat = {
  args: { states: {}, signedIn: false },
  render: (args: Args) => {
    const [answer, setAnswer] = createSignal<string>()
    const live = connector(args)
    const runtime = {
      apps: live,
      state: () => "off" as const,
      error: () => undefined,
      ready: () => true,
      busy: () => undefined,
    } as const

    return (
      <DialogLabRuntime>
        <div style={{ padding: "24px" }}>
          <For each={yourApps.filter((app) => app.slug === "gmail")}>
            {(app) => (
              <Show when={!answer()} fallback={<p role="status">The agent goes on: {answer()}</p>}>
                <ChatAppCard
                  app={app}
                  reason="I will send the summary to your sister."
                  runtime={runtime}
                  done={async (status) => {
                    setAnswer(status)
                  }}
                />
              </Show>
            )}
          </For>
        </div>
      </DialogLabRuntime>
    )
  },
}

/** The app's own page. Being signed in at the service behind it is not being connected. */
function OwnPage(args: Args) {
  const theme = useTheme()

  const runtime = {
    apps: connector(args),
    state: () => (args.signedIn ? "connected" : "off"),
    ready: () => true,
    busy: () => undefined,
    error: () => undefined,
    clearError: () => {},
    signedIn: () => false,
  }

  return (
    <DialogLabRuntime>
      <main
        class="rb-app"
        data-theme={theme.mode() === "dark" ? "night" : "light"}
        style={{ padding: "24px", "min-height": "100dvh" }}
      >
        <PluginPage
          item={{ kind: "app", id: "gmail" }}
          from="business"
          header={<></>}
          // SAFETY: an app's page reads only what stands above.
          plugins={{ runtime } as unknown as Plugins}
          // SAFETY: only DriveRho's page reads Parts.
          parts={{} as Parts}
          navigate={() => {}}
          close={() => {}}
          back={() => {}}
        />
      </main>
    </DialogLabRuntime>
  )
}

export const PageNotConnected = {
  args: { states: {}, signedIn: true },
  render: (args: Args) => <OwnPage {...args} />,
}

export const PageConnected = {
  args: { states: { gmail: "connected" }, signedIn: true },
  render: (args: Args) => <OwnPage {...args} />,
}
