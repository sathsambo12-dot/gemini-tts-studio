import type {
  DialogueTurn,
  KiriVoiceMatching,
  LanguageOption,
  LocalVoiceProfile,
  PacingPreset,
  SpeakerConfigItem,
  TtsEngine,
  TtsMode,
  TtsModel,
  VoiceOption,
} from './types';

function buildHeaders(
  geminiKey: string,
  kiriKey?: string,
  extra?: Record<string, string>,
): HeadersInit {
  const headers: Record<string, string> = { ...(extra || {}) };
  if (geminiKey.trim()) {
    headers['x-gemini-api-key'] = geminiKey.trim();
  }
  if (kiriKey?.trim()) {
    headers['x-kiritts-api-key'] = kiriKey.trim();
  }
  return headers;
}

async function parseJsonResponse<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export async function fetchHealth(): Promise<{
  ok: boolean;
  hasEnvKey: boolean;
  hasKiriEnvKey: boolean;
}> {
  const res = await fetch('/api/health');
  return parseJsonResponse(res);
}

export async function fetchVoices(
  apiKey: string,
  options?: {
    includeLibrary?: boolean;
    search?: string;
    gender?: string;
    pitch?: string;
    language_code?: string;
    type?: string;
    page_size?: number;
    page_token?: string;
  },
): Promise<{
  prebuilt: VoiceOption[];
  kiriVoices: VoiceOption[];
  languages: LanguageOption[];
  library: VoiceOption[];
  nextPageToken: string | null;
}> {
  const params = new URLSearchParams();
  if (options?.includeLibrary) params.set('includeLibrary', 'true');
  if (options?.search) params.set('search', options.search);
  if (options?.gender) params.set('gender', options.gender);
  if (options?.pitch) params.set('pitch', options.pitch);
  if (options?.language_code) params.set('language_code', options.language_code);
  if (options?.type) params.set('type', options.type);
  if (options?.page_size) params.set('page_size', String(options.page_size));
  if (options?.page_token) params.set('page_token', options.page_token);

  const res = await fetch(`/api/voices?${params.toString()}`, {
    headers: buildHeaders(apiKey),
  });
  return parseJsonResponse(res);
}

export async function fetchKiriVoicesApi(kiriKey: string): Promise<{ voices: VoiceOption[] }> {
  const res = await fetch('/api/kiri/voices', {
    headers: buildHeaders('', kiriKey),
  });
  return parseJsonResponse(res);
}

export async function fetchEdgeVoicesApi(): Promise<{ voices: VoiceOption[] }> {
  const res = await fetch('/api/edge/voices');
  return parseJsonResponse(res);
}

export async function fetchLocalStatusApi(): Promise<{
  installed: boolean;
  modelReady: boolean;
  profiles: LocalVoiceProfile[];
}> {
  const res = await fetch('/api/local/status');
  return parseJsonResponse(res);
}

export async function warmupLocalModelApi(): Promise<{ ok: boolean; modelReady: boolean }> {
  const res = await fetch('/api/local/warmup', { method: 'POST' });
  return parseJsonResponse(res);
}

export async function saveLocalVoiceProfileApi(payload: {
  name: string;
  promptText: string;
  wavBase64: string;
}): Promise<{ profile: LocalVoiceProfile }> {
  const res = await fetch('/api/local/profiles', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonResponse(res);
}

export async function deleteLocalVoiceProfileApi(id: string): Promise<void> {
  const res = await fetch(`/api/local/profiles/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  await parseJsonResponse(res);
}

export async function createDesignedVoice(
  apiKey: string,
  payload: {
    model: TtsModel;
    display_name: string;
    gender?: string;
    language_code: string;
    prompt: string;
    base_voice?: string;
  },
): Promise<{
  voice: VoiceOption;
  sampleAudioBase64: string | null;
  mimeType: string;
}> {
  const res = await fetch('/api/voices/create', {
    method: 'POST',
    headers: buildHeaders(apiKey, '', { 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return parseJsonResponse(res);
}

export async function replicateVoice(
  apiKey: string,
  payload: {
    model: TtsModel;
    display_name: string;
    gender?: string;
    language_code: string;
    store: boolean;
    sourceAudioBase64: string;
    sourceMimeType: string;
    consentAudioBase64: string;
    consentMimeType: string;
  },
): Promise<{
  voice: VoiceOption;
  voiceId: string;
  sampleAudioBase64: string | null;
  mimeType: string;
}> {
  const res = await fetch('/api/voices/replicate', {
    method: 'POST',
    headers: buildHeaders(apiKey, '', { 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return parseJsonResponse(res);
}

export async function deleteCustomVoice(apiKey: string, id: string): Promise<void> {
  const res = await fetch(`/api/voices/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: buildHeaders(apiKey),
  });
  await parseJsonResponse(res);
}

