import { Show, type JSX } from "solid-js"
import { useT } from "../use-t"
import { useSettings } from "@/settings/model"
import { inkColour, pictureFile } from "../look/look"
import { DotPicture } from "../look/pictures"
import { OrbBackdrop } from "./backdrop"

/** What a chat shows while nothing was said in it: our orb in dots, behind the words, or the picture the person chose. */
export function EmptyChat(props: {
  title?: string
  ready?: string
  /** Where this chat will run, under the heading. */
  place?: JSX.Element
  children?: JSX.Element
}) {
  const t = useT()
  const look = useSettings().look.now
  let title: HTMLHeadingElement | undefined
  let ready: HTMLParagraphElement | undefined
  let place: HTMLDivElement | undefined

  const words = () => [
    title,
    ready,
    ...(place?.querySelectorAll<HTMLElement>(".openrho-first-ask, .or-chat-with, .or-place-line") ?? []),
  ]

  return (
    <div ref={place} class="or-empty" style={{ color: inkColour(look().ink) }}>
      <Show when={pictureFile(look().picture, look().own)} fallback={<OrbBackdrop words={words} />}>
        {(file) => <DotPicture file={file()} ink={look().ink} grain={look().grain} words={words} />}
      </Show>
      <h1 ref={title}>{props.title ?? t("openrho.hero.title")}</h1>
      {/* The line keeps its height until a model can answer. */}
      <p ref={ready}>
        <Show when={props.ready} fallback={"\u00a0"}>
          {props.ready}
        </Show>
      </p>
      {props.place}
      {props.children}
    </div>
  )
}
