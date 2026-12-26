import { createSignal, onCleanup, onMount, Show } from "solid-js"
import type { AutomationInfo } from "@openrho/client/promise"
import { useTheme } from "@openrho/ui/theme/context"
import { DialogLabRuntime, LAB_RHOBEAR, labPage, type LabAccount, type LabPages } from "@/lab/dialog-runtime"
import { createSessionInbox } from "@/shell/titlebar/inbox-model"
import { ToastRegion } from "@/shell/notifications/toast"
import type { Panel } from "./panel-model"
import { OpenRhoPanel } from "./panels"
import { OpenRhoFrame, type OpenRhoInbox } from "./frame"
import { createUpdate } from "./update"
import { OpenRhoSidebar } from "./sidebar"
import { JobSourceProvider } from "@/jobs/source"
import { QuestionSourceProvider } from "./questions/source"
import { AutomationSourceProvider } from "@/automations/source"
import { AutomationCard } from "./automation-tool"
import { useKeepSheet } from "./keep-running/sheet"
import type { LabKeep } from "@/lab/keep-running"

type PanelArgs = {
  panel: Panel | "timer-card" | "keep-sheet"
  /** What the Always-On page and a chat's sheet find. */
  keep?: LabKeep
  account: LabAccount
  failsOnce?: boolean
  sidebar?: boolean
  pages?: LabPages
  balances?: boolean | "down"
  /** Providers whose last answer refused this computer's account, instead of the balances story's own two. */
  refused?: { providerID: string; reason: "key" | "credit" }[]
}

/** One panel; the commands the lab's registry is asked for, and the panel it is sent to, show in "ran". Closing it
 * unmounts it, as the shell does, and "Open it again" brings it back. Toasts show as the shell shows them. */
function Panels(props: PanelArgs) {
  const theme = useTheme()
  const [ran, setRan] = createSignal("nothing")
  const [open, setOpen] = createSignal(true)
  const panel = () => (props.panel === "timer-card" || props.panel === "keep-sheet" ? "automations" : props.panel)
  // SAFETY: the lab's command mock dispatches "lab:command" only as a CustomEvent whose detail is the command id.
  const record = (event: Event) => setRan(String((event as CustomEvent<string>).detail))

  document.addEventListener("lab:command", record)
  onCleanup(() => document.removeEventListener("lab:command", record))

  return (
    // The shell marks its frame the same way; without it the panels stay in day colours.
    <div
      class="rb-app"
      data-theme={theme.mode() === "dark" ? "night" : "light"}
      style={{ display: "flex", height: "100%" }}
    >
      <p data-testid="ran" style={{ position: "absolute", bottom: 0, right: 0 }}>
        {ran()}
      </p>
      <ToastRegion />
      <Show when={props.sidebar}>
        <OpenRhoFrame.Provider value={() => true}>
          <OpenRhoSidebar
            inbox={noChats}
            macInset={false}
            panel={open() ? panel() : undefined}
            navigate={(panel) => setRan(`panel ${panel}`)}
            closePanel={() => setOpen(false)}
            update={createUpdate({ updater: () => undefined, working: () => false })}
            items={{ ids: () => [], item: () => undefined }}
          />
        </OpenRhoFrame.Provider>
      </Show>
      {/* As in the app, where the main part is a stacking context of its own: a menu stands over the panel. */}
      <div style={{ position: "relative", flex: 1, isolation: "isolate" }}>
        <Show
          when={open()}
          fallback={
            <button type="button" onClick={() => setOpen(true)}>
              Open it again
            </button>
          }
        >
          <OpenRhoPanel
            panel={panel()}
            inbox={createSessionInbox()}
            close={() => {
              setOpen(false)
              setRan("closed")
            }}
            navigate={(panel) => setRan(`panel ${panel}`)}
            macInset={false}
          />
          {/* The app leaves a place through its side bar; the lab has a button for it. */}
          <button
            type="button"
            style={{ position: "fixed", bottom: 0, left: 0, "z-index": 999 }}
            onClick={() => setOpen(false)}
          >
            Back to chat
          </button>
        </Show>
      </div>
    </div>
  )
}

