import { Option, Schema } from "effect"
import { useI18n } from "@openrho/ui/context/i18n"
import { Icon } from "@openrho/ui/icon"
import { TextShimmer } from "@openrho/ui/text-shimmer"
import { createMemo, Show } from "solid-js"
import { BasicTool } from "../../components/basic-tool"
import { displayFolder, ExaOutput, toolInput, urls, type ToolProps } from "../../tools/tool-renderer"
import { repeatCountOf } from "../../timeline/codemode"
import { RepeatBadge } from "./codemode-tools"

/**
 * The New timeline's exploring tools. A search shows what was searched, never the raw list it returned, so it has
 * nothing to open; the web tools are named by what they did rather than the provider.
 */

export function ListTool(props: ToolProps) {
  const i18n = useI18n()

  return (
    <BasicTool
      {...props}
      icon="bullet-list"
      hasContent={false}
      trigger={{
        title: i18n.t("ui.tool.list"),
        subtitle: displayFolder(toolInput(props.input).path),
        action: <RepeatBadge count={repeatCountOf(props.metadata)} />,
      }}
    />
  )
}

export function GlobTool(props: ToolProps) {
  const i18n = useI18n()
  const input = createMemo(() => toolInput(props.input))

  return (
    <BasicTool
      {...props}
      icon="magnifying-glass-menu"
      hasContent={false}
      trigger={{
        title: i18n.t("ui.tool.glob"),
        subtitle: displayFolder(input().path),
        args: input().pattern === undefined ? [] : ["pattern=" + input().pattern],
        action: <RepeatBadge count={repeatCountOf(props.metadata)} />,
      }}
    />
  )
}

export function GrepTool(props: ToolProps) {
  const i18n = useI18n()
  const input = createMemo(() => toolInput(props.input))

  return (
    <BasicTool
      {...props}
      icon="magnifying-glass-menu"
      hasContent={false}
      trigger={{
        title: i18n.t("ui.tool.grep"),
        subtitle: displayFolder(input().path),
        args: [
          ...(input().pattern === undefined ? [] : ["pattern=" + input().pattern]),
          ...(input().include === undefined ? [] : ["include=" + input().include]),
        ],
        action: <RepeatBadge count={repeatCountOf(props.metadata)} />,
      }}
    />
  )
}

export function WebFetchTool(props: ToolProps) {
  const i18n = useI18n()
  const pending = createMemo(() => props.status === "streaming" || props.status === "running")
  const url = createMemo(() => toolInput(props.input).url ?? "")

  return (
    <BasicTool
      {...props}
      hideDetails
      icon="select-element"
      trigger={
        <div data-slot="basic-tool-tool-info-structured">
          <div data-slot="basic-tool-tool-info-main">
            <span data-slot="basic-tool-tool-title">
              <TextShimmer text={i18n.t("ui.tool.fetch")} active={pending()} />
            </span>
            <Show when={props.status !== "streaming" && url()}>
              <a
                data-slot="basic-tool-tool-subtitle"
                class="webfetch-link"
                href={url()}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(event) => event.stopPropagation()}
              >
                <span data-slot="webfetch-link-text">{url()}</span>
                <Icon name="outline-square-arrow" class="webfetch-link-icon" />
              </a>
            </Show>
            <RepeatBadge count={repeatCountOf(props.metadata)} />
          </div>
        </div>
      }
    />
  )
}

const decodeSearch = Schema.decodeUnknownOption(Schema.Struct({ name: Schema.optionalKey(Schema.String) }))

// The body lists the result links, so a search that returned none has nothing to open.
export function WebSearchTool(props: ToolProps) {
  const i18n = useI18n()

  // Who was asked is part of what happened, so the step says it by name once the tool has told us.
  const title = () => {
    const name = Option.getOrUndefined(decodeSearch(props.metadata))?.name

    if (!name) return i18n.t("ui.tool.searchWeb")

    const running = props.status === "streaming" || props.status === "running"

    return i18n.t(running ? "ui.tool.searchWeb.by.running" : "ui.tool.searchWeb.by", { provider: name })
  }

  return (
    <BasicTool
      {...props}
      icon="select-element"
      hasContent={urls(props.output).length > 0}
      trigger={{
        title: title(),
        args: props.metadata.price === true ? [i18n.t("ui.tool.searchWeb.price")] : undefined,
        subtitle: toolInput(props.input).query ?? "",
        subtitleClass: "exa-tool-query",
        action: <RepeatBadge count={repeatCountOf(props.metadata)} />,
      }}
    >
      <ExaOutput output={props.output} />
    </BasicTool>
  )
}
