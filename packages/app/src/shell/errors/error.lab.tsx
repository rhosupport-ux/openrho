import { DialogLabRuntime } from "@/lab/dialog-runtime"
import { ErrorPage } from "./error"

const failure = Object.assign(new Error("Desktop IPC handler failed"), {
  data: { message: "Background service failed to start" },
})

export default {
  title: "App/Shell/Error page",
  id: "app-shell-error-page",
  parameters: { layout: "fullscreen" },
  render: () => (
    <DialogLabRuntime account="signed-in">
      <ErrorPage error={failure} />
    </DialogLabRuntime>
  ),
}

/** What a person sees when OpenRho cannot go on: plain words and one button, the trace behind Details. */
export const CouldNotStart = {}
