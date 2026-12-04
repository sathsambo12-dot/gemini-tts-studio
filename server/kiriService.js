import { concatPcmToWav, parseWavBuffer } from './audioUtils.js';

const KIRI_BASE_URL = 'https://api.kiritts.com/v1';

async function parseKiriError(res) {
  const raw = await res.text();
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed?.detail === 'string') return parsed.detail;
    if (typeof parsed?.error?.message === 'string') return parsed.error.message;
  } catch {
    // Non-JSON error response
  }
  return raw || `KiriTTS request failed (${res.status})`;
}

/**
 * Split long text into chunks under maxChars, preferring paragraph, Khmer ។, or sentence breaks.
 */
export function splitTextIntoChunks(text, maxChars = 3800) {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) return [trimmed];

  const chunks = [];
  let remaining = trimmed;

  while (remaining.length > maxChars) {
    const slice = remaining.slice(0, maxChars);
    let breakAt = Math.max(
      slice.lastIndexOf('\n'),
      slice.lastIndexOf('។'),
      slice.lastIndexOf('. '),
      slice.lastIndexOf('! '),
      slice.lastIndexOf('? '),
      slice.lastIndexOf(' '),
    );
    if (breakAt < Math.floor(maxChars * 0.4)) {
      breakAt = maxChars;
    } else if (slice[breakAt] === '។' || slice[breakAt] === '.') {
      breakAt += 1;
    }
    const piece = remaining.slice(0, breakAt).trim();
    if (piece) chunks.push(piece);
    remaining = remaining.slice(breakAt).trim();
  }

  if (remaining) chunks.push(remaining);
  return chunks;
}

export async function fetchKiriVoices(apiKey) {
  const res = await fetch(`${KIRI_BASE_URL}/voices`, {
    headers: {
      Authorization: `Bearer ${apiKey}`,
    },
  });

  if (!res.ok) {
    const err = new Error(await parseKiriError(res));
    err.status = res.status;
    throw err;
  }

  const json = await res.json();
  const list = Array.isArray(json?.data) ? json.data : [];
  return list.map((v) => ({
    id: v.voice_id || v.name,
    display_name: v.name || v.voice_id,
    gender: v.gender || undefined,
    category: v.category || 'Standard',
    tone: v.category === 'Cloned' ? 'Cloned' : 'Standard',
    type: v.category === 'Cloned' ? 'cloned' : 'standard',
    description: v.description || undefined,
  }));
}

async function synthesizeSingleKiriChunk(
  apiKey,
  { text, voice = 'Maly', speed = 1.0, instructions = '', stability, voice_matching },
) {
  const body = {
    model: 'kiritts',
    input: text,
    voice,
    response_format: 'wav',
  };

  const cleanInstructions = (instructions || '').trim().slice(0, 100);
  const numericSpeed = Number(speed);

  // KiriTTS rejects speed != 1.0 when instructions are provided.
  if (cleanInstructions) {
    body.instructions = cleanInstructions;
  } else if (Number.isFinite(numericSpeed) && numericSpeed !== 1.0) {
    body.speed = Math.min(1.2, Math.max(0.7, Number(numericSpeed.toFixed(2))));
  }

  if (stability !== undefined && stability !== null && stability !== '') {
    const numStability = Number(stability);
    if (Number.isFinite(numStability)) {
      body.stability = Math.min(2.5, Math.max(0.1, Number(numStability.toFixed(2))));
    }
  }

  if (voice_matching === 'natural' || voice_matching === 'precise') {
    body.voice_matching = voice_matching;
  }

  const res = await fetch(`${KIRI_BASE_URL}/audio/speech`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const err = new Error(await parseKiriError(res));
    err.status = res.status;
    throw err;
  }

  const arrayBuf = await res.arrayBuffer();
  return Buffer.from(arrayBuf);
}

/**
 * Synthesize text with KiriTTS, automatically splitting and stitching if text exceeds 4,096 chars.
 */
export async function synthesizeKiriSpeech(apiKey, options) {
  const chunks = splitTextIntoChunks(options.text, 3800);
  if (chunks.length === 1) {
    return synthesizeSingleKiriChunk(apiKey, { ...options, text: chunks[0] });
  }

  const pcmFrames = [];
  let sampleRate = 48000;
  for (const chunk of chunks) {
    const wavBuf = await synthesizeSingleKiriChunk(apiKey, { ...options, text: chunk });
    const parsed = parseWavBuffer(wavBuf);
    sampleRate = parsed.sampleRate || 48000;
    pcmFrames.push(parsed.pcm);
  }
  return concatPcmToWav(pcmFrames, sampleRate, 120);
}