export async function synthesizeSpeech(
  apiKey: string,
  kiriKey: string,
  payload: {
    engine: TtsEngine;
    mode: TtsMode;
    model: TtsModel;
    text: string;
    voice: string;
    language: string;
    style: string;
    pacing: PacingPreset;
    kiriSpeed: number;
    kiriInstructions: string;
    kiriStability: string;
    kiriVoiceMatching: KiriVoiceMatching;
    edgeSpeed: number;
    edgePitch: number;
    localCfg: number;
    localSteps: number;
    speakers: SpeakerConfigItem[];
    turns: DialogueTurn[];
  },
): Promise<{
  wavBase64?: string;
  audioBase64?: string;
  mimeType: string;
  durationSec: number;
  synthesisMode: string;
}> {
  const res = await fetch('/api/tts', {
    method: 'POST',
    headers: buildHeaders(apiKey, kiriKey, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return parseJsonResponse(res);
}

export async function convertWavToMp3(wavBase64: string, kbps = 128): Promise<string> {
  const res = await fetch('/api/convert-mp3', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ wavBase64, kbps }),
  });
  const data = await parseJsonResponse<{ mp3Base64: string }>(res);
  return data.mp3Base64;
}

export async function extractTextFromFile(file: File): Promise<{
  filename: string;
  text: string;
  charCount: number;
  wordCount: number;
}> {
  const formData = new FormData();
  formData.append('file', file);
  const res = await fetch('/api/extract-text', {
    method: 'POST',
    body: formData,
  });
  return parseJsonResponse(res);
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function base64ToBlobUrl(base64: string, mimeType: string): string {
  const bytes = base64ToUint8Array(base64);
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: mimeType });
  return URL.createObjectURL(blob);
}

export function triggerDownloadBase64(base64: string, mimeType: string, filename: string): void {
  const url = base64ToBlobUrl(base64, mimeType);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function encodeFloat32PcmToWavBuffer(channelData: Float32Array, sampleRate: number): ArrayBuffer {
  const pcmBytes = channelData.length * 2;
  const buffer = new ArrayBuffer(44 + pcmBytes);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + pcmBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, pcmBytes, true);

  let offset = 44;
  for (let i = 0; i < channelData.length; i++) {
    const s = Math.max(-1, Math.min(1, channelData[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return buffer;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * Decode any browser-supported audio file/recording and resample to 24 kHz mono 16-bit WAV.
 */
export async function convertBlobTo24kMonoWavBase64(
  blob: Blob,
): Promise<{ base64: string; previewUrl: string; durationSec: number }> {
  const rawBuffer = await blob.arrayBuffer();
  const audioCtx = new AudioContext();
  try {
    const decoded = await audioCtx.decodeAudioData(rawBuffer.slice(0));
    const targetRate = 24000;
    const frameCount = Math.max(1, Math.ceil(decoded.duration * targetRate));
    const offline = new OfflineAudioContext(1, frameCount, targetRate);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start(0);
    const rendered = await offline.startRendering();
    const wavBuffer = encodeFloat32PcmToWavBuffer(rendered.getChannelData(0), targetRate);
    const wavBlob = new Blob([wavBuffer], { type: 'audio/wav' });
    return {
      base64: arrayBufferToBase64(wavBuffer),
      previewUrl: URL.createObjectURL(wavBlob),
      durationSec: Number(decoded.duration.toFixed(1)),
    };
  } finally {
    await audioCtx.close();
  }
}

export async function downloadClipAsWav(
  audioBase64: string,
  mimeType: string,
  filename: string,
): Promise<void> {
  if (mimeType === 'audio/wav') {
    triggerDownloadBase64(audioBase64, 'audio/wav', filename);
    return;
  }
  const bytes = base64ToUint8Array(audioBase64);
  const audioCtx = new AudioContext();
  try {
    const decoded = await audioCtx.decodeAudioData(bytes.buffer.slice(0) as ArrayBuffer);
    const buffer = encodeFloat32PcmToWavBuffer(decoded.getChannelData(0), decoded.sampleRate);
    const blob = new Blob([buffer], { type: 'audio/wav' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } finally {
    await audioCtx.close();
  }
}

export async function downloadClipAsMp3(
  audioBase64: string,
  mimeType: string,
  filename: string,
): Promise<void> {
  if (mimeType === 'audio/mpeg') {
    triggerDownloadBase64(audioBase64, 'audio/mpeg', filename);
    return;
  }
  const mp3Base64 = await convertWavToMp3(audioBase64, 128);
  triggerDownloadBase64(mp3Base64, 'audio/mpeg', filename);
}
