import { createEffect, createMemo, createResource, createSignal, For, onCleanup, Show, type JSX } from "solid-js"
import type { ExperimentalAgentDraftOutput } from "@openrho/client/promise"
import type { Agent } from "@openrho/schema/agent"
import { getFilename } from "@openrho/util/path"
import { relativeTime } from "@/automations/format"
import { useConfiguredModel } from "@/providers/models/configured"
import { useModels } from "@/providers/models/models"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { useData, useServer } from "@/runtime/server/current"
import { formatServerError } from "@/runtime/server/errors"
import { sessionTitle } from "@/session/title"
import { showToast } from "@/shell/notifications/toast"
import type { InboxEntry, SessionInbox } from "@/shell/titlebar/inbox-model"
import { useDirectoryPicker } from "@/workspaces/selection/picker"
import { useAgentName } from "../agent-name"
import { PictureSheet, useOwnPicture } from "../agent-picture"
import { CHAT_AGENT } from "../chat-side-model"
import {
  Back,
  Button,
  Chevron,
  Choose,
  Find,
  Glyph,
  Hero,
  Lead,
  Line,
  List,
  Loading,
  Page,
  Picture,
  Section,
  Sheet,
  StripEnd,
  Tag,
  Toggle,
} from "../kit"
import { Logo } from "../logo"
import { makerOf } from "../makers"
import { useFolder, useNewChat } from "../use-folder"
import { takeWhat } from "../go"
import { LiveAgentsSection } from "../live-agents"
import { AgentVoiceChoice } from "../agent-voice"
import { useT } from "../use-t"
import duke from "../../../vendor/rhobear-design/parts/place-signs/rb-sign-page.svg"
import ops from "../../../vendor/rhobear-design/parts/place-signs/rb-sign-automations.svg"
import reviews from "../../../vendor/rhobear-design/parts/place-signs/rb-sign-reviews.svg"
import rho from "../../../vendor/rhobear-design/parts/place-signs/rb-sign-agents.svg"
import summit from "../../../vendor/rhobear-design/parts/place-signs/rb-sign-peak.svg"
import search from "../../../vendor/rhobear-design/parts/place-signs/rb-sign-search.svg"

type Draft = ExperimentalAgentDraftOutput

type View = { at: "list" } | { at: "new" } | { at: "one"; id: string }

const ICONS = new Map([
  ["build", rho],
  ["plan", summit],
  ["general", ops],
  ["explore", search],
])

const PURPOSE = new Set(["build", "plan", "general", "explore", "chat"])

/** What one of our own agents is for, in the person's language. */
export const agentPurpose = (t: ReturnType<typeof useT>, id: string) =>
  PURPOSE.has(id) ? t(`openrho.agents.is.${id}`) : undefined

/** The agents the page lists: not hidden, and not the Chat side's own Rho, which the Chat box already shows. */
export const pageAgents = <A extends { readonly id: string; readonly hidden?: boolean }>(agents: readonly A[]) =>
  agents.filter((agent) => !agent.hidden && agent.id !== CHAT_AGENT)

export const agentPicture = (id: string) => ICONS.get(id) ?? (/review/i.test(id) ? reviews : duke)

/** An agent's picture: the person's own, or ours. */
export function AgentFace(props: { id: string }) {
  const picture = useOwnPicture()
  const own = () => picture(props.id)

  return <Picture src={own() ?? agentPicture(props.id)} face={!!own()} />
}

/** The picture as a button: tap it and choose a photo or draw one, shown cut round. */
function OwnFace(props: { id: string; own: boolean }) {
  const t = useT()
  const [open, setOpen] = createSignal(false)

  return (
    <>
      <button type="button" class="or-face-own" aria-label={t("openrho.agents.picture")} onClick={() => setOpen(true)}>
        <AgentFace id={props.id} />
      </button>
      <Show when={open()}>
        <PictureSheet id={props.id} own={props.own} onClose={() => setOpen(false)} />
      </Show>
    </>
  )
}

