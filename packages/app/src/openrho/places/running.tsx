import { createEffect, createMemo, createSignal, onCleanup, onMount, Show, startTransition } from "solid-js"
import { Key } from "@solid-primitives/keyed"
import { createStore } from "solid-js/store"
import { useQuery, useQueryClient } from "@tanstack/solid-query"
import { isShellNotFoundError, type OpenRhoClient } from "@openrho/client/promise"
import { useDialog } from "@openrho/ui/context/dialog"
import { Menu } from "@openrho/ui/menu"
import { formatServerError } from "@/runtime/server/errors"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useLanguage } from "@/runtime/i18n/language"
import { sessionLabel } from "@/session/title"
import { useTabs } from "@/shell/tabs/tabs"
import { RenameDialog } from "@/shell/titlebar/project-session-row"
import { jobTitle, jobWaitsForYou } from "@/jobs/format"
import { renameTerminal } from "@/jobs/names"
import { useJobSource, type JobEntry, type TerminalEntry } from "@/jobs/source"
import { commandKind } from "@openrho/util/command-kind"
import { formatDate } from "@/automations/format"
import type { InboxEntry, SessionInbox } from "@/shell/titlebar/inbox-model"
import { useAboutChat } from "../about-chat"
import { useMachineName } from "../frame"
import { Back, Button, Failed, Glyph, Hero, Lead, Line, List, Loading, Page, Section, Sheet, StripEnd } from "../kit"
import { useCopy } from "../shared"
import { useT } from "../use-t"
import { createDuration } from "../working-words"
import { StateSymbol } from "../state-symbol"
import { StepSign } from "../step-sign"
import type { Step } from "../../../vendor/rhobear-design/parts/step-signs/step-signs.js"
import "../jobs.css"
import shell from "../../../vendor/rhobear-design/parts/place-signs/rb-sign-running.svg"

export function RunningPlace(props: { close: () => void; inbox: SessionInbox }) {
  const t = useT()
  const source = useJobSource()
  const [view, setView] = createStore<{ selected?: string }>({})

  const [now, setNow] = createSignal(Date.now())
  const clock = setInterval(() => setNow(Date.now()), 1_000)

  onMount(() => source.setShown(true))
  onCleanup(() => {
    clearInterval(clock)
    source.setShown(false)
  })

  const working = createMemo(() => {
    const focus = source.focus()

    return props.inbox
      .entries()
      .filter(
        (entry) =>
          entry.status === "working" &&
          (!focus || (entry.server === focus.server && entry.session.id === focus.sessionID)),
      )
      .map((entry) => ({ key: `${entry.server}\0${entry.session.id}`, entry }))
  })

  const selected = createMemo(() => source.entries().find((entry) => entry.key === view.selected))

  return (
    <Show
      when={!selected()}
      fallback={
        <OneJob now={now()} entry={selected()} back={() => setView("selected", undefined)} close={props.close} />
      }
    >
      <Show when={source.focus()}>
        <StripEnd>
          <Button small onClick={source.showAll}>
            {t("openrho.jobs.all")}
          </Button>
        </StripEnd>
      </Show>
      <Page wide>
        <Lead>{t(source.focus() ? "openrho.jobs.chatLead" : "openrho.jobs.lead")}</Lead>
        <Show
          when={!source.failed() || source.entries().length}
          fallback={<Failed text={t("openrho.jobs.failed")} onRetry={() => void source.refresh()} />}
        >
          <Show when={!source.loading() || source.entries().length} fallback={<Loading />}>
            <Show when={working().length}>
              <Section label={t("openrho.jobs.chats")}>
                <List label={t("openrho.jobs.chats")}>
                  <Key each={working()} by="key">
                    {(chat) => <WorkingLine entry={chat().entry} close={props.close} />}
                  </Key>
                </List>
              </Section>
            </Show>
            <Show when={source.running().length}>
              <Section label={t("openrho.jobs.running")}>
                <List label={t("openrho.jobs.running")}>
                  <Key each={source.running()} by="key">
                    {(entry) => <JobLine entry={entry()} now={now()} open={() => setView("selected", entry().key)} />}
                  </Key>
                </List>
              </Section>
            </Show>
            <Show when={source.terminals().length}>
              <Section label={t("openrho.jobs.terminals")}>
                <List label={t("openrho.jobs.terminals")}>
                  <Key each={source.terminals()} by="key">
                    {(entry) => <TerminalLine entry={entry()} inbox={props.inbox} close={props.close} />}
                  </Key>
                </List>
              </Section>
            </Show>
            <Show when={source.doneToday().length}>
              <Section label={t("openrho.jobs.doneToday")}>
                <List label={t("openrho.jobs.doneToday")}>
                  <Key each={source.doneToday()} by="key">
                    {(entry) => <JobLine entry={entry()} now={now()} open={() => setView("selected", entry().key)} />}
                  </Key>
                </List>
              </Section>
            </Show>
            <Show
              when={
                !working().length &&
                !source.running().length &&
                !source.terminals().length &&
                !source.doneToday().length
              }
            >
              <Hero icon={shell} title={t("openrho.jobs.empty")} text={t("openrho.jobs.empty.text")} />
            </Show>
          </Show>
        </Show>
      </Page>
    </Show>
  )
}

