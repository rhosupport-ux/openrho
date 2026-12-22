import { useDialog } from "@opencode/ui/context/dialog"
import { useLanguage } from "@/runtime/i18n/language"
import { useCommand } from "@/shell/commands/command"
import { ServerMarketplace } from "./dialog"

export const serverMarketplaceSlash = {
  id: "server.marketplace",
  trigger: "server",
  arguments: false,
  type: "builtin",
} as const

export function useServerMarketplace() {
  const dialog = useDialog()

  return () => void dialog.show(() => <ServerMarketplace />)
}

export function registerServerMarketplace() {
  const command = useCommand()
  const language = useLanguage()
  const open = useServerMarketplace()

  command.register(serverMarketplaceSlash.id, () => [
    {
      id: serverMarketplaceSlash.id,
      title: language.t("openrho.market.title"),
      description: language.t("openrho.market.description"),
      slash: serverMarketplaceSlash.trigger,
      slashArguments: serverMarketplaceSlash.arguments,
      slashAfter: "model",
      onSelect: open,
    },
  ])
}
