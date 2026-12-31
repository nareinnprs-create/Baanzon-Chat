/**
 * Voice utilities for Diya Orb: a pure voice-activity detector, its WebAudio
 * adapter, and the Web Speech adapters for the in-browser session loop. All
 * browser globals are guarded so the modules are import-safe under jsdom.
 */

export { createVoiceActivityDetector } from './vad';
export { listAudioInputs, mapMicError, onAudioDeviceChange } from './devices';
export type { AudioInputDevice, MicErrorCode } from './devices';
export { createWebAudioVadSampler } from './webAudioVad';
export {
  getFallbackPlayer,
  getPlaybackContext,
  playBuffer,
  primeOutput,
  readOutputLevel,
} from './output';
export type { PlayingBuffer } from './output';
export {
  createRecognizer,
  isDiyaVoiceSupported,
  pickAssistantVoice,
  unlockSpeechSynthesis,
} from './speech';
export type {
  AudioLevelSampler,
  VadOptions,
  VoiceActivityDetector,
  VoiceActivityEvent,
  VoiceActivitySnapshot,
  VoiceActivityState,
} from './vad';
export type { WebAudioVadHandle } from './webAudioVad';
export type {
  SpeechRecognitionAlternativeLike,
  SpeechRecognitionErrorEventLike,
  SpeechRecognitionEventLike,
  SpeechRecognitionLike,
} from './speech';
