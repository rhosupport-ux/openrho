/**
 * RHOBEAR voice kit: Kyutai Pocket TTS on the person's computer, an off switch, the streamed RHOBEAR voice
 * (plan or API key) and the person's own speech provider. See ../README.md.
 */
export { loadPocketConfig, allFiles, downloadBytes, PocketConfigError } from "./config"
export type { PocketConfig, PocketVoice, PocketFile } from "./config"
export { ensureFile, ensureFiles, ensureModel, modelPresent, ChecksumError } from "./download"
export { VoiceKit } from "./kit"
export type { EngineProcess, Frame, VoiceKitOptions, VoiceKitStatus } from "./kit"
export { readVoiceChoice, writeVoiceChoice } from "./choice"
export type { HostedChoice, ProviderChoice, VoiceChoice, VoiceOutput } from "./choice"
export { decodeWav, speakHosted, speakProvider, HostedVoiceError } from "./hosted"
export type { HostedRoute, ProviderRoute } from "./hosted"
export { hostedRoute, listenBaseUrl, providerRoutes } from "./routes"
export type { SpeechRoute } from "./routes"
export { createDictationKit, loadDictationConfig } from "./dictation-kit"
export type { DictationConfig, DictationEvent, DictationKit, DictationSession, DictationStatus } from "./dictation-kit"
export { listenHosted } from "./listen-hosted"
export { createKwsKit, loadKwsConfig } from "./kws-kit"
export type { KwsConfig, KwsEvent, KwsKeyword, KwsStatus } from "./kws-kit"
export { createTurnKit, loadTurnConfig } from "./turn-kit"
export type { TurnConfig, TurnEvent, TurnSession } from "./turn-kit"
export { turnSettings } from "./turning"
export type { TurnSettings } from "./turning"
