import { createEffect, createMemo, createResource, createSignal, For, onCleanup, Show } from "solid-js"
import { createStore } from "solid-js/store"
import { getFilename } from "@openrho/util/path"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { useServer } from "@/runtime/server/current"
import { formatServerError } from "@/runtime/server/errors"
import { showToast } from "@/shell/notifications/toast"
import { useDirectoryPicker } from "@/workspaces/selection/picker"
import { answered } from "../answered"
import { isChatFolder } from "../chat-side-model"
import {
  Back,
  Button,
  Chevron,
  Failed,
  Find,
  Glyph,
  Hero,
  Line,
  List,
  Loading,
  Menu,
  Page,
  Picture,
  Section,
  Sheet,
  Tag,
  Toggle,
} from "../kit"
import { RepoSheet } from "../repos"
import { useOpenChat } from "../use-folder"
import { useT } from "../use-t"
import files from "../../../vendor/rhobear-design/parts/place-signs/rb-sign-memory.svg"

/** A folder's name as a person knows it. A chat's own folder is ours, not theirs: its name is never said. */
const placeName = (project: string) => (isChatFolder(project) ? "" : getFilename(project))

type Memory = ReturnType<typeof useServerSDK>["api"]["experimental"]["memory"]

type Found = Awaited<ReturnType<Memory["search"]>>["data"][number]

type Folder = Awaited<ReturnType<Memory["folders"]>>["data"][number]

/** Words a person is changing, and the last thing said that stood before them when they began. */
type Draft = { text: string; seen: number }