function useJobWords() {
  const language = useLanguage()
  const t = language.t
  const servers = useServers()
  const machine = useMachineName()
  const jobs = useJobSource()

  return (entry: JobEntry) => {
    const session = entry.ctx.data.session.get(entry.row.sessionID)
    const conn = servers.list.find((item) => ServerConnection.key(item) === entry.server)
    const name = jobs.names.nameFor(entry.server, entry.row)
    const first = jobTitle(entry.row, t)

    return {
      title: jobTitle(entry.row, t, name),
      /** The name the job would have without the person's own, which stays readable under it. */
      first,
      named: !!name,
      chat: session ? sessionLabel(session) : t("openrho.jobs.unknownChat"),
      machine: conn ? machine(conn) : entry.server,
      kind: t(`openrho.jobs.kind.${entry.row.kind}`),
    }
  }
}

/** The chat's own rename dialog, with an empty name giving a job or a terminal its first name back. */
function useRename() {
  const dialog = useDialog()
  const t = useT()

  return (title: string, description: string, onRename: (name: string) => Promise<void>, suggestion?: string) =>
    void dialog.show(() => (
      <RenameDialog
        title={title}
        suggestion={suggestion}
        label={t("openrho.jobs.rename.title")}
        description={description}
        allowEmpty
        onRename={onRename}
      />
    ))
}

/** Opens a chat from here, whichever machine it is on. */
export function useOpenChat(close: () => void) {
  const tabs = useTabs()

  return (server: JobEntry["server"], sessionID: string) => {
    const tab = tabs.addSessionTab({ server, sessionId: sessionID })
    tabs.rememberSessionRoute(tab, sessionID)
    close()
    void startTransition(() => tabs.select(tab))
  }
}

/** The command an agent waits for in one chat. */
function useShell(
  at: () => { ctx: InboxEntry["ctx"]; session: { id: string; location: { directory: string } } | undefined },
) {
  const shells = useQuery(() => ({
    queryKey: [at().ctx.sdk.scope, "shells", at().session?.location.directory] as const,
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      at().ctx.sdk.api.shell.list({ location: { directory: at().session?.location.directory } }, { signal }),
    enabled: !!at().session,
    refetchInterval: 1_500,
    retry: false,
  }))

  return () =>
    shells.data?.data.find((shell) => shell.status === "running" && shell.metadata.sessionID === at().session?.id)
}

