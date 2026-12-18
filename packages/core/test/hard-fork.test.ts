import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { Effect } from "effect"
import { ModelsDev } from "@opencode/core/models-dev"
import { ProviderPlugins } from "@opencode/core/plugin/provider"

// OpenRho is a hard fork of OpenCode: it never calls OpenCode's servers. Its users bring their own providers or use
// RHOBEAR's; OpenCode's own service (Console sign-in, Zen and Go inference) is not offered.
const servedByOpenCode = (url: unknown) => {
  if (typeof url !== "string") return false
  const host = URL.parse(url)?.hostname ?? ""
  return host === "opencode.ai" || host.endsWith(".opencode.ai")
}

describe("hard fork", () => {
  test("the shipped catalog offers no provider or model that OpenCode serves", () => {
    const text = readFileSync(join(import.meta.dir, "../src/models-dev/snapshot.txt"), "utf8")
    const { snapshots } = Effect.runSync(ModelsDev.decodeSnapshotForCompile(text))
    expect(snapshots.length).toBeGreaterThan(20)
    const served = snapshots.flatMap((snapshot) =>
      [snapshot.info.settings?.baseURL, ...snapshot.models.map((model) => model.settings?.baseURL)]
        .filter(servedByOpenCode)
        .map(() => snapshot.info.id),
    )
    expect([...new Set(served)]).toEqual([])
    expect(snapshots.map((snapshot) => snapshot.info.package).filter((name) => name.includes("/providers/opencode"))).toEqual([])
  })

  test("no built-in plugin connects to OpenCode's service", () => {
    expect(ProviderPlugins.map((plugin) => plugin.id).filter((id) => /opencode\.provider\.opencode/.test(id))).toEqual([])
  })
})
