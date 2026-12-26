import { createSignal } from "solid-js"
import { createSimpleContext } from "./helper"
import type { PermissionReply } from "@openrho/client"
import type { PromptRef } from "../component/prompt"

export const { use: usePromptRef, provider: PromptRefProvider } = createSimpleContext({
  name: "PromptRef",
  init: () => {
    let current: PromptRef | undefined
    const [answering, setAnswering] = createSignal<{ readonly chosen?: PermissionReply }>()

    return {
      get current() {
        return current
      },
      set(ref: PromptRef | undefined) {
        current = ref
      },
      /**
       * Set while an action card has the keyboard, with the answer chosen in it. The message box keeps its text and takes
       * the keyboard back after. The transcript can mount a card more than once, so the choice lives here, only once.
       */
      get answering() {
        return answering()
      },
      answer(value: { readonly chosen?: PermissionReply } | undefined) {
        setAnswering(value)
      },
    }
  },
})
