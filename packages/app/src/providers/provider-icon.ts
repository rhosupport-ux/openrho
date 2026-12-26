import deepseek from "./marks/deepseek.svg"
import huggingface from "./marks/huggingface.svg"
import lmstudio from "./marks/lmstudio.svg"
import openaiLight from "./marks/openai-light.svg"
import openaiNight from "./marks/openai-night.svg"
import openrouterLight from "./marks/openrouter-light.svg"
import openrouterNight from "./marks/openrouter-night.svg"
import { productMark } from "@/openrho/brand/product-marks"

type Mark = { readonly light: string; readonly night: string }

const same = (file: string): Mark => ({ light: file, night: file })

/**
 * The marks a provider may stand under: ours, and the owners' own files where their rules allow it (marks/SOURCES.md).
 * Everybody else gets a letter.
 */
export const providerMarks = new Map<string, Mark>([
  ["rhobear", same(productMark("openrho"))],
  ["openai", { light: openaiLight, night: openaiNight }],
  ["openrouter", { light: openrouterLight, night: openrouterNight }],
  ["huggingface", same(huggingface)],
  ["lmstudio", same(lmstudio)],
  ["deepseek", same(deepseek)],
])

const known = (id: string | undefined) => (id && providerMarks.has(id) ? id : undefined)

/**
 * The mark to show for a provider, or undefined when it gets its letter.
 * Tries the canonical provider, then its non token-plan variant, then the ID without the `console-` prefix.
 * Pass a model ID to go by its vendor prefix instead (`openai/gpt-5` on a gateway shows OpenAI's): a maker's model never
 * stands under the gateway's mark.
 */
export function providerIconID(provider: { id: string; canonical?: string }, modelID?: string) {
  // Open weights anybody runs are no service of OpenAI, and its sign stands for those only.
  if (modelID?.startsWith("openai/gpt-oss")) return undefined

  if (modelID?.includes("/")) return known(modelID.split("/")[0])

  return (
    known(provider.canonical) ??
    known(provider.canonical?.replace(/-token-plan$/, "")) ??
    known(provider.id.replace(/^console-/, ""))
  )
}