/** A chat whose agent is at it now, with the command it waits for. */
function WorkingLine(props: { entry: InboxEntry; close: () => void }) {
  const t = useT()
  const language = useLanguage()
  const about = useAboutChat()
  const jobs = useJobSource()
  const open = useOpenChat(props.close)
  const [problem, setProblem] = createSignal<string>()
  const api = () => props.entry.ctx.sdk.api
  const id = () => props.entry.session.id

  const running = useShell(() => ({ ctx: props.entry.ctx, session: props.entry.session }))
  // One that was left running stands in its own list.
  const command = () => (jobs.countFor(props.entry.server, id()) ? undefined : running()?.command)

  return (
    <Line
      icon={
        <Show when={command()} fallback={<span class="or-job-dot" data-status="running" />}>
          {(value) => <StepSign step={commandKind(value())?.kind ?? "run"} running size={20} />}
        </Show>
      }
      title={sessionLabel(props.entry.session)}
      detail={problem() ?? about(props.entry, props.entry.session, true)}
      bad={!!problem()}
      under={<Show when={command()}>{(value) => <code class="or-job-command">{value()}</code>}</Show>}
      onOpen={() => open(props.entry.server, id())}
      end={
        <>
          <span class="or-src">{t("openrho.jobs.chats.now")}</span>
          <Button
            small
            kind="plain-danger"
            onClick={() => {
              setProblem(undefined)
              void api()
                .session.interrupt({ sessionID: id() })
                .catch((error) => setProblem(formatServerError(error, language.t)))
            }}
          >
            {t("openrho.jobs.stop")}
          </Button>
        </>
      }
    />
  )
}

/** A terminal that is open in a chat, the person's own or one an agent started. */
function TerminalLine(props: { entry: TerminalEntry; inbox: SessionInbox; close: () => void }) {
  const t = useT()
  const language = useLanguage()
  const source = useJobSource()
  const servers = useServers()
  const machine = useMachineName()
  const open = useOpenChat(props.close)
  const rename = useRename()
  const [problem, setProblem] = createSignal<string>()
  const row = () => props.entry.row
  const name = () => row().userTitle?.trim() || row().title

  const chat = () => {
    const session =
      props.inbox.entries().find((entry) => entry.server === props.entry.server && entry.session.id === row().sessionID)
        ?.session ?? props.entry.ctx.data.session.get(row().sessionID)

    return session ? sessionLabel(session) : t("openrho.jobs.unknownChat")
  }

  const where = () => {
    const conn = servers.list.find((item) => ServerConnection.key(item) === props.entry.server)

    return conn ? machine(conn) : props.entry.server
  }

  const shut = () => {
    setProblem(undefined)
    void props.entry.ctx.sdk.api.experimental.persistentPty
      .remove({ ptyID: row().id })
      .then(source.refresh, (error) => {
        setProblem(formatServerError(error, language.t))
      })
  }

  // The engine's own name reaches every window, not just this one.
  const ask = () =>
    rename(name(), t("openrho.jobs.rename.terminal"), async (title) => {
      await renameTerminal(props.entry.ctx.sdk.api.experimental.persistentPty, row().id, title)
      await source.refresh()
    })

  return (
    <Line
      icon={<span class="or-job-dot" data-status={row().foregroundProcess ? "running" : "waiting"} />}
      title={name()}
      detail={problem() ?? [chat(), where()].join(" · ")}
      bad={!!problem()}
      under={
        <Show when={row().userTitle?.trim() && name() !== row().title}>
          <code class="or-job-command">{row().title}</code>
        </Show>
      }
      onOpen={() => open(props.entry.server, row().sessionID)}
      end={
        <>
          <span class="or-src">
            {row().foregroundProcess
              ? t("openrho.jobs.terminal.runs", { name: row().foregroundProcess! })
              : t("openrho.jobs.terminal.free")}
          </span>
          <Button small kind="plain-danger" onClick={shut}>
            {t("openrho.jobs.terminal.close")}
          </Button>
          <RenameMenu onRename={ask} />
        </>
      }
    />
  )
}

/** The dots that open a row's own menu, in the look of a chat's. */
function RenameMenu(props: { onRename: () => void }) {
  const t = useT()

  return (
    <Menu modal={false} placement="bottom-end">
      <Menu.Trigger class="rb-iconbtn rb-clear" aria-label={t("openrho.more")}>
        <Glyph name="dots" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content>
          <Menu.Item onSelect={() => props.onRename()}>{t("openrho.jobs.rename")}</Menu.Item>
        </Menu.Content>
      </Menu.Portal>
    </Menu>
  )
}

function command(entry: JobEntry) {
  const row = entry.row

  return row.kind === "shell" ? row.command : undefined
}

