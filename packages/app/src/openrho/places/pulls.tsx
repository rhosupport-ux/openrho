import type { ExperimentalGithubPullOutput } from "@openrho/client/promise"
import { createMemo, createResource, createSignal, For, onCleanup, Show } from "solid-js"
import { Markdown } from "@openrho/session-ui/markdown"
import { goesTo } from "@/openrho/goes-to"
import { relativeTime } from "@/automations/format"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useServerSDK } from "@/runtime/server/client"
import { useData } from "@/runtime/server/current"
import { formatServerError } from "@/runtime/server/errors"
import { showToast } from "@/shell/notifications/toast"
import {
  Back,
  Button,
  Chevron,
  Chips,
  Choose,
  Failed,
  Glyph,
  Hero,
  Line,
  List,
  Loading,
  Page,
  Picture,
  Section,
  Tag,
} from "../kit"
import { answered } from "../answered"
import { takeWhat } from "../go"
import { GitHubSignIn } from "../github-sign-in"
import { type Pull, usePullWords } from "../pull-words"
import { usePulls } from "../pulls"
import { useFolder, useNewChat, useOpenChat } from "../use-folder"
import { useT } from "../use-t"
import builds from "../../../vendor/rhobear-design/parts/place-signs/rb-sign-pulls.svg"

type Detail = ExperimentalGithubPullOutput

type Which = "yours" | "needs" | "merged"

const GH_URL = "https://cli.github.com"

const FIRST_LINES = 400

const TONES = { open: "green", draft: undefined, merged: "violet", closed: "red" } as const

const passes = (which: Which, pull: Pull) => {
  if (which === "needs") return pull.needsYou

  return which === "merged" ? pull.state === "merged" : pull.state !== "merged"
}

/** What the agents opened on GitHub (screens prs, pr, prs-connect, prs-none). */
export function PullsPlace(props: { close: () => void }) {
  const t = useT()
  const platform = usePlatform()
  const pulls = usePulls()
  const start = useNewChat(() => props.close())
  const [which, setWhich] = createSignal<Which>("yours")
  const [repo, setRepo] = createSignal("")
  const [one, setOne] = createSignal(takeWhat())
  const [signing, setSigning] = createSignal(false)

  void pulls.look()

  const items = () => pulls.found()?.items ?? []
  const repos = createMemo(() => [...new Set(items().map((item) => item.repo))].toSorted())
  const rows = createMemo(() => items().filter((item) => passes(which(), item) && (!repo() || item.repo === repo())))
  const needs = () => items().filter((item) => item.needsYou).length

  return (
    <Show
      when={!one()}
      fallback={
        <OnePull
          url={one() ?? ""}
          row={items().find((item) => item.url === one())}
          back={() => setOne(undefined)}
          close={props.close}
        />
      }
    >
      <Page wide>
        <Show
          when={pulls.found()}
          fallback={
            <Show when={pulls.failed()} fallback={<Loading />}>
              {(text) => <Failed text={text()} onRetry={() => void pulls.look(true)} />}
            </Show>
          }
        >
          {(found) => (
            <Show
              when={found().access === "ready"}
              fallback={
                <Hero icon={builds} title={t("openrho.pulls.connect")} text={t("openrho.pulls.connect.text")}>
                  <Show
                    when={found().access === "signed_out"}
                    fallback={
                      <>
                        <Button kind="primary" onClick={() => platform.openExternal(GH_URL)}>
                          {goesTo(t("openrho.pulls.getGh"), GH_URL)}
                        </Button>
                        <Button onClick={() => void pulls.look(true)}>{t("openrho.pulls.again")}</Button>
                      </>
                    }
                  >
                    <Button kind="primary" onClick={() => setSigning(true)}>
                      <Glyph name="git" small />
                      {t("openrho.pulls.signIn")}
                    </Button>
                  </Show>
                </Hero>
              }
            >
              <Show
                when={items().length}
                fallback={
                  <Hero icon={builds} title={t("openrho.pulls.none")} text={t("openrho.pulls.none.text")}>
                    <Button kind="primary" onClick={() => start()}>
                      {t("openrho.agents.newChat")}
                    </Button>
                  </Hero>
                }
              >
                <div class="or-row">
                  <Chips
                    label={t("openrho.pulls.which")}
                    value={which()}
                    onChange={setWhich}
                    options={[
                      { value: "yours", label: t("openrho.pulls.yours") },
                      {
                        value: "needs",
                        label: needs() ? `${t("openrho.pulls.needs")} ${needs()}` : t("openrho.pulls.needs"),
                      },
                      { value: "merged", label: t("openrho.pulls.merged") },
                    ]}
                  />
                  <span class="rb-grow" />
                  <Choose
                    label={t("openrho.pulls.repo")}
                    value={repo()}
                    options={[
                      { value: "", label: t("openrho.pulls.allRepos") },
                      ...repos().map((name) => ({ value: name, label: name })),
                    ]}
                    onChange={setRepo}
                  />
                </div>
                <Show when={rows().length} fallback={<p class="or-lead">{t("openrho.pulls.noneHere")}</p>}>
                  <List>
                    <For each={rows()}>{(row) => <PullLine row={row} open={() => setOne(row.url)} />}</For>
                  </List>
                </Show>
              </Show>
            </Show>
          )}
        </Show>
      </Page>
      <Show when={signing()}>
        <GitHubSignIn
          onClose={() => setSigning(false)}
          onDone={() => {
            setSigning(false)
            void pulls.look(true)
          }}
        />
      </Show>
    </Show>
  )
}

