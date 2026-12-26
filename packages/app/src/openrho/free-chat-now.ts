import { createSignal } from "solid-js"
import type { FreeChat } from "./free-chat-model"

/** Free chat as the account last told it, so the line does not vanish when a new chat turns into an open one. */
export const [freeNow, setFreeNow] = createSignal<FreeChat | null>()
