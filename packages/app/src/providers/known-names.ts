/** Names people know, for ids a settings file or another program made up. */
const NAMES: Readonly<Record<string, string>> = {
  anthropic: "Claude",
  chutes: "Chutes",
  cohere: "Cohere",
  deepinfra: "DeepInfra",
  deepseek: "DeepSeek",
  fireworks: "Fireworks AI",
  google: "Google",
  groq: "Groq",
  hetzner: "Hetzner",
  huggingface: "Hugging Face",
  kimi: "Kimi",
  "kimi-code": "Kimi Code",
  mistral: "Mistral AI",
  modal: "Modal",
  nvidia: "NVIDIA",
  openai: "OpenAI",
  opencode: "OpenCode",
  openrouter: "OpenRouter",
  poolside: "Poolside",
  together: "Together AI",
  xai: "xAI",
  xiaomi: "Xiaomi",
  zai: "Z.ai",
}

/** The name a person knows it by; its own when somebody gave it one, or when nobody knows it. */
export const knownName = (id: string, name?: string) =>
  name && name !== id ? name : (NAMES[id.replace(/-(?:direct|api|own|key)$/, "")] ?? name ?? id)
