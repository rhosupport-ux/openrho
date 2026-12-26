import { Markdown } from "@openrho/session-ui/markdown"
import { createEffect, createMemo, createResource, createSignal, For, on, onCleanup, Show } from "solid-js"
import { createStore } from "solid-js/store"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { useData, useServer } from "@/runtime/server/current"
import { formatServerError } from "@/runtime/server/errors"
import { useModels } from "@/providers/models/models"
import { showToast } from "@/shell/notifications/toast"
import { useDirectoryPicker } from "@/workspaces/selection/picker"
import { nameFor } from "./name"
import { arrived } from "../arrived"
import { Back, Button, Choose, Failed, Hero, Line, List, Loading, Menu, Page, Sheet, StripEnd } from "../kit"
import { AgentFace } from "../places/agents"
import { useFolder, useOpenChat } from "../use-folder"
import { useT } from "../use-t"
import teams from "../../../vendor/rhobear-design/parts/place-signs/rb-sign-rooms.svg"
import { calls, complete, delivery, mentionAt, usedWords, type Member, type Message, type Room } from "./model"
import "./room.css"

type View = { at: "list" } | { at: "new" } | { at: "one"; id: string }

type Draft = { name: string; agent: string; model: string }

/** Rooms: one chat with the person and several of their agents. */
export function RoomsPlace(props: { close: () => void }) {
  const t = useT()
  const sdk = useServerSDK()
  const [view, setView] = createSignal<View>({ at: "list" })
  const [rooms, list] = createResource(() => sdk.api.room.list())
  onCleanup(sdk.event.on("room.updated", () => void list.refetch()))
  const open = () => {
    const now = view()
    return now.at === "one" ? now.id : undefined
  }

  return (
    <Show
      when={open()}
      keyed
      fallback={
        <Show
          when={view().at === "new"}
          fallback={
            <Page>
              <Show
                when={!rooms.error}
                fallback={<Failed text={t("openrho.room.unreachable")} onRetry={() => void list.refetch()} />}
              >
                <Show when={arrived(rooms)} fallback={<Loading rows={3} />}>
                  {(data) => (
                    <Show
                      when={data().length}
                      fallback={
                        <Hero icon={teams} title={t("openrho.room.empty.title")} text={t("openrho.room.empty.text")}>
                          <Button kind="primary" onClick={() => setView({ at: "new" })}>
                            {t("openrho.room.new")}
                          </Button>
                        </Hero>
                      }
                    >
                      <StripEnd>
                        <Button kind="primary" small onClick={() => setView({ at: "new" })}>
                          {t("openrho.room.new")}
                        </Button>
                      </StripEnd>
                      <List>
                        <For each={data()}>
                          {(room) => (
                            <Line
                              icon={<Faces members={room.members} />}
                              title={room.name}
                              detail={t(`openrho.room.state.${room.state}`, {
                                names: room.members.map((member) => member.name).join(", "),
                              })}
                              onOpen={() => setView({ at: "one", id: room.id })}
                            />
                          )}
                        </For>
                      </List>
                    </Show>
                  )}
                </Show>
              </Show>
            </Page>
          }
        >
          <NewRoom back={() => setView({ at: "list" })} made={(id) => setView({ at: "one", id })} />
        </Show>
      }
    >
      {(id) => <RoomView id={id} back={() => setView({ at: "list" })} close={props.close} />}
    </Show>
  )
}

function Faces(props: { members: readonly Member[] }) {
  return (
    <span class="or-room-faces" aria-hidden="true">
      <For each={props.members.slice(0, 4)}>{(member) => <AgentFace id={member.agent} />}</For>
    </span>
  )
}

/** Says why something did not work, in the server's own words where it gave some. */
function useTell() {
  const t = useT()
  const language = useLanguage()
  return (error: unknown) =>
    void showToast({
      variant: "error",
      title: t("openrho.room.failed"),
      description: formatServerError(error, language.t),
    })
}

/** The agents a person can put in a room, and the models one can have of its own. */
function useChoices(directory: () => string | undefined) {
  const t = useT()
  const data = useData()
  const models = useModels()
  createEffect(() => {
    const at = directory()
    if (at) void data.location.agent.sync({ directory: at }).catch(() => undefined)
  })
  const agents = createMemo(() => {
    const at = directory()
    const list = at ? (data.location.agent.list({ directory: at }) ?? []) : []
    return list
      .filter((agent) => !agent.hidden && agent.mode !== "subagent")
      .map((agent) => ({ value: agent.id, label: agent.name }))
  })
  const choices = createMemo(() => [
    { value: "", label: t("openrho.room.model.same") },
    ...models
      .list()
      .filter((model) => models.visible({ providerID: model.provider.id, modelID: model.id }))
      .map((model) => ({ value: `${model.provider.id}/${model.id}`, label: `${model.name} · ${model.provider.name}` })),
  ])
  return { agents, models: choices }
}

