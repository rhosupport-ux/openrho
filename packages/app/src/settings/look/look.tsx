import { createSignal, For, Show } from "solid-js"
import { DEFAULT_THEME_ID } from "@openrho/ui/theme/machine"
import { useTheme } from "@openrho/ui/theme/context"
import tokens from "@openrho/ui/theme/rhobear-design/tokens.json"
import { EmptyChat } from "@/openrho/box/empty"
import { Button, Glyph, Line, List, Section } from "@/openrho/kit"
import {
  BUTTONS,
  FIRST_LOOK,
  INKS,
  inkColour,
  PICTURES,
  pictureFile,
  WAVES,
  type ButtonsName,
  type InkName,
} from "@/openrho/look/look"
import { smallPicture } from "@/openrho/look/own-picture"
import { DotPicture, humming, Wave } from "@/openrho/look/pictures"
import { OrbBackdrop } from "@/openrho/box/backdrop"
import { useT } from "@/openrho/use-t"
import { useSettings } from "@/settings/model"
import { createSamples } from "@/settings/voice/samples"
import "@/settings/voice/voice.css"
import "./look.css"

/** Settings > Look: the picture behind an empty chat and the voice's wave, as the person likes them. */
export function LookPage() {
  const t = useT()
  const settings = useSettings()
  const look = settings.look
  const theme = useTheme()
  const samples = createSamples(settings.speech.rate)
  const [bad, setBad] = createSignal(false)

  const own = async (file: File | undefined) => {
    if (!file) return
    setBad(false)

    try {
      look.set({ own: await smallPicture(file), picture: "own" })
    } catch {
      setBad(true)
    }
  }

  return (
    <div class="rb-app or-voice or-look" data-component="openrho-look">
      <div class="or-look-see">
        <EmptyChat ready={t("openrho.hero.ready", { agent: "Rho" })} />
        <div class="or-look-wave">
          <Wave level={humming} wave={look.now().wave} colour={look.now().colour} lively={look.now().lively} />
        </div>
        <Button small onClick={() => (samples.playing() ? samples.stop() : samples.play("look", "alba"))}>
          <Glyph name={samples.playing() ? "pause" : "play"} small />
          {t(samples.playing() ? "openrho.look.stop" : "openrho.look.hear")}
        </Button>
      </div>
      <Section label={t("openrho.look.buttons")}>
        <div class="or-look-buttons" role="radiogroup" aria-label={t("openrho.look.buttons")}>
          <For each={BUTTONS}>
            {(buttons) => (
              <button
                type="button"
                role="radio"
                aria-checked={look.now().buttons === buttons}
                onClick={() => look.set({ buttons })}
              >
                <span class="or-look-button" style={sample(buttons, theme.mode() === "dark")}>
                  {t(`openrho.look.buttons.${buttons}`)}
                </span>
              </button>
            )}
          </For>
        </div>
        <Show when={theme.themeId() !== DEFAULT_THEME_ID}>
          <p class="rb-note">{t("openrho.look.buttons.theme")}</p>
        </Show>
      </Section>
      <Section label={t("openrho.look.picture")}>
        <div class="or-look-pictures" role="radiogroup" aria-label={t("openrho.look.picture")}>
          <For each={PICTURES.filter((name) => name !== "own" || look.now().own)}>
            {(name) => (
              <button
                type="button"
                role="radio"
                aria-checked={look.now().picture === name}
                onClick={() => look.set({ picture: name })}
              >
                <Show
                  when={pictureFile(name, look.now().own)}
                  fallback={
                    <span class="or-look-orb" style={{ color: inkColour(look.now().ink) }}>
                      <OrbBackdrop words={() => []} />
                    </span>
                  }
                >
                  {(file) => <DotPicture file={file()} ink={look.now().ink} grain={17} small />}
                </Show>
                <small>{t(`openrho.look.picture.${name}`)}</small>
              </button>
            )}
          </For>
          <label class="or-look-own">
            <input
              type="file"
              accept="image/*"
              onChange={(event) => {
                void own(event.currentTarget.files?.[0])
                event.currentTarget.value = ""
              }}
            />
            <span>
              <Glyph name="plus" />
            </span>
            <small>{t(look.now().own ? "openrho.look.picture.other" : "openrho.look.picture.own")}</small>
          </label>
        </div>
        <Show when={bad()}>
          <p class="rb-note" role="alert">
            {t("openrho.look.bad")}
          </p>
        </Show>
        <List>
          <Line
            title={t("openrho.look.ink")}
            end={<Inks label={t("openrho.look.ink")} value={look.now().ink} pick={(ink) => look.set({ ink })} />}
          />
          <Show when={look.now().picture !== "orb"}>
            <Line
              title={t("openrho.look.dots")}
              detail={t("openrho.look.dots.text")}
              end={
                <input
                  type="range"
                  min="6"
                  max="16"
                  aria-label={t("openrho.look.dots")}
                  value={look.now().grain}
                  style={{ "--p": `${(look.now().grain - 6) * 10}%` }}
                  onInput={(event) => look.set({ grain: event.currentTarget.valueAsNumber })}
                />
              }
            />
          </Show>
        </List>
        <p class="rb-note">{t("openrho.look.private")}</p>
      </Section>
      <Section label={t("openrho.look.voice")}>
        <div class="or-look-waves" role="radiogroup" aria-label={t("openrho.look.voice")}>
          <For each={WAVES}>
            {(wave) => (
              <button
                type="button"
                role="radio"
                aria-checked={look.now().wave === wave}
                onClick={() => look.set({ wave })}
              >
                <Wave level={humming} wave={wave} colour={look.now().colour} lively={look.now().lively} />
                <small>{t(`openrho.look.wave.${wave}`)}</small>
              </button>
            )}
          </For>
        </div>
        <List>
          <Line
            title={t("openrho.look.colour")}
            end={
              <Inks
                label={t("openrho.look.colour")}
                value={look.now().colour}
                pick={(colour) => look.set({ colour })}
              />
            }
          />
          <Line
            title={t("openrho.look.movement")}
            detail={t("openrho.look.movement.text")}
            end={
              <input
                type="range"
                min="0"
                max="100"
                aria-label={t("openrho.look.movement")}
                value={look.now().lively}
                style={{ "--p": `${look.now().lively}%` }}
                onInput={(event) => look.set({ lively: event.currentTarget.valueAsNumber })}
              />
            }
          />
        </List>
        <p class="rb-note">{t("openrho.look.voice.where")}</p>
      </Section>
      <div class="or-row">
        <Button small onClick={() => look.set({ ...FIRST_LOOK, own: undefined })}>
          {t("openrho.look.back")}
        </Button>
      </div>
    </div>
  )
}

/** A button as it will be, whichever one is on now: its colors come from the house's own table. */
function sample(buttons: ButtonsName, night: boolean) {
  const role =
    buttons === "violet" ? tokens[night ? "violet-night" : "violet-light"] : tokens[night ? "night" : "light"]

  return {
    background: `${role.metal}, ${role.fill}`,
    color: role["on-accent"],
    "box-shadow": role["metal-edge"],
  }
}

function Inks(props: { label: string; value: InkName; pick: (ink: InkName) => void }) {
  const t = useT()

  return (
    <span class="or-inks" role="radiogroup" aria-label={props.label}>
      <For each={INKS}>
        {(ink) => (
          <button
            type="button"
            role="radio"
            aria-checked={props.value === ink}
            aria-label={t(`openrho.look.ink.${ink}`)}
            style={{ background: inkColour(ink) }}
            onClick={() => props.pick(ink)}
          >
            <Show when={props.value === ink}>
              <Glyph name="check" small />
            </Show>
          </button>
        )}
      </For>
    </span>
  )
}
