import { ChatLoading } from "@/openrho/chat-shapes"
import { DotLoading } from "@/openrho/dots"
import { useT } from "@/openrho/use-t"

/** The middle under a <Suspense>: a page opening in our dots, which wait 300 ms so a fast page never flashes. */
export function DeferredLoading() {
  const t = useT()

  return (
    <div data-component="deferred-loading" class="rb-app flex min-h-0 w-full flex-1 justify-center">
      <DotLoading thing="page" label={t("openrho.panel.loading")} class="mt-16 h-40 w-full max-w-[420px]" />
    </div>
  )
}

/** The same middle where a chat comes: shapes in the form of a chat, so nothing changes its form when it opens. */
export function DeferredChat() {
  return (
    <div data-component="deferred-loading" class="rb-app relative flex min-h-0 w-full flex-1">
      <ChatLoading visible={() => true} />
    </div>
  )
}
