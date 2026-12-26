import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show } from "solid-js"
import { useTheme } from "@openrho/ui/theme/context"
import { useData, useServer } from "@/runtime/server/current"
import { readLocalImage } from "@/runtime/server/image"
import { EVERY_DAY, mount } from "../../vendor/rhobear-design/parts/picture-wait/picture-wait.js"
import { type PictureJob, picturesShown, savedPicture } from "./picture-jobs"
import { useT } from "./use-t"

/** The every-day world after dark: a dark violet sky with warm dots. */
const NIGHT = {
  sky: { colors: ["#141033", "#241a4d", "#38205a", "#47214f"] },
  dots: { colors: ["#8a6cf0", "#d873b4", "#ff9a7a"] },
}

/** Where a picture will be: our dots in the page's color world while it is made, gathering into it when it is there. */
export function PictureWaits(props: { sessionID: string; directory: string | undefined }) {
  const server = useServer()
  const data = useData()
  const [jobs, setJobs] = createSignal<ReadonlyMap<string, PictureJob>>(new Map())
  const take = (job: PictureJob) => setJobs((previous) => new Map(previous).set(job.id, job))

  createEffect(
    on(
      () => props.sessionID,
      () => setJobs(new Map()),
    ),
  )

  createEffect(() => {
    const sessionID = props.sessionID

    if (!sessionID || server.ctx.sdk.connection.status() !== "connected") return
    const left = new AbortController()

    onCleanup(
      server.ctx.sdk.event.on("experimental.job.updated", (event) => {
        const job = event.data.info

        if (job.kind === "image" && job.sessionID === sessionID) take(job)
      }),
    )
    onCleanup(() => left.abort())

    // One that began before this chat was opened.
    void server.ctx.sdk.api.experimental.job
      .list({ sessionID, status: "running" })
      .then((list) =>
        list.forEach((job) => {
          if (!left.signal.aborted && job.kind === "image" && !jobs().has(job.id)) take(job)
        }),
      )
      .catch(() => undefined)
  })

  const lastAsked = createMemo(
    () => data.session.message.list(props.sessionID).findLast((message) => message.type === "user")?.time.created ?? 0,
  )

  const shown = createMemo(() => picturesShown([...jobs().values()], lastAsked()).map((job) => job.id))

  return (
    <For each={shown()}>
      {(id) => (
        <Show when={jobs().get(id)}>{(job) => <PictureWait job={job()} directory={props.directory ?? ""} />}</Show>
      )}
    </For>
  )
}

function PictureWait(props: { job: PictureJob; directory: string }) {
  const server = useServer()
  const theme = useTheme()
  const t = useT()
  const world = () => (theme.mode() === "dark" ? NIGHT : EVERY_DAY)
  const [wait, setWait] = createSignal<ReturnType<typeof mount>>()
  const [lost, setLost] = createSignal(false)
  let box: HTMLDivElement | undefined

  onMount(() => {
    if (!box) return
    const dots = mount(box, { world: world(), label: props.job.title ?? t("openrho.panel.loading") })

    setWait(dots)
    onCleanup(dots.destroy)
  })

  createEffect(() => wait()?.update({ world: world() }))

  const file = createMemo(() => savedPicture(props.job))

  createEffect(
    on([file, wait], ([path, dots]) => {
      if (!path || !dots) return
      const left = new AbortController()
      let address: string | undefined

      onCleanup(() => {
        left.abort()

        if (address) URL.revokeObjectURL(address)
      })

      // A picture that cannot be read leaves no empty box; the answer still names it.
      const lose = () => {
        dots.destroy()
        setLost(true)
      }

      void readLocalImage(server.ctx.sdk.api, props.directory, path, left.signal)
        .then(async (bytes) => {
          if (left.signal.aborted) return

          if (!bytes || !box) return lose()
          address = URL.createObjectURL(bytes)

          const picture = new Image()
          picture.alt = props.job.title ?? ""
          picture.src = address
          await picture.decode()
          box.style.aspectRatio = `${picture.naturalWidth} / ${picture.naturalHeight}`
          await dots.done(picture)
        })
        .catch(() => {
          if (!left.signal.aborted) lose()
        })
    }),
  )

  return (
    <Show when={!lost()}>
      <div
        ref={box}
        data-component="picture-wait"
        class="relative w-full max-w-[360px] shrink-0 overflow-hidden rounded-[16px]"
        style={{ "aspect-ratio": "1" }}
      />
    </Show>
  )
}