const NEW: Draft = {
  name: "",
  description: "",
  instructions: "",
  folders: [],
  may: { change: false, run: false, web: true },
  skills: [],
}

/** The agents, theirs and ours (screens agents, agents-none, agent, agent-new). */
export function AgentsPlace(props: { close: () => void; inbox: SessionInbox }) {
  const t = useT()
  const data = useData()
  const server = useServer()
  const folder = useFolder()
  const [view, setView] = createSignal<View>({ at: takeWhat() === "new" ? "new" : "list" })
  const directory = createMemo(folder)
  const location = createMemo(() => ({ directory: directory()! }))
  const [loaded] = createResource(location, (at) => data.location.agent.sync(at).then(() => true))

  const agents = createMemo(() => pageAgents(data.location.agent.list(location()) ?? []))

  const chats = (id: string) =>
    props.inbox.entries().filter((entry) => entry.server === server.key && (entry.session.agent || "build") === id)

  const working = (id: string) => chats(id).filter((entry) => entry.status === "working").length
  const text = (agent: { id: string; description?: string }) => agentPurpose(t, agent.id) ?? agent.description
  const talk = () => agents().filter((agent) => agent.mode !== "subagent")
  const helpers = () => agents().filter((agent) => agent.mode === "subagent")
  const own = () => talk().some((agent) => !PURPOSE.has(agent.id))
  const back = () => setView({ at: "list" })
  const start = useNewChat(() => props.close())

  const at = () => {
    const now = view()

    return now.at === "one" ? now.id : undefined
  }

  const rows = (list: ReturnType<typeof agents>) => (
    <List>
      <For each={list}>
        {(agent) => (
          <Line
            icon={<AgentFace id={agent.id} />}
            title={<AgentName id={agent.id} name={agent.name} />}
            detail={text(agent)}
            onOpen={() => setView({ at: "one", id: agent.id })}
            end={
              <>
                <ModelOf agent={agent} />
                <Show when={working(agent.id)}>
                  {(count) => <Tag tone="green">{t("openrho.status.working", { count: count() })}</Tag>}
                </Show>
                <Chevron />
              </>
            }
          />
        )}
      </For>
    </List>
  )

  return (
    <Show when={view().at !== "new"} fallback={<NewAgent back={back} made={(id) => setView({ at: "one", id })} />}>
      <Show
        when={!at()}
        fallback={
          <OneAgent
            id={at() ?? ""}
            info={agents().find((agent) => agent.id === at())}
            purpose={text}
            chats={chats(at() ?? "")}
            open={(entry) => {
              props.close()
              props.inbox.open(entry)
            }}
            back={back}
            close={props.close}
          />
        }
      >
        <Show when={own()}>
          <StripEnd>
            <Button small kind="primary" onClick={() => setView({ at: "new" })}>
              {t("openrho.agents.make")}
            </Button>
          </StripEnd>
        </Show>
        <Page wide>
          <LiveAgentsSection close={props.close} />
          <Show when={loaded.latest || agents().length} fallback={<Loading />}>
            <Show
              when={own()}
              fallback={<NoAgents make={() => setView({ at: "new" })} chat={() => start({ agent: "build" })} />}
            >
              <Lead>{t("openrho.agents.lead")}</Lead>
              {rows(talk())}
            </Show>
            <Show when={helpers().length}>
              <Section label={t("openrho.agents.helpers")}>{rows(helpers())}</Section>
            </Show>
          </Show>
        </Page>
      </Show>
    </Show>
  )
}

function AgentName(props: { id: string; name?: string }) {
  const name = useAgentName()

  return <>{name(props.id, props.name)}</>
}

