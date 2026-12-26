import { createSignal, Match, Switch } from "solid-js"
import { createPlugins } from "@/marketplace/live"
import { Tabs } from "../kit"
import { type MarketPanel, type Panel } from "../panel-model"
import { useT } from "../use-t"
import { AlwaysOnPlace } from "../keep-running/always-on"
import { AddonsPlace } from "./addons"
import { ConnectorsPlace } from "./connectors"
import { MarketFront } from "./front"
import { JobsPlace } from "./jobs"
import { ModelsPlace } from "./models"
import { useParts } from "./parts"
import { PlansPlace } from "./plans"
import { PluginPage } from "./plugin"
import { ServersPlace } from "./servers"
import { backTab, JOB_TABS, MARKET_TABS, tabForPanel, tabKey, type JobTab, type Thing } from "./tabs"

const jobTab = (panel: MarketPanel): JobTab | undefined => JOB_TABS.find((tab) => tab === panel)

/** The Marketplace: one shop for everything we make and all it works with, open to look at with nobody signed in. */
export function MarketPlace(props: { panel: MarketPanel; navigate: (panel: Panel) => void; close: () => void }) {
  const t = useT()
  const plugins = createPlugins("market")
  const parts = useParts()
  const [opened, setOpened] = createSignal<Thing>()

  const header = () => (
    <div class="or-tabs">
      <Tabs
        label={t("openrho.panel.marketplace")}
        value={opened() ? undefined : tabForPanel(props.panel)}
        options={MARKET_TABS.map((value) => ({ value, label: t(tabKey(value)) }))}
        onChange={(value) => {
          setOpened(undefined)
          props.navigate(value)
        }}
      />
    </div>
  )

  return (
    <Switch>
      <Match when={opened()} keyed>
        {(item) => (
          <PluginPage
            item={item}
            from={backTab(item, props.panel)}
            header={header()}
            plugins={plugins}
            parts={parts}
            navigate={props.navigate}
            close={props.close}
            back={() => setOpened(undefined)}
          />
        )}
      </Match>
      <Match when={props.panel === "front"}>
        <MarketFront header={header()} navigate={props.navigate} open={setOpened} />
      </Match>
      <Match when={props.panel === "models"}>
        <ModelsPlace header={header()} close={props.close} />
      </Match>
      <Match when={jobTab(props.panel)} keyed>
        {(tab) => (
          <JobsPlace
            tab={tab}
            header={header()}
            plugins={plugins}
            parts={parts}
            navigate={props.navigate}
            open={setOpened}
          />
        )}
      </Match>
      <Match when={props.panel === "servers"}>
        <ServersPlace header={header()} />
      </Match>
      <Match when={props.panel === "always-on"}>
        <AlwaysOnPlace header={header()} navigate={props.navigate} />
      </Match>
      <Match when={props.panel === "connectors"}>
        <ConnectorsPlace header={header()} navigate={props.navigate} close={props.close} />
      </Match>
      <Match when={props.panel === "plans"}>
        <PlansPlace header={header()} navigate={props.navigate} />
      </Match>
      <Match when={props.panel === "addons"}>
        <AddonsPlace header={header()} />
      </Match>
    </Switch>
  )
}
