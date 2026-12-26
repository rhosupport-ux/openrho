import { useLanguage } from "@/runtime/i18n/language"
import { productMark } from "./brand/product-marks"
import "./brand.css"

/** The large mark: the claw, ink on light and silver on dark, on the splash and error screens too. */
export function OpenRhoMark(props: { class?: string }) {
  return <img src={productMark("openrho")} alt="" class={props.class} data-component="openrho-mark" />
}

/** The claw, RHOBEAR's own mark. */
export function ClawMark(props: { class?: string; classList?: Record<string, boolean | undefined> }) {
  return <img src={productMark("openrho")} alt="" class={props.class} classList={props.classList} />
}

export function OpenRhoSmallMark(props: { class?: string }) {
  return (
    <img src={productMark("openrho")} alt="" class={props.class} width={48} height={48} data-component="openrho-mark" />
  )
}

export function OpenRhoLockup() {
  const language = useLanguage()

  return (
    <span class="openrho-lockup">
      <OpenRhoSmallMark class="openrho-lockup-mark" />
      <span class="rb-wordmark">{language.t("openrho.name")}</span>
    </span>
  )
}