/** What the server takes for a new member. */
const newMember = (draft: Draft) => {
  const slash = draft.model.indexOf("/")
  return {
    name: draft.name.trim(),
    agent: draft.agent,
    ...(slash > 0 ? { model: { providerID: draft.model.slice(0, slash), id: draft.model.slice(slash + 1) } } : {}),
  }
}

function MemberFields(props: {
  draft: Draft
  change: (next: Partial<Draft>) => void
  choices: ReturnType<typeof useChoices>
}) {
  const t = useT()
  return (
    <div class="or-room-member-fields">
      <input
        class="rb-input"
        aria-label={t("openrho.room.member.name")}
        placeholder={t("openrho.room.member.name")}
        value={props.draft.name}
        spellcheck={false}
        onInput={(event) => props.change({ name: event.currentTarget.value })}
      />
      <Choose
        label={t("openrho.room.member.agent")}
        value={props.draft.agent}
        options={props.choices.agents()}
        onChange={(agent) =>
          props.change({
            agent,
            name: nameFor({
              name: props.draft.name,
              from: props.draft.agent,
              to: agent,
              agents: props.choices.agents(),
              ours: [t("openrho.room.first.builder"), t("openrho.room.first.checker")],
            }),
          })
        }
      />
      <Choose
        label={t("openrho.room.member.model")}
        value={props.draft.model}
        options={props.choices.models()}
        onChange={(model) => props.change({ model })}
      />
    </div>
  )
}

function NewRoom(props: { back: () => void; made: (id: string) => void }) {
  const t = useT()
  const sdk = useServerSDK()
  const server = useServer()
  const tell = useTell()
  const last = useFolder()
  const pick = useDirectoryPicker()
  const [folder, setFolder] = createSignal<string>()
  const directory = () => folder() ?? last()
  const choices = useChoices(directory)
  const [name, setName] = createSignal("")
  const [members, setMembers] = createStore<Draft[]>([
    { name: t("openrho.room.first.builder"), agent: "build", model: "" },
    { name: t("openrho.room.first.checker"), agent: "plan", model: "" },
  ])
  const [busy, setBusy] = createSignal(false)
  const create = () => {
    const at = directory()
    if (!at || busy()) return
    setBusy(true)
    void sdk.api.room
      .create({ name: name().trim() || t("openrho.room.first.name"), directory: at, members: members.map(newMember) })
      .then((room) => props.made(room.id), tell)
      .finally(() => setBusy(false))
  }

  return (
    <Page>
      <Back to={t("openrho.panel.rooms")} onClick={props.back} />
      <div class="or-room-form">
        <input
          class="rb-input"
          aria-label={t("openrho.room.name")}
          placeholder={t("openrho.room.name")}
          value={name()}
          onInput={(event) => setName(event.currentTarget.value)}
        />
        <div class="or-row">
          <span class="rb-grow rb-ell or-room-folder">{t("openrho.room.folder", { folder: directory() ?? "" })}</span>
          <Button
            small
            onClick={() =>
              pick({
                server: server.conn,
                onSelect: (result) => {
                  const chosen = Array.isArray(result) ? result[0] : result
                  if (chosen) setFolder(chosen)
                },
              })
            }
          >
            {t("openrho.room.folder.change")}
          </Button>
        </div>
        <For each={members}>
          {(member, index) => (
            <div class="or-row">
              <AgentFace id={member.agent} />
              <MemberFields draft={member} choices={choices} change={(next) => setMembers(index(), next)} />
              <Show when={members.length > 1}>
                <Button small onClick={() => setMembers((list) => list.filter((_, at) => at !== index()))}>
                  {t("openrho.room.takeOut")}
                </Button>
              </Show>
            </div>
          )}
        </For>
        <div class="or-row">
          <Button small onClick={() => setMembers(members.length, { name: "", agent: "build", model: "" })}>
            {t("openrho.room.add")}
          </Button>
          <span class="rb-grow" />
          <Button kind="primary" onClick={create}>
            {t("openrho.room.create")}
          </Button>
        </div>
      </div>
    </Page>
  )
}

