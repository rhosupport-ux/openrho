import type { MountedSession, SessionScreen } from "@openrho/plugin/gui"
import { usePanel } from "@openrho/plugin/gui"
import type { PullRequest } from "@openrho/schema/pull-request"
import { createEffect, createMemo, createResource, createSignal, For, on, Show } from "solid-js"
import { goesTo } from "@/openrho/goes-to"
import { useCommand } from "@/shell/commands/command"
import { showToast } from "@/shell/notifications/toast"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useServerSDK } from "@/runtime/server/client"
import { formatServerError } from "@/runtime/server/errors"
import { arrived } from "../arrived"
import { GitHubSignIn } from "../github-sign-in"
import { Button, Chevron, Failed, Glyph, Line, List, Loading, Page, Section, Tag } from "../kit"
import { type Pull, usePullWords } from "../pull-words"
import { usePulls } from "../pulls"
import { type PushedBranch, usePushed } from "../pushed"
import { type T, useT } from "../use-t"
import { aheadLines, checkTone, checkWords, fillFix, fixWords, inOrder, notPushed } from "./model"
import { createOpenLook } from "./reads"
import "./git-page.css"

type Shown = { pull: Omit<Pull, "repo" | "needsYou">; repo: string; live: string | null }

const GH_URL = "https://cli.github.com"

const TONES = { open: "green", draft: undefined, merged: "violet", closed: "red", live: "green" } as const

const REVIEW_TONES = { approved: "green", waiting: "amber", changes_requested: "red" } as const

/**
 * The Git page beside a chat: the branch it works on, what is not pushed, and every check of its pull requests by
 * name. A failed check opens in place with the end of its log, and Fix It puts the words in the message box.
 */
