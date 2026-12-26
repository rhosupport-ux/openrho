# Voice credits

Voices by Kyutai Pocket TTS (CC BY 4.0), running on this device.

The on-device voice is [Kyutai Pocket TTS](https://github.com/kyutai-labs/pocket-tts), a 100M-parameter
text-to-speech model whose weights are licensed under
[Creative Commons Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/).
It runs on your computer's processor through [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx)
(Apache-2.0). Nothing you have spoken is sent anywhere.

Each voice is made from a short reference recording. We ship only voices whose licence we have read,
and each one is credited here. They are the same three voices as RHOBEAR Standard Voices on
api.rhobear.ai.

| Voice | Source recording | Licence |
|---|---|---|
| `alba` | "Casual" performed by Alba MacKenna (Kyutai voice recordings). [Recording](https://huggingface.co/kyutai/tts-voices/tree/323332d33f997de8394f24a193e1a76df720e01a/alba-mackenna) | CC BY 4.0 |
| `michael` | Speaker p360, CSTR VCTK Corpus v0.92 by Junichi Yamagishi, Christophe Veaux and Kirsten MacDonald, University of Edinburgh. [Corpus](https://doi.org/10.7488/ds/2645) | CC BY 4.0 |
| `fantine` | Speaker p244, CSTR VCTK Corpus v0.92 by Junichi Yamagishi, Christophe Veaux and Kirsten MacDonald, University of Edinburgh. [Corpus](https://doi.org/10.7488/ds/2645) | CC BY 4.0 |

Voices we did not ship and why: the Expresso and EARS voices in kyutai/tts-voices are
CC BY-NC 4.0 (non-commercial only). Any voice added later goes into `pocket-tts.json` with its licence
and credit, and the kit refuses a config whose voice carries a licence not listed there.

## The ear

"Hey Rho" is heard by [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx)'s keyword model
`sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01` from the project's
[kws-models release](https://github.com/k2-fsa/sherpa-onnx/releases/tag/kws-models), a 3.3M-parameter streaming
zipformer trained on [GigaSpeech XL](https://github.com/SpeechColab/GigaSpeech). The model page lists
[Apache License 2.0](https://modelscope.cn/models/pkufool/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01);
GigaSpeech is also Apache-2.0. We use the int8 ONNX files unchanged. It runs on this computer, and nothing heard is
sent anywhere.

## Dictation

Dictation by NVIDIA Parakeet (CC BY 4.0), running on this computer.

Speech is turned into words by [Parakeet-TDT_CTC-110M](https://huggingface.co/nvidia/parakeet-tdt_ctc-110m) by NVIDIA,
licensed under [Creative Commons Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/). We use the
sherpa-onnx project's int8 ONNX export of it, unchanged. What you say is not sent anywhere.

## RHOBEAR's named voices

`cal`, `june`, `otis`, `rhett`, `rowan` and `wren` are synthetic voices spoken on RHOBEAR's servers, not on this device. The short
samples in the app were made with [Qwen3-TTS](https://github.com/QwenLM/Qwen3-TTS) by the Qwen team, Alibaba Cloud (Apache-2.0).
They are no recording of a person.
