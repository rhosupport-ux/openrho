import { afterEach, expect, test } from "bun:test"
import { loadWhatsNewHighlights } from "./whats-new-changelog"

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

// OpenRho is a hard fork: What's New reads OpenRho's own release notes, published beside its installers.
test("What's New reads OpenRho's changelog on models.rhobear.ai, and its desktop highlights", async () => {
  const requested: string[] = []
  globalThis.fetch = (async (input: string | URL | Request) => {
    requested.push(String(input instanceof Request ? input.url : input))
    return Response.json([
      {
        tag: "v2.5.3",
        highlights: [
          { source: "desktop", items: [{ title: "Yours alone", description: "OpenRho no longer calls OpenCode's servers." }] },
          { source: "cli", items: [{ title: "Not shown", description: "A terminal-only note." }] },
        ],
      },
      { tag: "v2.5.2", highlights: [{ source: "desktop", title: "Older", description: "Already seen." }] },
    ])
  }) as typeof fetch

  const highlights = await loadWhatsNewHighlights({
    previous: "2.5.2",
    current: "2.5.3",
    signal: AbortSignal.timeout(1_000),
  })

  expect(requested.map((url) => new URL(url).host)).toEqual(["models.rhobear.ai"])
  expect(highlights).toEqual([
    { title: "Yours alone", description: "OpenRho no longer calls OpenCode's servers.", media: undefined },
  ])
})
