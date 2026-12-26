import { createMemo, createResource, createSignal, For, onCleanup, Show } from "solid-js"
import type { ExperimentalGithubClonesOutput } from "@openrho/client/promise"
import { goesTo } from "@/openrho/goes-to"
import { relativeTime } from "@/automations/format"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useServerSDK } from "@/runtime/server/client"
import { useServer } from "@/runtime/server/current"
import { formatServerError } from "@/runtime/server/errors"
import { GitHubSignIn } from "./github-sign-in"
import { Button, Failed, Find, Glyph, Line, List, Loading, Sheet } from "./kit"
import { homeFolder } from "./use-folder"
import { useT } from "./use-t"

type Clone = ExperimentalGithubClonesOutput[number]

const SHOWN = 60

const GH_URL = "https://cli.github.com"

const nameOf = (url: string) =>
  url
    .trim()
    .replace(/[/\\]+$/, "")
    .replace(/\.git$/, "")
    .split(/[/:\\]/)
    .at(-1) ?? ""

/**
 * The person's repos by name (screen new-github), and the copy that gets one here (new-clone). `onReady` gets the
 * folder: at once for a repo that is already on this computer, else when the copy is done.
 */
export function RepoSheet(props: {
  url?: true
  use: string
  onReady: (directory: string) => void
  onClose: () => void
}) {
  const t = useT()
  const language = useLanguage()
  const platform = usePlatform()
  const github = useServerSDK().api.experimental.github
  const [query, setQuery] = createSignal("")
  const [getting, setGetting] = createSignal<string | undefined>(props.url ? "" : undefined)
  const [signing, setSigning] = createSignal(false)

  const [found, look] = createResource(
    () => !props.url,
    () => github.repos(),
  )

  const rows = createMemo(() => {
    const words = query().trim().toLowerCase()

    return (found.latest?.items ?? []).filter((repo) => repo.name.toLowerCase().includes(words)).slice(0, SHOWN)
  })

  const changed = (repo: { private: boolean; changedAt?: string }) => {
    const time = repo.changedAt && relativeTime(Date.parse(repo.changedAt), language)

    if (!time) return repo.private ? t("openrho.repos.private") : undefined

    return t(repo.private ? "openrho.repos.privateChanged" : "openrho.repos.changed", { time })
  }

  return (
    <Show
      when={getting() === undefined}
      fallback={<CloneSheet url={getting() ?? ""} use={props.use} onReady={props.onReady} onClose={props.onClose} />}
    >
      <Show
        when={!signing()}
        fallback={
          <GitHubSignIn
            onClose={() => setSigning(false)}
            onDone={() => {
              setSigning(false)
              void look.refetch()
            }}
          />
        }
      >
        <Sheet title={t("openrho.repos.title")} onClose={props.onClose}>
          <Show
            when={!found.error}
            fallback={<Failed text={formatServerError(found.error, language.t)} onRetry={() => void look.refetch()} />}
          >
            <Show when={found.latest} fallback={<Loading rows={3} />}>
              {(all) => (
                <Show
                  when={all().access === "ready"}
                  fallback={
                    <>
                      <p>{t("openrho.repos.connect")}</p>
                      <div class="or-row">
                        <Show
                          when={all().access === "signed_out"}
                          fallback={
                            <Button kind="primary" onClick={() => platform.openExternal(GH_URL)}>
                              {goesTo(t("openrho.pulls.getGh"), GH_URL)}
                            </Button>
                          }
                        >
                          <Button kind="primary" onClick={() => setSigning(true)}>
                            <Glyph name="git" small />
                            {t("openrho.pulls.signIn")}
                          </Button>
                        </Show>
                        <Button onClick={() => setGetting("")}>{t("openrho.repos.byAddress")}</Button>
                      </div>
                    </>
                  }
                >
                  <Find label={t("openrho.repos.find")} value={query()} onInput={setQuery} />
                  <div class="or-scroll">
                    <List tight>
                      <For each={rows()} fallback={<p class="rb-pad rb-note">{t("openrho.repos.none")}</p>}>
                        {(repo) => (
                          <Line
                            icon={<Glyph name="git" />}
                            title={repo.name}
                            detail={changed(repo)}
                            onOpen={() => (repo.directory ? props.onReady(repo.directory) : setGetting(repo.url))}
                            end={
                              <Show
                                when={!repo.directory}
                                fallback={<span class="rb-note">{t("openrho.repos.here")}</span>}
                              >
                                <Button small onClick={() => setGetting(repo.url)}>
                                  {t("openrho.repos.get")}
                                </Button>
                              </Show>
                            }
                          />
                        )}
                      </For>
                    </List>
                  </div>
                </Show>
              )}
            </Show>
          </Show>
          <div class="or-row">
            <span class="rb-note rb-grow">
              <Show when={found.latest?.login}>{(name) => t("openrho.repos.as", { name: name() })}</Show>
            </span>
            <Button onClick={props.onClose}>{t("common.cancel")}</Button>
          </div>
        </Sheet>
      </Show>
    </Show>
  )
}