function RoomView(props: { id: string; back: () => void; close: () => void }) {
  const t = useT()
  const language = useLanguage()
  const sdk = useServerSDK()
  const data = useData()
  const tell = useTell()
  const openChat = useOpenChat(() => props.close())
  const [room, roomAgain] = createResource(() => sdk.api.room.get({ roomID: props.id }))
  const [lines, linesAgain] = createResource(() => sdk.api.room.messages({ roomID: props.id }))
  const [retrying, setRetrying] = createStore<Record<string, string | undefined>>({})
  const again = () => {
    void roomAgain.refetch()
    void linesAgain.refetch()
  }
  onCleanup(sdk.event.on("room.updated", (event) => event.data.roomID === props.id && again()))
  onCleanup(
    sdk.event.on("session.retry.scheduled", (event) => setRetrying(event.data.sessionID, event.data.error.message)),
  )
  onCleanup(sdk.event.on("session.step.started", (event) => setRetrying(event.data.sessionID, undefined)))
  // "Seen" shows when the member starts to say something, not only when it is done.
  onCleanup(
    sdk.event.on("session.step.started", (event) => {
      if (arrived(room)?.members.some((member) => member.sessionID === event.data.sessionID)) again()
    }),
  )

  const [sheet, setSheet] = createSignal<"people" | "rename" | "delete">()
  const run = (work: Promise<unknown>) => void work.then(again, tell)
  const used = (value: { tokens: number; cost?: number }) => {
    const words = usedWords(value, language.intl())
    return words.cost === undefined
      ? t("openrho.room.used.tokens", { tokens: words.tokens })
      : t("openrho.room.used.both", { tokens: words.tokens, cost: words.cost })
  }
  const asksYou = (member: Member) =>
    !!data.session.permission.list(member.sessionID)?.length || !!data.session.form.list(member.sessionID)?.length
  const busy = () => (arrived(room)?.members ?? []).filter((member) => member.state === "working" || asksYou(member))

  let stream: HTMLDivElement | undefined
  let follow = true
  createEffect(
    on(
      () => [arrived(lines)?.length, busy().length],
      () => queueMicrotask(() => follow && stream?.scrollTo({ top: stream.scrollHeight })),
    ),
  )

  return (
    <Show
      when={!room.error}
      fallback={
        <Page>
          <Back to={t("openrho.panel.rooms")} onClick={props.back} />
          <Failed text={t("openrho.room.gone")} />
        </Page>
      }
    >
      <Show when={arrived(room)} fallback={<Loading rows={3} />}>
        {(info) => (
          <div class="or-room">
            <StripEnd>
              <span class="or-room-used" title={t("openrho.room.used.title")}>
                {used(info().used)}
              </span>
              <Show when={info().state === "working" || busy().length}>
                <Button small kind="danger" onClick={() => run(sdk.api.room.stop({ roomID: props.id }))}>
                  {t("openrho.room.stop")}
                </Button>
              </Show>
            </StripEnd>
            <div class="or-room-top">
              <Back to={t("openrho.panel.rooms")} onClick={props.back} />
              <b class="rb-ell">{info().name}</b>
              <button type="button" class="or-room-people" onClick={() => setSheet("people")}>
                <Faces members={info().members} />
                <span>{language.plural("openrho.room.people", info().members.length)}</span>
              </button>
              <Menu
                label={t("openrho.room.more")}
                items={[
                  { label: t("openrho.room.rename"), run: () => setSheet("rename") },
                  { label: t("openrho.room.delete"), danger: true, run: () => setSheet("delete") },
                ]}
              />
            </div>

            <div
              class="or-room-stream"
              role="log"
              aria-live="polite"
              aria-label={info().name}
              ref={stream}
              onScroll={(event) => {
                const at = event.currentTarget
                follow = at.scrollHeight - at.scrollTop - at.clientHeight < 40
              }}
            >
              <Show when={arrived(lines)?.length === 0}>
                <p class="or-room-note">{t("openrho.room.start", { name: info().members[0]?.name ?? "" })}</p>
              </Show>
              <For each={arrived(lines)}>
                {(line) => (
                  <Show when={!(line.note === "asks" && info().state === "asks")}>
                    <Said line={line} members={info().members} />
                  </Show>
                )}
              </For>
              <Show when={info().state === "asks"}>
                <div class="or-room-ask">
                  <p>{t("openrho.room.goOn.question", { count: info().turns })}</p>
                  <div class="or-row">
                    <Button kind="primary" small onClick={() => run(sdk.api.room.goOn({ roomID: props.id }))}>
                      {t("openrho.room.goOn")}
                    </Button>
                    <Button small onClick={() => run(sdk.api.room.stop({ roomID: props.id }))}>
                      {t("openrho.room.stopHere")}
                    </Button>
                  </div>
                </div>
              </Show>
              <For each={busy()}>
                {(member) => (
                  <div class="or-room-busy">
                    <AgentFace id={member.agent} />
                    <span class="rb-grow">
                      {asksYou(member)
                        ? t("openrho.room.asksYou", { name: member.name })
                        : retrying[member.sessionID]
                          ? t("openrho.room.waiting", { name: member.name, why: retrying[member.sessionID]! })
                          : t("openrho.room.working", { name: member.name })}
                    </span>
                    <Button small onClick={() => openChat(member.sessionID)}>
                      {asksYou(member) ? t("openrho.room.answer") : t("openrho.room.seeWork")}
                    </Button>
                  </div>
                )}
              </For>
            </div>

            <Box
              names={info().members.map((member) => member.name)}
              send={(text) =>
                sdk.api.room.send({ roomID: props.id, text }).then(
                  () => {
                    follow = true
                    again()
                    return true
                  },
                  (error) => {
                    tell(error)
                    return false
                  },
                )
              }
            />

            <Show when={sheet() === "people"}>
              <People room={info()} used={used} close={() => setSheet(undefined)} open={openChat} run={run} />
            </Show>
            <Show when={sheet() === "rename"}>
              <Rename
                name={info().name}
                close={() => setSheet(undefined)}
                save={(name) => run(sdk.api.room.rename({ roomID: props.id, name }))}
              />
            </Show>
            <Show when={sheet() === "delete"}>
              <Sheet title={t("openrho.room.delete")} onClose={() => setSheet(undefined)}>
                <p>{t("openrho.room.delete.text")}</p>
                <div class="or-row">
                  <Button onClick={() => setSheet(undefined)}>{t("openrho.room.cancel")}</Button>
                  <Button
                    kind="danger"
                    onClick={() => void sdk.api.room.remove({ roomID: props.id }).then(props.back, tell)}
                  >
                    {t("openrho.room.delete")}
                  </Button>
                </div>
              </Sheet>
            </Show>
          </div>
        )}
      </Show>
    </Show>
  )
}

