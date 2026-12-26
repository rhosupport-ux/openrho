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
          {
            source: "desktop",
            items: [{ title: "Yours alone", description: "OpenRho no longer calls upstream's servers." }],
          },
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
    { title: "Yours alone", description: "OpenRho no longer calls upstream's servers.", media: undefined },
  ])
})

test("only what came since the version seen shows, also when that version or this one was never announced", async () => {
  globalThis.fetch = (async () =>
    Response.json(
      ["2.6.0", "2.5.9", "2.5.8"].map((tag) => ({
        tag: `v${tag}`,
        highlights: [{ source: "desktop", title: tag, description: `What ${tag} brought.` }],
      })),
    )) as unknown as typeof fetch

  const titles = async (previous: string, current: string) =>
    (await loadWhatsNewHighlights({ previous, current, signal: AbortSignal.timeout(1_000) })).map((item) => item.title)

  expect(await titles("2.5.10", "2.6.0")).toEqual(["2.6.0"])
  expect(await titles("2.5.8", "2.6.0")).toEqual(["2.6.0", "2.5.9"])
  expect(await titles("2.6.0", "2.6.1")).toEqual([])
  expect(await titles("2.5.9", "2.5.10")).toEqual([])
})