function TimerCardStory() {
  const theme = useTheme()
  const due = Date.parse("2026-12-24T14:00:00.000Z")

  const automation: AutomationInfo = {
    id: "aut_mail",
    name: "Morning mail",
    projectID: "prj_openrho",
    sessionID: "ses_lab",
    directory: "/Users/alex/work/openrho",
    trigger: { type: "cron", cron: "0 7 * * *", tz: "America/Phoenix" },
    tz: "America/Phoenix",
    action: {
      type: "prompt",
      prompt: "Read my mail and post what matters",
      to: { subagent: "mail-reader", model: "rho/fast#low" },
    },
    status: "active",
    nextDueAt: due,
    runCount: 0,
    time: { created: Date.now(), updated: Date.now() },
  }

  onMount(() => {
    // SAFETY: the lab's automation API deliberately reads this fixture from window.
    const lab = window as Window & { openrhoAutomations?: AutomationInfo[] }
    lab.openrhoAutomations = [automation]
  })

  return (
    <OpenRhoFrame.Provider value={() => true}>
      <div class="rb-app" data-theme={theme.mode() === "dark" ? "night" : "light"} style={{ height: "100%" }}>
        <div style={{ width: "min(680px, 90%)", margin: "0 auto", padding: "80px 0" }}>
          <AutomationCard
            automation={{
              id: automation.id,
              name: automation.name,
              trigger: automation.trigger,
              tz: automation.tz,
              status: automation.status,
              nextDueAt: new Date(due).toISOString(),
              action: automation.action,
            }}
          />
        </div>
      </div>
    </OpenRhoFrame.Provider>
  )
}

function KeepSheetStory() {
  const open = useKeepSheet()

  onMount(() => open({ sessionID: "ses_lab", title: "Prices for the shop" }))

  return null
}

const noChats: OpenRhoInbox = {
  entries: () => [],
  selected: () => false,
  open: () => {},
  loading: () => false,
  answered: () => true,
  rename: async () => {},
  archive: async () => false,
  unarchive: async () => false,
  remove: async () => {},
}

export default {
  title: "App/OpenRho/Panels",
  id: "app-openrho-panels",
  parameters: { layout: "fullscreen" },
  args: { panel: "models", account: "signed-in", balances: false },
  argTypes: {
    panel: {
      control: "select",
      options: [
        "skills",
        "keys",
        "credit",
        "pictures",
        "make3d",
        "talk",
        "search",
        "files",
        "business",
        "addons",
        "models",
        "connectors",
        "servers",
        "always-on",
        "keep-sheet",
        "agents",
        "machines",
        "automations",
        "running",
        "questions",
        "timer-card",
      ],
    },
    account: { control: "select", options: ["signed-in", "plan", "spent", "new-account", "signed-out"] },
    failsOnce: { control: "boolean" },
    keep: {
      control: "select",
      options: ["none", "ready", "going", "there", "nobody", "stopped", "waiting", "returned"],
    },
    sidebar: { control: "boolean" },
    balances: { control: "boolean" },
  },
  render: (args: PanelArgs) => {
    // SAFETY: the lab's engine reads this story's name from window.
    ;(window as Window & { openrhoKeep?: LabKeep }).openrhoKeep = args.keep
    Object.assign(window, { openrhoPages: args.pages })

    return (
      <DialogLabRuntime
        account={args.account}
        failsOnce={args.failsOnce}
        integrations={[LAB_RHOBEAR]}
        balances={args.balances}
        refused={
          args.refused ??
          (args.balances
            ? [
                { providerID: "mistral", reason: "key" },
                { providerID: "anthropic", reason: "credit" },
              ]
            : undefined)
        }
      >
        <div style={{ position: "relative", height: "100vh" }}>
          <AutomationSourceProvider>
            <Show when={args.panel === "timer-card"}>
              <TimerCardStory />
            </Show>
            <Show when={args.panel === "keep-sheet"}>
              <KeepSheetStory />
            </Show>
            <Show when={args.panel !== "timer-card" && args.panel !== "keep-sheet"}>
              <Show when={args.panel === "running" || args.panel === "questions"} fallback={<Panels {...args} />}>
                <JobSourceProvider>
                  <QuestionSourceProvider>
                    <Panels {...args} />
                  </QuestionSourceProvider>
                </JobSourceProvider>
              </Show>
            </Show>
          </AutomationSourceProvider>
        </div>
      </DialogLabRuntime>
    )
  },
}

export const Models = {}

