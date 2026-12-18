import { expect, test } from "bun:test"
import { DialogModel, openAfterSignIn } from "../../src/component/dialog-model"
import { model, renderLocal } from "../fixture/local"
import { directory, json } from "../fixture/tui-client"

test("lists models of a provider declared only in config", async () => {
  await using setup = await renderLocal({
    config: { experimental: { "new-designs": true } },
    models: [
      {
        ...model("free"),
        providerID: "opencode",
        name: "Free Model",
        cost: [freeCost],
      },
      { ...model("local"), providerID: "ollama", name: "Local Model" },
    ],
    fetch: (url) => {
      if (url.pathname === "/api/integration")
        return json({
          location: { directory },
          data: [
            {
              id: "ollama",
              name: "Ollama",
              methods: [{ type: "key" }],
              connections: [],
            },
          ],
        })
      if (url.pathname === "/api/provider")
        return json({
          location: { directory },
          data: [
            {
              id: "opencode",
              name: "OpenCode",
              activation: "auto",
              package: "opencode",
            },
            {
              id: "ollama",
              name: "Ollama",
              activation: "enabled",
              package: "openai-compatible",
            },
          ],
        })
    },
  })
  setup.dialog.replace(() => <DialogModel />)
  await setup.renderOnce()
  const frame = setup.captureCharFrame()
  expect(frame).not.toContain("Free models")
  expect(frame).toContain("Local Model")
})

test("opens the free models list without a connection or a configured provider", async () => {
  await using setup = await renderLocal({
    config: { experimental: { "new-designs": true } },
    models: [
      {
        ...model("free"),
        providerID: "opencode",
        name: "Free Model",
        cost: [freeCost],
      },
    ],
    fetch: (url) => {
      if (url.pathname === "/api/provider")
        return json({
          location: { directory },
          data: [
            {
              id: "opencode",
              name: "OpenCode",
              activation: "auto",
              package: "opencode",
            },
          ],
        })
    },
  })
  setup.dialog.replace(() => <DialogModel />)
  await setup.renderOnce()
  expect(setup.captureCharFrame()).toContain("Free models")
})

test("checks the connection in the session location instead of the launch directory", async () => {
  const sessionDirectory = `${directory}/session`
  await using setup = await renderLocal({
    config: { experimental: { "new-designs": true } },
    fetch: (url) => {
      const location = { directory: url.searchParams.get("location[directory]") ?? directory }
      const inSession = location.directory === sessionDirectory
      if (url.pathname === "/api/model")
        return json({
          location,
          data: [
            { ...model("free"), providerID: "opencode", name: "Free Model", cost: [freeCost] },
            ...(inSession ? [{ ...model("paid"), providerID: "deepseek", name: "Paid Model" }] : []),
          ],
        })
      if (url.pathname === "/api/integration")
        return json({
          location,
          data: inSession
            ? [
                {
                  id: "deepseek",
                  name: "DeepSeek",
                  methods: [{ type: "key" }],
                  connections: [{ type: "credential", id: "cred_1", label: "Key", active: true }],
                },
              ]
            : [],
        })
      if (url.pathname === "/api/provider")
        return json({
          location,
          data: [
            { id: "opencode", name: "OpenCode", activation: "auto", package: "opencode" },
            ...(inSession
              ? [
                  {
                    id: "deepseek",
                    name: "DeepSeek",
                    integrationID: "deepseek",
                    activation: "enabled",
                    package: "deepseek",
                  },
                ]
              : []),
          ],
        })
    },
  })
  setup.location.set({ directory: sessionDirectory })
  await setup.data.location.sync({ directory: sessionDirectory })
  setup.dialog.replace(() => <DialogModel />)
  await setup.renderOnce()
  const frame = setup.captureCharFrame()
  expect(frame).not.toContain("Free models")
  expect(frame).toContain("Paid Model")
})

test("lists every provider of the integration just connected", async () => {
  await using setup = await renderLocal({
    config: { experimental: { "new-designs": true } },
    models: [
      { ...model("zen"), providerID: "opencode", name: "Zen Model" },
      { ...model("go"), providerID: "opencode-go", name: "Go Model" },
      { ...model("local"), providerID: "ollama", name: "Local Model" },
    ],
    fetch: (url) => {
      if (url.pathname === "/api/integration")
        return json({
          location: { directory },
          data: [
            {
              id: "opencode",
              name: "OpenCode",
              methods: [{ type: "oauth", label: "OpenCode account" }],
              connections: [{ type: "credential", id: "cred_1", label: "Personal", active: true }],
            },
          ],
        })
      if (url.pathname === "/api/provider")
        return json({
          location: { directory },
          data: [
            {
              id: "opencode",
              name: "Personal / OpenCode",
              integrationID: "opencode",
              activation: "enabled",
              package: "opencode",
            },
            {
              id: "opencode-go",
              name: "OpenCode Go",
              integrationID: "opencode",
              activation: "enabled",
              package: "opencode",
            },
            { id: "ollama", name: "Ollama", activation: "enabled", package: "openai-compatible" },
          ],
        })
    },
  })
  setup.dialog.replace(() => <DialogModel integrationID="opencode" />)
  await setup.renderOnce()
  const frame = setup.captureCharFrame()
  expect(frame).toContain("Zen Model")
  expect(frame).toContain("Go Model")
  expect(frame).not.toContain("Local Model")
})