/** What Rho looks back at: old chats and added folders (screens memory, mem-one, mem-none, mem-off). */
export function MemoryPlace(props: { close: () => void }) {
  const t = useT()
  const language = useLanguage()
  const server = useServer()
  const memory = useServerSDK().api.experimental.memory
  const harness = useServerSDK().api.experimental.harness
  const pick = useDirectoryPicker()
  const [query, setQuery] = createSignal("")
  // Waits for the typing to pause, so a word is one search.
  const [asked, setAsked] = createSignal("")
  const [one, setOne] = createSignal<Found>()
  const [erase, setErase] = createSignal(false)
  const [repos, setRepos] = createSignal(false)
  // What they are about to delete: one note, or all of its place.
  const [ask, setAsk] = createSignal<{ row: Found; around: boolean }>()
  // Words a person began to change stay with their note, also while they look at another one or search.
  const [drafts, setDrafts] = createStore<Record<string, Draft | undefined>>({})

  createEffect(() => {
    const text = query().trim()
    const timer = setTimeout(() => setAsked(text), text ? 150 : 0)
    onCleanup(() => clearTimeout(timer))
  })

  const [status, setStatus] = createResource(() => memory.get().then((value) => value.data))

  const [found, setFound] = createResource(asked, (text) =>
    memory.search({ query: text || undefined, limit: text ? 30 : 25 }).then((value) => value.data),
  )

  const [folders, setFolders] = createResource(() => memory.folders().then((value) => value.data))

  // A folder that is being read moves its bar; nothing is asked while none is.
  createEffect(() => {
    if (!answered(folders)?.some((folder) => folder.state === "reading")) return

    const timer = setInterval(
      () =>
        void memory.folders().then(
          (value) => setFolders.mutate(value.data),
          () => undefined,
        ),
      1_000,
    )

    onCleanup(() => clearInterval(timer))
  })

  const fail = (error: unknown) =>
    showToast({ variant: "error", title: t("common.requestFailed"), description: formatServerError(error, language.t) })

  const turn = (enabled: boolean) => {
    const before = status.latest

    if (before) setStatus.mutate({ ...before, enabled })
    void memory.update({ enabled }).then(
      (value) => {
        setStatus.mutate(value.data)
        void setFound.refetch()
      },
      (error) => {
        setStatus.mutate(before)
        fail(error)
      },
    )
  }

  // Claude Code and Codex chats that are taken in by themselves.
  const [chats, setChats] = createResource(() => harness.intake({}))
  const [looking, setLooking] = createSignal(false)
  const taking = () => !!answered(chats)?.agreed && !!answered(chats)?.on

  const take = (run: () => ReturnType<typeof harness.intake>) => {
    setLooking(true)
    void run()
      .then((value) => {
        setChats.mutate(value)
        void setFound.refetch()
      }, fail)
      .finally(() => setLooking(false))
  }

  // Switched on by someone who never said yes: this is the yes, so what is there comes over now.
  const bring = (on: boolean) =>
    take(async () => {
      if (on && !answered(chats)?.agreed) {
        await harness.import({})
        await harness.offer({ outcome: "imported" })
      }

      return harness.intake({ on, look: on })
    })

  const add = (path: string) => void memory.addFolder({ path }).then((value) => setFolders.mutate(value.data), fail)

  const choose = () =>
    pick({
      server: server.conn,
      title: t("openrho.memory.addFolder"),
      onSelect: (result) => {
        const path = Array.isArray(result) ? result[0] : result

        if (path) add(path)
      },
    })

  const remove = (path: string) =>
    void memory.removeFolder({ path }).then((value) => {
      setFolders.mutate(value.data)
      void setFound.refetch()
    }, fail)

  // The chosen note; until one is picked, the newest stands beside the list.
  const shown = () => one() ?? answered(found)?.[0]

  const forget = (note: string, around: boolean) =>
    void memory.forgetEntry({ note, around: around ? "true" : undefined }).then(() => {
      setOne(undefined)
      void setFound.refetch()
      void setFolders.refetch()
    }, fail)

  // What the note says now; nothing when it could not be saved.
  const rewrite = (note: string, draft: Draft) =>
    memory.editEntry({ note, ...draft }).then(
      (value) => {
        void setFound.refetch()

        return value.data
      },
      (error) => void fail(error),
    )

  const forgetAll = () => {
    setErase(false)
    void memory.forgetEverything().then((value) => {
      setStatus.mutate(value.data)
      void setFound.refetch()
      void setFolders.refetch()
    }, fail)
  }

  const nothing = () => !asked() && answered(found)?.length === 0 && answered(folders)?.length === 0

  const addButton = (primary?: boolean) => (
    <Button kind={primary ? "primary" : undefined} onClick={choose}>
      {t("openrho.memory.addFolder")}
    </Button>
  )

  return (
    <>
      <Page wide>
        <Show
          when={!status.error}
          fallback={<Failed text={t("openrho.memory.failed")} onRetry={() => void setStatus.refetch()} />}
        >
          <Show when={status.latest} fallback={<Loading rows={3} />}>
            {(now) => (
              <>
                <List>
                  <Line
                    icon={<Picture src={files} />}
                    title={t("openrho.panel.memory")}
                    detail={t("openrho.memory.about")}
                    end={<Toggle on={now().enabled} label={t("openrho.panel.memory")} onChange={turn} />}
                  />
                  <Show when={now().enabled && answered(chats)}>
                    <Line
                      title={t("openrho.memory.chats")}
                      detail={
                        looking()
                          ? t("openrho.memory.chats.looking")
                          : answered(chats)?.taken
                            ? t("openrho.memory.chats.taken", { count: answered(chats)!.taken })
                            : taking()
                              ? t("openrho.memory.chats.about")
                              : answered(chats)?.agreed
                                ? t("openrho.memory.chats.off")
                                : t("openrho.memory.chats.first")
                      }
                      end={
                        <>
                          <Show when={taking()}>
                            <Button small busy={looking()} onClick={() => take(() => harness.intake({ look: true }))}>
                              {t("openrho.memory.chats.look")}
                            </Button>
                          </Show>
                          <Toggle
                            on={taking()}
                            disabled={looking()}
                            label={t("openrho.memory.chats")}
                            onChange={bring}
                          />
                        </>
                      }
                    />
                  </Show>
                </List>
                <Show
                  when={now().enabled}
                  fallback={
                    <Hero icon={files} title={t("openrho.memory.off")} text={t("openrho.memory.off.text")}>
                      <Button kind="primary" onClick={() => turn(true)}>
                        {t("openrho.memory.turnOn")}
                      </Button>
                      <Button kind="danger" onClick={() => setErase(true)}>
                        {t("openrho.memory.erase")}
                      </Button>
                    </Hero>
                  }
                >
                  <Show
                    when={!nothing()}
                    fallback={
                      <Hero icon={files} title={t("openrho.memory.none")} text={t("openrho.memory.none.text")}>
                        {addButton(true)}
                      </Hero>
                    }
                  >
                    <div class="or-memory">
                      <div class="or-mem" data-picked={one() ? "" : undefined}>
                        <div class="or-mem-list">
                          <Find label={t("openrho.memory.find")} value={query()} onInput={setQuery} />
                          <Show
                            when={!found.error}
                            fallback={
                              <Failed text={t("openrho.memory.failed")} onRetry={() => void setFound.refetch()} />
                            }
                          >
                            <Show when={found.latest} fallback={<Loading rows={3} />}>
                              {(rows) => (
                                <Section
                                  label={
                                    asked()
                                      ? rows().length
                                        ? t.count("openrho.memory.found", rows().length)
                                        : t("openrho.memory.found.none")
                                      : t("openrho.memory.latest")
                                  }
                                >
                                  <Show when={rows().length}>
                                    <List>
                                      <For each={rows()}>
                                        {(row) => (
                                          <FoundLine
                                            row={row}
                                            picked={shown()?.note === row.note}
                                            open={() => setOne(row)}
                                          />
                                        )}
                                      </For>
                                    </List>
                                  </Show>
                                </Section>
                              )}
                            </Show>
                          </Show>
                          <Section label={t("openrho.memory.folders")}>
                            <Show when={folders.error}>
                              <Failed text={t("openrho.memory.failed")} onRetry={() => void setFolders.refetch()} />
                            </Show>
                            <List>
                              <For each={answered(folders) ?? []}>
                                {(folder) => (
                                  <FolderLine
                                    folder={folder}
                                    again={() => add(folder.path)}
                                    remove={() => remove(folder.path)}
                                  />
                                )}
                              </For>
                              <Line
                                icon={<Glyph name="plus" />}
                                title={t("openrho.memory.addFolder")}
                                onOpen={choose}
                              />
                              <Line
                                icon={<Glyph name="git" />}
                                title={t("openrho.memory.addRepo")}
                                onOpen={() => setRepos(true)}
                              />
                            </List>
                          </Section>
                        </div>
                        <div class="or-mem-note">
                          <Show when={shown()?.note} keyed>
                            {(_) => (
                              <Entry
                                found={shown()}
                                draft={drafts[shown()?.note ?? ""]}
                                write={(row, draft) => setDrafts(row.note, draft)}
                                edit={(row, draft) => {
                                  setOne(row)
                                  setDrafts(row.note, draft)
                                }}
                                back={() => setOne(undefined)}
                                rewrite={rewrite}
                                remove={(around) => {
                                  const row = shown()

                                  if (row) setAsk({ row, around })
                                }}
                                close={props.close}
                              />
                            )}
                          </Show>
                        </div>
                      </div>
                    </div>
                  </Show>
                </Show>
              </>
            )}
          </Show>
        </Show>
      </Page>
      <Show when={repos()}>
        <RepoSheet
          use={t("openrho.memory.readIt")}
          onClose={() => setRepos(false)}
          onReady={(directory) => {
            setRepos(false)
            add(directory)
          }}
        />
      </Show>
      <Show when={ask()}>
        {(what) => (
          <Sheet
            title={
              what().around
                ? t("openrho.memory.delete.around", { place: placeName(what().row.project) || t("openrho.memory.thisChat") })
                : t("openrho.memory.delete.title")
            }
            onClose={() => setAsk(undefined)}
          >
            <p>
              {t(
                what().row.kind === "chat"
                  ? what().around
                    ? "openrho.memory.delete.chats"
                    : "openrho.memory.delete.chat"
                  : what().around
                    ? "openrho.memory.delete.folder"
                    : "openrho.memory.delete.file",
              )}
            </p>
            <div class="or-row">
              <Button onClick={() => setAsk(undefined)}>{t("common.cancel")}</Button>
              <Button
                kind="danger"
                onClick={() => {
                  const { row, around } = what()
                  setAsk(undefined)
                  forget(row.note, around)
                }}
              >
                {t("common.delete")}
              </Button>
            </div>
          </Sheet>
        )}
      </Show>
      <Show when={erase()}>
        <Sheet title={t("openrho.memory.erase.title")} onClose={() => setErase(false)}>
          <p>{t("openrho.memory.erase.text")}</p>
          <div class="or-row">
            <Button onClick={() => setErase(false)}>{t("common.cancel")}</Button>
            <Button kind="danger" onClick={forgetAll}>
              {t("openrho.memory.erase")}
            </Button>
          </div>
        </Sheet>
      </Show>
    </>
  )
}