/** A job tab: everything a person can get done there, each card opening its own page. */
export const Pictures = { args: { panel: "pictures" } }

export const Search = { args: { panel: "search" } }

export const Files = { args: { panel: "files" } }

export const Business = { args: { panel: "business" } }

/** The account's credit and keys: this app's key, one that revokes and one whose revoke fails. */
export const Credit = { args: { panel: "credit" } }

/** A page shared from a chat that has moved on: its link is taken back here. */
export const CreditSharedPages = {
  args: { panel: "credit", pages: { pages: [labPage()] } },
}

export const CreditSignedOut = { args: { panel: "credit", account: "signed-out" } }

export const CreditNewAccount = { args: { panel: "credit", account: "new-account" } }

export const SignedOut = { args: { account: "signed-out" } }

export const SignedOutWithSidebar = { args: { account: "signed-out", sidebar: true } }

export const ServersSignedOut = { args: { panel: "servers", account: "signed-out" } }

export const McpSignedOut = { args: { panel: "connectors", account: "signed-out" } }

/** Every account read fails once, the way the cloud does when it can't be reached, and works on Try again. */
export const CreditCloudDown = { args: { panel: "credit", failsOnce: true } }

/** The person's own keys and the models on this computer. */
export const YourKeys = { args: { panel: "keys", account: "signed-out" } }

/** Made-up left, spent, low, empty, refused, offline and not-told readings beside RHOBEAR credit. */
export const KeysAndBalances = { args: { panel: "keys", account: "signed-in", balances: true } }

/** The same keys beside a plan with an empty wallet. */
export const KeysOnPlan = { args: { panel: "keys", account: "plan", balances: true } }

/** The same keys while what is left on them can't be read. */
export const KeysBalancesDown = { args: { panel: "keys", account: "signed-in", balances: "down" } }

/** A key whose maker still names $28.80 left, beside the maker's own answer that the account has no credit. */
export const KeysRefusedWithMoney = {
  args: {
    panel: "keys",
    account: "signed-in",
    balances: true,
    refused: [{ providerID: "deepseek", reason: "credit" }],
  },
}

export const McpPlan = { args: { panel: "connectors" } }

export const McpNoPlan = { args: { panel: "connectors", account: "new-account" } }

/** The MCP plan's calls are used up and it doesn't renew. */
export const McpSpent = { args: { panel: "connectors", account: "spent" } }

export const McpCloudDown = { args: { panel: "connectors", failsOnce: true } }

export const Servers = { args: { panel: "servers" } }

export const NoServers = { args: { panel: "servers", account: "new-account" } }

export const ServersCloudDown = { args: { panel: "servers", failsOnce: true } }

/** Browsing, one skill, writing one and adding one. */
export const Skills = { args: { panel: "skills", sidebar: true } }

export const Agents = { args: { panel: "agents" } }

export const Machines = { args: { panel: "machines" } }

/** Waiting timers, their next runs, and their last results. */
export const Automations = { args: { panel: "automations", sidebar: true } }

/** Running work and results across chats, with the same source the window uses. */
export const Running = { args: { panel: "running", sidebar: true } }

/** What the chats ask the person and what the person asks them, with the number in the bar. */
export const Questions = { args: { panel: "questions", sidebar: true } }

/** The card a chat shows after its agent creates a timer. */
export const TimerCard = { args: { panel: "timer-card" } }

/** The Always-On page: without a server, with one, and with a chat that works there. */
export const AlwaysOnNoServer = { args: { panel: "always-on", keep: "none" } }

export const AlwaysOn = { args: { panel: "always-on", keep: "there" } }

/** The sheet of one chat, before it goes, on its way, there, unsure, and home again with something to look at. */
export const KeepNoServer = { args: { panel: "keep-sheet", keep: "none" } }

export const KeepReady = { args: { panel: "keep-sheet", keep: "ready" } }

export const KeepGoing = { args: { panel: "keep-sheet", keep: "going" } }

export const KeepThere = { args: { panel: "keep-sheet", keep: "there" } }

export const KeepNobody = { args: { panel: "keep-sheet", keep: "nobody" } }
export const KeepStopped = { args: { panel: "keep-sheet", keep: "stopped" } }
export const KeepWaiting = { args: { panel: "keep-sheet", keep: "waiting" } }

export const KeepReturned = { args: { panel: "keep-sheet", keep: "returned" } }
