import { Show } from "solid-js"
import canva from "./brand/canva.svg"
import deepseek from "./brand/m-deepseek.svg"
import drive from "./brand/drive.png"
import gemma from "./brand/gemma.svg"
import figma from "./brand/figma.svg"
import github from "./brand/github.svg"
import huggingface from "./brand/huggingface.svg"
import linear from "./brand/linear.svg"
import lmstudio from "./brand/lmstudio.svg"
import openai from "./brand/openai.svg"
import openrouter from "./brand/openrouter.svg"
import stripe from "./brand/stripe.svg"
import telegram from "./brand/telegram.svg"
import zapier from "./brand/zapier.svg"
import { ClawMark } from "./brand"
import { letter, tint } from "./makers"
import { productMark } from "./brand/product-marks"

// The owners' own files, only where their rules allow it (brand/SOURCES.md). Everybody else is a letter.
const MARKS = new Map([
  ["OpenAI", openai],
  ["OpenRouter", openrouter],
  ["Hugging Face", huggingface],
  ["LM Studio", lmstudio],
  ["OpenRho", productMark("openrho")],
  ["DeepSeek", deepseek],
  ["Gemma", gemma],
  ["Google Drive", drive],
  ["GitHub", github],
  ["Canva", canva],
  ["Linear", linear],
  ["Figma", figma],
  ["Stripe", stripe],
  ["Telegram", telegram],
  ["Zapier", zapier],
])

/** How the same maker is called elsewhere, such as in the public list of providers. */
const ALSO = new Map([["LMStudio", "LM Studio"]])

// These files hold their own clear space, or must not get smaller.
const FULL = new Set(["OpenAI"])

/** Whose it is: the company's own mark where it allows that, else its letter in a colour of its own. */
/** A lettered app whose tile wears its own colour (screens.css). */
const APP_COLOURS = new Map([
  ["Gmail", "gmail"],
  ["Google Calendar", "calendar"],
  ["Google Docs", "docs"],
  ["Google Sheets", "sheets"],
  ["Slack", "slack"],
  ["Notion", "notion"],
  ["Sentry", "sentry"],
])

export const markOf = (name: string) => MARKS.get(ALSO.get(name) ?? name)

export const letterApp = (name: string) => ({
  letter: letter(name.replace(/^Google /, "")),
  app: APP_COLOURS.get(name),
})

export function Logo(props: { name: string; big?: boolean }) {
  const name = () => ALSO.get(props.name) ?? props.name
  const mark = () => markOf(props.name)

  return (
    <Show
      when={props.name !== "RHOBEAR"}
      fallback={<ClawMark class="rb-ic or-logo" classList={{ "or-big": props.big }} />}
    >
      <Show
        when={mark()}
        fallback={
          <span
            class="or-letter"
            classList={{ "or-big": props.big }}
            data-tint={tint(props.name)}
            data-app={letterApp(props.name).app}
            aria-hidden="true"
          >
            {letterApp(props.name).letter}
          </span>
        }
      >
        {(src) => (
          <span class="or-mk" classList={{ "or-big": props.big, "or-full": FULL.has(name()) }}>
            <img src={src()} alt="" />
          </span>
        )}
      </Show>
    </Show>
  )
}