/** An excerpt without the engine's marks for what was found and which tools ran. */
const plain = (text: string) =>
  text
    .replace(/<<|>>/g, "")
    .replace(/(?<=^|\s)Tool: \S+/g, "")
    .replace(/\s+/g, " ")
    .trim()

/** The turns in an excerpt: who said what. */
const turns = (excerpt: string) =>
  excerpt.split(/(?<=^|\s)(?=(?:User|Assistant): )/).flatMap((part) => {
    const [, who, text] = /^(User|Assistant): ([\s\S]*)$/.exec(part) ?? [undefined, undefined, part]

    return plain(text) ? [{ who, text: plain(text), hit: part.includes("<<") }] : []
  })

/** A chat that has no title yet goes by the person's first words. */
const name = (row: Found) => {
  if (row.title) return row.title
  const words = (turns(row.excerpt).find((turn) => turn.who !== "Assistant")?.text ?? "").split(" ")

  return words.slice(0, 8).join(" ") + (words.length > 8 ? "…" : "")
}

/** The passage that was found, else what was answered. Nothing when it would only say the name again. */
const quote = (row: Found) => {
  const said = turns(row.excerpt)
  const text = (said.find((turn) => turn.hit) ?? said.find((turn) => turn.who === "Assistant") ?? said[0])?.text

  return text && text !== name(row) ? `“${text}”` : ""
}

