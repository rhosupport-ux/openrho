import { arrived } from "@/openrho/arrived"
import { getFilename } from "@openrho/util/path"
import { createResource, createSignal, For, Show } from "solid-js"
import type { NewSessionWorkspaceController } from "@/new-session/workspace/controller"
import { Find, Glyph, Toggle } from "../kit"
import { useT } from "../use-t"
import { PopLabel, PopPill, PopRow } from "./pop"

/** Under the box of a new chat in a git folder: the branch and whether it works in a copy. */
export function WhereRow(props: { workspace: NewSessionWorkspaceController; onClose: () => void }) {
  const t = useT()
  const copy = () => props.workspace.selection.workspace()
  const setCopy = (on: boolean) => props.workspace.selection.set(on ? "create" : "main")

  return (
    <div class="or-where">
      <Show when={props.workspace.bar.visible()}>
        <PopPill
          name="branch"
          width={340}
          class="or-clear"
          label={t("openrho.where.branch")}
          onClose={props.onClose}
          pill={
            <>
              <Glyph name="branch" small />
              <span>{props.workspace.bar.branch() ?? t("session.location.noBranch")}</span>
              <Glyph name="down" small />
            </>
          }
          menu={(close) => <Branches workspace={props.workspace} copy={copy()} setCopy={setCopy} close={close} />}
        />
        <button
          type="button"
          class="or-pill or-clear"
          aria-pressed={copy()}
          title={t("openrho.where.copy.text")}
          onClick={() => setCopy(!copy())}
        >
          <Glyph name="copy2" small />
          <span>{t(copy() ? "openrho.where.copyOn" : "openrho.where.copyOff")}</span>
        </button>
      </Show>
    </div>
  )
}

/** Another branch, or a new one, always starts in a copy: the person's own files never change under them. */
function Branches(props: {
  workspace: NewSessionWorkspaceController
  copy: boolean
  setCopy: (on: boolean) => void
  close: () => void
}) {
  const t = useT()
  const [query, setQuery] = createSignal("")
  const [found] = createResource(query, (words) => props.workspace.branches(words))
  const current = () => props.workspace.bar.branch()
  const own = () => props.workspace.bar.checkout()?.branch

  const names = () => {
    const list = found.error ? [] : (arrived(found) ?? [])
    const here = current()

    return [...new Set([...(here && !query() ? [here] : []), ...list])].slice(0, 50)
  }

  const pick = (branch: string) => {
    if (branch !== current()) {
      if (!props.copy && branch === own()) props.workspace.selection.set("main")
      else {
        props.workspace.selection.set("create")
        props.workspace.selection.branch(branch)
      }
    }

    props.close()
  }

  return (
    <>
      <PopLabel>{t(props.copy ? "openrho.where.branch.from" : "openrho.where.branch")}</PopLabel>
      <Show when={query() || names().length > 6}>
        <div class="or-pop-top">
          <Find label={t("openrho.where.branch.find")} value={query()} onInput={setQuery} />
        </div>
      </Show>
      <For each={names()}>
        {(branch) => (
          <PopRow icon={<Glyph name="branch" />} title={branch} on={branch === current()} onPick={() => pick(branch)} />
        )}
      </For>
      <PopRow
        icon={<Glyph name="plus" />}
        title={t("openrho.where.branch.new")}
        detail={t("openrho.where.branch.new.text", {
          branch: current() ?? getFilename(props.workspace.project.root()),
        })}
        onPick={() => {
          props.setCopy(true)
          props.close()
        }}
      />
      <hr />
      <div class="rb-li">
        <Glyph name="copy2" />
        <span class="rb-grow">
          <b>{t("openrho.where.copy")}</b>
          <small>{t("openrho.where.copy.text")}</small>
        </span>
        <Toggle on={props.copy} label={t("openrho.where.copy")} onChange={props.setCopy} />
      </div>
    </>
  )
}
