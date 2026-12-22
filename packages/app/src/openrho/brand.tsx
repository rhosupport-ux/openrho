import { useLanguage } from "@/runtime/i18n/language"
import { useTheme } from "@opencode/ui/theme/context"
import mark from "../../vendor/openrho-marks/product-mark-256.png"
import smallLight from "../../vendor/openrho-marks/mark-small-light.svg"
import smallNight from "../../vendor/openrho-marks/mark-small-night.svg"

export function OpenRhoMark(props: { class?: string }) {
  return <img src={mark} alt="" class={props.class} data-component="openrho-mark" />
}

export function OpenRhoSmallMark(props: { class?: string }) {
  const theme = useTheme()

  return (
    <img
      src={theme.mode() === "dark" ? smallNight : smallLight}
      alt=""
      class={props.class}
      width={48}
      height={48}
      data-component="openrho-mark"
    />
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
