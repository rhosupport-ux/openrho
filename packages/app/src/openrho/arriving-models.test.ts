import { expect, test } from "bun:test"
import { createRoot } from "solid-js"
import { render } from "solid-js/web"
import h from "solid-js/h"
import { OpenRho } from "@openrho/client/promise"
import { createData } from "@openrho/client/solid"
import { serverContext } from "@/runtime/server/current-context"
import { useArrivingModels } from "./arriving-models"

const LOCATION = { directory: "/project" }

// A computer's chat reads its models through the local data layer. The read that "Ask again now" and the
// three-second poll make must reach the computer each time; the data layer remembers a successful read.
test("asking a computer for its models again reaches it again", async () => {
  let modelReads = 0
  let providerReads = 0

  const api = OpenRho.make({
    baseUrl: "http://openrho.local",
    fetch: Object.assign(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL((input instanceof Request ? input : new Request(input, init)).url)

        if (url.pathname === "/api/location")
          return Response.json({
            directory: LOCATION.directory,
            project: { id: "project", directory: LOCATION.directory, canonical: LOCATION.directory },
          })

        if (url.pathname === "/api/model") {
          modelReads += 1

          return Response.json({ location: LOCATION, data: [] })
        }

        if (url.pathname === "/api/provider") {
          providerReads += 1

          return Response.json({ location: LOCATION, data: [] })
        }

        return Response.json({ location: LOCATION, data: [] })
      },
      { preconnect: () => {} },
    ),
  })

  const conn = {
    type: "plugin" as const,
    key: "computers:7f7c8f4a-0f6a-4f2e-9b3d-2d6c1b8a9e10",
    plugin: "computers",
    status: { type: "ready" as const, http: { url: "http://openrho.local" } },
    managed: false,
    authenticate: () => false,
  }

  const container = document.createElement("div")
  document.body.append(container)

  const setup = createRoot((dispose) => {
    const data = createData({
      api: () => api,
      directory: LOCATION.directory,
      event: { on: () => () => {}, listen: () => () => {} },
    })

    // The catalog's own effects wait for a connected stream; this test makes the read the notice makes.
    const ctx = { data, sdk: { connection: { status: () => "disconnected" } } }

    let models: ReturnType<typeof useArrivingModels> | undefined

    const Probe = () => {
      models = useArrivingModels(() => LOCATION.directory)

      return null
    }

    // The provider component is JSX the test harness cannot compile; its context value is what it would build.
    const value = {
      conn,
      key: conn.key,
      isLocal: false,
      // SAFETY: the hook reads only the server's key and its data; the fake SDK is never called here.
      ctx: ctx as never,
      health: undefined,
    }

    // SAFETY: the hyperscript runtime builds the same DOM node the Solid compiler would, which is what render mounts.
    const view = () =>
      h(serverContext.context.Provider, {
        value,
        get children() {
          return h(Probe)
        },
      }) as unknown as Element

    const stop = render(view, container)

    return {
      models: () => models!,
      dispose: () => {
        stop()
        container.remove()
        dispose()
      },
    }
  })

  try {
    await setup.models().ask()
    expect(modelReads).toBe(1)
    expect(providerReads).toBe(1)

    await setup.models().ask()
    expect(modelReads).toBe(2)
    expect(providerReads).toBe(2)
  } finally {
    setup.dispose()
  }
})
