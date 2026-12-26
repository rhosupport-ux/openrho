import { createPromptProjectController } from "@/new-session/project/selector"
import { useNewSessionLocationDialog } from "@/new-session/location/dialog"
import { useTabs, type DraftTab } from "@/shell/tabs/tabs"
import { useLayout } from "@/shell/state/layout"
import { useSearchParams } from "@solidjs/router"
import { createEffect, createMemo, createResource, createSignal, on, Show, untrack, useContext } from "solid-js"
import { ChatTools } from "@/openrho/chat-tools"
import { OpenRhoChatTools } from "@/openrho/frame"
import { useServer } from "@/runtime/server/current"
import { GuardSign } from "@/openrho/guard/sign"
import { useChatAgent } from "@/openrho/chat-agent"
import type { GoOnProgram } from "@/openrho/go-on-in/model"
import { createStartIn } from "@/openrho/go-on-in/start-in"
import { askSide } from "@/openrho/side/asked"
import { NewChatSideButtons } from "@/openrho/side/buttons"
import { createComposerModel } from "@/composer/model"
import { useComposerCommands } from "@/composer/commands"
import { createNewSessionComposerAdapter, createNewSessionStartStore } from "./composer-adapter"
import { NewSessionView } from "./view"
import { namedFolderDestination } from "@/workspaces/paths"
import { createNewSessionWorkspaceController } from "./workspace/controller"
import { useNewSessionCommands } from "./commands"
import { createDraftMcpControls } from "./mcp"

/** The draft-only Session page. Submitting promotes the draft into a real Session. */
export default function NewSessionPage(props: { draftId: string }) {
  const [search, setSearch] = useSearchParams<{ draftId?: string; prompt?: string }>()
  const tabs = useTabs()
  const layout = useLayout()

  const draftTab = createMemo(() =>
    tabs.store.find((tab): tab is DraftTab => tab.type === "draft" && tab.draftID === search.draftId),
  )

  const workspace = createNewSessionWorkspaceController({
    noFolder: () => !!draftTab()?.noFolder,
    selectedWorktree: () => draftTab()?.worktree,
    selectedBranch: () => draftTab()?.branch,
    setSelectedWorktree: (worktree) => {
      if (search.draftId) tabs.updateDraft(search.draftId, { worktree })
    },
    setSelectedBranch: (branch) => {
      if (search.draftId) tabs.updateDraft(search.draftId, { branch })
    },
  })

  const start = tabs.state(tabs.draft(props.draftId), "new-session-start", createNewSessionStartStore)

  const mcp = createDraftMcpControls({
    draftID: props.draftId,
    worktree: workspace.selection.value,
    preparing: () => start.view().preparingMcp,
  })

  const chatAgent = useChatAgent()

  const composer = createNewSessionComposerAdapter({
    draftID: props.draftId,
    worktree: workspace.selection.value,
    root: workspace.project.root,
    branch: workspace.bar.branch,
    submitted: workspace.selection.remember,
    chat: () => !!draftTab()?.chat,
    connectors: () => draftTab()?.connectors ?? [],
    talksTo: () => chatAgent.current()?.id,
    mcp,
    start,
  })

  const [program, pickProgram] = tabs.state(tabs.draft(props.draftId), "openrho-start-in", () =>
    createSignal<GoOnProgram["id"]>(),
  )

  const startIn = createStartIn({
    chat: () => !!draftTab()?.chat,
    state: composer.adapter.state,
    begin: composer.begin,
    picked: program,
    pick: pickProgram,
  })

  const model = createComposerModel(composer.adapter, { startIn })
  useComposerCommands({ model: composer.model })

  const project = createPromptProjectController({ controls: composer.project })
  const location = useNewSessionLocationDialog({ project, workspace, onDone: model.restoreFocus })

  useNewSessionCommands({
    restoreFocus: model.restoreFocus,
    project: {
      empty: project.empty,
      open: () => location(),
    },
    workspace: {
      enabled: workspace.bar.visible,
      cycle: workspace.selection.cycle,
    },
  })
  // Focus once the draft loads. focusDraft reads the stored cursor, so tracking it here would reapply
  // a stale cursor a frame after every key-up and yank the caret from a key pressed in that frame.
  createEffect(
    on(composer.ready, (ready) => {
      if (!ready) return

      // Search projects opened this draft; the picker returns focus to the composer when it closes.
      if (layout.draft.projectSearch.take(props.draftId)) {
        location()

        return
      }

      const selection = tabs.takeDraftSelection(props.draftId)

      if (selection) {
        model.focusDraft(selection.start, selection.end)

        return
      }

      model.focusDraft()
    }),
  )
  createEffect(() => {
    if (!composer.ready()) return
    untrack(() => {
      const text = search.prompt

      if (!text) return
      composer.adapter.state.set([{ type: "text", content: text, start: 0, end: text.length }], text.length)
      setSearch({ ...search, prompt: undefined })
    })
  })
  const ready = Promise.resolve()

  const [suspendUntilPromptReady] = createResource(
    () => composer.ready.promise ?? ready,
    (promise) => promise.then(() => true),
  )

  const chatTools = useContext(OpenRhoChatTools)
  const server = useServer()

  const folder = () => {
    const chosen = workspace.selection.value()

    return chosen === "main" || chosen === "create" ? workspace.project.root() : chosen
  }

  return (
    <div class="relative size-full overflow-hidden flex flex-col">
      {suspendUntilPromptReady()}
      <Show when={chatTools()} keyed>
        {(mount) => (
          <ChatTools mount={mount}>
            {/* A Chat chat has no browser and no side panel beside it. */}
            <Show when={!draftTab()?.chat}>
              <NewChatSideButtons
                onPress={async (door) => {
                  const begun = await composer.begin()

                  if (begun) askSide(begun.id, door)
                }}
              />
            </Show>
            <GuardSign sdk={server.ctx.sdk} directory={folder()} />
          </ChatTools>
        )}
      </Show>
      <div class="flex-1 min-h-0 flex flex-col gap-2 px-[var(--shell-inline-inset,8px)] pb-[var(--shell-bottom-inset,8px)] pt-[var(--shell-top-inset,8px)]">
        <NewSessionView
          composer={model}
          project={project}
          workspace={workspace}
          chat={!!draftTab()?.chat}
          select={(directory) =>
            composer
              .project()
              .select(directory, undefined, namedFolderDestination(workspace.selection.value(), directory))
          }
          location={location}
        />
      </div>
    </div>
  )
}
