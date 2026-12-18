import { Locale } from "../util/locale"
import type { ModelInfo } from "@opencode/client"
import { createMemo, createSignal, For, Show } from "solid-js"
import { useLocal } from "../context/local"
import { DialogSelect } from "../ui/dialog-select"
import { useDialog } from "../ui/dialog"
import { DialogIntegration } from "./dialog-integration"
import { DialogVariant } from "./dialog-variant"
import * as fuzzysort from "fuzzysort"
import { useConnected } from "./use-connected"
import { useData } from "../context/data"
import { modelPreferenceKey } from "../model-preference"
import { useLocation } from "../context/location"
import { useNewDesigns } from "../config"
import { DialogAgent } from "./dialog-agent"
import { useTheme } from "../context/theme"
import { FavoriteMarker, isFreeModel, prioritizeFavorites, sortModelOptions } from "./model-options"
import { TextAttributes } from "@opentui/core"
import { rhoProviderName, useRhoLook } from "./rho-look"

// rho's two agents in one line, as the picker in the mockups says it; any other agent keeps its own description.
function agentSentence(id: string | undefined, description: string | undefined) {
  if (id === "build" || id === "plan") return "Build does the work. Plan reads and proposes; it changes nothing."
  return description ?? ""
}

/** After sign-in, let the person choose from the connected integration's models. */
export function openAfterSignIn(
  _local: ReturnType<typeof useLocal>,
  dialog: ReturnType<typeof useDialog>,
  integrationID?: string,
) {
  dialog.replace(() => <DialogModel integrationID={integrationID} />)
}

export function DialogModel(props: { integrationID?: string }) {
  const local = useLocal()
  const dialog = useDialog()

  function select(providerID: string, modelID: string) {
    local.model.set({ providerID, modelID }, { recent: true })
    const list = local.model.variant.list()
    const cur = local.model.variant.current()
    if (cur && list.includes(cur)) {
      dialog.clear()
      return
    }
    if (list.length > 0) {
      dialog.replace(() => <DialogVariant />)
      return
    }
    dialog.clear()
  }

  function connect() {
    dialog.replace(() => (
      <DialogIntegration onConnected={(integrationID) => openAfterSignIn(local, dialog, integrationID)} />
    ))
  }

  return <DialogConnectedModels integrationID={props.integrationID} onSelect={select} onConnect={connect} />
}

