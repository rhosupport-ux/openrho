import { useData } from "@openrho/session-ui/context"
import { Button } from "@openrho/ui/button"
import { Checkbox } from "@openrho/ui/checkbox"
import { Icon } from "@openrho/ui/icon"
import { IconButton } from "@openrho/ui/icon-button"
import { Popover } from "@openrho/ui/popover"
import { Tooltip } from "@openrho/ui/tooltip"
import { Schema } from "effect"
import { Show } from "solid-js"
import { createStore } from "solid-js/store"
import { useLanguage } from "@/runtime/i18n/language"
import { Persistence } from "@/runtime/persistence/schema"
import { Persist, persisted } from "@/runtime/persistence/storage"
import { usePlatform } from "@/runtime/platform/platform"
import { useServerSDK } from "@/runtime/server/client"
import { showToast } from "@/shell/notifications/toast"
import { NOTE_LIMIT, noteText } from "./note"
import "./answer-vote.css"

const Votes = Schema.Struct({
  given: Persistence.record(Persistence.fallback(Schema.String, () => "")),
})

type Report = "idle" | "sending" | "sent" | "signed-out"

/** Thumbs up and down under an answer. Down asks why, and can send it to RHOBEAR or have the model try again. */
export function createAnswerVote() {
  const platform = usePlatform()
  const serverSDK = useServerSDK()
  const [votes, setVotes] = persisted(Persist.global("answer.votes"), Votes, { given: {} })

  return function AnswerVote(props: { id: string; text: string; model?: { id: string; providerID: string } }) {
    const data = useData()
    const language = useLanguage()

    const [form, setForm] = createStore<{ open: boolean; reason: string; include: boolean; report: Report }>({
      open: false,
      reason: "",
      include: false,
      report: "idle",
    })

    const given = () => votes.given[props.id]

    const tryAgain = () => {
      const sessionID = data.sessionID

      if (!sessionID) return
      setForm("open", false)
      // The start of the answer says which one is meant; an older one can be voted on too.
      const quote = `> ${props.text.trim().split("\n")[0]!.slice(0, 200)}`
      void serverSDK.api.session
        .prompt({
          sessionID,
          text: [language.t("session.vote.retry.prompt"), quote, form.reason.trim()].filter(Boolean).join("\n\n"),
        })
        .catch((err: Error) =>
          showToast({ variant: "error", title: language.t("session.vote.failed"), description: err.message }),
        )
    }

    // Only our own models have a place to hear it; a key of the person's own or a local model keeps the thumb here.
    const ours = () => (platform.modelFeedback && props.model?.providerID === "rhobear" ? props.model.id : undefined)
    const fits = () => noteText({ reason: form.reason, answer: props.text }).length <= NOTE_LIMIT
    const note = () => noteText({ reason: form.reason, answer: form.include && fits() ? props.text : undefined })

    const vote = (thumb: "up" | "down" | "") => {
      setVotes("given", props.id, thumb)
      const model = ours()

      if (!model) return
      // A thumb that does not arrive costs the person nothing, so it is not worth a message.
      void platform.modelFeedback!({ model, thumb: thumb || null }).then(
        (result) => {
          if (result === "signed-out") setForm("report", "signed-out")
        },
        () => undefined,
      )
    }

    const failed = () => {
      setForm("report", "idle")
      showToast({ title: language.t("session.vote.failed") })
    }

    const send = () => {
      setForm("report", "sending")
      // A call that throws (the main process gone) must free the button the same way a refusal does.
      void platform.modelFeedback!({ model: ours()!, kind: "feedback", text: note() }).then(
        (result) => (result === "failed" ? failed() : setForm("report", result)),
        failed,
      )
    }

    return (
      <span data-slot="answer-vote" data-voted={given() ? "" : undefined}>
        <Tooltip appearance="compact" value={language.t("session.vote.up")} placement="top" gutter={4}>
          <IconButton
            icon={<Icon name="thumbs-up" />}
            size="small"
            variant="ghost-muted"
            aria-label={language.t("session.vote.up")}
            aria-pressed={given() === "up"}
            onClick={() => vote(given() === "up" ? "" : "up")}
          />
        </Tooltip>
        <Popover
          open={form.open}
          onOpenChange={(open) => setForm("open", open)}
          class="answer-vote-box"
          triggerAs={IconButton}
          triggerProps={{
            icon: <Icon name="thumbs-down" />,
            size: "small",
            variant: "ghost-muted",
            "aria-label": language.t("session.vote.down"),
            "aria-pressed": given() === "down",
            onClick: () => {
              if (given() !== "down") vote("down")
            },
          }}
        >
          <div data-slot="answer-vote-form">
            <textarea
              rows={3}
              maxLength={500}
              aria-label={language.t("session.vote.why")}
              placeholder={language.t("session.vote.why")}
              value={form.reason}
              onInput={(event) => setForm("reason", event.currentTarget.value)}
            />
            <Show when={ours() && form.report !== "signed-out"}>
              <Show when={form.report !== "sent"} fallback={<p>{language.t("session.vote.sent")}</p>}>
                <Show when={fits()} fallback={<p>{language.t("session.vote.tooLong")}</p>}>
                  <Checkbox checked={form.include} onChange={(include: boolean) => setForm("include", include)}>
                    {language.t("session.vote.include")}
                  </Checkbox>
                </Show>
                <p>{language.t("session.vote.consent", { model: ours()! })}</p>
              </Show>
            </Show>
            <div data-slot="answer-vote-actions">
              <Show when={ours() && form.report !== "signed-out" && form.report !== "sent"}>
                <Button variant="ghost" disabled={form.report === "sending" || !note()} onClick={send}>
                  {language.t("session.vote.send")}
                </Button>
              </Show>
              <Button onClick={tryAgain}>{language.t("session.vote.retry")}</Button>
            </div>
          </div>
        </Popover>
      </span>
    )
  }
}
