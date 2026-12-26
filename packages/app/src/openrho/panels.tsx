import { createEffect, createMemo, createSignal, ErrorBoundary, Match, on, Show, Switch } from "solid-js"
import { Living } from "@openrho/gui-plugins/living"
import type { SessionInbox } from "@/shell/titlebar/inbox-model"
import { InFolder } from "./in-folder"
import { Failed, Page, StripProvider } from "./kit"
import { MarketPlace } from "./market/market"
import { MARKET_PANELS, panelPlace, type Panel } from "./panel-model"
import { AgentsPlace } from "./places/agents"
import { AutomationsPlace } from "./places/automations"
import { RunningPlace } from "./places/running"
import { CreditPlace } from "./places/credit"
import { KeysPlace } from "./places/keys"
import { MachinesPlace } from "./places/machines"
import { RoomsPlace } from "./room/rooms"
import { MemoryPlace } from "./places/memory"
import { PullsPlace } from "./places/pulls"
import { ForYouPlace } from "./for-you/place"
import { QuestionsPlace } from "./questions/place"
import { SkillsPlace } from "./places/skills"
import { LocalAccount } from "./shared"
import { ToolsPlace } from "./tools/tools"
import { useT } from "./use-t"
import "./panels.css"

// The words that lie on the board itself: its dots make way for them.
const ON_BOARD = [
  ".or-in > :is(.or-market-head, .or-market-empty) > :is(h2, h3, p)",
  ".or-in > .or-row > .rb-grow > *",
  ".or-in > :is(.or-back, .or-market-note, .or-lead, .rb-note, .or-title)",
  ".or-grp > :is(.rb-label, .rb-note)",
].join(", ")

// The pages of tables and lists stay plain: their words would lie straight on the dots.
const PLAIN: Panel[] = ["models", "servers", "always-on", "connectors"]
const boarded = (panel: Panel) => MARKET_PANELS.some((item) => item === panel) && !PLAIN.includes(panel)

export function OpenRhoPanel(props: {
  panel: Panel
  inbox: SessionInbox
  close: () => void
  navigate: (panel: Panel) => void
  /** Changes each time a place is chosen, so choosing the open one starts it again. */
  visit?: number
  /** The skill to open the Skills page on. */
  skill?: string
  macInset: boolean
}) {
  const t = useT()
  let heading: HTMLHeadingElement | undefined
  const [strip, setStrip] = createSignal<HTMLElement>()
  const place = createMemo(() => panelPlace(props.panel))
  createEffect(on(place, () => heading?.focus()))

  return (
    <section data-component="openrho-panel" data-floating-overlay="" aria-labelledby="openrho-panel-title">
      {/* The magic board behind the Marketplace: one canvas, which holds still while the page scrolls. */}
      <Show when={boarded(props.panel)}>
        <Living around={ON_BOARD} />
      </Show>
      <header
        class="rb-chat-status openrho-panel-header"
        classList={{ "openrho-mac-inset": props.macInset }}
        data-tauri-drag-region
      >
        <h1 id="openrho-panel-title" class="openrho-panel-title" ref={heading} tabindex={-1}>
          {t(`openrho.panel.${place()}`)}
        </h1>
        <span class="or-strip-end" ref={setStrip} />
      </header>
      <StripProvider place={strip}>
        <div class="or-body">
          <Show when={{ panel: props.panel, visit: props.visit }} keyed>
            {({ panel }) => (
              // A page that breaks says so in its own place; without this the whole window would go.
              <ErrorBoundary fallback={(error, retry) => <Broken error={error} retry={retry} />}>
                <Switch>
                  <Match when={panel === "keys"}>
                    <LocalAccount>
                      <InFolder>
                        <KeysPlace close={props.close} credit={() => props.navigate("credit")} />
                      </InFolder>
                    </LocalAccount>
                  </Match>
                  <Match when={panel === "automations"}>
                    <LocalAccount>
                      <AutomationsPlace close={props.close} />
                    </LocalAccount>
                  </Match>
                  <Match when={panel === "running"}>
                    <LocalAccount>
                      <RunningPlace close={props.close} inbox={props.inbox} />
                    </LocalAccount>
                  </Match>
                  <Match when={panel === "questions"}>
                    <QuestionsPlace close={props.close} />
                  </Match>
                  <Match when={panel === "for-you"}>
                    <ForYouPlace inbox={props.inbox} close={props.close} />
                  </Match>
                  <Match when={panel === "tools"}>
                    <LocalAccount>
                      <ToolsPlace close={props.close} />
                    </LocalAccount>
                  </Match>
                  <Match when={panel === "memory"}>
                    <LocalAccount>
                      <MemoryPlace close={props.close} />
                    </LocalAccount>
                  </Match>
                  <Match when={panel === "credit"}>
                    <LocalAccount>
                      <CreditPlace plans={() => props.navigate("plans")} />
                    </LocalAccount>
                  </Match>
                  <Match when={panel === "skills"}>
                    <LocalAccount>
                      <SkillsPlace close={props.close} open={props.skill} />
                    </LocalAccount>
                  </Match>
                  <Match when={MARKET_PANELS.find((item) => item === panel)}>
                    {(item) => (
                      <LocalAccount own={item() === "addons"}>
                        <InFolder>
                          <MarketPlace panel={item()} navigate={props.navigate} close={props.close} />
                        </InFolder>
                      </LocalAccount>
                    )}
                  </Match>
                  <Match when={panel === "agents"}>
                    <LocalAccount>
                      <InFolder>
                        <AgentsPlace inbox={props.inbox} close={props.close} />
                      </InFolder>
                    </LocalAccount>
                  </Match>
                  <Match when={panel === "rooms"}>
                    <LocalAccount>
                      <InFolder>
                        <RoomsPlace close={props.close} />
                      </InFolder>
                    </LocalAccount>
                  </Match>
                  <Match when={panel === "pulls"}>
                    <LocalAccount>
                      <PullsPlace close={props.close} />
                    </LocalAccount>
                  </Match>
                  <Match when={panel === "machines"}>
                    <LocalAccount>
                      <MachinesPlace inbox={props.inbox} close={props.close} />
                    </LocalAccount>
                  </Match>
                </Switch>
              </ErrorBoundary>
            )}
          </Show>
        </div>
      </StripProvider>
    </section>
  )
}

function Broken(props: { error: unknown; retry: () => void }) {
  const t = useT()
  console.error("[openrho] a page broke", props.error)

  return (
    <Page>
      <Failed text={t("openrho.panel.broke")} onRetry={props.retry} />
    </Page>
  )
}
