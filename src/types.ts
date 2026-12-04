export interface VoiceOption {
  id: string;
  key?: string;
  display_name: string;
  tone?: string;
  type?: string;
  category?: string;
  locale?: string;
  language_code?: string;
  accent?: string;
  gender?: string;
  pitch?: string;
  description?: string;
}

export interface LocalVoiceProfile {
  id: string;
  display_name: string;
  promptText: string;
  wavFilename: string;
  createdAt: string;
}

export interface LanguageOption {
  code: string;
  label: string;
}

export interface SpeakerConfigItem {
  id: string;
  speaker: string;
  voice: string;
  language: string;
}

export interface DialogueTurn {
  id: string;
  speaker: string;
  text: string;
  style: string;
}

export type TtsEngine = 'local' | 'edge' | 'gemini' | 'kiri';
export type TtsMode = 'single' | 'dialogue';
export type TtsModel = 'gemini-3.8-flash-tts' | 'gemini-3.8-flash-lite-tts';
export type PacingPreset = 'slow' | 'measured' | 'natural' | 'brisk' | 'fast';
export type KiriVoiceMatching = '' | 'natural' | 'precise';

export interface HistoryClip {
  id: string;
  title: string;
  engine: TtsEngine;
  mode: TtsMode;
  model: string;
  voiceLabel: string;
  durationSec: number;
  synthesisMode: string;
  audioBase64: string;
  audioUrl: string;
  mimeType: string;
  createdAt: string;
}
