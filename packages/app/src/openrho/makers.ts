/** Who makes a model, from its name or id; undefined for one we do not know. */
const MAKERS: readonly (readonly [RegExp, string])[] = [
  [/deepseek/i, "DeepSeek"],
  [/flux/i, "Black Forest Labs"],
  [/\bglm\b|glm-|zai-org|\bz-?ai\b/i, "Z.ai"],
  [/kimi|moonshot/i, "Moonshot AI"],
  [/gemini|gemma|\bimagen\b|\bveo\b/i, "Google"],
  [/mistral|mixtral|codestral|devstral|magistral|ministral|pixtral/i, "Mistral AI"],
  [/claude/i, "Anthropic"],
  // Open weights that anybody runs: OpenAI lets its sign stand for its own services only, so this one is a letter.
  [/gpt[- ]?oss/i, "gpt-oss"],
  [/\bgpt\b|gpt-|\bo[134](?:-|\b)|codex|whisper|dall-e/i, "OpenAI"],
  [/qwen|qwq/i, "Alibaba"],
  [/llama/i, "Meta"],
  [/grok/i, "xAI"],
  [/minimax/i, "MiniMax"],
  [/nemotron/i, "NVIDIA"],
  [/\bphi\b|phi-/i, "Microsoft"],
  [/command-|cohere/i, "Cohere"],
]

export const makerOf = (...names: readonly (string | undefined)[]) => {
  for (const name of names) {
    const found = name && MAKERS.find(([words]) => words.test(name))

    if (found) return found[1]
  }
}

/** The name a listed model's mark goes by: the Google models we list are Gemma, which has a mark of its own. */
export const listedMaker = (maker: string) => (maker === "Google" ? "Gemma" : maker)

/** The same name always gets the same tint. */
export const tint = (name: string) =>
  [...name.trim().toLowerCase()].reduce((sum, letter) => (sum * 31 + (letter.codePointAt(0) ?? 0)) >>> 0, 7) % 4

export const letter = (name: string) => [...name.trim()][0]?.toUpperCase() ?? "?"
