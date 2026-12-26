import { AboutYouProvider } from "@/openrho/about-you-context"
import { AboutYouWelcome } from "@/openrho/about-you"
import { createSignal, onCleanup, Show } from "solid-js"
import { createLabFetch, DialogLabRuntime, LAB_RHOBEAR } from "@/lab/dialog-runtime"
import type { Platform } from "@/runtime/platform/platform"
import { Again } from "@/settings/general/you"
import { OpeningCurtain } from "./curtain"

type Args = { chats: boolean; adds: boolean; settings: boolean; saves: boolean; desktop: boolean; answered: boolean }

/** The lab's server, plus the three things only the first minute asks for: the answers, the scan and the settings. */
function firstMinuteFetch(args: Args): typeof fetch {
  const lab = createLabFetch([LAB_RHOBEAR], null, true)

  let profile: object | null = args.answered
    ? {
        role: "developer",
        role_other: null,
        view_mode: "builder",
        answered_at: "2026-12-22T00:00:00.000Z",
        asked_by_app: "openrho",
        revision: "r0",
        answers: { openrho: { remember: true, completed: true } },
      }
    : null

  // The account's own answers, once this computer's have moved to it.
  let account: object | null = null

  const session = (harness: "claude" | "codex", index: number) => ({
    harness,
    id: `${harness}:${index}`,
    externalID: String(index),
    file: `/Users/alex/.${harness}/${index}.jsonl`,
    project: "/Users/alex/work/website",
    updatedAt: 1,
    messageCount: 4,
    live: false,
    sizeBytes: 100,
  })

  const handler = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input instanceof Request ? input.clone() : new URL(input, "http://localhost:0"), init)
    const { pathname } = new URL(request.url)
    const body = async () => JSON.parse((await request.clone().text()) || "{}")

    // Set by the test: signed in, to an account that has no answers yet.
    const name = document.documentElement.dataset.account

    if (pathname === "/api/experimental/rhobear/profile/device") {
      profile = null

      return Response.json({})
    }

    if (pathname === "/api/experimental/rhobear/profile") {
      if (request.method !== "GET") {
        // A store that is down until the test says it is back.
        if (!args.saves && !document.documentElement.dataset.saves) return new Response(null, { status: 500 })

        // A slow store: it answers when the test lets it.
        while (document.documentElement.dataset.hold) await new Promise((done) => setTimeout(done, 50))

        const { fields } = await body()

        const saved = {
          role: null,
          role_other: null,
          view_mode: null,
          answered_at: "2026-12-22T00:00:00.000Z",
          asked_by_app: "openrho",
          revision: "r1",
          ...fields,
          answers: { openrho: fields.answers },
        }

        Object.assign(window, { openrhoSaved: fields })

        if (name) account = saved
        else profile = saved
      }

      return Response.json(
        name ? { account: name, profile: account, device: profile } : { account: null, profile, device: null },
      )
    }

    if (pathname === "/api/experimental/harness/sessions" && request.method === "GET")
      return Response.json({
        data: {
          sessions: args.chats ? [session("claude", 1), session("claude", 2), session("codex", 1)] : [],
          offer: { pending: true },
        },
      })

    if (pathname.startsWith("/api/experimental/harness/") && pathname.endsWith("import")) {
      const { ids } = await body()
      Object.assign(window, { openrhoImported: ids })

      return Response.json({
        data: { imported: ids.map((id: string) => ({ sessionID: id })), skipped: [], failed: [] },
      })
    }

    if (pathname === "/api/experimental/config" && request.method === "PATCH") {
      if (!args.adds) return new Response(null, { status: 500 })
      Object.assign(window, { openrhoConfig: await body() })

      return new Response(null, { status: 204 })
    }

    if (pathname === "/v1/servers/catalog")
      while (document.documentElement.dataset.prices) await new Promise((done) => setTimeout(done, 50))

    return lab(input, init)
  }

  return Object.assign(handler, { preconnect: () => {} })
}

function FirstMinuteLab(props: Args) {
  const platform: Platform = {
    platform: "web",
    openExternal: (url) => void Object.assign(window, { openrhoOpened: url }),
    restart: async () => {},
    notify: async () => {},
    fetch: firstMinuteFetch(props),
  }

  // The desktop shell plays the film itself, and its server is up only when the test says so.
  const [started, setStarted] = createSignal(!props.desktop)
  const start = () => setStarted(true)
  window.addEventListener("lab:started", start)
  onCleanup(() => window.removeEventListener("lab:started", start))

  return (
    <DialogLabRuntime platform={platform}>
      <Show when={props.desktop}>
        <OpeningCurtain ready={started()} />
      </Show>
      <Show when={started()} fallback={<main class="h-dvh" />}>
        <AboutYouProvider>
          <main class="h-dvh">
            {"The app, loading behind."}
            <Show when={props.settings}>
              <Again />
            </Show>
          </main>
          <AboutYouWelcome />
        </AboutYouProvider>
      </Show>
    </DialogLabRuntime>
  )
}

export default {
  title: "App/OpenRho/First Minute",
  id: "app-openrho-first-minute",
  parameters: { layout: "fullscreen" },
  args: { chats: true, adds: true, settings: false, saves: true, desktop: false, answered: false },
  render: (args: Args) => <FirstMinuteLab {...args} />,
}

/** A fresh install: the opening, then the slides. */
export const FreshInstall = {}