/** One line of the room. */
function Said(props: { line: Message; members: readonly Member[] }) {
  const t = useT()
  const member = () => {
    const from = props.line.from
    return from.type === "member" ? props.members.find((item) => item.id === from.id) : undefined
  }

  return (
    <Show when={props.line.from.type !== "room"} fallback={<p class="or-room-note">{props.line.text}</p>}>
      <Show
        when={props.line.from.type === "member" ? props.line.from : undefined}
        fallback={
          <article class="or-room-me">
            <div class="or-room-bubble">{props.line.text}</div>
            <For each={delivery(props.line.came, props.members)}>
              {(step) => (
                <small classList={{ "or-bad": step.state === "failed" }}>
                  {t(`openrho.room.came.${step.state}`, { names: step.names.join(", ") })}
                </small>
              )}
            </For>
          </article>
        }
      >
        {(from) => (
          <article class="or-room-them">
            <AgentFace id={member()?.agent ?? ""} />
            <div class="or-room-words">
              <b>{from().name}</b>
              <Show when={member()?.model}>{(model) => <small>{model().id}</small>}</Show>
              <Markdown text={props.line.text} />
              <For each={delivery(props.line.came, props.members)}>
                {(step) => (
                  <small classList={{ "or-bad": step.state === "failed" }}>
                    {t(`openrho.room.came.${step.state}`, { names: step.names.join(", ") })}
                  </small>
                )}
              </For>
            </div>
          </article>
        )}
      </Show>
    </Show>
  )
}

