import { createEffect, createMemo, createSignal, For, on, Show } from "solid-js"
import { useCommand } from "@/shell/commands/command"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { formatServerError } from "@/runtime/server/errors"
import { showToast } from "@/shell/notifications/toast"
import builds from "../../vendor/rhobear-design/parts/place-signs/rb-sign-pulls.svg"
import { goTo } from "./go"
import { Button, Chevron, Glyph, Picture, Tag } from "./kit"
import { type Pull, usePullWords } from "./pull-words"
import { usePulls } from "./pulls"
import { type PushedBranch, usePushed } from "./pushed"
import { useT } from "./use-t"

/** Under the last answer of a chat: the branches its agent pushed and the pull requests opened from it. */
export function ChatPulls(props: { sessionID: string; working: boolean }) {
  const pulls = usePulls()
  const pushed = usePushed(() => props.sessionID)

  // The list of all pull requests may be newer than what this chat's branch last heard.
  const branches = createMemo(() =>
    pushed.items().map((item) => ({
      ...item,
      pull: pulls.found()?.items.find((pull) => pull.url === item.pull?.url) ?? item.pull,
    })),
  )

  const others = createMemo(
    () =>
      pulls
        .found()
        ?.items.filter(
          (item) =>
            item.openedBy?.sessionID === props.sessionID && !branches().some((branch) => branch.pull?.url === item.url),
        ) ?? [],
  )

  const waiting = () => branches().filter((item) => !item.pull)

  const opened = () => [
    ...branches().flatMap((item) => (item.pull ? [{ pull: item.pull, repo: item.repo, live: item.live }] : [])),
    ...others().map((pull) => ({ pull, repo: pull.repo, live: null })),
  ]

  createEffect(
    on(
      () => [props.sessionID, props.working] as const,
      ([, working]) => {
        if (working || !props.sessionID) return
        void pulls.look()
        void pushed.look()
      },
    ),
  )

  return (
    <Show when={!props.working}>
      <For each={opened().map((item) => item.pull.url)}>
        {(url) => (
          <Show when={opened().find((item) => item.pull.url === url)}>
            {(item) => <PullCard pull={item().pull} repo={item().repo} live={item().live} />}
          </Show>
        )}
      </For>
      <For each={waiting().map((item) => `${item.repo}\n${item.branch}`)}>
        {(key) => (
          <Show when={waiting().find((item) => `${item.repo}\n${item.branch}` === key)}>
            {(item) => <BranchCard item={item()} access={pushed.access()} onOpen={pushed.open} />}
          </Show>
        )}
      </For>
    </Show>
  )
}

function PullCard(props: { pull: Omit<Pull, "repo" | "needsYou">; repo: string; live: string | null }) {
  const t = useT()
  const words = usePullWords()
  const state = () => (props.live === null ? props.pull.state : "live")
  const tones = { open: undefined, draft: undefined, closed: "red", merged: "violet", live: "green" } as const
  const checks = () => (["open", "draft"].includes(props.pull.state) ? words.checks(props.pull) : undefined)

  return (
    <button type="button" class="rb-app or-chat-pull" onClick={() => goTo("pulls", props.pull.url)}>
      <Picture src={builds} />
      <span class="rb-grow">
        <b class="rb-ell">{props.pull.title}</b>
        <small class="rb-ell">
          {t("openrho.pulls.by", { where: `${props.repo} #${props.pull.number}`, name: words.by(props.pull) })}
        </small>
        <span class="or-chat-pull-signs">
          <Tag tone={tones[state()]}>{t(`openrho.pulls.state.${state()}`)}</Tag>
          <Show when={checks()}>
            {(found) => (
              <Tag tone={found().tone === "or-bad" ? "red" : found().tone === "or-ok" ? "green" : "amber"}>
                {found().text}
              </Tag>
            )}
          </Show>
          <Show when={props.pull.state === "open" && props.pull.review}>
            {(review) => (
              <Tag tone={review() === "approved" ? "green" : review() === "waiting" ? "amber" : "red"}>
                {t(`openrho.pulls.review.${review()}`)}
              </Tag>
            )}
          </Show>
        </span>
      </span>
      <Chevron />
    </button>
  )
}

function BranchCard(props: {
  item: PushedBranch
  access: string | undefined
  onOpen: (item: PushedBranch, draft: boolean) => Promise<void>
}) {
  const t = useT()
  const language = useLanguage()
  const platform = usePlatform()
  const command = useCommand()
  const [busy, setBusy] = createSignal(false)
  const direct = () => !props.item.base || props.item.base === props.item.branch

  const open = async (draft: boolean) => {
    // Without a signed-in `gh` GitHub's own page opens it.
    if (props.access !== "ready") return platform.openExternal(props.item.page!)
    setBusy(true)
    await props
      .onOpen(props.item, draft)
      .catch((error: unknown) =>
        showToast({
          variant: "error",
          title: t("openrho.pushed.failed"),
          description: formatServerError(error, language.t),
        }),
      )
      .finally(() => setBusy(false))
  }

  return (
    <div class="rb-app or-chat-pull or-chat-branch" data-component="openrho-pushed">
      <span class="or-chat-branch-sign">
        <Glyph name="branch" />
      </span>
      <span class="rb-grow">
        <b class="rb-ell">{props.item.branch}</b>
        <small class="rb-ell">
          {props.item.repo}
          <Show when={props.item.files}>
            {", "}
            {t.count("openrho.pushed.files", props.item.files)} <i class="or-plus">+{props.item.additions}</i>{" "}
            <i class="or-minus">-{props.item.deletions}</i>
          </Show>
        </small>
        <small>{t(direct() ? "openrho.pushed.direct" : "openrho.pushed.none", { branch: props.item.branch })}</small>
      </span>
      <span class="or-chat-branch-do">
        <Button
          small
          onClick={() => (props.item.page ? platform.openExternal(props.item.page) : command.trigger("review.toggle"))}
        >
          {t("openrho.pushed.see")}
        </Button>
        <Show when={props.item.page && !direct()}>
          <Show when={props.access === "ready"}>
            <Button small disabled={busy()} onClick={() => void open(true)}>
              {t("openrho.pushed.draft")}
            </Button>
          </Show>
          <Button small kind="primary" busy={busy()} disabled={busy()} onClick={() => void open(false)}>
            {t("openrho.pushed.open")}
          </Button>
        </Show>
      </span>
    </div>
  )
}