function JobLine(props: { entry: JobEntry; now: number; open: () => void }) {
  const t = useT()
  const cache = useQueryClient()
  const language = useLanguage()
  const jobs = useJobSource()
  const describe = useJobWords()
  const rename = useRename()
  const duration = createDuration()
  const words = () => describe(props.entry)
  const [state, setState] = createStore<{ confirm: boolean; problem?: string }>({ confirm: false })
  const row = () => props.entry.row

  // The same command in the same chat starts a new job: the name it had is offered again.
  const ask = () =>
    rename(
      words().title,
      t("openrho.jobs.rename.text"),
      async (name) => jobs.names.rename(props.entry.server, row(), name),
      jobs.names.offer(props.entry.server, row()),
    )

  // A script has no words of its own; the command it runs says what it does.
  const inScript = useShell(() => ({
    ctx: props.entry.ctx,
    session:
      row().kind === "codemode" && row().status === "running"
        ? props.entry.ctx.data.session.get(row().sessionID)
        : undefined,
  }))

  // What the job is, as a sign: a helper, or the command it runs, told by what that is for.
  const sign = (): Step | undefined => {
    if (row().kind === "subagent") return "ask"
    const line = command(props.entry) ?? inScript()?.command

    return line ? (commandKind(line)?.kind ?? "run") : undefined
  }

  const stop = async () => {
    if (row().kind === "subagent" && !state.confirm) {
      setState("confirm", true)

      return
    }

    setState({ confirm: false, problem: undefined })
    await props.entry.ctx.sdk.api.experimental.job.cancel({ id: row().id }).then(
      () => cache.invalidateQueries({ queryKey: [props.entry.ctx.sdk.scope, "jobs"], exact: true }),
      (error) => setState("problem", formatServerError(error, language.t)),
    )
  }

  return (
    <>
      <Line
        icon={
          <Show when={sign()} fallback={<span class="or-job-dot" data-status={row().status} />}>
            {(step) => <StepSign step={step()} running={row().status === "running"} size={20} />}
          </Show>
        }
        title={words().title}
        detail={[words().kind, words().chat, words().machine].join(" · ")}
        under={
          <>
            <Show when={command(props.entry) ?? inScript()?.command}>
              {(value) => <code class="or-job-command">{value()}</code>}
            </Show>
            <Show when={words().named && row().kind === "subagent" ? words().first : undefined}>
              {(value) => <code class="or-job-command">{value()}</code>}
            </Show>
          </>
        }
        onOpen={props.open}
        end={
          <>
            <Show when={row().status === "error"}>
              <StateSymbol state="broke-off" />
            </Show>
            <span class="or-src">
              {row().status === "running" && jobWaitsForYou(row(), props.entry.ctx.data)
                ? t("openrho.jobs.waitsForYou")
                : t(`openrho.jobs.status.${row().status}`, { time: duration(props.now - row().time.started) })}
            </span>
            <Show when={row().status === "running"}>
              <Button small kind="plain-danger" onClick={() => void stop()}>
                {t("openrho.jobs.stop")}
              </Button>
            </Show>
            <RenameMenu onRename={ask} />
          </>
        }
      />
      <Show when={state.problem}>
        {(problem) => (
          <p class="or-lead or-bad" role="alert">
            {problem()}
          </p>
        )}
      </Show>
      <Show when={state.confirm}>
        <Sheet title={t("openrho.jobs.stopHelper")} onClose={() => setState("confirm", false)}>
          <p class="or-lead">{t("openrho.jobs.stopHelper.text", { name: words().title })}</p>
          <div class="or-row">
            <Button kind="danger" onClick={() => void stop()}>
              {t("openrho.jobs.stopHelper.confirm")}
            </Button>
            <Button onClick={() => setState("confirm", false)}>{t("openrho.jobs.keepRunning")}</Button>
          </div>
        </Sheet>
      </Show>
    </>
  )
}