/** The message box. An @ offers the names; a message that names nobody can still be said. */
function Box(props: { names: string[]; send: (text: string) => Promise<boolean> }) {
  const t = useT()
  const [text, setText] = createSignal("")
  const [caret, setCaret] = createSignal(0)
  const [at, setAt] = createSignal(0)
  const [closed, setClosed] = createSignal(false)
  const [busy, setBusy] = createSignal(false)
  const offer = createMemo(() => (closed() ? undefined : mentionAt(text(), caret(), props.names)))
  let field!: HTMLTextAreaElement

  const choose = (name: string) => {
    const now = offer()
    if (!now) return
    const next = complete(text(), caret(), now.from, name)
    setText(next.text)
    setCaret(next.caret)
    queueMicrotask(() => {
      field.focus()
      field.setSelectionRange(next.caret, next.caret)
    })
  }
  const send = () => {
    const words = text().trim()
    if (!words || busy()) return
    setBusy(true)
    // The words stay in the box until the server has them.
    void props.send(words).then((taken) => {
      setBusy(false)
      if (taken) setText("")
    })
  }
  const read = () => {
    setText(field.value)
    setCaret(field.selectionStart)
    setClosed(false)
    setAt(0)
  }

  return (
    <div class="or-room-box">
      <Show when={offer()}>
        {(now) => (
          <ul class="or-room-names" role="listbox" aria-label={t("openrho.room.names")}>
            <For each={now().matches}>
              {(name, index) => (
                <li role="option" aria-selected={index() === at()}>
                  <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => choose(name)}>
                    @{name}
                  </button>
                </li>
              )}
            </For>
          </ul>
        )}
      </Show>
      <Show when={text().trim() && !calls(text(), props.names).length}>
        <p class="or-room-hint">{t("openrho.room.nobody")}</p>
      </Show>
      <div class="or-row">
        <textarea
          class="rb-input rb-grow"
          ref={field}
          rows={2}
          aria-label={t("openrho.room.box")}
          placeholder={t("openrho.room.box")}
          value={text()}
          onInput={read}
          onClick={() => setCaret(field.selectionStart)}
          onKeyDown={(event) => {
            const now = offer()
            if (now) {
              if (event.key === "Escape") {
                event.preventDefault()
                event.stopPropagation()
                return setClosed(true)
              }
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault()
                const step = event.key === "ArrowDown" ? 1 : -1
                return setAt((index) => (index + step + now.matches.length) % now.matches.length)
              }
              if (event.key === "Enter" || event.key === "Tab") {
                event.preventDefault()
                return choose(now.matches[at()] ?? now.matches[0])
              }
            }
            if (event.key !== "Enter" || event.shiftKey || event.isComposing) return
            event.preventDefault()
            send()
          }}
        />
        <Button kind="primary" onClick={send}>
          {t("openrho.room.send")}
        </Button>
      </div>
    </div>
  )
}

/** Who is in the room, what each has used, and the way in and out. */
function People(props: {
  room: Room
  used: (value: { tokens: number; cost?: number }) => string
  close: () => void
  open: (sessionID: string) => void
  run: (work: Promise<unknown>) => void
}) {
  const t = useT()
  const sdk = useServerSDK()
  const choices = useChoices(() => props.room.directory)
  const [adding, setAdding] = createStore<Draft>({ name: "", agent: "build", model: "" })

  return (
    <Sheet title={t("openrho.room.inRoom")} onClose={props.close} wide>
      <List>
        <For each={props.room.members}>
          {(member) => (
            <Line
              icon={<AgentFace id={member.agent} />}
              title={member.name}
              detail={[member.model?.id ?? t("openrho.room.model.same"), props.used(member.used)].join(" · ")}
              end={
                <>
                  <Button small onClick={() => props.open(member.sessionID)}>
                    {t("openrho.room.seeWork")}
                  </Button>
                  <Button
                    small
                    onClick={() => props.run(sdk.api.room.removeMember({ roomID: props.room.id, memberID: member.id }))}
                  >
                    {t("openrho.room.takeOut")}
                  </Button>
                </>
              }
            />
          )}
        </For>
      </List>
      <div class="or-row">
        <MemberFields draft={adding} choices={choices} change={(next) => setAdding(next)} />
        <Button
          small
          onClick={() => {
            props.run(sdk.api.room.addMember({ roomID: props.room.id, ...newMember(adding) }))
            setAdding({ name: "", agent: "build", model: "" })
          }}
        >
          {t("openrho.room.add")}
        </Button>
      </div>
    </Sheet>
  )
}

function Rename(props: { name: string; close: () => void; save: (name: string) => void }) {
  const t = useT()
  const [name, setName] = createSignal(props.name)
  const save = () => {
    if (name().trim()) props.save(name().trim())
    props.close()
  }

  return (
    <Sheet title={t("openrho.room.rename")} onClose={props.close}>
      <input
        class="rb-input"
        aria-label={t("openrho.room.name")}
        value={name()}
        onInput={(event) => setName(event.currentTarget.value)}
        onKeyDown={(event) => event.key === "Enter" && save()}
      />
      <div class="or-row">
        <Button onClick={props.close}>{t("openrho.room.cancel")}</Button>
        <Button kind="primary" onClick={save}>
          {t("openrho.room.rename")}
        </Button>
      </div>
    </Sheet>
  )
}
