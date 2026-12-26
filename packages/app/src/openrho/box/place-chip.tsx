import { For, Show } from "solid-js"
import { createStore } from "solid-js/store"
import { Portal } from "solid-js/web"
import type { PromptProjectController, PromptServer } from "@/new-session/project/selector"
import { useServer } from "@/runtime/server/current"
import { ServerConnection } from "@/runtime/server/registry"
import { Glyph } from "../kit"
import { placeName } from "../place"
import { RepoSheet } from "../repos"
import { usePlaceWords } from "../use-place"
import { useT } from "../use-t"
import { PopLabel, PopPill, PopRow } from "./pop"

const RECENT = 6

/**
 * Where a new chat will run, as the first pill of the message box: the folder, and the computer when there is more than
 * one. Its list is every way to another place.
 */
export function PlaceChip(props: {
  project: PromptProjectController
  /** The folder the chat will start in. */
  directory: string
  /** That folder is not there any more. */
  gone: boolean
  select: (directory: string) => void
  onClose: () => void
}) {
  const t = useT()
  const server = useServer()
  const words = usePlaceWords()

  const [store, setStore] = createStore<{ repos?: "github" | "url"; typed: string; notThere: boolean }>({
    typed: "",
    notThere: false,
  })

  // Only computers that answered: a failed one has no folders or models to offer.
  const choices = () => props.project.servers()
  const currentKey = () => ServerConnection.key(server.conn)
  const known = () => props.project.projects().map((project) => project.worktree)

  const label = () => {
    if (!props.directory) return t("openrho.where.pick")

    if (props.project.noFolder() && !words.home(server, props.directory)) return t("openrho.where.none")

    return words.label({ server, directory: props.directory, known: known(), several: choices().length > 1 })
  }

  /** The first folder of that computer, else its folder picker: either way the folders and models become its own. */
  const pickComputer = (choice: PromptServer) => {
    const project = props.project.projects().find((item) => item.server?.key === choice.key)

    if (project) return props.project.select(project)
    props.project.add(choice.key)
  }

  /** A path the person typed or pasted. Only a folder that is there is taken. */
  const go = async (close: () => void) => {
    // "Copy as path" on Windows puts quotes around it.
    const home = server.ctx.sync.data.path.home

    const directory = store.typed
      .trim()
      .replace(/^["']|["']$/g, "")
      .replace(/^~(?=$|[/\\])/, home)

    if (!directory) return

    const there = await server.ctx.sdk.api.file.list({ location: { directory }, path: directory }).then(
      () => true,
      // Missing, a file, or closed to us: none of these is a folder a chat can start in.
      () => false,
    )

    if (!there) return setStore("notThere", true)

    setStore("typed", "")
    close()
    props.select(directory)
  }

  return (
    <>
      <PopPill
        name="folder"
        width={340}
        class="or-place-chip"
        label={t("openrho.where.start")}
        onClose={props.onClose}
        onOpen={() => setStore("notThere", false)}
        pill={
          <>
            <Glyph name="folder" small />
            <span classList={{ "or-place-gone": props.gone }}>{label()}</span>
            <Glyph name="down" small />
          </>
        }
        menu={(close) => (
          <>
            <PopLabel>{t("openrho.where.start")}</PopLabel>
            <For each={props.project.projects().slice(0, RECENT)}>
              {(project) => (
                <PopRow
                  icon={<Glyph name="folder" />}
                  title={project.name || placeName(project.worktree, known())}
                  detail={project.worktree}
                  on={props.project.isSelected(project)}
                  onPick={() => {
                    props.project.select(project)
                    close()
                  }}
                />
              )}
            </For>
            <hr />
            <PopRow
              icon={<Glyph name="folder" />}
              title={t("openrho.where.browse")}
              detail={t("openrho.where.another.text")}
              end={<Glyph name="right" small />}
              onPick={() => {
                close()
                props.project.add()
              }}
            />
            <label class="or-find">
              <Glyph name="folder" small />
              <input
                type="text"
                data-own-enter
                placeholder={t("openrho.where.type")}
                aria-label={t("openrho.where.type")}
                value={store.typed}
                spellcheck={false}
                autocomplete="off"
                onInput={(event) => setStore({ typed: event.currentTarget.value, notThere: false })}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" || event.isComposing) return
                  event.preventDefault()
                  void go(close)
                }}
              />
            </label>
            <Show when={store.notThere}>
              <small class="or-place-bad" role="alert">
                {t("openrho.where.notThere")}
              </small>
            </Show>
            <PopRow
              icon={<Glyph name="git" />}
              title={t("openrho.repos.title")}
              detail={t("openrho.where.github.text")}
              end={<Glyph name="right" small />}
              onPick={() => {
                close()
                setStore("repos", "github")
              }}
            />
            <PopRow
              icon={<Glyph name="copy2" />}
              title={t("openrho.repos.clone")}
              detail={t("openrho.where.clone.text")}
              end={<Glyph name="right" small />}
              onPick={() => {
                close()
                setStore("repos", "url")
              }}
            />
            <PopRow
              icon={<Glyph name="x" />}
              title={t("openrho.where.none")}
              on={props.project.noFolder()}
              onPick={() => {
                props.project.clear()
                close()
              }}
            />
            <Show when={choices().length > 1}>
              <hr />
              <PopLabel>{t("openrho.where.computer")}</PopLabel>
              <For each={choices()}>
                {(choice) => (
                  <PopRow
                    icon={<Glyph name="laptop" />}
                    title={choice.name}
                    detail={choice.hint}
                    on={choice.key === currentKey()}
                    onPick={() => {
                      close()
                      pickComputer(choice)
                    }}
                  />
                )}
              </For>
            </Show>
          </>
        )}
      />
      <Show when={store.repos}>
        {(from) => (
          // Over the whole window: the pill's row is only as high as itself.
          <Portal>
            <div class="rb-app or-guard-over">
              <RepoSheet
                url={from() === "url" ? true : undefined}
                use={t("openrho.where.here")}
                onClose={() => setStore("repos", undefined)}
                onReady={(directory) => {
                  setStore("repos", undefined)
                  props.select(directory)
                }}
              />
            </div>
          </Portal>
        )}
      </Show>
    </>
  )
}
