import { createEffect, on } from "solid-js"
import type { ComposerModel } from "@/composer/model"
import { ComposerEditor } from "@/composer/editor/editor"
import { createComposerEditor, type ComposerEditorModel } from "@/composer/editor/interaction"
import { createMemoryComposerState } from "@/composer/state"
import { DictationButton, DictationStatus, useDictation } from "@/dictation/control"

/**
 * A card's own words: the chat's own message box, with the chat's own microphone. There is no second box and no second
 * dictation: this is the composer's editor and the composer's dictation, with the chat's model controls left out.
 */
export function OwnWords(props: {
  placeholder: string
  busy: boolean
  /** What stands in it from the start. */
  start?: string
  /** Put aside with its words in it: the microphone does not go on unseen. */
  aside?: boolean
  /** What stands in it, at every change. */
  onWords?: (words: string) => void
  onSend: (words: string) => void
}) {
  const state = createMemoryComposerState({ prompt: props.start ?? "" })
  let editor!: ComposerEditorModel

  editor = createComposerEditor({
    store: state.store,
    commands: () => [],
    context: () => [],
    searchContextFiles: () => [],
    view: {
      placeholder: () => props.placeholder,
      submit: {
        stopping: () => false,
        busy: () => props.busy,
        onSubmit: () => {
          const words = editor.value().trim()

          if (!words || props.busy) return
          props.onSend(words)
        },
        onStop: () => {},
      },
    },
  })

  // SAFETY: useDictation reads the box's draft, its mode and its focus, which the composer's editor has. The chat's
  // model control is not part of this box, so there is nothing to put there.
  const dictation = useDictation({ ...editor, model: {} } as ComposerModel)

  createEffect(
    on(
      () => editor.value().trim(),
      (words) => props.onWords?.(words),
    ),
  )
  createEffect(
    on(
      () => props.aside,
      (aside) => {
        if (!aside || !dictation?.dictation.busy()) return

        // What was said so far still comes into the box.
        if (dictation.dictation.phase().type === "listening") return dictation.dictation.finish()
        dictation.dictation.cancel()
      },
    ),
  )

  return (
    <div class="openrho-for-you-own">
      <DictationStatus dictation={dictation} />
      {/* The chat's own box: its words, its caret and its microphone. An answer is one message to the chat's own model. */}
      <ComposerEditor
        controller={editor}
        dictation={<DictationButton dictation={dictation} />}
        modelControlsVisible={false}
        placeholder={() => props.placeholder}
        class="openrho-for-you-box"
      />
    </div>
  )
}
