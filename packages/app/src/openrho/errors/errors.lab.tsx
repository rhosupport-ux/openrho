import { createSignal, For, Show, type ParentProps } from "solid-js"
import { SessionRetry } from "@openrho/session-ui/session-retry"
import { OpenRhoErrorCard } from "../credit-card"
import { OpenRhoFrame } from "../frame"
import fixtures from "./provider-fixtures.json"
import "./errors.css"

const at = Date.parse("2026-12-23T10:42:00-07:00")

const retryFixture = fixtures.cases[1]

function Frame(props: ParentProps) {
  return <OpenRhoFrame.Provider value={() => true}>{props.children}</OpenRhoFrame.Provider>
}

export default {
  title: "App/OpenRho/Errors",
  id: "app-openrho-errors",
  parameters: { layout: "fullscreen" },
}

export const TwelveCases = {
  render: () => (
    <Frame>
      <main class="openrho-error-sheet" data-component="openrho-error-sheet">
        <For each={fixtures.cases}>
          {(item) => (
            <div data-error-case={item.id}>
              <OpenRhoErrorCard message={item.error.message} cause={item.error} provider={item.provider} at={at} />
            </div>
          )}
        </For>
      </main>
    </Frame>
  ),
}

export const Retrying = {
  render: () => {
    const [stopped, setStopped] = createSignal(false)

    return (
      <Frame>
        <main class="openrho-error-sheet" data-component="openrho-retry-fixture">
          <SessionRetry
            status={{ type: "retry", attempt: 2, message: retryFixture.error.message, next: Date.now() + 60_000 }}
            cause={retryFixture.error}
            provider={retryFixture.provider}
            at={at}
            onStop={() => {
              setStopped(true)
            }}
          />
          <Show when={stopped()}>
            <p role="status">Retry stopped</p>
          </Show>
        </main>
      </Frame>
    )
  },
}
