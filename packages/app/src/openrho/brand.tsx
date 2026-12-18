import { openRhoMark } from "./mark"

export function OpenRhoMark(props: { class?: string }) {
  return <img src={openRhoMark} alt="" class={props.class} data-component="openrho-mark" />
}
