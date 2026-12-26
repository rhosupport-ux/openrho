import { NOTE_LIMIT, noteText } from "@openrho/app/answer-note"
import type { SessionMessageAssistant } from "@openrho/client"
import { useRhoSignedIn } from "../../component/dialog-account"
import { useClient } from "../../context/client"
import { useStorage } from "../../context/storage"
import { useTheme } from "../../context/theme"
import { useDialog } from "../../ui/dialog"
import { DialogPrompt } from "../../ui/dialog-prompt"
import { DialogSelect } from "../../ui/dialog-select"
import { useToast } from "../../ui/toast"
import { errorMessage } from "../../util/error"

type Thumb = "up" | "down"

export type ThumbAnswer = {
  readonly id: string
  readonly sessionID: string
  readonly text: string
  readonly model: { readonly id: string; readonly providerID: string }
}

/** The answer a thumb is about; undefined while there is nothing to read in it. */
export function thumbAnswer(sessionID: string, message: SessionMessageAssistant): ThumbAnswer | undefined {
  const text = message.content
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n")
    .trim()
  return text ? { id: message.id, sessionID, text, model: message.model } : undefined
}

/** What "Try again" writes. The start of the answer says which one is meant; an older one can be voted on too. */
export function againText(answer: ThumbAnswer, reason: string) {
  return ["Please try that answer again.", `> ${answer.text.split("\n")[0]!.slice(0, 200)}`, reason.trim()]
    .filter(Boolean)
    .join("\n\n")
}

/** Thumbs under an answer, as on the desktop: up is one press; down asks why, and can send it or try again. */
export function useThumbs() {
  const client = useClient()
  const dialog = useDialog()
  const toast = useToast()
  const signedIn = useRhoSignedIn()
  const [thumbs, update] = useStorage().store<{ given: Record<string, Thumb> }>("answer-thumbs", {
    initial: { given: {} },
  })

  const given = (id: string): Thumb | undefined => thumbs.given[id]
  // Only our own models have a place to hear it; a key of the person's own or a local model keeps the thumb here.
  const heard = (answer: ThumbAnswer) => answer.model.providerID === "rhobear" && signedIn() === true
  const failed = (error?: unknown) =>
    toast.show({
      variant: "error",
      title: "It did not go through",
      message: error === undefined ? "Sign in to RHOBEAR with /account, then send it again." : errorMessage(error),
    })

  async function give(answer: ThumbAnswer, thumb: Thumb | undefined) {
    await update((draft) => {
      if (thumb) draft.given[answer.id] = thumb
      else delete draft.given[answer.id]
    })
    // A thumb that does not arrive costs the person nothing, so it is not worth a message.
    if (heard(answer))
      void client.api.experimental.rhobear
        .feedback({ model: answer.model.id, thumb: thumb ?? null })
        .catch(() => undefined)
  }

  function send(answer: ThumbAnswer, text: string) {
    dialog.clear()
    client.api.experimental.rhobear
      .feedback({ model: answer.model.id, text })
      .then((result) => (result ? toast.show({ variant: "success", message: "Sent. Thank you." }) : failed()), failed)
  }

  function again(answer: ThumbAnswer, reason: string) {
    dialog.clear()
    client.api.session.prompt({ sessionID: answer.sessionID, text: againText(answer, reason) }).catch(failed)
  }

  return {
    given,
    up(answer: ThumbAnswer) {
      const next = given(answer.id) === "up" ? undefined : "up"
      void give(answer, next).then(
        () =>
          toast.show({
            variant: "info",
            message: next ? `Good answer. ${whereItGoes(answer, heard(answer))}` : "Taken back.",
          }),
        failed,
      )
    },
    down(answer: ThumbAnswer) {
      if (given(answer.id) !== "down") void give(answer, "down").catch(failed)
      dialog.replace(() => (
        <DialogPrompt
          title="What was wrong? (optional)"
          placeholder="In your words, or just press Enter"
          description={() => <Where answer={answer} heard={heard(answer)} />}
          onConfirm={(reason) =>
            dialog.replace(() => (
              <DialogNext
                answer={answer}
                reason={reason}
                heard={heard(answer)}
                onSend={(text) => send(answer, text)}
                onAgain={() => again(answer, reason)}
                onTakeBack={() => {
                  dialog.clear()
                  void give(answer, undefined).catch(failed)
                }}
              />
            ))
          }
        />
      ))
    },
  }
}

export type Thumbs = ReturnType<typeof useThumbs>

export function whereItGoes(answer: ThumbAnswer, heard: boolean) {
  return heard
    ? `Your thumb on ${answer.model.id} goes to RHOBEAR with your account.`
    : "Your thumb stays on this computer."
}

function Where(props: { answer: ThumbAnswer; heard: boolean }) {
  const theme = useTheme().surface("dialog")
  return (
    <text fg={theme.text.muted} wrapMode="word">
      {whereItGoes(props.answer, props.heard)}{" "}
      {props.heard
        ? "What you write here is sent only if you choose so on the next page."
        : "What you write here goes to the model only if you ask it to try again."}
    </text>
  )
}

type Next = "keep" | "again" | "send" | "send-answer" | "back"

function DialogNext(props: {
  answer: ThumbAnswer
  reason: string
  heard: boolean
  onSend: (text: string) => void
  onAgain: () => void
  onTakeBack: () => void
}) {
  const dialog = useDialog()
  const words = noteText({ reason: props.reason })
  const withAnswer = noteText({ reason: props.reason, answer: props.answer.text })
  const sends = (text: string) => props.heard && text.length > 0 && text.length <= NOTE_LIMIT

  return (
    <DialogSelect<Next>
      title="Bad answer"
      renderFilter={false}
      options={[
        { title: "Just keep the thumb", value: "keep" },
        {
          title: "Try again",
          value: "again",
          detail: "Asks the model for that answer once more, with what you wrote.",
        },
        ...(sends(words)
          ? [
              {
                title: "Send to RHOBEAR",
                value: "send" as const,
                detail: "Sends what you wrote, with your account. Not the answer.",
              },
            ]
          : []),
        ...(sends(withAnswer)
          ? [
              {
                title: "Send to RHOBEAR with the answer",
                value: "send-answer" as const,
                detail: "Sends what you wrote and the whole answer, with your account.",
              },
            ]
          : []),
        { title: "Take the thumb back", value: "back" },
      ]}
      onSelect={(option) => {
        if (option.value === "again") return props.onAgain()
        if (option.value === "send") return props.onSend(words)
        if (option.value === "send-answer") return props.onSend(withAnswer)
        if (option.value === "back") return props.onTakeBack()
        dialog.clear()
      }}
    />
  )
}
