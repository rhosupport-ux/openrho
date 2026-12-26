import { Show } from "solid-js"
import { usePlatform } from "@/runtime/platform/platform"
import { writeClipboardText } from "../clipboard"
import { Glyph, useCopied } from "../kit"
import { middlePath } from "../place"
import { useT } from "../use-t"

/** As many letters as stay on one line in the middle of a window. */
const LETTERS = 52

/**
 * The real path, on one quiet line: cut in the middle when it is long, whole on hover, copied by a press. A folder
 * that is gone says so instead.
 */
export function PlaceLine(props: {
  directory: string
  gone: boolean
  /** Said before the path, where no pill above it says it. */
  lead?: string
  /** How many letters of the path fit, where that is fewer. */
  letters?: number
}) {
  const t = useT()
  const platform = usePlatform()
  const clipboard = useCopied((value) => platform.writeClipboardText?.(value) ?? writeClipboardText(value))

  return (
    <Show
      when={!props.gone}
      fallback={
        <p class="or-place-line" data-gone role="alert" title={props.directory}>
          {t("openrho.where.gone")}
        </p>
      }
    >
      <button
        type="button"
        class="or-place-line"
        title={props.directory}
        aria-label={t("openrho.where.copyPath", { path: props.directory })}
        onClick={() => void clipboard.copy(props.directory)}
      >
        <Show when={props.lead}>
          <span>{props.lead}</span>
        </Show>
        <bdi dir="ltr">{middlePath(props.directory, props.letters ?? LETTERS)}</bdi>
        <Glyph name={clipboard.copied() === props.directory ? "check" : "copy2"} small />
      </button>
    </Show>
  )
}
