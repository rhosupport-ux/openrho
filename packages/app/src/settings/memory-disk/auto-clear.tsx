import { onCleanup, onMount } from "solid-js"
import { useGlobal } from "@/runtime/server/runtime"
import { useTabs } from "@/shell/tabs/tabs"
import { askEngines } from "./auto-clear-ask"

/** Ten minutes after the app starts, so the first minutes belong to the person. */
const AFTER_START = 10 * 60 * 1000
const AN_HOUR = 60 * 60 * 1000

/**
 * Asks the engine to look at the old folder copies, every hour while the app runs. The engine decides everything: it
 * looks at most once a day, and answers at once when the switch is off. Asking just once a day would come a moment
 * too early for it, and lose a day.
 */
export function AutoClearFolderCopies() {
  // The shell that mounts this has no one "current server", so every listed engine is asked.
  const global = useGlobal()
  const tabs = useTabs()
  const ask = () => askEngines(global, tabs.store)

  onMount(() => {
    let again: ReturnType<typeof setInterval> | undefined
    const first = setTimeout(() => {
      ask()
      again = setInterval(ask, AN_HOUR)
    }, AFTER_START)

    onCleanup(() => {
      clearTimeout(first)
      clearInterval(again)
    })
  })

  return undefined
}