function FoundLine(props: { row: Found; picked: boolean; open: () => void }) {
  const t = useT()
  const language = useLanguage()
  const day = () => new Date(props.row.at).toLocaleDateString(language.intl(), { day: "numeric", month: "long" })
  const chat = () => props.row.kind === "chat"

  return (
    <Line
      icon={<Glyph name={chat() ? "clock" : "folder"} />}
      title={name(props.row) || t("openrho.untitled")}
      detail={
        // The quote gives way, never the date or the folder.
        <span class="or-quote">
          <Show when={!chat() && placeName(props.row.project)}>{(place) => <b>{place()},</b>}</Show>
          <span>{quote(props.row)}</span>
          <Show when={chat()}>
            <b>{[day(), placeName(props.row.project)].filter(Boolean).join(", ")}</b>
          </Show>
        </span>
      }
      onOpen={props.open}
      picked={props.picked}
      end={<Chevron />}
    />
  )
}

function FolderLine(props: { folder: Folder; again: () => void; remove: () => void }) {
  const t = useT()
  const language = useLanguage()
  const count = (value: number) => value.toLocaleString(language.intl())
  const reading = () => props.folder.state === "reading"
  const broken = () => props.folder.state === "missing" || props.folder.state === "failed"

  const detail = () => {
    if (reading())
      return t("openrho.memory.reading", { done: count(props.folder.done), files: count(props.folder.files) })

    if (props.folder.state === "missing") return t("openrho.memory.missing", { path: props.folder.path })

    if (props.folder.state === "failed") return t("openrho.memory.unread", { path: props.folder.path })

    return props.folder.path
  }

  return (
    <Line
      icon={<Glyph name={props.folder.repo ? "git" : "folder"} />}
      title={props.folder.name}
      detail={detail()}
      under={
        <Show when={reading()}>
          <span class="rb-meter or-meter" aria-hidden="true">
            <i
              style={{
                width: `${props.folder.files ? Math.min(100, (props.folder.done / props.folder.files) * 100) : 0}%`,
              }}
            />
          </span>
        </Show>
      }
      end={
        <Show
          when={!reading()}
          fallback={
            <button type="button" class="or-act" aria-label={t("openrho.memory.stop")} onClick={() => props.remove()}>
              <Glyph name="x" small />
            </button>
          }
        >
          <Show
            when={!broken()}
            fallback={
              <Button small onClick={props.again}>
                {t("openrho.panel.retry")}
              </Button>
            }
          >
            <span class="rb-note or-num">{t.count("openrho.memory.files", props.folder.files)}</span>
            <Tag tone="green">{t("openrho.memory.ready")}</Tag>
          </Show>
          <Menu
            label={t("openrho.more")}
            items={[
              ...(broken() ? [] : [{ label: t("openrho.memory.again"), run: () => props.again() }]),
              { label: t("openrho.memory.remove"), danger: true, run: () => props.remove() },
            ]}
          />
        </Show>
      }
    />
  )
}

/** What was said, one part per turn: without the names of the tools, and a long turn whole again. */
const said = (parts: readonly { role: string; text: string }[]) => {
  const turns: { role: string; text: string }[] = []

  parts.forEach((part, index) => {
    const before = parts[index - 1]

    // The engine keeps a turn in pieces of 1200 characters.
    if (before?.role === part.role && Array.from(before.text).length >= 1200) turns.at(-1)!.text += part.text
    else turns.push({ role: part.role, text: part.text })
  })

  return turns.flatMap((turn) => {
    const text = turn.text.replace(/^Tool: \S+$/gm, "").trim()

    return text ? [{ role: turn.role, text }] : []
  })
}

