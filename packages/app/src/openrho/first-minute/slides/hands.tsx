import { createMemo, createResource, For, Show } from "solid-js"
import { createStore } from "solid-js/store"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useServerSDK } from "@/runtime/server/client"
import { useData } from "@/runtime/server/current"
import forge from "../../../../vendor/rhobear-design/parts/place-signs/rb-sign-shape.svg"
import imagine from "../../../../vendor/rhobear-design/parts/place-signs/rb-sign-imagine.svg"
import search from "../../../../vendor/rhobear-design/parts/place-signs/rb-sign-search.svg"
import voice from "../../../../vendor/rhobear-design/parts/place-signs/rb-sign-voice.svg"
import github from "../../brand/github.svg"
import deskrho from "../../brand/rb-sign-deskrho.svg"
import { Glyph } from "../../kit"
import { Logo } from "../../logo"
import { CONNECTORS, connectorServers, connectorsFor, fillsRow, savedName, type ConnectorID, type Role } from "../model"
import { IntroSlide } from "./shared"

// Google lets nobody show its product icons without its yes: its three get their letter.
const MARKS: Partial<Record<ConnectorID, string>> = { imagine, search, voice, deskrho, github, shaperho: forge }

export function HandsSlide(props: { role?: Role | null; onDone: (names: string[]) => void }) {
  const language = useLanguage()
  const platform = usePlatform()
  const sdk = useServerSDK()
  const data = useData()
  const connectors = createMemo(() => connectorsFor(props.role))

  const [state, setState] = createStore<{ picked: readonly ConnectorID[]; busy: boolean; failed: boolean }>({
    picked: [],
    busy: false,
    failed: false,
  })

  const location = () => ({ directory: data.location.default().directory })

  const [here] = createResource(() =>
    sdk.api.mcp.list({ location: location() }).then(
      (list) => new Set(list.data.map((row) => String(row.name))),
      () => new Set<string>(),
    ),
  )

  const loaded = () => here.state === "ready" || here.state === "refreshing"
  const added = (id: ConnectorID) => !!loaded() && !!here.latest?.has(savedName(id))
  const chosen = () => state.picked.filter((id) => !CONNECTORS.find((row) => row.id === id)?.page && !added(id))

  const toggle = (id: ConnectorID) => {
    const on = !state.picked.includes(id)
    setState("picked", on ? [...state.picked, id] : state.picked.filter((item) => item !== id))
    const row = CONNECTORS.find((item) => item.id === id)

    if (on && row?.page) platform.openExternal(row.url)
  }

  const add = async () => {
    if (state.busy) return

    if (!chosen().length)
      return props.onDone(CONNECTORS.filter((row) => state.picked.includes(row.id)).map((row) => row.name))
    setState({ busy: true, failed: false })

    const update = await sdk.api.experimental.config.update({ mcp: { servers: connectorServers(chosen()) } }).then(
      () => true,
      () => false,
    )

    if (!update) return setState({ busy: false, failed: true })
    data.location.mcp.server.invalidate(location())
    await data.location.mcp.server.sync(location()).catch(() => undefined)
    props.onDone(CONNECTORS.filter((row) => state.picked.includes(row.id)).map((row) => row.name))
  }

  return (
    <IntroSlide
      title={language.t("openrho.first.hands.heading")}
      lead={language.t("openrho.first.hands.instruction")}
      onNext={() => void add()}
      busy={state.busy}
      class="first-hands-slide"
    >
      {/* One grid in fitting order: a group heading opens each run of its group. */}
      <div class="first-hand-grid">
        <For each={connectors()}>
          {(row, index) => (
            <>
              <Show when={index() === 0 || connectors()[index() - 1]?.group !== row.group}>
                <h2 class="first-hand-group">
                  {language.t(
                    row.group === "ours" ? "openrho.first.hands.oursGroup" : "openrho.first.hands.commonGroup",
                  )}
                </h2>
              </Show>
              <button
                type="button"
                class="first-hand"
                classList={{ "first-hand-wide": fillsRow(connectors(), index()) }}
                aria-pressed={state.picked.includes(row.id)}
                disabled={state.busy || added(row.id)}
                onClick={() => toggle(row.id)}
              >
                <Show when={MARKS[row.id]} fallback={<Logo name={row.name} big />}>
                  {(src) => <img src={src()} alt="" />}
                </Show>
                <span>
                  <b>{language.t(`openrho.first.hands.do.${row.id}`)}</b>
                  <small>{row.name}</small>
                  <small>{language.t(`openrho.first.hands.cost.${row.id}`)}</small>
                </span>
                <i class="first-checkbox" aria-hidden="true">
                  <Show when={state.picked.includes(row.id) || added(row.id)}>
                    <Glyph name="check" small />
                  </Show>
                </i>
              </button>
            </>
          )}
        </For>
      </div>
      <p class="first-caption first-hands-note">
        <Show when={state.picked.length}>
          {(count) => <>{language.plural("openrho.first.hands.picked", count())} </>}
        </Show>
        {language.t("openrho.first.hands.notice")}
      </p>
      <Show when={state.failed}>
        <p class="first-caption first-error" role="alert">
          {language.t("openrho.first.hands.failed")}
        </p>
      </Show>
    </IntroSlide>
  )
}