function DialogConnectedModels(props: {
  // Lists only the models of this integration's providers.
  integrationID?: string
  onSelect: (providerID: string, modelID: string) => void
  onConnect: () => void
}) {
  const local = useLocal()
  const dialog = useDialog()
  const theme = useTheme()
  const newDesigns = useNewDesigns()
  const look = useRhoLook()
  const data = useData()
  const location = useLocation()
  const [query, setQuery] = createSignal("")
  // Under new designs, favoriting does not reorder the list until the dialog is reopened.
  const favoritesAtOpen = [...local.model.favorite()]
  const favoritePriority = new Set(favoritesAtOpen.map(modelPreferenceKey))
  const isFavorite = (value: { providerID: string; modelID: string } | undefined) =>
    value !== undefined &&
    local.model.favorite().some((item) => item.providerID === value.providerID && item.modelID === value.modelID)
  // Under new designs the detail row shows the price, so the trailing slot only marks favorites.
  const trailing = (model: ModelInfo, favorite: boolean) => {
    if (newDesigns()) return favorite ? <FavoriteMarker /> : undefined
    return isFreeModel(model) ? "Free" : undefined
  }
  const connected = useConnected()
  const providers = createMemo(
    () => new Map((data.location.provider.list(location.ref) ?? []).map((item) => [item.id, item])),
  )
  const integrations = createMemo(() => data.location.integration.list(location.ref) ?? [])
  const models = createMemo(() => data.location.model.list(location.ref) ?? [])
  // "RHOBEAR signed in", "DeepInfra key saved": each provider's heading says how it is connected.
  const heading = (providerID: string) => {
    const provider = providers().get(providerID)
    const name = provider ? rhoProviderName(provider.name).name : providerID
    const integration = integrations().find((item) => item.id === (provider?.integrationID ?? providerID))
    if (integration?.id === "rhobear") return `${name}  signed in`
    // Billed to the customer's own Claude organization (Anthropic linked billing).
    if (integration?.id === "claude-link") return `${name}  linked · billed to your Claude organization`
    if (integration?.connections.length || provider?.settings?.apiKey) return `${name}  key saved`
    return `${name}  in your settings`
  }
  const isCurrent = (providerID: string, modelID: string) =>
    local.model.current()?.providerID === providerID && local.model.current()?.modelID === modelID

  const showExtra = createMemo(() => connected() && !props.integrationID)

  // Built apart from the query so that typing reuses the same options and the list keeps its rows instead of
  // rebuilding one per model on every key.
  const modelOptions = createMemo(() =>
    sortModelOptions(
      models()
        .filter((model) => model.status !== "deprecated")
        .filter(
          (model) =>
            !props.integrationID ||
            model.providerID === props.integrationID ||
            providers().get(model.providerID)?.integrationID === props.integrationID,
        )
        .map((model) => {
          const provider = providers().get(model.providerID)
          const value = { providerID: model.providerID, modelID: model.id }
          const favorite = isFavorite(value)
          const current = isCurrent(model.providerID, model.id)
          const free = isFreeModel(model)
          return {
            value,
            providerID: model.providerID,
            providerName: provider?.name ?? model.providerID,
            title: `${current ? "✓ " : ""}${model.name}`,
            releaseDate: model.time.released,
            description: newDesigns() ? undefined : favorite ? "(Favorite)" : undefined,
            category: !connected() && free ? "Free models" : heading(model.providerID),
            footer: current ? "in use" : trailing(model, favorite),
            // Search results name the provider inline. The trailing slot keeps the favorite marker instead of
            // falling back to the provider name.
            searchDescription: newDesigns() ? (provider?.name ?? model.providerID) : undefined,
            searchFooter: current ? "in use" : newDesigns() ? (trailing(model, favorite) ?? "") : undefined,
            free,
            onSelect() {
              props.onSelect(model.providerID, model.id)
            },
          }
        }),
      connected(),
    ).sort((a, b) => Number(b.providerID === "rhobear") - Number(a.providerID === "rhobear")),
  )

  // Providers people connect most, shown even before they are connected, with Connect beside them. A Claude account
  // links to the RHOBEAR account, so it is offered once RHOBEAR is signed in.
  const rhobearSignedIn = createMemo(() => models().some((model) => model.providerID === "rhobear"))
  const connectOptions = createMemo(() =>
    integrations()
      .filter(
        (item) =>
          (item.id === "rhobear" || item.id === "openai" || (item.id === "claude-link" && rhobearSignedIn())) &&
          !item.connections.some((connection) => connection.type === "credential" && !connection.status),
      )
      .filter((item) => !models().some((model) => providers().get(model.providerID)?.integrationID === item.id))
      .map((item) => ({
        value: { providerID: item.id, modelID: "" },
        // One row, as a heading would read: "OpenAI not connected", with Connect at the end.
        title: `${item.name} not connected`,
        titleView: (
          <>
            <span style={{ fg: look.ink, bold: true }}>{item.name}</span>
            <span style={{ fg: look.muted }}> not connected</span>
          </>
        ),
        footer: item.id === "rhobear" ? "Sign in" : item.id === "claude-link" ? "Connect Claude account" : "Connect",
        footerColor: look.accent,
        onSelect: () => dialog.replace(() => <DialogIntegration integrationID={item.id} />),
      })),
  )

  // RHOBEAR first among the providers still to connect.
  const toConnect = () =>
    [...connectOptions()].sort((a, b) => Number(b.value.providerID === "rhobear") - Number(a.value.providerID === "rhobear"))
  const options = createMemo(() => {
    const needle = query().trim()
    if (needle) {
      const found = prioritizeFavorites(
        sortModelOptions(
          fuzzysort.go(needle, modelOptions(), { keys: ["title", "category"] }).map((item) => item.obj),
          false,
        ),
        favoritePriority,
      )
      // Providers keep their places while you type; only the models inside each one narrow.
      const order = [...new Set(modelOptions().map((item) => item.category))]
      // The model in use leads its provider, so the cursor starts on it.
      const inUse = (item: (typeof found)[number]) => Number(!isCurrent(item.value.providerID, item.value.modelID))
      found.sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category) || inUse(a) - inUse(b))
      // Providers still to connect stay in view, so a model you lack is one step away.
      return [...found, ...toConnect()]
    }

    const showSections = showExtra()
    const favorites = connected() ? (newDesigns() ? favoritesAtOpen : local.model.favorite()) : []
    const recents = local.model.recent()

    function toOptions(items: typeof favorites, category: string) {
      if (!showSections) return []
      return items.flatMap((item) => {
        const option = modelOptions().find((option) =>
          option.value.providerID === item.providerID && option.value.modelID === item.modelID,
        )
        return option ? [{ ...option, category, description: option.providerName }] : []
      })
    }

    const favoriteOptions = toOptions(favorites, "Favorites")
    const recentOptions = toOptions(
      recents.filter(
        (item) => !favorites.some((fav) => fav.providerID === item.providerID && fav.modelID === item.modelID),
      ),
      "Recent",
    )

    const listed = modelOptions().filter((option) => {
      if (!showSections) return true
      if (
        favorites.some((item) => item.providerID === option.value.providerID && item.modelID === option.value.modelID)
      )
        return false
      if (recents.some((item) => item.providerID === option.value.providerID && item.modelID === option.value.modelID))
        return false
      return true
    })

    // Providers to connect come last as plain rows (rows without a heading share one group, so they must sit together).
    if (!connected()) return [...prioritizeFavorites(listed, favoritePriority), ...toConnect()]

    return [...favoriteOptions, ...recentOptions, ...listed, ...toConnect()]
  })

  const title = createMemo(
    () =>
      (props.integrationID &&
        data.location.integration.list(location.ref)?.find((item) => item.id === props.integrationID)?.name) ||
      "Select model",
  )

  return (
    <DialogSelect<ReturnType<typeof options>[number]["value"]>
      titleView={
        <box gap={1}>
          <box flexDirection="row" gap={1}>
            <text fg={theme.text.base} attributes={TextAttributes.BOLD}>
              Agent
            </text>
            <For each={local.agent.list().slice(0, 2)}>
              {(agent) => (
                <box
                  paddingLeft={1}
                  paddingRight={1}
                  backgroundColor={agent.id === local.agent.current()?.id ? look.fill : look.press}
                  onMouseUp={() => local.agent.set(agent.id)}
                >
                  <text
                    fg={agent.id === local.agent.current()?.id ? look.onAccent : look.ink}
                    attributes={agent.id === local.agent.current()?.id ? TextAttributes.BOLD : undefined}
                  >
                    {Locale.titlecase(agent.id)}
                  </text>
                </box>
              )}
            </For>
            <Show when={local.agent.list().length > 2}>
              <text fg={theme.text.muted} onMouseUp={() => dialog.replace(() => <DialogAgent />)}>
                more ▾
              </text>
            </Show>
          </box>
          <text fg={theme.text.base} wrapMode="word" maxHeight={2}>
            {agentSentence(local.agent.current()?.id, local.agent.current()?.description)}
          </text>
        </box>
      }
      searchLabel="Model"
      tight
      placeholder="Search models"
      options={options()}
      // "DeepInfra  key saved": the provider in bold, how it is connected muted.
      categoryView={(category) => {
        const [name, ...rest] = category.split("  ")
        return (
          <text fg={look.ink} wrapMode="none">
            <span style={{ bold: true }}>{name}</span>
            <span style={{ fg: look.muted }}>{rest.length ? ` ${rest.join("  ")}` : ""}</span>
          </text>
        )
      }}
      actions={[
        {
          command: "rho.dialog.agent",
          title: "switch agent",
          bind: "tab",
          selection: "none",
          onTrigger: () => local.agent.move(1),
        },
        {
          command: "model.dialog.provider",
          title: connected() ? "Connect an integration" : "View all integrations",
          selection: "none",
          onTrigger: props.onConnect,
        },
        {
          command: "model.dialog.favorite",
          title: "Favorite",
          onTrigger: (option) => {
            if (option.value.modelID) local.model.toggleFavorite(option.value as { providerID: string; modelID: string })
          },
        },
      ]}
      // The keys keep working; the footer says what a person needs, as the mockup does.
      actionHints={false}
      footer={<text fg={look.muted}>↑↓ move · enter choose · click works too</text>}
      onFilter={setQuery}
      flat={false}
      skipFilter={true}
      title={title()}
      current={local.model.current()}
      // The current model already reads "✓ … in use".
      currentMarker={false}
    />
  )
}
