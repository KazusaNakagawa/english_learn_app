/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

// Typed by hand: inferring a type from 1.7 MB of JSON would slow every type check.
declare module '*/sampleWords.json' {
  const words: import('@/types/word').Word[]
  export default words
}

// Web Speech API type declarations (not yet in lib.dom.d.ts for all environments)
interface SpeechRecognitionEvent extends Event {
  readonly resultIndex: number
  readonly results: SpeechRecognitionResultList
}
interface SpeechRecognitionErrorEvent extends Event {
  readonly error: string
}
interface SpeechRecognition extends EventTarget {
  lang: string
  interimResults: boolean
  maxAlternatives: number
  onstart: ((this: SpeechRecognition, ev: Event) => void) | null
  onend: ((this: SpeechRecognition, ev: Event) => void) | null
  onresult: ((this: SpeechRecognition, ev: SpeechRecognitionEvent) => void) | null
  onerror: ((this: SpeechRecognition, ev: SpeechRecognitionErrorEvent) => void) | null
  start(): void
  stop(): void
  abort(): void
}
// A global constructor is declared with var, as lib.dom.d.ts does; let and const do not
// add a property to globalThis.
// eslint-disable-next-line no-var
declare var SpeechRecognition: {
  prototype: SpeechRecognition
  new (): SpeechRecognition
}
interface Window {
  SpeechRecognition?: typeof SpeechRecognition
  webkitSpeechRecognition?: typeof SpeechRecognition
}

interface ImportMetaEnv {
  readonly VITE_APP_VERSION: string
  readonly VITE_APP_ENV: string
  readonly VITE_VOICEVOX_ENDPOINT_POC: string
  readonly VITE_VOICEVOX_API_KEY_POC: string
  /** 'true' shows the zundamon avatar; anything else, or unset, keeps it off. */
  readonly VITE_ZUNDAMON_AVATAR?: string
  /** 'true' builds Settings > Developer Tools and /poc; anything else leaves them out. */
  readonly VITE_DEV_TOOLS?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