export function GitPage(props: { session: MountedSession; screen: SessionScreen }) {
  const t = useT()
  const language = useLanguage()
  const panel = usePanel()
  const sdk = useServerSDK()
  const command = useCommand()
  const platform = usePlatform()
  const pulls = usePulls()
  const pushed = usePushed(() => props.session.id)
  const [round, setRound] = createSignal(0)
  const [busy, setBusy] = createSignal(false)
  const [signing, setSigning] = createSignal(false)

  const location = () => ({ directory: props.session.directory })
  // Nothing is asked while the page is closed: a hidden tab keeps its last answer and asks again when it shows.
  const source = () => (panel.visible() ? `${props.session.directory}\n${round()}` : undefined)

  const [info] = createResource(source, () => sdk.api.vcs.get({ location: location() }).then((answer) => answer.data))
  const [base] = createResource(source, () => sdk.api.vcs.base({ location: location() }).then((answer) => answer.data))

  const [status] = createResource(source, () =>
    sdk.api.vcs.status({ location: location() }).then((answer) => answer.data),
  )

  const look = async (now: boolean) => {
    setBusy(true)
    await Promise.allSettled([pulls.look(now), pushed.look()])
    setBusy(false)
  }

  createOpenLook({ look: () => void look(false), open: () => panel.visible() })

  // Another chat routed into the same panel: its branches are another read, while the page stays open.
  createEffect(
    on(
      () => props.session.id,
      () => {
        if (panel.visible()) void look(false)
      },
      { defer: true },
    ),
  )

  const again = () => {
    setRound(round() + 1)
    void look(true)
  }

  const branch = () => arrived(info)?.branch
  const baseName = () => arrived(base)?.name ?? branch()?.default
  const ahead = createMemo(() => aheadLines(t, branch(), baseName()))
  const unpushed = () => notPushed(t, branch())
  const changed = () => arrived(status)?.length

  const branches = createMemo(() =>
    pushed.items().map((item) => ({
      item,
      pull: pulls.found()?.items.find((pull) => pull.url === item.pull?.url) ?? item.pull,
    })),
  )

  const others = createMemo(
    () =>
      pulls
        .found()
        ?.items.filter(
          (pull) =>
            pull.openedBy?.sessionID === props.session.id &&
            !branches().some((branch) => branch.pull?.url === pull.url),
        ) ?? [],
  )

  const shown = createMemo<Shown[]>(() => {
    const here = pushed.here()
    const all = [
      ...(here?.pull ? [{ pull: here.pull, repo: here.repo, live: here.live }] : []),
      ...branches().flatMap((branch) =>
        branch.pull ? [{ pull: branch.pull, repo: branch.item.repo, live: branch.item.live }] : [],
      ),
      ...others().map((pull) => ({ pull, repo: pull.repo, live: null })),
    ]

    // A branch pushed twice can name one pull request twice.
    return all.filter((item, index) => all.findIndex((other) => other.pull.url === item.pull.url) === index)
  })

  const waiting = createMemo(() => branches().filter((branch) => !branch.pull))

  const openPull = (item: PushedBranch) => {
    if (pushed.access() !== "ready" && item.page) return platform.openExternal(item.page)

    void pushed.open(item, false).catch((error) =>
      showToast({
        variant: "error",
        title: t("openrho.pushed.failed"),
        description: formatServerError(error, language.t),
      }),
    )
  }

  return (
    <div data-scrollable class="flex-1 min-h-0 overflow-y-auto">
      <Page>
        <div class="or-row">
          <span class="rb-grow" />
          <Button small busy={busy()} onClick={again}>
            {t("openrho.git.again")}
          </Button>
        </div>

        <Section label={t("openrho.git.branch")}>
          <Show
            when={info.error}
            fallback={
              <Show when={arrived(info)} fallback={<Loading rows={2} />}>
                {(vcs) => (
                  <Show
                    when={vcs().provider}
                    fallback={
                      <Line
                        title={t("openrho.git.notGit")}
                        end={
                          <Button small onClick={() => command.trigger("review.open")}>
                            {t("openrho.pushed.see")}
                          </Button>
                        }
                      />
                    }
                  >
                    <Show
                      when={vcs().branch.current}
                      fallback={
                        <Line
                          title={t("openrho.git.noBranch")}
                          end={
                            <Button small onClick={() => command.trigger("review.open")}>
                              {t("openrho.pushed.see")}
                            </Button>
                          }
                        />
                      }
                    >
                      {(current) => (
                        <List>
                          <Line
                            icon={<Glyph name="git" small />}
                            title={current()}
                            detail={baseName() ? t("openrho.git.base", { base: baseName() ?? "" }) : undefined}
                          />
                          <For each={ahead()}>{(line) => <Line title={line} />}</For>
                          <Show when={changed() !== undefined}>
                            <Line
                              title={t.count("openrho.git.files", changed() ?? 0)}
                              onOpen={() => command.trigger("review.open")}
                              end={<Chevron />}
                            />
                          </Show>
                          <Show when={unpushed()}>{(line) => <Line title={line()} bad />}</Show>
                        </List>
                      )}
                    </Show>
                  </Show>
                )}
              </Show>
            }
          >
            <Failed text={t("openrho.git.vcsFailed")} onRetry={again} />
          </Show>
        </Section>

        <Section label={t("openrho.git.pulls")}>
          <Show
            when={pulls.failed()}
            fallback={
              <Show when={pulls.found()} fallback={<Loading rows={2} />}>
                {(found) => (
                  <>
                    <Show when={found().access === "no_gh"}>
                      <List>
                        <Line
                          title={t("openrho.git.noGh")}
                          end={
                            <Button small kind="primary" onClick={() => platform.openExternal(GH_URL)}>
                              {goesTo(t("openrho.git.getGh"), GH_URL)}
                            </Button>
                          }
                        />
                      </List>
                    </Show>
                    <Show when={found().access === "signed_out"}>
                      <List>
                        <Line
                          title={t("openrho.git.signedOut")}
                          end={
                            <Button small kind="primary" onClick={() => setSigning(true)}>
                              {t("openrho.git.signIn")}
                            </Button>
                          }
                        />
                      </List>
                    </Show>
                    <Show when={pushed.access() === "no_remote"}>
                      <List>
                        <Line title={t("openrho.git.noRemote")} />
                      </List>
                    </Show>
                    <Show when={found().access === "ready"}>
                      <Show
                        when={shown().length}
                        fallback={
                          <Show when={waiting().length === 0 && pushed.access() !== "no_remote"}>
                            <List>
                              <Line title={t("openrho.git.noPulls")} />
                            </List>
                          </Show>
                        }
                      >
                        <For each={shown()}>
                          {(item) => (
                            <PullRow
                              composer={props.screen.composer}
                              live={item.live}
                              pull={item.pull}
                              repo={item.repo}
                              round={round}
                              visible={() => panel.visible()}
                            />
                          )}
                        </For>
                      </Show>
                      <Show when={waiting().length}>
                        <List>
                          <For each={waiting()}>
                            {(branch) => (
                              <Line
                                icon={<Glyph name="git" small />}
                                title={branch.item.branch}
                                detail={t("openrho.pushed.none")}
                                end={
                                  <Button small kind="primary" onClick={() => openPull(branch.item)}>
                                    {t("openrho.git.openPull")}
                                  </Button>
                                }
                              />
                            )}
                          </For>
                        </List>
                      </Show>
                    </Show>
                  </>
                )}
              </Show>
            }
          >
            {(text) => <Failed text={text()} onRetry={again} />}
          </Show>
        </Section>

        <Show when={signing()}>
          <GitHubSignIn
            onClose={() => setSigning(false)}
            onDone={() => {
              setSigning(false)
              again()
            }}
          />
        </Show>
      </Page>
    </div>
  )
}