function ModelOf(props: { agent: { id: string; model?: { providerID: string; id: string } } }) {
  const t = useT()
  const models = useModels()
  const configured = useConfiguredModel()

  const key = () => {
    const own = props.agent.model

    if (own) return { providerID: own.providerID, modelID: own.id }

    return props.agent.id === "build" ? (configured() ?? models.recent.list()[0]) : undefined
  }

  const name = () => {
    const at = key()

    return at && (models.find(at)?.name ?? at.modelID)
  }

  return (
    <Show when={name()} fallback={<span class="or-src">{t("openrho.agents.chatModel")}</span>}>
      {(shown) => (
        <>
          <Logo name={makerOf(shown(), key()?.modelID) ?? shown()} />
          <span class="or-src">{shown()}</span>
        </>
      )}
    </Show>
  )
}

/** The model an agent runs on. Without one it takes the model of the chat it is in. */
function ModelChoice(props: {
  value: string | undefined
  label: string
  onChange: (value: string | undefined) => void
}) {
  const t = useT()
  const models = useModels()
  // A level kept in the file ("#high") belongs to the model it was written for.
  const plain = () => props.value?.replace(/#.*$/, "") ?? ""

  const options = createMemo(() => {
    const list = models
      .list()
      .filter((model) => models.visible({ providerID: model.provider.id, modelID: model.id }))
      .map((model) => ({ value: `${model.provider.id}/${model.id}`, name: model.name, provider: model.provider.name }))

    const twice = new Set(list.map((item) => item.name).filter((name, index, all) => all.indexOf(name) !== index))

    const shown = list
      .map((item) => ({
        value: item.value,
        label: twice.has(item.name) ? `${item.name}, ${item.provider}` : item.name,
      }))
      .toSorted((left, right) => left.label.localeCompare(right.label))

    const own = plain()

    return [
      { value: "", label: t("openrho.agents.chatModel") },
      // One that is gone or switched off still shows what the file says.
      ...(own && !shown.some((item) => item.value === own) ? [{ value: own, label: own }] : []),
      ...shown,
    ]
  })

  return (
    <select
      class="rb-input rb-select"
      aria-label={props.label}
      onChange={(event) => props.onChange(event.currentTarget.value || undefined)}
    >
      <For each={options()}>
        {(option) => (
          <option value={option.value} selected={option.value === plain()}>
            {option.label}
          </option>
        )}
      </For>
    </select>
  )
}

function Fields(props: { draft: Draft; change: (next: Partial<Draft>) => void }) {
  const t = useT()

  return (
    <div class="or-form">
      <div class="or-two">
        <label>
          {t("openrho.agents.name")}
          <input
            class="rb-input"
            value={props.draft.name}
            maxlength={80}
            placeholder={t("openrho.agents.name.example")}
            onInput={(event) => props.change({ name: event.currentTarget.value })}
          />
        </label>
        <label>
          {t("openrho.agents.model")}
          <ModelChoice
            label={t("openrho.agents.model")}
            value={props.draft.model}
            onChange={(model) => props.change({ model })}
          />
        </label>
      </div>
      <label>
        {t("openrho.agents.for")}
        <input
          class="rb-input"
          value={props.draft.description}
          placeholder={t("openrho.agents.for.example")}
          onInput={(event) => props.change({ description: event.currentTarget.value })}
        />
      </label>
      <label>
        {t("openrho.agents.instructions")}
        <textarea
          class="rb-input"
          value={props.draft.instructions}
          placeholder={t("openrho.agents.instructions.example")}
          onInput={(event) => props.change({ instructions: event.currentTarget.value })}
        />
      </label>
      <p class="rb-note">{t("openrho.agents.memory")}</p>
    </div>
  )
}

function Folders(props: { draft: Draft; change: (next: Partial<Draft>) => void }) {
  const t = useT()
  const server = useServer()
  const pick = useDirectoryPicker()

  const choose = () =>
    pick({
      server: server.conn,
      title: t("openrho.agents.addFolder"),
      onSelect: (result) => {
        const path = Array.isArray(result) ? result[0] : result

        if (!path || props.draft.folders.some((folder) => folder.path === path)) return
        props.change({ folders: [...props.draft.folders, { path, change: true }] })
      },
    })

  const set = (path: string, value: "change" | "read" | "none") =>
    props.change({
      folders:
        value === "none"
          ? props.draft.folders.filter((folder) => folder.path !== path)
          : props.draft.folders.map((folder) =>
              folder.path === path ? { ...folder, change: value === "change" } : folder,
            ),
    })

  return (
    <Section label={t("openrho.agents.folders")}>
      <List>
        <For each={props.draft.folders}>
          {(folder) => (
            <Line
              icon={<Glyph name="folder" />}
              title={getFilename(folder.path) || folder.path}
              detail={folder.path}
              end={
                <Choose
                  label={t("openrho.agents.access", { name: getFilename(folder.path) })}
                  value={folder.change ? "change" : "read"}
                  options={[
                    { value: "change", label: t("openrho.agents.access.change") },
                    { value: "read", label: t("openrho.agents.access.read") },
                    { value: "none", label: t("openrho.agents.access.none") },
                  ]}
                  onChange={(value) => set(folder.path, value)}
                />
              }
            />
          )}
        </For>
        <Line
          icon={<Glyph name="plus" />}
          title={t("openrho.agents.addFolder")}
          detail={props.draft.folders.length ? undefined : t("openrho.agents.folders.none")}
          onOpen={choose}
        />
      </List>
    </Section>
  )
}

function NewAgent(props: { back: () => void; made: (id: string) => void }) {
  const t = useT()
  const language = useLanguage()
  const sdk = useServerSDK()
  const [draft, setDraft] = createSignal<Draft>(NEW)
  const [busy, setBusy] = createSignal(false)
  const [problem, setProblem] = createSignal<string>()

  const change = (next: Partial<Draft>) => {
    setDraft((now) => ({ ...now, ...next }))
    setProblem(undefined)
  }

  const make = async () => {
    if (busy()) return

    if (!draft().name.trim()) return setProblem(t("openrho.agents.nameFirst"))
    setBusy(true)

    try {
      props.made((await sdk.api.experimental.agent.save(draft())).id)
    } catch (error) {
      setProblem(formatServerError(error, language.t))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Page>
      <Back to={t("openrho.panel.agents")} onClick={props.back} />
      <h2>{t("openrho.agents.make")}</h2>
      <Fields draft={draft()} change={change} />
      <Folders draft={draft()} change={change} />
      <Show when={problem()}>
        {(text) => (
          <p class="or-bad" role="alert">
            {text()}
          </p>
        )}
      </Show>
      <div class="or-row">
        <Button kind="primary" busy={busy()} onClick={() => void make()}>
          {t("openrho.agents.makeIt")}
        </Button>
        <Button onClick={props.back}>{t("common.cancel")}</Button>
        <span class="rb-note">{t("openrho.agents.file")}</span>
      </div>
    </Page>
  )
}

function OneAgent(props: {
  id: string
  info:
    | {
        id: string
        name?: string
        description?: string
        mode?: string
        model?: { providerID: string; id: string }
        voice?: Agent.Voice
      }
    | undefined
  purpose: (agent: { id: string; description?: string }) => string | undefined
  chats: InboxEntry[]
  open: (entry: InboxEntry) => void
  back: () => void
  close: () => void
}) {
  const t = useT()
  const language = useLanguage()
  const sdk = useServerSDK()
  const name = useAgentName()
  const start = useNewChat(() => props.close())
  const [draft, setDraft] = createSignal<Draft>()
  const [asking, setAsking] = createSignal(false)
  const [picking, setPicking] = createSignal(false)

  const fail = (error: Error) =>
    showToast({ variant: "error", title: t("common.requestFailed"), description: formatServerError(error, language.t) })

  // Only an agent of the person's own can be changed here; for any other the form stays away.
  const [read] = createResource(
    () => props.id,
    (agentID) =>
      sdk.api.experimental.agent.draft({ agentID }).then(
        (value) => {
          setDraft(value)

          return true
        },
        () => true,
      ),
  )

  // Every change is kept by itself, a moment after the last key.
  let waiting: Draft | undefined
  let timer: ReturnType<typeof setTimeout> | undefined

  const save = () => {
    clearTimeout(timer)
    const next = waiting
    waiting = undefined

    if (next?.name.trim()) void sdk.api.experimental.agent.save(next).catch(fail)
  }

  const change = (next: Partial<Draft>) => {
    const now = draft()

    if (!now) return
    waiting = { ...now, ...next }
    setDraft(waiting)
    clearTimeout(timer)
    timer = setTimeout(save, 600)
  }

  onCleanup(save)

  const remove = () => {
    waiting = undefined
    clearTimeout(timer)
    void sdk.api.experimental.agent.remove({ agentID: props.id }).then(props.back, fail)
  }

  const shown = createMemo(() => draft()?.name || name(props.id, props.info?.name))
  const helper = () => props.info?.mode === "subagent"

  const toggle = (key: keyof Draft["may"], label: string) => (
    <Show when={draft()}>
      {(now) => (
        <Line
          title={label}
          end={
            <Toggle on={now().may[key]} label={label} onChange={(on) => change({ may: { ...now().may, [key]: on } })} />
          }
        />
      )}
    </Show>
  )

  return (
    <Page>
      <Back to={t("openrho.panel.agents")} onClick={props.back} />
      <div class="or-head">
        <OwnFace id={props.id} own={!!draft()} />
        <span class="rb-grow">
          <h2>{shown()}</h2>
          <small>{draft()?.description ?? (props.info && props.purpose(props.info))}</small>
        </span>
        <Show when={draft()}>
          <Button kind="danger" onClick={() => setAsking(true)}>
            {t("openrho.agents.delete")}
          </Button>
        </Show>
        <Show when={!helper()}>
          <Button kind="primary" onClick={() => start({ agent: props.id })}>
            {t("openrho.agents.newChat")}
          </Button>
        </Show>
      </div>
      <Show when={read.latest} fallback={<Loading rows={3} />}>
        <Show
          when={draft()}
          fallback={
            <Show when={helper()}>
              <div class="or-form">
                <label>
                  {t("openrho.agents.model")}
                  <ModelChoice
                    label={t("openrho.agents.model")}
                    value={props.info?.model ? `${props.info.model.providerID}/${props.info.model.id}` : undefined}
                    onChange={(model) =>
                      void sdk.api.experimental.config
                        .update({ agents: { [props.id]: { model: model ?? null } } })
                        .catch(fail)
                    }
                  />
                  <small>{t("openrho.agents.helperModel")}</small>
                </label>
              </div>
            </Show>
          }
        >
          {(now) => (
            <>
              <Fields draft={now()} change={change} />
              <Folders draft={now()} change={change} />
              <Section label={t("openrho.agents.may")}>
                <List>
                  {toggle("change", t("openrho.agents.may.change"))}
                  {toggle("run", t("openrho.agents.may.run"))}
                  {toggle("web", t("openrho.agents.may.web"))}
                </List>
              </Section>
              <Section label={t("openrho.panel.skills")}>
                <Skills
                  chosen={now().skills}
                  change={(skills) => change({ skills })}
                  picking={picking()}
                  setPicking={setPicking}
                />
              </Section>
            </>
          )}
        </Show>
      </Show>
      <Show when={props.info}>{(agent) => <AgentVoiceChoice agent={agent()} />}</Show>
      <Show when={props.chats.length}>
        <Section label={t("openrho.machines.itsChats")}>
          <List>
            <For each={props.chats}>
              {(entry) => (
                <Line
                  icon={<Glyph name="clock" />}
                  title={sessionTitle(entry.session.title) || t("openrho.untitled")}
                  detail={relativeTime(entry.session.time.updated, language)}
                  onOpen={() => props.open(entry)}
                  end={<Chevron />}
                />
              )}
            </For>
          </List>
        </Section>
      </Show>
      <Show when={asking()}>
        <Sheet title={t("openrho.agents.delete.title", { name: shown() })} onClose={() => setAsking(false)}>
          <p>{t("openrho.agents.delete.text")}</p>
          <div class="or-row">
            <Button onClick={() => setAsking(false)}>{t("common.cancel")}</Button>
            <Button kind="danger" onClick={remove}>
              {t("openrho.agents.delete")}
            </Button>
          </div>
        </Sheet>
      </Show>
    </Page>
  )
}

function Skills(props: {
  chosen: readonly string[]
  change: (skills: string[]) => void
  picking: boolean
  setPicking: (open: boolean) => void
}): JSX.Element {
  const t = useT()
  const data = useData()
  const [query, setQuery] = createSignal("")
  const [loaded] = createResource(() => data.location.skill.sync().then(() => true))

  const all = createMemo(() => {
    loaded.latest

    return data.location.skill.list() ?? []
  })

  const title = (id: string) => {
    const name = all().find((skill) => skill.id === id)?.name ?? id

    return (name[0]?.toUpperCase() + name.slice(1)).replaceAll("-", " ")
  }

  const found = createMemo(() => {
    const words = query().trim().toLowerCase()

    return all()
      .filter((skill) => skill.on && !props.chosen.includes(skill.id) && !/[\s,]/.test(skill.id))
      .filter((skill) => !words || `${skill.name} ${skill.description ?? ""}`.toLowerCase().includes(words))
      .slice(0, 40)
  })

  createEffect(() => {
    if (!props.picking) setQuery("")
  })

  return (
    <>
      <div class="or-row">
        <For each={props.chosen}>
          {(id) => (
            <button
              type="button"
              class="rb-chip or-chip"
              title={t("openrho.agents.skill.remove")}
              aria-label={`${title(id)}, ${t("openrho.agents.skill.remove")}`}
              onClick={() => props.change(props.chosen.filter((item) => item !== id))}
            >
              {title(id)}
            </button>
          )}
        </For>
        <button type="button" class="rb-chip or-chip" onClick={() => props.setPicking(true)}>
          <Glyph name="plus" small />
          {t("openrho.agents.skill.add")}
        </button>
      </div>
      <Show when={props.picking}>
        <Sheet title={t("openrho.agents.skill.add")} onClose={() => props.setPicking(false)}>
          <Find label={t("openrho.agents.skill.find")} value={query()} onInput={setQuery} />
          <div class="or-scroll">
            <List tight>
              <For each={found()} fallback={<p class="rb-pad rb-note">{t("openrho.agents.skill.none")}</p>}>
                {(skill) => (
                  <Line
                    title={title(skill.id)}
                    detail={skill.description}
                    onOpen={() => {
                      props.change([...props.chosen, skill.id])
                      props.setPicking(false)
                    }}
                  />
                )}
              </For>
            </List>
          </div>
          <div class="or-row">
            <span class="rb-grow" />
            <Button onClick={() => props.setPicking(false)}>{t("common.cancel")}</Button>
          </div>
        </Sheet>
      </Show>
    </>
  )
}

/** Shown in the list's place while the person has no agent of their own. */
export function NoAgents(props: { make: () => void; chat: () => void }) {
  const t = useT()

  return (
    <Hero
      picture={<OwnFace id="build" own={false} />}
      title={t("openrho.agents.none")}
      text={t("openrho.agents.none.text")}
    >
      <Button kind="primary" onClick={props.make}>
        {t("openrho.agents.make")}
      </Button>
      <Button onClick={props.chat}>{t("openrho.agents.chatRho")}</Button>
    </Hero>
  )
}