function Entry(props: {
  found: Found | undefined
  back: () => void
  draft: Draft | undefined
  /** Begins to change it, which also keeps it open. */
  edit: (row: Found, draft: Draft) => void
  write: (row: Found, draft: Draft | undefined) => void
  rewrite: (note: string, draft: Draft) => Promise<Awaited<ReturnType<Memory["editEntry"]>>["data"] | void>
  remove: (around: boolean) => void
  close: () => void
}) {
  const t = useT()
  const language = useLanguage()
  const memory = useServerSDK().api.experimental.memory
  const open = useOpenChat(() => props.close())
  const row = createMemo((last: Found) => props.found ?? last, props.found!)
  const [saving, setSaving] = createSignal(false)

  const [entry, { mutate, refetch }] = createResource(
    () => row().note,
    (note) => memory.entry({ note }).then((value) => value.data),
  )

  const chat = () => row().kind === "chat"
  const place = () => placeName(row().project)
  const parts = createMemo(() => said(answered(entry)?.parts ?? []))

  const speaker = (role: string) => {
    if (role === "user") return t("openrho.memory.you")

    if (role === "assistant") return t("openrho.agent.rho")

    return undefined
  }

  const was = () =>
    parts()
      .map((part) => [speaker(part.role), part.text].filter(Boolean).join(": "))
      .join("\n\n")

  const when = () => {
    const at = answered(entry)?.at

    return at ? new Date(at).toLocaleString(language.intl(), { dateStyle: "long", timeStyle: "short" }) : ""
  }

  const save = () => {
    const draft = props.draft
    // The one that is being saved, also when another one is picked meanwhile.
    const mine = row()

    if (!draft?.text.trim() || saving()) return

    setSaving(true)
    void props
      .rewrite(mine.note, draft)
      .then((saved) => {
        if (!saved) return

        mutate(saved)
        props.write(mine, undefined)
      })
      .finally(() => setSaving(false))
  }

  return (
    <>
      <Back to={t("openrho.panel.memory")} onClick={props.back} />
      <h2>{name(row()) || t("openrho.untitled")}</h2>
      <Show when={!entry.error} fallback={<Failed text={t("openrho.memory.failed")} onRetry={() => void refetch()} />}>
        <Show when={answered(entry)} fallback={<Loading rows={2} />}>
          {(whole) => (
            <>
              <small class="or-lead">
                {place()
                  ? t("openrho.memory.savedIn", { when: when(), place: place() })
                  : t("openrho.memory.saved", { when: when() })}
              </small>
              <Show
                when={props.draft === undefined}
                fallback={
                  <div class="or-form">
                    <textarea
                      class="rb-input or-mem-text"
                      aria-label={t("openrho.memory.edit")}
                      value={props.draft?.text}
                      readOnly={saving()}
                      onInput={(event) =>
                        props.draft && props.write(row(), { ...props.draft, text: event.currentTarget.value })
                      }
                    />
                    <small class="or-lead">{t("openrho.memory.edit.note")}</small>
                    <div class="or-row">
                      <Button kind="primary" busy={saving()} disabled={!props.draft?.text.trim()} onClick={save}>
                        {t("common.save")}
                      </Button>
                      <Button disabled={saving()} onClick={() => props.write(row(), undefined)}>
                        {t("common.cancel")}
                      </Button>
                    </div>
                  </div>
                }
              >
                <div class="or-card or-parts">
                  <For each={parts()}>
                    {(part) => (
                      <div>
                        <Show when={speaker(part.role)}>{(who) => <small>{who()}</small>}</Show>
                        <p>{part.text}</p>
                      </div>
                    )}
                  </For>
                </div>
                <div class="or-row">
                  <Show when={chat()}>
                    <Button onClick={() => props.edit(row(), { text: was(), seen: whole().seen ?? whole().at })}>
                      {t("openrho.memory.edit")}
                    </Button>
                  </Show>
                  <Show when={whole().sessionID}>
                    {(id) => <Button onClick={() => open(id())}>{t("openrho.openChat")}</Button>}
                  </Show>
                  <Button kind="danger" onClick={() => props.remove(false)}>
                    {t("common.delete")}
                  </Button>
                  <span class="rb-grow" />
                  <Show when={row().project}>
                    <Button kind="plain-danger" onClick={() => props.remove(true)}>
                      {t("openrho.memory.forgetAll", { place: place() || t("openrho.memory.thisChat") })}
                    </Button>
                  </Show>
                </div>
              </Show>
            </>
          )}
        </Show>
      </Show>
    </>
  )
}