function PullRow(props: {
  pull: Omit<Pull, "repo" | "needsYou">
  repo: string
  live: string | null
  visible: () => boolean
  round: () => number
  composer: SessionScreen["composer"]
}) {
  const t = useT()
  const sdk = useServerSDK()
  const words = usePullWords()
  const state = () => (props.live === null ? props.pull.state : "live")

  const [checks, checkActions] = createResource(
    () => (props.visible() ? ([props.round(), props.pull.url] as const) : undefined),
    ([, url]) => sdk.api.experimental.github.pullChecks({ url }),
  )

  const found = () => arrived(checks)

  return (
    <div class="or-card or-git-pull">
      <div class="or-head">
        <span class="rb-grow">
          <b>{props.pull.title}</b>
          <small>
            {props.repo} #{props.pull.number}, {words.by(props.pull)}
          </small>
        </span>
        <Tag tone={TONES[state()]}>{t(`openrho.pulls.state.${state()}`)}</Tag>
        <Show when={props.pull.state === "open" && props.pull.review}>
          {(review) => <Tag tone={REVIEW_TONES[review()]}>{t(`openrho.pulls.review.${review()}`)}</Tag>}
        </Show>
      </div>
      <Show
        when={checks.error}
        fallback={
          <Show when={found()} fallback={<Loading rows={2} />}>
            {(answer) => (
              <Show
                when={answer().access === "ready"}
                fallback={
                  <List>
                    <Line title={reasonWords(t, answer().access)} />
                  </List>
                }
              >
                <Show
                  when={answer().items.length}
                  fallback={
                    <List>
                      <Line title={t("openrho.git.noChecks")} />
                    </List>
                  }
                >
                  <List>
                    <For each={inOrder(answer().items)}>
                      {(check) => (
                        <CheckLine
                          check={check}
                          composer={props.composer}
                          round={props.round}
                          url={props.pull.url}
                          visible={props.visible}
                        />
                      )}
                    </For>
                  </List>
                </Show>
              </Show>
            )}
          </Show>
        }
      >
        <Failed text={t("openrho.git.didNotAnswer")} onRetry={() => void checkActions.refetch()} />
      </Show>
    </div>
  )
}

function CheckLine(props: {
  url: string
  check: PullRequest.Check
  visible: () => boolean
  round: () => number
  composer: SessionScreen["composer"]
}) {
  const t = useT()
  const [open, setOpen] = createSignal(false)
  const failed = () => props.check.state === "failed"

  return (
    <>
      <Line
        bad={failed()}
        detail={props.check.workflow}
        end={
          <>
            <Tag tone={checkTone(props.check.state)}>{checkWords(t, props.check.state)}</Tag>
            <Show when={failed() && !open()}>
              <Chevron />
            </Show>
          </>
        }
        onOpen={failed() ? () => setOpen(!open()) : undefined}
        title={props.check.name}
      />
      <Show when={failed() && open()}>
        <CheckLog
          check={props.check}
          composer={props.composer}
          round={props.round}
          url={props.url}
          visible={props.visible}
        />
      </Show>
    </>
  )
}

function CheckLog(props: {
  url: string
  check: PullRequest.Check
  visible: () => boolean
  round: () => number
  composer: SessionScreen["composer"]
}) {
  const t = useT()
  const sdk = useServerSDK()
  const platform = usePlatform()
  const [said, setSaid] = createSignal(false)

  const [log, logActions] = createResource(
    () => (props.visible() && props.check.job ? ([props.round(), props.url, props.check.link] as const) : undefined),
    ([, url, link]) => sdk.api.experimental.github.checkLog({ link: link ?? "", url }),
  )

  const found = () => arrived(log)

  const fix = () => {
    fillFix(props.composer, fixWords(t, props.check))
    setSaid(true)
  }

  return (
    <div class="or-git-log">
      <div class="or-row">
        <Show when={props.check.link}>
          {(link) => (
            <Button small onClick={() => platform.openExternal(link())}>
              {t("openrho.git.check.onGitHub")}
              <Glyph name="out" small />
            </Button>
          )}
        </Show>
        <Button small kind="primary" onClick={fix}>
          {t("openrho.git.check.fix")}
        </Button>
        <Show when={said()}>
          <small class="rb-note">{t("openrho.git.fix.put")}</small>
        </Show>
      </div>
      <Show when={!props.check.job}>
        <p class="rb-note">{t("openrho.git.check.noLog")}</p>
      </Show>
      <Show when={props.check.job}>
        <Show
          when={log.error}
          fallback={
            <Show when={found()} fallback={<Loading rows={2} />}>
              {(answer) => (
                <Show
                  when={answer().access === "ready"}
                  fallback={<p class="rb-note">{reasonWords(t, answer().access)}</p>}
                >
                  <Show when={answer().text} fallback={<p class="rb-note">{t("openrho.git.check.empty")}</p>}>
                    {(text) => (
                      // Why it failed stands at the end.
                      <pre
                        class="or-log"
                        ref={(log) => requestAnimationFrame(() => (log.scrollTop = log.scrollHeight))}
                      >
                        {text()}
                      </pre>
                    )}
                  </Show>
                </Show>
              )}
            </Show>
          }
        >
          <Failed text={t("openrho.git.didNotAnswer")} onRetry={() => void logActions.refetch()} />
        </Show>
      </Show>
    </div>
  )
}

/** What an answer that is not "ready" says, in one line. */
function reasonWords(t: T, access: PullRequest.CheckLog["access"]) {
  if (access === "no_gh") return t("openrho.git.noGh")

  if (access === "signed_out") return t("openrho.git.signedOut")

  if (access === "no_remote") return t("openrho.git.noRemote")

  if (access === "no_log") return t("openrho.git.check.noLog")

  return t("openrho.git.didNotAnswer")
}