const freeCost = {
  input: 0,
  output: 0,
  cache: { read: 0, write: 0 },
}

test("opens the connected plan's model picker and keeps the current model until selection", async () => {
  await using setup = await renderLocal({
    models: [
      { ...model("plan-model"), providerID: "fixture-plan", name: "Plan Model" },
      { ...model("other-model"), name: "Other Model" },
    ],
  })
  const previous = setup.local.model.current()
  openAfterSignIn(setup.local, setup.dialog, "fixture-plan")
  const frame = await setup.waitForFrame((value) => value.includes("Plan Model"))
  expect(frame).not.toContain("Other Model")
  expect(setup.local.model.current()).toEqual(previous)
})

for (const section of ["Recent", "Favorites"] as const) {
  test(`marks the current model once in ${section} and in search`, async () => {
    const current = { providerID: "fixture-provider", modelID: "active" }
    await using setup = await renderLocal({
      models: [{ ...model(current.modelID), providerID: current.providerID, name: "Active Model" }],
      preferences: section === "Recent" ? { recent: [current] } : { favorite: [current] },
      fetch: (url) => {
        if (url.pathname === "/api/provider") return json({ location: { directory }, data: [
          { id: current.providerID, name: "Fixture Provider", activation: "enabled", package: "openai-compatible" },
        ] })
      },
    })
    setup.local.model.set(current)
    setup.dialog.replace(() => <DialogModel />)
    const frame = await setup.waitForFrame((value) => value.includes(section) && value.includes("✓ Active Model"))
    expect(frame.match(/✓ Active Model/g)).toHaveLength(1)
    expect(frame).toContain("in use")
    await setup.mockInput.typeText("Active")
    const searched = await setup.waitForFrame((value) => value.includes("✓ Active Model") && !value.includes(section))
    expect(searched.match(/✓ Active Model/g)).toHaveLength(1)
    expect(searched).toContain("in use")
  })
}

// Connect your Claude account (Anthropic linked billing): offered once RHOBEAR is signed in, then its own group.
test("offers Connect Claude account once RHOBEAR is signed in, and names a linked Claude organization", async () => {
  const claude = { id: "claude-link", name: "Claude account", methods: [{ type: "oauth", id: "claude-link", label: "Connect Claude account" }], connections: [] }
  const render = async (models: ReturnType<typeof model>[], providers: { id: string; name: string; integrationID?: string }[], linked = false) => {
    const setup = await renderLocal({
      models,
      fetch: (url) => {
        if (url.pathname === "/api/integration")
          return json({ location: { directory }, data: [
            { id: "rhobear", name: "RHOBEAR", methods: [{ type: "oauth", id: "device", label: "Approve on your phone" }],
              connections: models.some((item) => item.providerID === "rhobear") ? [{ type: "credential", id: "c1" }] : [] },
            linked ? { ...claude, connections: [{ type: "credential", id: "c2" }] } : claude,
          ] })
        if (url.pathname === "/api/provider")
          return json({ location: { directory }, data: providers.map((item) => ({ ...item, activation: "auto", package: "openai-compatible" })) })
      },
    })
    setup.dialog.replace(() => <DialogModel />)
    await setup.renderOnce()
    return setup
  }
  {
    await using before = await render([], [])
    expect(before.captureCharFrame()).not.toContain("Claude account")
  }
  {
    await using signedIn = await render([{ ...model("peak"), providerID: "rhobear", name: "Peak" }], [{ id: "rhobear", name: "RHOBEAR", integrationID: "rhobear" }])
    const frame = signedIn.captureCharFrame()
    expect(frame).toContain("Claude account not connected")
    expect(frame).toContain("Connect Claude account")
  }
  {
    await using linked = await render(
      [{ ...model("peak"), providerID: "rhobear", name: "Peak" }, { ...model("claude-sonnet-test"), providerID: "claude-link", name: "Claude Sonnet Test" }],
      [{ id: "rhobear", name: "RHOBEAR", integrationID: "rhobear" }, { id: "claude-link", name: "Claude", integrationID: "claude-link" }], true)
    const frame = linked.captureCharFrame()
    expect(frame).toContain("Claude Sonnet Test")
    expect(frame).toContain("Claude linked · billed to your Claude organization")
    expect(frame).not.toContain("Claude account not connected")
  }
})
