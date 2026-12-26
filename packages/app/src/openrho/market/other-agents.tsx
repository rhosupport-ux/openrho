import { createResource, createSignal, For, Show } from "solid-js"
import { goesTo } from "@/openrho/goes-to"
import { useServerSDK } from "@/runtime/server/client"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { showErrorToast } from "@/openrho/errors/toast"
import { connector } from "@/marketplace/plugins-model"
import rho from "../../../vendor/rhobear-design/parts/place-signs/rb-sign-agents.svg"
import { Back, Button, Glyph, Page, Picture, Section, Toggle, useCopied } from "../kit"
import { Logo } from "../logo"
import { useT } from "../use-t"

const URL_ = connector.url

const packed = btoa(JSON.stringify({ url: URL_ }))

const code = encodeURIComponent(JSON.stringify({ name: "rhobear", type: "http", url: URL_ }))

type Agent = {
  readonly name: string
  readonly words: "claude" | "cursor" | "vscode" | "code" | "codex" | "gemini" | "chatgpt" | "n8n"
} & ({ readonly open: string } | { readonly copy: string; readonly press: "command" | "line" | "address" })

/** Each by its maker's own door, as our connectors page has them. */
const AGENTS: readonly Agent[] = [
  {
    name: "Claude",
    words: "claude",
    open: `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=RHOBEAR&connectorUrl=${encodeURIComponent(URL_)}`,
  },
  {
    name: "Cursor",
    words: "cursor",
    open: `cursor://anysphere.cursor-deeplink/mcp/install?name=rhobear&config=${packed}`,
  },
  { name: "VS Code", words: "vscode", open: `vscode:mcp/install?${code}` },
  {
    name: "Claude Agent",
    words: "code",
    copy: `claude mcp add --transport http rhobear ${URL_}`,
    press: "command",
  },
  { name: "Codex", words: "codex", copy: `codex mcp add rhobear --url ${URL_}`, press: "command" },
  {
    name: "Gemini CLI",
    words: "gemini",
    copy: JSON.stringify({ mcpServers: { rhobear: { httpUrl: URL_ } } }),
    press: "line",
  },
  { name: "ChatGPT", words: "chatgpt", copy: URL_, press: "address" },
  { name: "n8n", words: "n8n", copy: URL_, press: "address" },
]

/** Our connectors in another agent, and OpenRho itself for the agents on this computer (conn-agents, conn-share). */
export function OtherAgents(props: { back: () => void }) {
  const t = useT()
  const language = useLanguage()
  const platform = usePlatform()
  const sdk = useServerSDK()

  const clip = useCopied((value) =>
    platform.writeClipboardText ? platform.writeClipboardText(value) : navigator.clipboard.writeText(value),
  )

  const [shared, { mutate }] = createResource(() => sdk.api.experimental.sharing.get().catch(() => undefined))
  const [command] = createResource(() => platform.shareCommand?.().catch(() => undefined))
  const [busy, setBusy] = createSignal(false)

  const share = async (enabled: boolean) => {
    setBusy(true)

    try {
      mutate(await sdk.api.experimental.sharing.update({ enabled }))
    } catch (error) {
      showErrorToast(error, { title: language.t("common.requestFailed"), translate: language.t })
    } finally {
      setBusy(false)
    }
  }

  const copy = (value: string, label: string) => (
    <Button small onClick={() => void clip.copy(value)}>
      <Glyph name={clip.copied() === value ? "check" : "copy2"} small />
      {clip.copied() === value ? t("openrho.conn.others.copied") : label}
    </Button>
  )

  return (
    <Page wide>
      <Back to={t("openrho.market.tab.connectors")} onClick={props.back} />
      <div>
        <h2 class="or-title">{t("openrho.conn.others.title")}</h2>
        <p class="or-lead">{t("openrho.conn.others.text")}</p>
      </div>
      <div class="or-card">
        <div class="or-row or-nowrap">
          <code class="or-code rb-grow">{URL_}</code>
          {copy(URL_, t("openrho.conn.others.copy"))}
        </div>
      </div>
      <div class="or-four">
        <For each={AGENTS}>
          {(agent) => (
            <div class="or-card or-ours">
              <Logo name={agent.name} big />
              <h3>{agent.name}</h3>
              <p>{t(`openrho.conn.others.${agent.words}`)}</p>
              <div class="or-foot">
                {"open" in agent ? (
                  <Button kind="primary" small onClick={() => platform.openExternal(agent.open)}>
                    {goesTo(t("openrho.conn.others.install"), agent.open)}
                  </Button>
                ) : (
                  copy(agent.copy, t(`openrho.conn.others.copy.${agent.press}`))
                )}
              </div>
            </div>
          )}
        </For>
      </div>
      <Section label={t("openrho.conn.others.itself")}>
        <div class="or-list">
          <div class="rb-li">
            <Picture src={rho} />
            <span class="rb-grow or-words">
              <b>{t("openrho.conn.share")}</b>
              <small>{t(shared.latest?.enabled ? "openrho.conn.share.on" : "openrho.conn.share.off")}</small>
            </span>
            <span class="or-end">
              <Toggle
                on={shared.latest?.enabled ?? false}
                label={t("openrho.conn.share")}
                disabled={!shared.latest || busy()}
                onChange={(next) => void share(next)}
              />
            </span>
          </div>
          <Show when={shared.latest?.enabled}>
            <div class="or-share">
              <p class="rb-note">{t("openrho.conn.share.text")}</p>
              <Show when={command.latest} fallback={<p class="rb-note">{t("openrho.conn.share.noPlace")}</p>}>
                {(line) => (
                  <>
                    <p class="rb-note">{t("openrho.conn.share.paste")}</p>
                    <div class="or-row">{copy(line(), t("openrho.conn.others.copy.command"))}</div>
                  </>
                )}
              </Show>
            </div>
          </Show>
        </div>
      </Section>
    </Page>
  )
}
