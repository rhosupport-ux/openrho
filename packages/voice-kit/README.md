# @openrho/voice-kit

Speech for the OpenRho desktop app, in the order the person sees it:

1. **On this computer:** Kyutai Pocket TTS. Free, on by default, runs on the CPU. The model (201 MB) is
   fetched on first use and kept only when its size and SHA-256 match `pocket-tts.json`.
2. **RHOBEAR voice:** a plan's daily voice hour or a RHOBEAR API key's credit; no plan needed.
3. **Your own provider:** ElevenLabs, DeepInfra or an OpenAI-compatible speech service, with your key.
4. **Off.** Ends the engine process.

`VoiceKit` takes the engine process from its host (`engine: () => EngineProcess`): the desktop app starts
`./engine-child` with Electron's `utilityProcess`. Addresses, models and key names are data
(`voice-routes.json`, `pocket-tts.json`). Voice licences and credits: `VOICE-CREDITS.md`.

Dictation (`createDictationKit`) is the other half: NVIDIA Parakeet 110M reads the sentence being spoken again as it
grows, in its own process (`./dictation-child`). The model (137 MB, English) is fetched on first use and pinned in
`dictation.json`. Measured on 73 LibriSpeech clips joined into running speech: 4.5% word errors. `listenHosted` is the
RHOBEAR way: one live websocket, paid by the audio second.

The ear (`createKwsKit`) hears "Hey Rho" with the sherpa-onnx 3.3M keyword model in its own process (`./kws-child`).
The model (5 MB, English, Apache-2.0) is fetched on first use and pinned in `kws.json`; the words it listens for are
the model's own tokens, in `kws.json` beside the file pins.