function OneJob(props: { entry: JobEntry | undefined; now: number; back: () => void; close: () => void }) {
  const t = useT()
  const language = useLanguage()
  const words = useJobWords()
  const duration = createDuration()
  const open = useOpenChat(() => props.close())
  const copy = useCopy()
  // Keep the last row while a completion update changes the list beneath this page.
  const entry = createMemo((last: JobEntry) => props.entry ?? last, props.entry!)
  const row = () => entry().row
  const session = () => entry().ctx.data.session.get(row().sessionID)

  const inScript = useShell(() => ({
    ctx: entry().ctx,
    session: row().kind === "codemode" && row().status === "running" ? session() : undefined,
  }))

  const shellID = () => {
    const job = row()

    return job.kind === "shell" ? job.shellID : inScript()?.id
  }

  let seen: Awaited<ReturnType<OpenRhoClient["shell"]["output"]>> | null = null

  const output = useQuery(() => ({
    queryKey: [entry().ctx.sdk.scope, "job-output", row().id, shellID()] as const,
    queryFn: ({ signal }: { signal: AbortSignal }) => {
      const id = shellID()

      if (!id) return Promise.resolve(null)

      // A command that ended a moment ago is no longer kept, and the script goes on: that is no fault to show.
      return entry()
        .ctx.sdk.api.shell.output({ id, location: { directory: session()?.location.directory } }, { signal })
        .then(
          (shown) => (seen = shown),
          (error) => {
            if (isShellNotFoundError(error)) return seen
            throw error
          },
        )
    },
    refetchInterval: row().status === "running" && shellID() ? 1_000 : false,
    retry: false,
  }))

  const text = () => output.data?.data.output ?? row().output ?? row().error ?? ""

  let box: HTMLPreElement | undefined
  createEffect(() => {
    text()
    requestAnimationFrame(() => {
      if (box) box.scrollTop = box.scrollHeight
    })
  })

  const openChat = () => {
    const job = row()
    open(entry().server, job.kind === "subagent" ? job.childSessionID : job.sessionID)
  }

  return (
    <Page>
      <Back to={t("openrho.panel.running")} onClick={props.back} />
      <div class="or-head">
        <span class="rb-grow">
          <h2>{words(entry()).title}</h2>
        </span>
        <span class="rb-tag">
          {row().status === "running" && jobWaitsForYou(row(), entry().ctx.data)
            ? t("openrho.jobs.waitsForYou")
            : t(`openrho.jobs.status.${row().status}`, { time: duration(props.now - row().time.started) })}
        </span>
      </div>
      <List tight>
        <Fact name={t("openrho.jobs.kindLabel")} value={words(entry()).kind} />
        <Show when={words(entry()).named}>
          <Fact name={t("openrho.jobs.firstName")} value={words(entry()).first} />
        </Show>
        <Fact name={t("openrho.jobs.chat")} value={words(entry()).chat} />
        <Fact name={t("openrho.jobs.machine")} value={words(entry()).machine} />
        <Fact
          name={t("openrho.jobs.started")}
          value={formatDate(row().time.started, Intl.DateTimeFormat().resolvedOptions().timeZone, language)}
        />
      </List>
      <Show when={row().kind === "shell"}>
        <Section label={t("openrho.jobs.commandLabel")}>
          <pre class="or-diff or-out">
            <code>{command(entry())}</code>
          </pre>
        </Section>
      </Show>
      <Section
        label={t(row().status === "running" ? "openrho.jobs.liveOutput" : "openrho.jobs.output")}
        more={
          <Show when={text()}>
            <Button small onClick={() => void copy.copy(text())}>
              {t("automations.copy")}
            </Button>
          </Show>
        }
      >
        <Show when={!output.isError} fallback={<Failed text={t("openrho.jobs.outputFailed")} />}>
          <Show when={text()} fallback={<p class="or-lead">{t("openrho.jobs.noOutput")}</p>}>
            <pre ref={box} class="or-diff or-out or-job-output" data-scrollable tabindex={0}>
              {text()}
            </pre>
          </Show>
        </Show>
        <Show when={copy.message()}>
          <span class="or-src" role="status">
            {copy.message()}
          </span>
        </Show>
      </Section>
      <div class="or-row">
        <Button onClick={openChat}>{t("openrho.openChat")}</Button>
      </div>
    </Page>
  )
}

function Fact(props: { name: string; value: string }) {
  return (
    <div class="rb-li">
      <small class="or-src">{props.name}</small>
      <span class="rb-grow or-fact">
        <b>{props.value}</b>
      </span>
    </div>
  )
}
