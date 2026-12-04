import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import multer from 'multer';
import mammoth from 'mammoth';
import { PDFParse } from 'pdf-parse';
import { GoogleGenAI } from '@google/genai';
import {
  concatPcmToWav,
  getWavDurationSeconds,
  parseWavBuffer,
  wavBufferToMp3,
} from './audioUtils.js';
import { fetchKiriVoices, synthesizeKiriSpeech } from './kiriService.js';
import { formatEdgePitch, formatEdgeRate, getEdgeVoices, synthesizeEdgeSpeech } from './edgeService.js';
import {
  deleteLocalVoiceProfile,
  getLocalProfileAudioPath,
  isVoxModelReady,
  isVoxVenvInstalled,
  listLocalVoiceProfiles,
  saveLocalVoiceProfile,
  synthesizeVoxSpeech,
  warmupVoxModel,
} from './voxService.js';
import { KIRITTS_VOICES, PREBUILT_VOICES, SUPPORTED_LANGUAGES } from './voicesData.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');

const app = express();
const PORT = Number(process.env.PORT) || 3001;
const HOST = process.env.HOST || '0.0.0.0';

function timingSafeMatch(a, b) {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

app.use(cors());
app.use(express.json({ limit: '50mb' }));

// Optional password lock for public cloud deployments (enabled only when APP_PASSWORD is set)
app.use((req, res, next) => {
  const expectedPassword = (process.env.APP_PASSWORD || '').trim();
  if (!expectedPassword || req.path === '/api/health') {
    return next();
  }

  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Basic ')) {
    const decoded = Buffer.from(authHeader.slice(6), 'base64').toString('utf8');
    const sepIdx = decoded.indexOf(':');
    const providedPassword = sepIdx >= 0 ? decoded.slice(sepIdx + 1) : '';
    const expectedUser = (process.env.APP_USERNAME || '').trim();
    const providedUser = sepIdx >= 0 ? decoded.slice(0, sepIdx) : '';

    const userOk = !expectedUser || timingSafeMatch(providedUser, expectedUser);
    if (userOk && timingSafeMatch(providedPassword, expectedPassword)) {
      return next();
    }
  }

  res.set('WWW-Authenticate', 'Basic realm="Gemini TTS Studio"');
  return res.status(401).send('Authentication required.');
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

const PACING_STYLE_MAP = {
  slow: 'speaking slowly and deliberately',
  measured: 'measured, calm pacing',
  natural: '',
  brisk: 'speaking briskly and energetically',
  fast: 'fast-paced, rapid delivery',
};

function resolveApiKey(req) {
  const headerKey = req.headers['x-gemini-api-key'];
  if (typeof headerKey === 'string' && headerKey.trim()) {
    return headerKey.trim();
  }
  return (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
}

function resolveKiriApiKey(req) {
  const headerKey = req.headers['x-kiritts-api-key'];
  if (typeof headerKey === 'string' && headerKey.trim()) {
    return headerKey.trim();
  }
  return (process.env.KIRITTS_API_KEY || '').trim();
}

function getKiriApiKey(req) {
  const apiKey = resolveKiriApiKey(req);
  if (!apiKey) {
    const err = new Error('Missing KiriTTS API key. Add KIRITTS_API_KEY in .env or enter it in Settings.');
    err.status = 401;
    throw err;
  }
  return apiKey;
}

function getGenAIClient(req) {
  const apiKey = resolveApiKey(req);
  if (!apiKey) {
    const err = new Error('Missing Gemini API key. Add GEMINI_API_KEY in .env or enter it in Settings.');
    err.status = 401;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { apiVersion: 'v1beta' },
  });
}

function combineStyle(pacing, customStyle) {
  const parts = [];
  const pacingText = PACING_STYLE_MAP[pacing] || '';
  if (pacingText) parts.push(pacingText);
  if (customStyle && customStyle.trim()) parts.push(customStyle.trim());
  return parts.join(', ');
}

function isCustomVoiceId(voiceId) {
  return typeof voiceId === 'string' && (voiceId.startsWith('voice_') || voiceId.startsWith('voicekey_'));
}

function formatApiError(err) {
  const status = err?.status || err?.statusCode || 500;
  const message = err?.message || 'Unexpected server error';
  return { status: Number.isInteger(status) ? status : 500, message };
}

app.get('/api/health', (req, res) => {
  const hasEnvKey = Boolean((process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim());
  const hasKiriEnvKey = Boolean((process.env.KIRITTS_API_KEY || '').trim());
  res.json({ ok: true, hasEnvKey, hasKiriEnvKey });
});

app.get('/api/kiri/voices', async (req, res) => {
  try {
    const apiKey = getKiriApiKey(req);
    const voices = await fetchKiriVoices(apiKey);
    return res.json({ voices });
  } catch (err) {
    const { status, message } = formatApiError(err);
    return res.status(status).json({ error: message, voices: KIRITTS_VOICES });
  }
});

app.get('/api/edge/voices', async (_req, res) => {
  try {
    const voices = await getEdgeVoices();
    return res.json({ voices });
  } catch (err) {
    const { status, message } = formatApiError(err);
    return res.status(status).json({ error: message, voices: [] });
  }
});

app.get('/api/local/status', (_req, res) => {
  res.json({
    installed: isVoxVenvInstalled(),
    modelReady: isVoxModelReady(),
    profiles: listLocalVoiceProfiles(),
  });
});

app.post('/api/local/warmup', async (_req, res) => {
  try {
    await warmupVoxModel();
    return res.json({ ok: true, modelReady: true });
  } catch (err) {
    const { status, message } = formatApiError(err);
    return res.status(status).json({ error: message });
  }
});

app.post('/api/local/profiles', (req, res) => {
  try {
    const { name, promptText, wavBase64 } = req.body;
    if (!name?.trim() || !promptText?.trim() || !wavBase64) {
      return res.status(400).json({
        error: 'Profile name, reference audio, and matching spoken transcript are all required.',
      });
    }
    const profile = saveLocalVoiceProfile({ name, promptText, wavBase64 });
    return res.json({ profile });
  } catch (err) {
    const { status, message } = formatApiError(err);
    return res.status(status).json({ error: message });
  }
});

app.delete('/api/local/profiles/:id', (req, res) => {
  try {
    deleteLocalVoiceProfile(req.params.id);
    return res.json({ ok: true });
  } catch (err) {
    const { status, message } = formatApiError(err);
    return res.status(status).json({ error: message });
  }
});

app.get('/api/voices', async (req, res) => {
  const includeLibrary = req.query.includeLibrary === 'true';
  const basePayload = {
    prebuilt: PREBUILT_VOICES,
    kiriVoices: KIRITTS_VOICES,
    languages: SUPPORTED_LANGUAGES,
  };

  if (!includeLibrary) {
    return res.json({ ...basePayload, library: [], nextPageToken: null });
  }

  try {
    const client = getGenAIClient(req);
    const params = {
      page_size: Number(req.query.page_size) || 50,
    };

    if (req.query.search) params.search = String(req.query.search);
    if (req.query.gender) params.gender = [String(req.query.gender)];
    if (req.query.pitch) params.pitch = [String(req.query.pitch)];
    if (req.query.language_code) params.language_code = [String(req.query.language_code)];
    if (req.query.type) params.type = [String(req.query.type)];
    if (req.query.page_token) params.page_token = String(req.query.page_token);

    const response = await client.voices.list(params);
    return res.json({
      ...basePayload,
      library: response.voices ?? [],
      nextPageToken: response.next_page_token ?? null,
    });
  } catch (err) {
    const { status, message } = formatApiError(err);
    return res.status(status).json({ error: message, ...basePayload });
  }
});

app.post('/api/voices/create', async (req, res) => {
  try {
    const client = getGenAIClient(req);
    const {
      model = 'gemini-3.8-flash-tts',
      display_name,
      gender,
      language_code = 'en-US',
      prompt,
      base_voice,
    } = req.body;

    if (!display_name?.trim() || !prompt?.trim()) {
      return res.status(400).json({ error: 'Display name and voice description prompt are required.' });
    }

    const voicePayload = {
      model,
      type: 'prompted',
      display_name: display_name.trim(),
      language_code,
      prompted: {
        input: prompt.trim(),
        ...(base_voice ? { base_voice } : {}),
      },
      ...(gender ? { gender } : {}),
    };

    const createdVoice = await client.voices.create({
      store: true,
      voice: voicePayload,
    });

    return res.json({
      voice: createdVoice,
      sampleAudioBase64: createdVoice.sample_audio?.data ?? null,
      mimeType: createdVoice.sample_audio?.mime_type ?? 'audio/wav',
    });
  } catch (err) {
    const { status, message } = formatApiError(err);
    return res.status(status).json({ error: message });
  }
});

app.post('/api/voices/replicate', async (req, res) => {
  try {
    const client = getGenAIClient(req);
    const {
      model = 'gemini-3.8-flash-tts',
      display_name,
      gender,
      language_code = 'km-KH',
      store = true,
      sourceAudioBase64,
      sourceMimeType = 'audio/wav',
      consentAudioBase64,
      consentMimeType = 'audio/wav',
    } = req.body;

    if (!display_name?.trim()) {
      return res.status(400).json({ error: 'Display name is required.' });
    }
    if (!sourceAudioBase64 || !consentAudioBase64) {
      return res.status(400).json({
        error: 'Both a reference audio sample and a consent recording are required.',
      });
    }

    const voicePayload = {
      model,
      type: 'replicated',
      display_name: display_name.trim(),
      ...(language_code ? { language_code } : {}),
      ...(gender ? { gender } : {}),
      replicated: {
        source_audio: {
          mime_type: sourceMimeType,
          data: sourceAudioBase64,
        },
        consent_audio: {
          mime_type: consentMimeType,
          data: consentAudioBase64,
        },
      },
    };

    const replicatedVoice = await client.voices.create({
      store: Boolean(store),
      voice: voicePayload,
    });

    const voiceId = replicatedVoice.id || replicatedVoice.key || '';
    const normalizedVoice = {
      ...replicatedVoice,
      id: voiceId,
      display_name: replicatedVoice.display_name || display_name.trim(),
      type: 'replicated',
    };

    return res.json({
      voice: normalizedVoice,
      voiceId,
      sampleAudioBase64: replicatedVoice.sample_audio?.data ?? null,
      mimeType: replicatedVoice.sample_audio?.mime_type ?? 'audio/wav',
    });
  } catch (err) {
    const { status, message } = formatApiError(err);
    return res.status(status).json({ error: message });
  }
});

app.delete('/api/voices/:id', async (req, res) => {
  try {
    const client = getGenAIClient(req);
    await client.voices.delete(req.params.id);
    return res.json({ ok: true });
  } catch (err) {
    const { status, message } = formatApiError(err);
    return res.status(status).json({ error: message });
  }
});

app.post('/api/tts', async (req, res) => {
  try {
    const {
      engine = 'gemini',
      mode = 'single',
      model = 'gemini-3.8-flash-tts',
      text = '',
      voice = 'Kore',
      language = '',
      style = '',
      pacing = 'natural',
      kiriSpeed = 1.0,
      kiriInstructions = '',
      kiriStability = '',
      kiriVoiceMatching = '',
      edgeSpeed = 1.0,
      edgePitch = 0,
      localCfg = 2.0,
      localSteps = 8,
      speakers = [],
      turns = [],
    } = req.body;

    if (engine === 'local') {
      const resolveLocalItem = (itemText, profileId) => {
        const ref = profileId && profileId !== 'default' ? getLocalProfileAudioPath(profileId) : null;
        return {
          text: itemText,
          prompt_wav_path: ref?.wavPath || null,
          prompt_text: ref?.promptText || null,
          cfg_value: Number(localCfg) || 2.0,
          inference_timesteps: Number(localSteps) || 8,
        };
      };

      if (mode === 'single') {
        if (!text.trim()) {
          return res.status(400).json({ error: 'Please enter some text to synthesize.' });
        }
        const result = await synthesizeVoxSpeech([resolveLocalItem(text.trim(), voice)]);
        return res.json({
          wavBase64: result.wavBase64,
          mimeType: 'audio/wav',
          durationSec: result.durationSec,
          elapsedSec: result.elapsedSec,
          synthesisMode: 'local-voxpocket',
        });
      }

      const validTurns = (turns || []).filter((t) => t.text && t.text.trim());
      if (validTurns.length === 0) {
        return res.status(400).json({ error: 'Add at least one dialogue line with text.' });
      }
      const speakerMap = new Map();
      for (const sp of speakers) {
        if (sp.speaker) speakerMap.set(sp.speaker, sp);
      }
      const items = validTurns.map((turn) => {
        const sp = speakerMap.get(turn.speaker) || speakers[0];
        return resolveLocalItem(turn.text.trim(), sp?.voice || 'default');
      });
      const result = await synthesizeVoxSpeech(items);
      return res.json({
        wavBase64: result.wavBase64,
        mimeType: 'audio/wav',
        durationSec: result.durationSec,
        elapsedSec: result.elapsedSec,
        synthesisMode: 'local-voxpocket-dialogue',
      });
    }

    if (engine === 'edge') {
      const rate = formatEdgeRate(edgeSpeed);
      const pitch = formatEdgePitch(edgePitch);

      if (mode === 'single') {
        if (!text.trim()) {
          return res.status(400).json({ error: 'Please enter some text to synthesize.' });
        }
        const result = await synthesizeEdgeSpeech([
          { text: text.trim(), voice: voice || 'km-KH-SreymomNeural', rate, pitch },
        ]);
        return res.json({
          audioBase64: result.audioBase64,
          mimeType: result.mimeType,
          durationSec: result.durationSec,
          synthesisMode: 'edge-single',
        });
      }

      const validTurns = (turns || []).filter((t) => t.text && t.text.trim());
      if (validTurns.length === 0) {
        return res.status(400).json({ error: 'Add at least one dialogue line with text.' });
      }
      const speakerMap = new Map();
      for (const sp of speakers) {
        if (sp.speaker && sp.voice) speakerMap.set(sp.speaker, sp);
      }
      const items = validTurns.map((turn) => {
        const sp = speakerMap.get(turn.speaker) || speakers[0];
        return {
          text: turn.text.trim(),
          voice: sp?.voice || 'km-KH-SreymomNeural',
          rate,
          pitch,
        };
      });
      const result = await synthesizeEdgeSpeech(items);
      return res.json({
        audioBase64: result.audioBase64,
        mimeType: result.mimeType,
        durationSec: result.durationSec,
        synthesisMode: 'edge-dialogue',
      });
    }

    if (engine === 'kiri') {
      const kiriKey = getKiriApiKey(req);
      let wavBuffer;
      let synthesisMode = mode === 'single' ? 'kiri-single' : 'kiri-dialogue';

      if (mode === 'single') {
        if (!text.trim()) {
          return res.status(400).json({ error: 'Please enter some text to synthesize.' });
        }
        wavBuffer = await synthesizeKiriSpeech(kiriKey, {
          text: text.trim(),
          voice: voice || 'Maly',
          speed: kiriSpeed,
          instructions: kiriInstructions,
          stability: kiriStability,
          voice_matching: kiriVoiceMatching,
        });
      } else {
        const validTurns = (turns || []).filter((t) => t.text && t.text.trim());
        if (validTurns.length === 0) {
          return res.status(400).json({ error: 'Add at least one dialogue line with text.' });
        }

        const speakerMap = new Map();
        for (const sp of speakers) {
          if (sp.speaker && sp.voice) {
            speakerMap.set(sp.speaker, sp);
          }
        }

        const pcmFrames = [];
        let sampleRate = 48000;
        for (const turn of validTurns) {
          const sp = speakerMap.get(turn.speaker) || speakers[0];
          const turnVoice = sp?.voice || 'Maly';
          const turnInstr = (turn.style || kiriInstructions || '').trim().slice(0, 100);
          const turnWav = await synthesizeKiriSpeech(kiriKey, {
            text: turn.text.trim(),
            voice: turnVoice,
            speed: turnInstr ? 1.0 : kiriSpeed,
            instructions: turnInstr,
            stability: kiriStability,
            voice_matching: kiriVoiceMatching,
          });
          const parsed = parseWavBuffer(turnWav);
          sampleRate = parsed.sampleRate || 48000;
          pcmFrames.push(parsed.pcm);
        }

        wavBuffer = concatPcmToWav(pcmFrames, sampleRate, 180);
      }

      const durationSec = getWavDurationSeconds(wavBuffer);
      return res.json({
        wavBase64: wavBuffer.toString('base64'),
        mimeType: 'audio/wav',
        durationSec,
        synthesisMode,
      });
    }

    const client = getGenAIClient(req);

    let wavBuffer;
    let synthesisMode = mode;

    if (mode === 'single') {
      if (!text.trim()) {
        return res.status(400).json({ error: 'Please enter some text to synthesize.' });
      }

      const combinedStyle = combineStyle(pacing, style);
      const textItem = {
        type: 'text',
        text: text.trim(),
        ...(combinedStyle
          ? {
              annotations: [
                {
                  type: 'speech_metadata',
                  style: combinedStyle,
                },
              ],
            }
          : {}),
      };

      const speechEntry = {
        voice,
        ...(language ? { language } : {}),
      };

      const interaction = await client.interactions.create({
        model,
        input: [{ type: 'user_input', content: [textItem] }],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [speechEntry],
        },
      });

      if (!interaction.output_audio?.data) {
        return res.status(502).json({ error: 'No audio was returned by Gemini TTS.' });
      }

      wavBuffer = Buffer.from(interaction.output_audio.data, 'base64');
    } else {
      const validTurns = (turns || []).filter((t) => t.text && t.text.trim());
      if (validTurns.length === 0) {
        return res.status(400).json({ error: 'Add at least one dialogue line with text.' });
      }

      const speakerMap = new Map();
      for (const sp of speakers) {
        if (sp.speaker && sp.voice) {
          speakerMap.set(sp.speaker, sp);
        }
      }

      const activeSpeakerNames = [...new Set(validTurns.map((t) => t.speaker))];
      const activeSpeakers = activeSpeakerNames
        .map((name) => speakerMap.get(name))
        .filter(Boolean);

      if (activeSpeakers.length === 0) {
        return res.status(400).json({ error: 'Configure at least one speaker voice.' });
      }

      const usesCustomVoice = activeSpeakers.some((sp) => isCustomVoiceId(sp.voice));
      const canUseNativeMultiSpeaker = activeSpeakers.length <= 2 && !usesCustomVoice;

      if (canUseNativeMultiSpeaker) {
        synthesisMode = 'dialogue-native';
        const contentItems = validTurns.map((turn) => {
          const turnStyle = combineStyle(pacing, turn.style || style);
          return {
            type: 'text',
            text: turn.text.trim(),
            annotations: [
              {
                type: 'speech_metadata',
                speaker: turn.speaker,
                ...(turnStyle ? { style: turnStyle } : {}),
              },
            ],
          };
        });

        const interaction = await client.interactions.create({
          model,
          input: [{ type: 'user_input', content: contentItems }],
          response_format: { type: 'audio' },
          generation_config: {
            speech_config: {
              speakers: activeSpeakers.map((sp) => ({
                speaker: sp.speaker,
                voice: sp.voice,
                ...(sp.language ? { language: sp.language } : language ? { language } : {}),
              })),
            },
          },
        });

        if (!interaction.output_audio?.data) {
          return res.status(502).json({ error: 'No audio was returned by Gemini TTS.' });
        }

        wavBuffer = Buffer.from(interaction.output_audio.data, 'base64');
      } else {
        // Synthesize per turn using raw L16 PCM and stitch together
        synthesisMode = 'dialogue-stitched';
        const pcmFrames = [];

        for (const turn of validTurns) {
          const sp = speakerMap.get(turn.speaker) || activeSpeakers[0];
          const turnStyle = combineStyle(pacing, turn.style || style);
          const turnLang = sp.language || language || '';

          const interaction = await client.interactions.create({
            model,
            input: [
              {
                type: 'user_input',
                content: [
                  {
                    type: 'text',
                    text: turn.text.trim(),
                    ...(turnStyle
                      ? {
                          annotations: [{ type: 'speech_metadata', style: turnStyle }],
                        }
                      : {}),
                  },
                ],
              },
            ],
            response_format: {
              type: 'audio',
              mime_type: 'audio/l16',
              sample_rate: 24000,
            },
            generation_config: {
              speech_config: [
                {
                  voice: sp.voice,
                  ...(turnLang ? { language: turnLang } : {}),
                },
              ],
            },
          });

          if (!interaction.output_audio?.data) {
            return res.status(502).json({ error: `No audio returned for speaker "${turn.speaker}".` });
          }

          const rawBuf = Buffer.from(interaction.output_audio.data, 'base64');
          const { pcm } = parseWavBuffer(rawBuf);
          pcmFrames.push(pcm);
        }

        wavBuffer = concatPcmToWav(pcmFrames, 24000, 180);
      }
    }

    const durationSec = getWavDurationSeconds(wavBuffer);
    return res.json({
      wavBase64: wavBuffer.toString('base64'),
      mimeType: 'audio/wav',
      durationSec,
      synthesisMode,
    });
  } catch (err) {
    const { status, message } = formatApiError(err);
    return res.status(status).json({ error: message });
  }
});

app.post('/api/convert-mp3', (req, res) => {
  try {
    const { wavBase64, kbps = 128 } = req.body;
    if (!wavBase64) {
      return res.status(400).json({ error: 'Missing wavBase64 payload.' });
    }
    const wavBuffer = Buffer.from(wavBase64, 'base64');
    const mp3Buffer = wavBufferToMp3(wavBuffer, Number(kbps) || 128);
    return res.json({
      mp3Base64: mp3Buffer.toString('base64'),
      mimeType: 'audio/mpeg',
    });
  } catch (err) {
    const { status, message } = formatApiError(err);
    return res.status(status).json({ error: message });
  }
});

function cleanSubtitleText(raw) {
  return raw
    .replace(/^\d+\s*$/gm, '')
    .replace(/\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}[,.]\d{3}.*$/gm, '')
    .replace(/^WEBVTT.*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

app.post('/api/extract-text', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded.' });
    }

    const filename = req.file.originalname || 'document';
    const ext = path.extname(filename).toLowerCase();
    let text = '';

    if (['.txt', '.md', '.csv', '.json', '.log'].includes(ext)) {
      text = req.file.buffer.toString('utf8');
    } else if (['.srt', '.vtt'].includes(ext)) {
      text = cleanSubtitleText(req.file.buffer.toString('utf8'));
    } else if (ext === '.docx') {
      const result = await mammoth.extractRawText({ buffer: req.file.buffer });
      text = result.value || '';
    } else if (ext === '.pdf') {
      const parser = new PDFParse({ data: req.file.buffer });
      try {
        const result = await parser.getText();
        text = result.text || '';
      } finally {
        await parser.destroy();
      }
    } else {
      return res.status(400).json({
        error: `Unsupported file type "${ext}". Supported: .txt, .md, .srt, .vtt, .csv, .docx, .pdf`,
      });
    }

    const normalized = text.replace(/\r\n/g, '\n').trim();
    const wordCount = normalized ? normalized.split(/\s+/).length : 0;

    return res.json({
      filename,
      text: normalized,
      charCount: normalized.length,
      wordCount,
    });
  } catch (err) {
    const { status, message } = formatApiError(err);
    return res.status(status).json({ error: message });
  }
});

if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.listen(PORT, HOST, () => {
  console.log(`Gemini TTS Studio backend listening on http://${HOST}:${PORT}`);
});