function CloneSheet(props: { url: string; use: string; onReady: (directory: string) => void; onClose: () => void }) {
  const t = useT()
  const language = useLanguage()
  const server = useServer()
  const github = useServerSDK().api.experimental.github
  const home = () => homeFolder(server)
  const slash = () => (home()?.includes("\\") ? "\\" : "/")
  const place = (url: string) => [home(), "Projects", nameOf(url)].filter(Boolean).join(slash())
  const [url, setUrl] = createSignal(props.url)
  // Follows the address until the person writes a folder of their own.
  const [own, setOwn] = createSignal<string>()
  const [now, setNow] = createSignal<Clone>()
  const [problem, setProblem] = createSignal<string>()
  const directory = () => own() ?? (nameOf(url()) ? place(url()) : "")
  let gone = false
  let timer: ReturnType<typeof setTimeout> | undefined

  const watch = async (id: string) => {
    const item = await github.clones().then(
      (list) => list.find((clone) => clone.id === id),
      () => now(),
    )

    if (gone || !item) return
    setNow(item)

    if (item.state === "done") return props.onReady(item.directory)

    if (item.state === "failed") {
      setNow(undefined)

      return setProblem(item.message || t("openrho.repos.failed"))
    }

    timer = setTimeout(() => void watch(id), 400)
  }

  const begin = async () => {
    if (now()) return

    // People paste "github.com/name/repo" too.
    const address = url()
      .trim()
      .replace(/^(?=(?:www\.)?[\w-]+(?:\.[\w-]+)+\/)/, "https://")

    if (!nameOf(address) || !directory().trim()) return

    if (!/^(?:https:\/\/|ssh:\/\/|git@[\w.-]+:)\S+$/.test(address)) return setProblem(t("openrho.repos.notAddress"))
    setProblem(undefined)

    try {
      const started = await github.clone({ url: address, directory: directory().trim() })
      setNow(started)
      void watch(started.id)
    } catch (error) {
      setProblem(formatServerError(error, language.t))
    }
  }

  onCleanup(() => {
    gone = true
    clearTimeout(timer)
  })

  const stop = () => {
    const id = now()?.id

    if (id) void github.stopClone({ id }).catch(() => undefined)
    props.onClose()
  }

  return (
    <Sheet title={t("openrho.repos.clone")} onClose={stop}>
      <div class="or-form">
        <label>
          {t("openrho.repos.address")}
          <input
            class="rb-input"
            value={url()}
            disabled={!!now()}
            placeholder="https://github.com/name/repo"
            spellcheck={false}
            onInput={(event) => {
              setUrl(event.currentTarget.value)
              setProblem(undefined)
            }}
          />
        </label>
        <label>
          {t("openrho.repos.into")}
          <input
            class="rb-input"
            value={directory()}
            disabled={!!now()}
            spellcheck={false}
            onInput={(event) => setOwn(event.currentTarget.value)}
          />
        </label>
      </div>
      <Show when={now()}>
        {(item) => (
          <div role="status">
            <div class="rb-meter">
              <i style={{ width: `${item().percent}%` }} />
            </div>
            <p class="rb-note or-num">{t("openrho.repos.cloning", { percent: item().percent })}</p>
          </div>
        )}
      </Show>
      <Show when={problem()}>
        {(text) => (
          <p class="or-bad" role="alert">
            {text()}
          </p>
        )}
      </Show>
      <div class="or-row">
        <span class="rb-grow" />
        <Button onClick={stop}>{t("common.cancel")}</Button>
        <Button kind="primary" busy={!!now()} disabled={!nameOf(url())} onClick={() => void begin()}>
          {props.use}
        </Button>
      </div>
    </Sheet>
  )
}