function PullLine(props: { row: Pull; open: () => void }) {
  const t = useT()
  const { by, checks } = usePullWords()

  return (
    <Line
      icon={<Picture src={builds} />}
      title={props.row.title}
      detail={t("openrho.pulls.by", { where: `${props.row.repo} #${props.row.number}`, name: by(props.row) })}
      onOpen={props.open}
      end={
        <>
          <Show when={checks(props.row)}>
            {(now) => <span class={`rb-note or-num ${now().tone}`}>{now().text}</span>}
          </Show>
          <Tag tone={TONES[props.row.state]}>{t(`openrho.pulls.state.${props.row.state}`)}</Tag>
          <Chevron />
        </>
      }
    />
  )
}

function OnePull(props: { url: string; row: Pull | undefined; back: () => void; close: () => void }) {
  const t = useT()
  const language = useLanguage()
  const platform = usePlatform()
  const sdk = useServerSDK()
  const data = useData()
  const { by } = usePullWords()
  const folder = useFolder()
  const open = useOpenChat(() => props.close())
  const [busy, setBusy] = createSignal(false)

  const [found, look] = createResource(
    () => props.url,
    (url) => sdk.api.experimental.github.pull({ url }),
  )

  const row = () => answered(found)?.pull ?? props.row

  const fail = (error: unknown) =>
    showToast({ variant: "error", title: t("common.requestFailed"), description: formatServerError(error, language.t) })

  // A check that runs is looked at again by itself.
  const timer = setInterval(() => {
    if (answered(found)?.tests.some((test) => test.state === "running")) void look.refetch()
  }, 20_000)

  onCleanup(() => clearInterval(timer))

  const broken = () => answered(found)?.tests.filter((test) => test.state === "failed") ?? []

  const fixable = () => {
    const now = row()

    return (
      !!now &&
      (now.state === "open" || now.state === "draft") &&
      (broken().length > 0 || now.review === "changes_requested" || !!answered(found)?.talk.length)
    )
  }

  /** In the chat that opened it, else in a new one; Rho starts at once. */
  const fix = async () => {
    const now = row()

    if (!now || busy()) return
    setBusy(true)

    try {
      const text = [
        t("openrho.pulls.fix.ask", { url: now.url, branch: now.branch }),
        ...broken().map((test) => `- ${[test.name, test.detail, test.url].filter(Boolean).join(": ")}`),
      ].join("\n")

      const known = now.openedBy && data.session.get(now.openedBy.sessionID)?.id
      const directory = folder()

      const id =
        known ??
        (await sdk.api.session.create({ title: now.title, location: directory ? { directory } : undefined })).id

      await sdk.api.session.prompt({ sessionID: id, text })
      open(id)
    } catch (error) {
      fail(error)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Page>
      <Back to={t("openrho.panel.pulls")} onClick={props.back} />
      <Show when={row()} fallback={<Loading rows={3} />}>
        {(now) => (
          <>
            <div class="or-head">
              <span class="rb-grow">
                <h2>{now().title}</h2>
                <small>
                  {t("openrho.pulls.byWhen", {
                    where: `${now().repo} #${now().number}`,
                    name: by(now()),
                    time: relativeTime(Date.parse(now().updatedAt), language),
                  })}
                </small>
              </span>
              <Tag tone={TONES[now().state]}>{t(`openrho.pulls.state.${now().state}`)}</Tag>
            </div>
            <div class="or-row">
              <Show when={fixable()}>
                <Button kind="primary" busy={busy()} onClick={() => void fix()}>
                  {t("openrho.pulls.fix")}
                </Button>
              </Show>
              <Button onClick={() => platform.openExternal(now().url)}>
                {t("openrho.pulls.onGitHub")}
                <Glyph name="out" small />
              </Button>
            </div>
          </>
        )}
      </Show>
      <Show
        when={!found.error}
        fallback={<Failed text={formatServerError(found.error, language.t)} onRetry={() => void look.refetch()} />}
      >
        <Show when={found.latest} fallback={<Loading rows={3} />}>
          {(all) => (
            <>
              <Tests tests={all().tests} />
              <Changed detail={all()} />
              <Talk detail={all()} again={() => void look.refetch()} />
            </>
          )}
        </Show>
      </Show>
    </Page>
  )
}

function Tests(props: { tests: Detail["tests"] }) {
  const t = useT()
  const platform = usePlatform()
  const [all, setAll] = createSignal(false)
  const open = () => props.tests.filter((test) => test.state === "failed" || test.state === "running")
  const passed = () => props.tests.filter((test) => test.state === "passed")

  const line = (test: Detail["tests"][number]) => (
    <div class="rb-li">
      <span class="or-dot" data-state={test.state} />
      <span class="rb-grow or-words">
        <b class="rb-ell">{test.name}</b>
        <Show when={test.detail || test.state !== "passed"}>
          <small>{test.detail ?? t(`openrho.pulls.check.${test.state}`)}</small>
        </Show>
      </span>
      <Show when={test.state === "failed" && test.url}>
        {(url) => (
          <Button small onClick={() => platform.openExternal(url())}>
            {t("openrho.pulls.showMe")}
          </Button>
        )}
      </Show>
    </div>
  )

  return (
    <Show when={open().length + passed().length}>
      <Section label={t("openrho.pulls.checks")}>
        <List>
          <For each={open()}>{line}</For>
          <Show when={passed().length}>
            <Line
              icon={<span class="or-dot" data-state="passed" />}
              title={t("openrho.pulls.passed", { count: passed().length })}
              onOpen={() => setAll(!all())}
              end={<Chevron />}
            />
          </Show>
          <Show when={all()}>
            <For each={passed()}>{line}</For>
          </Show>
        </List>
      </Section>
    </Show>
  )
}

type File = { name: string; lines: { kind: "" | "or-a" | "or-d" | "or-file"; text: string }[] }

/** A git diff as files with only the lines a person reads. */
export function readDiff(diff: string): File[] {
  const files: File[] = []

  for (const line of diff.split("\n")) {
    const head = /^diff --git a\/.* b\/(.*)$/.exec(line)

    if (head) {
      files.push({ name: head[1], lines: [] })
      continue
    }

    const file = files.at(-1)

    if (!file || /^(?:index |--- |\+\+\+ |new file|deleted file|similarity|rename |old mode|new mode|\\ )/.test(line))
      continue

    if (line.startsWith("@@")) {
      if (file.lines.length) file.lines.push({ kind: "or-file", text: "…" })
      continue
    }

    if (!line) continue
    const kind = line[0] === "+" ? "or-a" : line[0] === "-" ? "or-d" : ""
    file.lines.push({ kind, text: kind ? `${line[0]} ${line.slice(1)}` : ` ${line}` })
  }

  return files
}

function Changed(props: { detail: Detail }) {
  const t = useT()
  const platform = usePlatform()
  const files = createMemo(() => readDiff(props.detail.diff))
  const [all, setAll] = createSignal(false)
  const long = () => files().reduce((sum, file) => sum + file.lines.length, 0) > FIRST_LINES

  const shown = createMemo(() => {
    if (all() || !long()) return files()
    let left = FIRST_LINES

    return files().flatMap((file) => {
      if (left <= 0) return []
      const lines = file.lines.slice(0, left)
      left -= lines.length

      return [{ ...file, lines }]
    })
  })

  return (
    <Show when={props.detail.added + props.detail.removed}>
      <Section
        label={
          <>
            {t("openrho.pulls.changed")} <span class="or-num or-ok">+{props.detail.added}</span>{" "}
            <span class="or-num or-bad">-{props.detail.removed}</span>
          </>
        }
      >
        <Show when={files().length}>
          <div class="or-diff">
            <For each={shown()}>
              {(file) => (
                <>
                  <div class="or-file">{file.name}</div>
                  <For each={file.lines}>{(line) => <div class={line.kind}>{line.text}</div>}</For>
                </>
              )}
            </For>
          </div>
        </Show>
        <Show when={(long() && !all()) || props.detail.cut}>
          <div class="or-row">
            <Show when={long() && !all()}>
              <Button small onClick={() => setAll(true)}>
                {t("openrho.pulls.showAll")}
              </Button>
            </Show>
            <Show when={props.detail.cut}>
              <span class="rb-note">{t("openrho.pulls.cut")}</span>
              <Button small onClick={() => platform.openExternal(`${props.detail.pull.url}/files`)}>
                {t("openrho.pulls.onGitHub")}
              </Button>
            </Show>
          </div>
        </Show>
      </Section>
    </Show>
  )
}

function Talk(props: { detail: Detail; again: () => void }) {
  const t = useT()
  const language = useLanguage()
  const sdk = useServerSDK()
  const [text, setText] = createSignal("")
  const [busy, setBusy] = createSignal<"writing" | "sending">()
  const [problem, setProblem] = createSignal<string>()

  const run = async (what: "writing" | "sending", work: () => Promise<void>) => {
    if (busy()) return
    setBusy(what)
    setProblem(undefined)

    try {
      await work()
    } catch (error) {
      setProblem(formatServerError(error, language.t))
    } finally {
      setBusy(undefined)
    }
  }

  // Rho writes into the box; only the person sends, since it goes out in their name.
  const write = () =>
    run("writing", async () => {
      const { pull, text: about, diff, talk } = props.detail

      const answer = await sdk.api.experimental.generate.text({
        prompt: [
          "Write the next comment in this pull request, for its author to send under their own name.",
          "Answer the newest open question. Plain words, short, first person, no greeting. Say only what the change below shows; if it does not show the answer, say that you will look. Reply with the comment only.",
          text().trim() && `What the author wants said: ${text().trim()}`,
          `Title: ${pull.title}`,
          about && `Description:\n${about.slice(0, 4_000)}`,
          `Comments, oldest first:\n${talk
            .map((item) => `${item.author}${item.file ? ` on ${item.file}` : ""}: ${item.text}`)
            .join("\n\n")
            .slice(-12_000)}`,
          `Change:\n${diff.slice(0, 40_000)}`,
        ]
          .filter(Boolean)
          .join("\n\n"),
      })

      setText(answer.text.trim())
    })

  const send = () =>
    run("sending", async () => {
      if (!text().trim()) return
      await sdk.api.experimental.github.comment({ url: props.detail.pull.url, text: text().trim() })
      setText("")
      props.again()
    })

  return (
    <Section label={t("openrho.pulls.talk")}>
      <For each={props.detail.talk}>
        {(item) => (
          <div class="or-card or-said">
            <span class="or-row">
              <span class="rb-avatar rb-round" aria-hidden="true">
                {(item.author[0] ?? "?").toUpperCase()}
              </span>
              <b>{item.author}</b>
              <small>{[relativeTime(Date.parse(item.at), language), item.file].filter(Boolean).join(", ")}</small>
            </span>
            <Markdown text={item.text} />
          </div>
        )}
      </For>
      <div class="or-box">
        <textarea
          rows={1}
          placeholder={t("openrho.pulls.answer")}
          aria-label={t("openrho.pulls.answer")}
          value={text()}
          onInput={(event) => setText(event.currentTarget.value)}
        />
        <div class="or-row">
          <span class="rb-grow or-bad" role="alert">
            {problem()}
          </span>
          <Show when={props.detail.talk.length || text().trim()}>
            <Button small busy={busy() === "writing"} onClick={() => void write()}>
              {t(busy() === "writing" ? "openrho.pulls.writing" : "openrho.pulls.letRho")}
            </Button>
          </Show>
          <Button
            small
            kind="primary"
            disabled={!text().trim()}
            busy={busy() === "sending"}
            onClick={() => void send()}
          >
            {t("openrho.pulls.send")}
          </Button>
        </div>
      </div>
    </Section>
  )
}
