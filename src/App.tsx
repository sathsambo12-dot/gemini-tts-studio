import React, { useEffect, useRef, useState } from 'react';
import {
  AudioWaveform,
  ChevronDown,
  ChevronUp,
  Download,
  FileText,
  KeyRound,
  Library,
  Loader2,
  Mic,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  Users,
  Wand2,
} from 'lucide-react';
import {
  base64ToBlobUrl,
  deleteLocalVoiceProfileApi,
  downloadClipAsMp3,
  downloadClipAsWav,
  extractTextFromFile,
  fetchEdgeVoicesApi,
  fetchHealth,
  fetchKiriVoicesApi,
  fetchLocalStatusApi,
  fetchVoices,
  synthesizeSpeech,
  warmupLocalModelApi,
} from './api';
import { AudioPlayerBar } from './components/AudioPlayerBar';
import { LocalCloneModal } from './components/LocalCloneModal';
import { SettingsModal } from './components/SettingsModal';
import { VoiceDesignModal } from './components/VoiceDesignModal';
import { VoiceLibraryModal } from './components/VoiceLibraryModal';
import type {
  DialogueTurn,
  HistoryClip,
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

const VOCAL_TAGS = [
  '<short pause>',
  '<long pause>',
  '<laugh>',
  '<chuckle>',
  '<sigh>',
  '<gasp>',
  '<breath>',
  '<whispers>',
  '<cough>',
  '<throat-clearing>',
];

const STYLE_CHIPS = [
  'cheerful and friendly',
  'calm documentary narrator',
  'warm conversational',
  'crisp news anchor',
  'dramatic and suspenseful',
  'soft and soothing',
];

const SAMPLE_PRESETS = [
  {
    label: 'Podcast Intro',
    text: 'Welcome back to Future Sound! <short pause> Today we are exploring how generative audio is transforming storytelling, accessibility, and interactive media.',
    style: 'warm and enthusiastic podcast host',
  },
  {
    label: 'Storytelling',
    text: 'The lantern flickered in the cold night air. <long pause> Did you hear that? <whispers> Someone is standing just beyond the trees.',
    style: 'suspenseful and atmospheric',
  },
  {
    label: 'Khmer Sample',
    text: 'សួស្តី! ស្វាគមន៍មកកាន់កម្មវិធីបង្កើតសំឡេងពីអត្ថបទ។ ថ្ងៃនេះយើងនឹងសាកល្បងអានភាសាខ្មែរឱ្យបានច្បាស់លាស់ និងធម្មជាតិ។',
    style: 'clear native Khmer pronunciation, warm and natural',
  },
];

const DEFAULT_EDGE_VOICES: VoiceOption[] = [
  { id: 'km-KH-SreymomNeural', display_name: 'Sreymom (km-KH)', locale: 'km-KH', gender: 'female' },
  { id: 'km-KH-PisethNeural', display_name: 'Piseth (km-KH)', locale: 'km-KH', gender: 'male' },
  { id: 'en-US-AriaNeural', display_name: 'Aria (en-US)', locale: 'en-US', gender: 'female' },
  { id: 'en-US-GuyNeural', display_name: 'Guy (en-US)', locale: 'en-US', gender: 'male' },
];

const INITIAL_SPEAKERS: SpeakerConfigItem[] = [
  { id: 'sp-1', speaker: 'Dr. Anya', voice: 'Kore', language: '' },
  { id: 'sp-2', speaker: 'Liam', voice: 'Puck', language: '' },
];

const INITIAL_TURNS: DialogueTurn[] = [
  {
    id: 'turn-1',
    speaker: 'Dr. Anya',
    text: 'Wait... <short pause> look under that fallen log! Is that a blue-spotted salamander?',
    style: 'whispered urgently',
  },
  {
    id: 'turn-2',
    speaker: 'Liam',
    text: '<gasp> No way! <laugh> We have been searching for this species all season!',
    style: 'warm and enthusiastic',
  },
];

function uid(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

export function App() {
  const [apiKey, setApiKey] = useState<string>(() => localStorage.getItem('gemini_tts_api_key') || '');
  const [kiriApiKey, setKiriApiKey] = useState<string>(
    () => localStorage.getItem('kiritts_api_key') || '',
  );
  const [hasEnvKey, setHasEnvKey] = useState(false);
  const [hasKiriEnvKey, setHasKiriEnvKey] = useState(false);

  const [engine, setEngine] = useState<TtsEngine>('local');
  const [mode, setMode] = useState<TtsMode>('single');
  const [model, setModel] = useState<TtsModel>('gemini-3.8-flash-tts');
  const [prebuiltVoices, setPrebuiltVoices] = useState<VoiceOption[]>([]);
  const [customVoices, setCustomVoices] = useState<VoiceOption[]>([]);
  const [kiriVoices, setKiriVoices] = useState<VoiceOption[]>([]);
  const [edgeVoices, setEdgeVoices] = useState<VoiceOption[]>(DEFAULT_EDGE_VOICES);
  const [edgeLocaleFilter, setEdgeLocaleFilter] = useState<string>('km-KH');
  const [localProfiles, setLocalProfiles] = useState<LocalVoiceProfile[]>([]);
  const [localModelReady, setLocalModelReady] = useState(false);
  const [warmingLocal, setWarmingLocal] = useState(false);
  const [localCfg, setLocalCfg] = useState<number>(2.0);
  const [localSteps, setLocalSteps] = useState<number>(8);
  const [languages, setLanguages] = useState<LanguageOption[]>([]);
  const [loadingKiriVoices, setLoadingKiriVoices] = useState(false);
  const [loadingEdgeVoices, setLoadingEdgeVoices] = useState(false);

  // Single-speaker state
  const [text, setText] = useState(SAMPLE_PRESETS[2].text);
  const [voice, setVoice] = useState('default');
  const [language, setLanguage] = useState('km-KH');
  const [pacing, setPacing] = useState<PacingPreset>('natural');
  const [style, setStyle] = useState(SAMPLE_PRESETS[2].style);

  // KiriTTS-specific state
  const [kiriSpeed, setKiriSpeed] = useState<number>(1.0);
  const [kiriInstructions, setKiriInstructions] = useState<string>('');
  const [kiriStability, setKiriStability] = useState<string>('');
  const [kiriVoiceMatching, setKiriVoiceMatching] = useState<KiriVoiceMatching>('');

  // Edge TTS-specific state
  const [edgeSpeed, setEdgeSpeed] = useState<number>(1.0);
  const [edgePitch, setEdgePitch] = useState<number>(0);

  // Multi-speaker state
  const [speakers, setSpeakers] = useState<SpeakerConfigItem[]>([
    { id: 'sp-1', speaker: 'Sreymom', voice: 'km-KH-SreymomNeural', language: '' },
    { id: 'sp-2', speaker: 'Piseth', voice: 'km-KH-PisethNeural', language: '' },
  ]);
  const [turns, setTurns] = useState<DialogueTurn[]>([
    {
      id: 'turn-1',
      speaker: 'Sreymom',
      text: 'សួស្តីពិសិដ្ឋ! ថ្ងៃនេះការងាររបស់អ្នកយ៉ាងម៉េចដែរ?',
      style: '',
    },
    {
      id: 'turn-2',
      speaker: 'Piseth',
      text: 'សួស្តីស្រីមុំ! ថ្ងៃនេះខ្ញុំសុខសប្បាយ និងរវល់បន្តិច ប៉ុន្តែរីករាយណាស់។',
      style: '',
    },
  ]);
  const [activeTurnId, setActiveTurnId] = useState<string>('turn-1');
  const [showScriptImport, setShowScriptImport] = useState(false);
  const [rawScriptDraft, setRawScriptDraft] = useState('');

  // Generation & UI state
  const [generating, setGenerating] = useState(false);
  const [importingFile, setImportingFile] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [error, setError] = useState('');
  const [history, setHistory] = useState<HistoryClip[]>([]);
  const [activeClip, setActiveClip] = useState<HistoryClip | null>(null);
  const [exportingClipId, setExportingClipId] = useState<string | null>(null);

  // Modals
  const [showSettings, setShowSettings] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'gemini' | 'kiri'>('gemini');
  const [showDesignModal, setShowDesignModal] = useState(false);
  const [designModalTab, setDesignModalTab] = useState<'design' | 'clone'>('design');
  const [showLocalCloneModal, setShowLocalCloneModal] = useState(false);
  const [libraryTarget, setLibraryTarget] = useState<'single' | string | null>(null);

  const singleTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const turnRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const hasGeminiKey = hasEnvKey || Boolean(apiKey.trim());
  const hasKiriKey = hasKiriEnvKey || Boolean(kiriApiKey.trim());
  const hasActiveEngineKey =
    engine === 'edge' || engine === 'local'
      ? true
      : engine === 'gemini'
        ? hasGeminiKey
        : hasKiriKey;

  useEffect(() => {
    fetchHealth()
      .then((res) => {
        setHasEnvKey(res.hasEnvKey);
        setHasKiriEnvKey(res.hasKiriEnvKey);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetchVoices(apiKey, { includeLibrary: hasGeminiKey })
      .then((res) => {
        setPrebuiltVoices(res.prebuilt);
        setKiriVoices(res.kiriVoices || []);
        setLanguages(res.languages);
        if (res.library) {
          const customOnly = res.library.filter((v) => v.id.startsWith('voice_'));
          setCustomVoices(customOnly);
        }
      })
      .catch(() => {
        fetchVoices('', { includeLibrary: false })
          .then((res) => {
            setPrebuiltVoices(res.prebuilt);
            setKiriVoices(res.kiriVoices || []);
            setLanguages(res.languages);
          })
          .catch(() => {});
      });
  }, [apiKey, hasGeminiKey]);

  useEffect(() => {
    setLoadingEdgeVoices(true);
    fetchEdgeVoicesApi()
      .then((res) => {
        if (res.voices?.length) {
          setEdgeVoices(res.voices);
        }
      })
      .catch(() => {})
      .finally(() => setLoadingEdgeVoices(false));
  }, []);

  useEffect(() => {
    fetchLocalStatusApi()
      .then((res) => {
        setLocalModelReady(res.modelReady);
        setLocalProfiles(res.profiles || []);
        if (res.profiles?.length && engine === 'local' && voice === 'default') {
          setVoice(res.profiles[0].id);
        }
      })
      .catch(() => {});
  }, []);

  const refreshKiriVoices = async (keyOverride?: string) => {
    const keyToUse = keyOverride ?? kiriApiKey;
    if (!keyToUse.trim() && !hasKiriEnvKey) return;
    setLoadingKiriVoices(true);
    try {
      const res = await fetchKiriVoicesApi(keyToUse);
      if (res.voices?.length) {
        setKiriVoices(res.voices);
      }
    } catch {
      // Keep default KiriTTS list if fetch fails
    } finally {
      setLoadingKiriVoices(false);
    }
  };

  useEffect(() => {
    if (engine === 'kiri' && hasKiriKey) {
      refreshKiriVoices();
    }
  }, [engine, hasKiriKey]);

  const handleSaveApiKey = (newKey: string) => {
    setApiKey(newKey);
    if (newKey) {
      localStorage.setItem('gemini_tts_api_key', newKey);
    } else {
      localStorage.removeItem('gemini_tts_api_key');
    }
  };

  const handleSaveKiriApiKey = (newKey: string) => {
    setKiriApiKey(newKey);
    if (newKey) {
      localStorage.setItem('kiritts_api_key', newKey);
      refreshKiriVoices(newKey);
    } else {
      localStorage.removeItem('kiritts_api_key');
    }
  };

  const allGeminiVoices = [...customVoices, ...prebuiltVoices];
  const filteredEdgeVoices =
    edgeLocaleFilter === 'ALL'
      ? edgeVoices
      : edgeVoices.filter((v) => v.locale === edgeLocaleFilter);
  const edgeLocales = Array.from(new Set(edgeVoices.map((v) => v.locale).filter(Boolean))) as string[];

  const currentEngineVoices =
    engine === 'local'
      ? [{ id: 'default', display_name: 'Default Khmer Voice' }, ...localProfiles]
      : engine === 'edge'
        ? edgeVoices
        : engine === 'kiri'
          ? kiriVoices
          : allGeminiVoices;

  const handleSwitchEngine = (nextEngine: TtsEngine) => {
    if (nextEngine === engine) return;
    setError('');
    setEngine(nextEngine);

    if (nextEngine === 'local') {
      const validIds = new Set(['default', ...localProfiles.map((p) => p.id)]);
      if (!validIds.has(voice)) {
        setVoice(localProfiles[0]?.id || 'default');
      }
      setSpeakers((prev) =>
        prev.map((sp, i) =>
          validIds.has(sp.voice)
            ? sp
            : { ...sp, voice: localProfiles[i]?.id || 'default' },
        ),
      );
    } else if (nextEngine === 'edge') {
      const validIds = new Set(edgeVoices.map((v) => v.id));
      if (!validIds.has(voice)) {
        setVoice('km-KH-SreymomNeural');
      }
      const fallbackOrder = ['km-KH-SreymomNeural', 'km-KH-PisethNeural'];
      setSpeakers((prev) =>
        prev.map((sp, i) =>
          validIds.has(sp.voice) ? sp : { ...sp, voice: fallbackOrder[i % fallbackOrder.length] },
        ),
      );
    } else if (nextEngine === 'kiri') {
      const validIds = new Set(kiriVoices.map((v) => v.id));
      if (!validIds.has(voice)) {
        setVoice('Maly');
      }
      const fallbackOrder = ['Maly', 'Bora', 'Nita', 'Chanda'];
      setSpeakers((prev) =>
        prev.map((sp, i) =>
          validIds.has(sp.voice) ? sp : { ...sp, voice: fallbackOrder[i % fallbackOrder.length] },
        ),
      );
    } else {
      const validIds = new Set(allGeminiVoices.map((v) => v.id));
      if (!validIds.has(voice)) {
        setVoice('Kore');
      }
      const fallbackOrder = ['Kore', 'Puck', 'Zephyr', 'Charon'];
      setSpeakers((prev) =>
        prev.map((sp, i) =>
          validIds.has(sp.voice) ? sp : { ...sp, voice: fallbackOrder[i % fallbackOrder.length] },
        ),
      );
    }
  };

  const getVoiceDisplayName = (voiceId: string) => {
    if (voiceId === 'default') return 'VoxPocket Default';
    const found = [...localProfiles, ...edgeVoices, ...kiriVoices, ...allGeminiVoices].find(
      (v) => v.id === voiceId,
    );
    return found ? found.display_name : voiceId;
  };

  const insertVocalTag = (tag: string) => {
    if (mode === 'single') {
      const el = singleTextareaRef.current;
      if (!el) {
        setText((prev) => `${prev}${prev.endsWith(' ') || !prev ? '' : ' '}${tag} `);
        return;
      }
      const start = el.selectionStart ?? text.length;
      const end = el.selectionEnd ?? text.length;
      const prefix = text.slice(0, start);
      const suffix = text.slice(end);
      const spacerBefore = prefix && !prefix.endsWith(' ') && !prefix.endsWith('\n') ? ' ' : '';
      const spacerAfter = suffix && !suffix.startsWith(' ') ? ' ' : '';
      const next = `${prefix}${spacerBefore}${tag}${spacerAfter}${suffix}`;
      setText(next);
      requestAnimationFrame(() => {
        el.focus();
        const cursor = start + spacerBefore.length + tag.length + spacerAfter.length;
        el.setSelectionRange(cursor, cursor);
      });
    } else {
      const targetId = activeTurnId || turns[0]?.id;
      const targetTurn = turns.find((t) => t.id === targetId);
      if (!targetTurn) return;
      const el = turnRefs.current[targetId];
      const current = targetTurn.text;
      const start = el?.selectionStart ?? current.length;
      const end = el?.selectionEnd ?? current.length;
      const prefix = current.slice(0, start);
      const suffix = current.slice(end);
      const spacerBefore = prefix && !prefix.endsWith(' ') ? ' ' : '';
      const spacerAfter = suffix && !suffix.startsWith(' ') ? ' ' : '';
      const next = `${prefix}${spacerBefore}${tag}${spacerAfter}${suffix}`;
      updateTurn(targetId, { text: next });
    }
  };

  const handleFileImport = async (file: File) => {
    setError('');
    setImportingFile(true);
    try {
      const result = await extractTextFromFile(file);
      if (!result.text) {
        setError(`"${file.name}" appears to contain no extractable text.`);
        return;
      }
      if (mode === 'single') {
        setText(result.text);
      } else {
        setRawScriptDraft(result.text);
        setShowScriptImport(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to extract text from file.');
    } finally {
      setImportingFile(false);
    }
  };

  const parseScriptToTurns = () => {
    const lines = rawScriptDraft
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    const speakerNamesFound: string[] = [];
    const parsedTurns: DialogueTurn[] = [];

    for (const line of lines) {
      const match = line.match(/^([A-Za-z0-9_.\s-]{1,28}):\s*(.+)$/);
      if (match) {
        const spName = match[1].trim();
        const spokenText = match[2].trim();
        if (!speakerNamesFound.includes(spName)) speakerNamesFound.push(spName);
        parsedTurns.push({ id: uid('turn'), speaker: spName, text: spokenText, style: '' });
      } else if (parsedTurns.length > 0) {
        parsedTurns[parsedTurns.length - 1].text += ` ${line}`;
      } else {
        const defaultSp = speakers[0]?.speaker || 'Speaker 1';
        if (!speakerNamesFound.includes(defaultSp)) speakerNamesFound.push(defaultSp);
        parsedTurns.push({ id: uid('turn'), speaker: defaultSp, text: line, style: '' });
      }
    }

    const voicePool = engine === 'edge' ? filteredEdgeVoices : currentEngineVoices;
    const updatedSpeakers: SpeakerConfigItem[] = speakerNamesFound.map((name, idx) => {
      const existing = speakers.find((s) => s.speaker.toLowerCase() === name.toLowerCase());
      if (existing) return { ...existing, speaker: name };
      const fallbackVoice =
        voicePool[idx % Math.max(1, voicePool.length)]?.id ||
        (engine === 'edge' ? 'km-KH-SreymomNeural' : engine === 'kiri' ? 'Maly' : 'Kore');
      return {
        id: uid('sp'),
        speaker: name,
        voice: fallbackVoice,
        language: '',
      };
    });

    if (updatedSpeakers.length > 0) {
      setSpeakers(updatedSpeakers);
    }
    setTurns(parsedTurns);
    setActiveTurnId(parsedTurns[0].id);
    setShowScriptImport(false);
  };

  const addSpeaker = () => {
    const idx = speakers.length + 1;
    const pool = engine === 'edge' ? filteredEdgeVoices : currentEngineVoices;
    const defaultVoice =
      pool[idx % Math.max(1, pool.length)]?.id ||
      (engine === 'edge' ? 'km-KH-PisethNeural' : engine === 'kiri' ? 'Bora' : 'Zephyr');
    setSpeakers((prev) => [
      ...prev,
      { id: uid('sp'), speaker: `Speaker ${idx}`, voice: defaultVoice, language: '' },
    ]);
  };

  const updateSpeaker = (id: string, patch: Partial<SpeakerConfigItem>) => {
    setSpeakers((prev) => {
      const old = prev.find((s) => s.id === id);
      const next = prev.map((s) => (s.id === id ? { ...s, ...patch } : s));
      if (old && patch.speaker && patch.speaker !== old.speaker) {
        setTurns((tPrev) =>
          tPrev.map((t) => (t.speaker === old.speaker ? { ...t, speaker: patch.speaker! } : t)),
        );
      }
      return next;
    });
  };

  const removeSpeaker = (id: string) => {
    if (speakers.length <= 1) return;
    const target = speakers.find((s) => s.id === id);
    const remaining = speakers.filter((s) => s.id !== id);
    setSpeakers(remaining);
    if (target) {
      setTurns((prev) =>
        prev.map((t) => (t.speaker === target.speaker ? { ...t, speaker: remaining[0].speaker } : t)),
      );
    }
  };

  const addTurn = () => {
    const lastTurn = turns[turns.length - 1];
    const nextSpeakerIdx = lastTurn
      ? (speakers.findIndex((s) => s.speaker === lastTurn.speaker) + 1) % speakers.length
      : 0;
    const newTurn: DialogueTurn = {
      id: uid('turn'),
      speaker: speakers[nextSpeakerIdx]?.speaker || speakers[0]?.speaker || 'Speaker 1',
      text: '',
      style: '',
    };
    setTurns((prev) => [...prev, newTurn]);
    setActiveTurnId(newTurn.id);
  };

  const updateTurn = (id: string, patch: Partial<DialogueTurn>) => {
    setTurns((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  };

  const moveTurn = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= turns.length) return;
    setTurns((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const removeTurn = (id: string) => {
    if (turns.length <= 1) return;
    setTurns((prev) => prev.filter((t) => t.id !== id));
  };

  const openSettingsFor = (tab: 'gemini' | 'kiri') => {
    setSettingsTab(tab);
    setShowSettings(true);
  };

  const handleGenerate = async () => {
    if (!hasActiveEngineKey && engine !== 'edge' && engine !== 'local') {
      openSettingsFor(engine);
      setError(
        engine === 'kiri'
          ? 'Please add your KiriTTS API key in Settings first.'
          : 'Please add your Gemini API key in Settings first.',
      );
      return;
    }

    setError('');
    setGenerating(true);

    try {
      const res = await synthesizeSpeech(apiKey, kiriApiKey, {
        engine,
        mode,
        model,
        text,
        voice,
        language,
        style,
        pacing,
        kiriSpeed,
        kiriInstructions,
        kiriStability,
        kiriVoiceMatching,
        edgeSpeed,
        edgePitch,
        localCfg,
        localSteps,
        speakers,
        turns,
      });

      if (engine === 'local') {
        setLocalModelReady(true);
      }

      const audioBase64 = res.audioBase64 || res.wavBase64 || '';
      const mimeType = res.mimeType || 'audio/wav';
      const audioUrl = base64ToBlobUrl(audioBase64, mimeType);
      const titleSource =
        mode === 'single'
          ? text.trim()
          : turns.map((t) => `${t.speaker}: ${t.text}`).join(' ');
      const title = titleSource.replace(/<[^>]+>/g, '').slice(0, 48) || 'Generated Speech';
      const voiceLabel =
        mode === 'single'
          ? getVoiceDisplayName(voice)
          : speakers.map((s) => `${s.speaker} (${getVoiceDisplayName(s.voice)})`).join(' & ');

      const newClip: HistoryClip = {
        id: uid('clip'),
        title: title + (titleSource.length > 48 ? '…' : ''),
        engine,
        mode,
        model:
          engine === 'local'
            ? 'VoxPocket-v5'
            : engine === 'edge'
              ? 'edge-neural'
              : engine === 'kiri'
                ? 'kiritts'
                : model,
        voiceLabel,
        durationSec: res.durationSec,
        synthesisMode: res.synthesisMode,
        audioBase64,
        audioUrl,
        mimeType,
        createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      setHistory((prev) => [newClip, ...prev]);
      setActiveClip(newClip);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Speech generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  const handleHistoryDownload = async (clip: HistoryClip, format: 'wav' | 'mp3') => {
    setExportingClipId(`${clip.id}-${format}`);
    try {
      if (format === 'wav') {
        await downloadClipAsWav(clip.audioBase64, clip.mimeType, `${clip.id}.wav`);
      } else {
        await downloadClipAsMp3(clip.audioBase64, clip.mimeType, `${clip.id}.mp3`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : `${format.toUpperCase()} export failed.`);
    } finally {
      setExportingClipId(null);
    }
  };

  const activeText = mode === 'single' ? text : turns.map((t) => t.text).join(' ');
  const wordCount = activeText.trim() ? activeText.trim().split(/\s+/).length : 0;
  const estSeconds = Math.max(1, Math.round((wordCount / 150) * 60));

  const renderVoiceSelectOptions = () => {
    if (engine === 'local') {
      return (
        <>
          <option value="default">Default VoxPocket Khmer Voice (No reference)</option>
          {localProfiles.map((p) => (
            <option key={p.id} value={p.id}>
              ★ {p.display_name} (Cloned)
            </option>
          ))}
        </>
      );
    }

    if (engine === 'edge') {
      const list = filteredEdgeVoices.length ? filteredEdgeVoices : edgeVoices;
      return list.map((v) => (
        <option key={v.id} value={v.id}>
          {v.display_name} {v.gender ? `(${v.gender})` : ''}
        </option>
      ));
    }

    if (engine === 'kiri') {
      const cloned = kiriVoices.filter((v) => v.category === 'Cloned');
      const khmer = kiriVoices.filter((v) => v.category !== 'Cloned' && v.tone?.startsWith('Khmer'));
      const others = kiriVoices.filter(
        (v) => v.category !== 'Cloned' && !v.tone?.startsWith('Khmer'),
      );
      return (
        <>
          {cloned.length > 0 && (
            <optgroup label="Your Cloned KiriTTS Voices">
              {cloned.map((v) => (
                <option key={v.id} value={v.id}>
                  ★ {v.display_name} (Cloned)
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label="Khmer Natural Voices">
            {khmer.map((v) => (
              <option key={v.id} value={v.id}>
                {v.display_name} ({v.gender || 'voice'} — {v.tone})
              </option>
            ))}
          </optgroup>
          {others.length > 0 && (
            <optgroup label="Other KiriTTS Standard Voices">
              {others.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.display_name} ({v.gender || 'voice'})
                </option>
              ))}
            </optgroup>
          )}
        </>
      );
    }

    return (
      <>
        {customVoices.length > 0 && (
          <optgroup label="Your Custom Voices">
            {customVoices.map((v) => (
              <option key={v.id} value={v.id}>
                ★ {v.display_name} ({v.language_code || 'Custom'})
              </option>
            ))}
          </optgroup>
        )}
        <optgroup label="Prebuilt Studio Voices (30)">
          {prebuiltVoices.map((v) => (
            <option key={v.id} value={v.id}>
              {v.display_name} — {v.tone}
            </option>
          ))}
        </optgroup>
      </>
    );
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-logo">
            <AudioWaveform size={20} />
          </div>
          <div>
            <h1>AI TTS Studio</h1>
            <span className="brand-sub">
              {engine === 'local'
                ? 'VoxPocket-v5 — 100% Free Offline Khmer Voice Cloning'
                : engine === 'edge'
                  ? 'Microsoft Edge TTS — Free & Unlimited Khmer + 300+ Voices'
                  : engine === 'kiri'
                    ? 'KiriTTS Engine (Native Khmer & Multilingual)'
                    : 'Gemini 3.8 Expressive Text-to-Speech'}
            </span>
          </div>
        </div>

        <div className="topbar-center">
          <div className="mode-tabs" title="TTS Engine">
            <button
              className={`mode-tab ${engine === 'local' ? 'active' : ''}`}
              onClick={() => handleSwitchEngine('local')}
            >
              Local Clone (Offline)
            </button>
            <button
              className={`mode-tab ${engine === 'edge' ? 'active' : ''}`}
              onClick={() => handleSwitchEngine('edge')}
            >
              Edge TTS (Free)
            </button>
            <button
              className={`mode-tab ${engine === 'gemini' ? 'active' : ''}`}
              onClick={() => handleSwitchEngine('gemini')}
            >
              Gemini 3.8
            </button>
            <button
              className={`mode-tab ${engine === 'kiri' ? 'active' : ''}`}
              onClick={() => handleSwitchEngine('kiri')}
            >
              KiriTTS
            </button>
          </div>

          <div className="mode-tabs">
            <button
              className={`mode-tab ${mode === 'single' ? 'active' : ''}`}
              onClick={() => setMode('single')}
            >
              <Mic size={15} /> Single
            </button>
            <button
              className={`mode-tab ${mode === 'dialogue' ? 'active' : ''}`}
              onClick={() => setMode('dialogue')}
            >
              <Users size={15} /> Dialogue
            </button>
          </div>
        </div>

        <div className="topbar-actions">
          {engine === 'gemini' && (
            <button
              className="btn-secondary btn-sm"
              onClick={() => {
                if (!hasGeminiKey) {
                  openSettingsFor('gemini');
                  return;
                }
                setDesignModalTab('design');
                setShowDesignModal(true);
              }}
            >
              <Sparkles size={15} /> Design Voice
            </button>
          )}

          <button
            className="btn-secondary btn-sm"
            onClick={() => {
              if (engine === 'local') {
                setShowLocalCloneModal(true);
                return;
              }
              if (!hasGeminiKey) {
                openSettingsFor('gemini');
                return;
              }
              setDesignModalTab('clone');
              setShowDesignModal(true);
            }}
            title={
              engine === 'local'
                ? 'Add a local offline cloned voice profile'
                : "Clone a speaker's voice with Gemini Voice Replication"
            }
          >
            <UserCheck size={15} /> {engine === 'local' ? 'New Local Voice' : 'Clone Voice'}
          </button>

          {engine === 'local' || engine === 'edge' ? (
            <button
              className="key-pill connected"
              onClick={() => openSettingsFor('gemini')}
              title="Runs free with no API key — click to configure Gemini/KiriTTS keys"
            >
              <span>{engine === 'local' ? 'Offline • Free' : 'Free • No Key Needed'}</span>
            </button>
          ) : (
            <button
              className={`key-pill ${hasActiveEngineKey ? 'connected' : 'missing'}`}
              onClick={() => openSettingsFor(engine)}
            >
              <KeyRound size={14} />
              <span>
                {engine === 'kiri'
                  ? hasKiriKey
                    ? 'Kiri Key Ready'
                    : 'Set Kiri Key'
                  : hasGeminiKey
                    ? 'Gemini Key Ready'
                    : 'Set Gemini Key'}
              </span>
            </button>
          )}
        </div>
      </header>

      <main className="studio-grid">
        {/* LEFT: SCRIPT / DIALOGUE WORKSPACE */}
        <section className="editor-column">
          {/* File Import Dropzone */}
          <div
            className={`import-bar ${dragActive ? 'drag-active' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              const file = e.dataTransfer.files?.[0];
              if (file) handleFileImport(file);
            }}
          >
            <div className="import-bar-left">
              <FileText size={16} className="accent-icon" />
              <span>
                {importingFile
                  ? 'Extracting text...'
                  : 'Drop a file here or import (.txt, .md, .srt, .vtt, .docx, .pdf)'}
              </span>
            </div>

            <div className="import-bar-actions">
              <input
                ref={fileInputRef}
                type="file"
                accept=".txt,.md,.csv,.srt,.vtt,.docx,.pdf,.json"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleFileImport(file);
                  e.currentTarget.value = '';
                }}
              />
              <button
                className="btn-secondary btn-sm"
                onClick={() => fileInputRef.current?.click()}
                disabled={importingFile}
              >
                <Upload size={14} /> Import File
              </button>
            </div>
          </div>

          {/* Vocal Tags Bar (Gemini only) */}
          {engine === 'gemini' && (
            <div className="tags-toolbar">
              <span className="tags-label">Insert vocal tag:</span>
              <div className="tags-scroll">
                {VOCAL_TAGS.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    className="tag-chip"
                    onClick={() => insertVocalTag(tag)}
                  >
                    {tag}
                  </button>
                ))}
              </div>
            </div>
          )}

          {mode === 'single' ? (
            <div className="card editor-card">
              <div className="card-header-row">
                <h3>Transcript</h3>
                <div className="preset-row">
                  {SAMPLE_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      className="preset-chip"
                      onClick={() => {
                        setText(preset.text);
                        if (engine === 'gemini') {
                          setStyle(preset.style);
                          if (preset.label === 'Khmer Sample') {
                            setLanguage('km-KH');
                          }
                        }
                      }}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <textarea
                ref={singleTextareaRef}
                className="transcript-input"
                rows={12}
                placeholder="វាយ ឬបិទភ្ជាប់អត្ថបទភាសាខ្មែរ ឬភាសាអង់គ្លេសនៅទីនេះ..."
                value={text}
                onChange={(e) => setText(e.target.value)}
              />

              <div className="editor-footer">
                <span className="stats-text">
                  {text.length.toLocaleString()} chars • {wordCount.toLocaleString()} words • ~{estSeconds}s est.
                </span>
                <button className="btn-ghost btn-sm" onClick={() => setText('')}>
                  Clear
                </button>
              </div>
            </div>
          ) : (
            <div className="dialogue-workspace">
              {/* Cast / Speakers Config */}
              <div className="card">
                <div className="card-header-row">
                  <h3>
                    Speakers Cast ({speakers.length})
                    {(engine !== 'gemini' || speakers.length > 2) && (
                      <span className="badge badge-info">Auto-stitched per turn</span>
                    )}
                  </h3>
                  <div className="row-actions">
                    <button
                      className="btn-ghost btn-sm"
                      onClick={() => setShowScriptImport((v) => !v)}
                    >
                      <Wand2 size={14} /> Parse Script
                    </button>
                    <button className="btn-secondary btn-sm" onClick={addSpeaker}>
                      <Plus size={14} /> Add Speaker
                    </button>
                  </div>
                </div>

                {showScriptImport && (
                  <div className="script-parser-box">
                    <p className="hint-text">
                      Paste dialogue formatted as <code>Speaker: line</code> to auto-create speakers and turns:
                    </p>
                    <textarea
                      rows={4}
                      placeholder={'Sreymom: សួស្តីពិសិដ្ឋ!\nPiseth: សួស្តីស្រីមុំ!'}
                      value={rawScriptDraft}
                      onChange={(e) => setRawScriptDraft(e.target.value)}
                    />
                    <div className="row-actions end">
                      <button className="btn-ghost btn-sm" onClick={() => setShowScriptImport(false)}>
                        Cancel
                      </button>
                      <button className="btn-primary btn-sm" onClick={parseScriptToTurns}>
                        Convert to Dialogue Turns
                      </button>
                    </div>
                  </div>
                )}

                <div className="speakers-grid">
                  {speakers.map((sp) => (
                    <div key={sp.id} className="speaker-card">
                      <div className="speaker-card-top">
                        <input
                          type="text"
                          className="speaker-name-input"
                          value={sp.speaker}
                          onChange={(e) => updateSpeaker(sp.id, { speaker: e.target.value })}
                          placeholder="Speaker name"
                        />
                        {speakers.length > 1 && (
                          <button
                            className="btn-ghost btn-sm danger-text"
                            onClick={() => removeSpeaker(sp.id)}
                            title="Remove speaker"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>

                      <div className="speaker-controls-row">
                        <select
                          value={sp.voice}
                          onChange={(e) => updateSpeaker(sp.id, { voice: e.target.value })}
                        >
                          {renderVoiceSelectOptions()}
                        </select>

                        {engine === 'gemini' && (
                          <button
                            className="btn-ghost btn-sm"
                            title="Browse Extended Voice Library"
                            onClick={() => setLibraryTarget(sp.id)}
                          >
                            <Library size={14} />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Dialogue Turns */}
              <div className="card">
                <div className="card-header-row">
                  <h3>Dialogue Script ({turns.length} turns)</h3>
                  <button className="btn-secondary btn-sm" onClick={addTurn}>
                    <Plus size={14} /> Add Line
                  </button>
                </div>

                <div className="turns-list">
                  {turns.map((turn, idx) => (
                    <div
                      key={turn.id}
                      className={`turn-card ${activeTurnId === turn.id ? 'focused' : ''}`}
                      onClick={() => setActiveTurnId(turn.id)}
                    >
                      <div className="turn-header">
                        <span className="turn-index">#{idx + 1}</span>
                        <select
                          value={turn.speaker}
                          onChange={(e) => updateTurn(turn.id, { speaker: e.target.value })}
                          className="turn-speaker-select"
                        >
                          {speakers.map((s) => (
                            <option key={s.id} value={s.speaker}>
                              {s.speaker}
                            </option>
                          ))}
                        </select>

                        {engine !== 'edge' && (
                          <input
                            type="text"
                            className="turn-style-input"
                            placeholder={
                              engine === 'kiri'
                                ? 'Instructions (max 100 chars, optional)'
                                : 'Turn style (e.g. whispered urgently)'
                            }
                            maxLength={engine === 'kiri' ? 100 : undefined}
                            value={turn.style}
                            onChange={(e) => updateTurn(turn.id, { style: e.target.value })}
                          />
                        )}

                        <div className="turn-actions">
                          <button
                            className="btn-ghost btn-sm"
                            onClick={() => moveTurn(idx, -1)}
                            disabled={idx === 0}
                            title="Move up"
                          >
                            <ChevronUp size={14} />
                          </button>
                          <button
                            className="btn-ghost btn-sm"
                            onClick={() => moveTurn(idx, 1)}
                            disabled={idx === turns.length - 1}
                            title="Move down"
                          >
                            <ChevronDown size={14} />
                          </button>
                          {turns.length > 1 && (
                            <button
                              className="btn-ghost btn-sm danger-text"
                              onClick={() => removeTurn(turn.id)}
                              title="Delete turn"
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </div>

                      <textarea
                        ref={(el) => {
                          turnRefs.current[turn.id] = el;
                        }}
                        rows={2}
                        className="turn-textarea"
                        placeholder="Enter dialogue line..."
                        value={turn.text}
                        onFocus={() => setActiveTurnId(turn.id)}
                        onChange={(e) => updateTurn(turn.id, { text: e.target.value })}
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {error && <div className="error-banner">{error}</div>}

          <div className="generate-row">
            <button className="btn-generate" onClick={handleGenerate} disabled={generating}>
              {generating ? (
                <>
                  <Loader2 size={18} className="spin" /> Synthesizing Speech...
                </>
              ) : (
                <>
                  <AudioWaveform size={18} /> Generate Speech (
                  {engine === 'local'
                    ? 'Local VoxPocket-v5'
                    : engine === 'edge'
                      ? 'Edge TTS Free'
                      : engine === 'kiri'
                        ? 'KiriTTS'
                        : 'Gemini 3.8'}
                  )
                </>
              )}
            </button>
          </div>
        </section>

        {/* RIGHT: VOICE SETTINGS & HISTORY */}
        <aside className="sidebar-column">
          {engine === 'local' ? (
            <div className="card">
              <div className="card-header-row">
                <h3>Local Voice Cloning (Offline)</h3>
                <button
                  className="link-btn"
                  disabled={warmingLocal || localModelReady}
                  onClick={async () => {
                    setWarmingLocal(true);
                    setError('');
                    try {
                      await warmupLocalModelApi();
                      setLocalModelReady(true);
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Failed to load model.');
                    } finally {
                      setWarmingLocal(false);
                    }
                  }}
                >
                  {localModelReady
                    ? 'Model Loaded'
                    : warmingLocal
                      ? 'Loading Model...'
                      : 'Preload Model'}
                </button>
              </div>

              <div className="field">
                <div className="field-label-row">
                  <span>Cloned Voice Profile</span>
                  <button className="link-btn" onClick={() => setShowLocalCloneModal(true)}>
                    <Plus size={13} /> Add Cloned Voice
                  </button>
                </div>

                <div className="speaker-controls-row">
                  <select value={voice} onChange={(e) => setVoice(e.target.value)}>
                    {renderVoiceSelectOptions()}
                  </select>
                  {voice !== 'default' && localProfiles.some((p) => p.id === voice) && (
                    <button
                      className="btn-ghost btn-sm danger-text"
                      title="Delete selected local voice profile"
                      onClick={async () => {
                        await deleteLocalVoiceProfileApi(voice);
                        setLocalProfiles((prev) => prev.filter((p) => p.id !== voice));
                        setVoice('default');
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </div>

              <div className="field">
                <div className="field-label-row">
                  <span>Quality / Steps ({localSteps})</span>
                  <span className="stats-text">
                    {localSteps <= 6 ? 'Faster CPU' : localSteps >= 12 ? 'Higher Quality' : 'Balanced'}
                  </span>
                </div>
                <input
                  type="range"
                  min={4}
                  max={15}
                  step={1}
                  value={localSteps}
                  onChange={(e) => setLocalSteps(Number(e.target.value))}
                  className="seek-slider"
                />
                <div className="slider-ticks">
                  <span>4 (Fastest)</span>
                  <span>8 (Balanced)</span>
                  <span>15 (Best)</span>
                </div>
              </div>

              <div className="field">
                <div className="field-label-row">
                  <span>Guidance Scale ({localCfg.toFixed(1)})</span>
                </div>
                <input
                  type="range"
                  min={1.2}
                  max={3.0}
                  step={0.1}
                  value={localCfg}
                  onChange={(e) => setLocalCfg(Number(e.target.value))}
                  className="seek-slider"
                />
                <div className="slider-ticks">
                  <span>1.2</span>
                  <span>2.0</span>
                  <span>3.0</span>
                </div>
              </div>

              <p className="hint-text">
                Runs on your CPU with <code>INGMUYLEANG/VoxPocket-v5</code>. First generation loads
                the model into RAM (~15–45s per clip on CPU).
              </p>
            </div>
          ) : engine === 'edge' ? (
            <div className="card">
              <div className="card-header-row">
                <h3>Edge TTS Settings (Free)</h3>
                {loadingEdgeVoices && <span className="stats-text">Loading 300+ voices...</span>}
              </div>

              <label className="field">
                <span>Language Filter</span>
                <select
                  value={edgeLocaleFilter}
                  onChange={(e) => {
                    const nextLocale = e.target.value;
                    setEdgeLocaleFilter(nextLocale);
                    const matching =
                      nextLocale === 'ALL'
                        ? edgeVoices
                        : edgeVoices.filter((v) => v.locale === nextLocale);
                    if (matching.length > 0 && !matching.some((v) => v.id === voice)) {
                      setVoice(matching[0].id);
                    }
                  }}
                >
                  <option value="km-KH">Khmer (km-KH) — Sreymom &amp; Piseth</option>
                  <option value="ALL">All Languages ({edgeVoices.length} voices)</option>
                  {edgeLocales
                    .filter((loc) => loc !== 'km-KH')
                    .map((loc) => (
                      <option key={loc} value={loc}>
                        {loc}
                      </option>
                    ))}
                </select>
              </label>

              {mode === 'single' && (
                <label className="field">
                  <span>Voice</span>
                  <select value={voice} onChange={(e) => setVoice(e.target.value)}>
                    {renderVoiceSelectOptions()}
                  </select>
                </label>
              )}

              <div className="field">
                <div className="field-label-row">
                  <span>Speed ({edgeSpeed.toFixed(2)}x)</span>
                  {edgeSpeed !== 1.0 && (
                    <button className="link-btn" onClick={() => setEdgeSpeed(1.0)}>
                      Reset
                    </button>
                  )}
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={2.0}
                  step={0.05}
                  value={edgeSpeed}
                  onChange={(e) => setEdgeSpeed(Number(e.target.value))}
                  className="seek-slider"
                />
                <div className="slider-ticks">
                  <span>0.5x</span>
                  <span>1.0x</span>
                  <span>2.0x</span>
                </div>
              </div>

              <div className="field">
                <div className="field-label-row">
                  <span>
                    Pitch ({edgePitch >= 0 ? `+${edgePitch}` : edgePitch} Hz)
                  </span>
                  {edgePitch !== 0 && (
                    <button className="link-btn" onClick={() => setEdgePitch(0)}>
                      Reset
                    </button>
                  )}
                </div>
                <input
                  type="range"
                  min={-50}
                  max={50}
                  step={5}
                  value={edgePitch}
                  onChange={(e) => setEdgePitch(Number(e.target.value))}
                  className="seek-slider"
                />
                <div className="slider-ticks">
                  <span>-50 Hz (Deeper)</span>
                  <span>0</span>
                  <span>+50 Hz (Higher)</span>
                </div>
              </div>
            </div>
          ) : engine === 'gemini' ? (
            <div className="card">
              <h3>Gemini Voice &amp; Synthesis</h3>

              <label className="field">
                <span>Model</span>
                <select value={model} onChange={(e) => setModel(e.target.value as TtsModel)}>
                  <option value="gemini-3.8-flash-tts">
                    Gemini 3.8 Flash TTS (Expressive, 130+ languages)
                  </option>
                  <option value="gemini-3.8-flash-lite-tts">
                    Gemini 3.8 Flash-Lite TTS (Fast, low latency)
                  </option>
                </select>
              </label>

              {mode === 'single' && (
                <div className="field">
                  <div className="field-label-row">
                    <span>Voice</span>
                    <button
                      className="link-btn"
                      onClick={() => {
                        if (!hasGeminiKey) {
                          openSettingsFor('gemini');
                          return;
                        }
                        setLibraryTarget('single');
                      }}
                    >
                      <Library size={13} /> Browse Extended Library
                    </button>
                  </div>

                  <select value={voice} onChange={(e) => setVoice(e.target.value)}>
                    {renderVoiceSelectOptions()}
                  </select>
                </div>
              )}

              <label className="field">
                <span>Language</span>
                <select value={language} onChange={(e) => setLanguage(e.target.value)}>
                  {languages.map((l) => (
                    <option key={l.code || 'auto'} value={l.code}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </label>

              <div className="field">
                <span>Speaking Speed / Pacing</span>
                <div className="pacing-grid">
                  {(['slow', 'measured', 'natural', 'brisk', 'fast'] as PacingPreset[]).map((p) => (
                    <button
                      key={p}
                      type="button"
                      className={`pacing-btn ${pacing === p ? 'active' : ''}`}
                      onClick={() => setPacing(p)}
                    >
                      {p.charAt(0).toUpperCase() + p.slice(1)}
                    </button>
                  ))}
                </div>
              </div>

              <label className="field">
                <span>
                  {mode === 'single' ? 'Delivery Style / Emotion' : 'Default Style (Optional)'}
                </span>
                <input
                  type="text"
                  placeholder="e.g., cheerful and friendly"
                  value={style}
                  onChange={(e) => setStyle(e.target.value)}
                />
              </label>

              <div className="style-chips">
                {STYLE_CHIPS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    className="mini-chip"
                    onClick={() => setStyle(chip)}
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="card">
              <div className="card-header-row">
                <h3>KiriTTS Settings (Khmer Pro)</h3>
                <button
                  className="link-btn"
                  onClick={() => {
                    if (!hasKiriKey) {
                      openSettingsFor('kiri');
                      return;
                    }
                    refreshKiriVoices();
                  }}
                  disabled={loadingKiriVoices}
                >
                  <RefreshCw size={12} className={loadingKiriVoices ? 'spin' : ''} /> Sync Voices
                </button>
              </div>

              {mode === 'single' && (
                <label className="field">
                  <span>Voice (Built-in &amp; Cloned)</span>
                  <select value={voice} onChange={(e) => setVoice(e.target.value)}>
                    {renderVoiceSelectOptions()}
                  </select>
                </label>
              )}

              <div className="field">
                <div className="field-label-row">
                  <span>Speed ({kiriSpeed.toFixed(2)}x)</span>
                  {kiriInstructions.trim() && (
                    <span className="hint-inline">Clear instructions to change speed</span>
                  )}
                </div>
                <input
                  type="range"
                  min={0.7}
                  max={1.2}
                  step={0.05}
                  value={kiriInstructions.trim() ? 1.0 : kiriSpeed}
                  disabled={Boolean(kiriInstructions.trim())}
                  onChange={(e) => setKiriSpeed(Number(e.target.value))}
                  className="seek-slider"
                />
                <div className="slider-ticks">
                  <span>0.7x</span>
                  <span>1.0x</span>
                  <span>1.2x</span>
                </div>
              </div>

              <label className="field">
                <div className="field-label-row">
                  <span>Style Instructions (Optional)</span>
                  <span>{kiriInstructions.length}/100</span>
                </div>
                <input
                  type="text"
                  maxLength={100}
                  placeholder="e.g., Speak warmly and slowly"
                  value={kiriInstructions}
                  onChange={(e) => {
                    const val = e.target.value;
                    setKiriInstructions(val);
                    if (val.trim()) setKiriSpeed(1.0);
                  }}
                />
              </label>

              <div className="field">
                <div className="field-label-row">
                  <span>Stability ({kiriStability || 'Default'})</span>
                  {kiriStability && (
                    <button className="link-btn" onClick={() => setKiriStability('')}>
                      Reset
                    </button>
                  )}
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={2.5}
                  step={0.1}
                  value={kiriStability || '1.0'}
                  onChange={(e) => setKiriStability(e.target.value)}
                  className="seek-slider"
                />
                <div className="slider-ticks">
                  <span>0.1 (Expressive)</span>
                  <span>2.5 (Strict)</span>
                </div>
              </div>

              <label className="field">
                <span>Voice Matching</span>
                <select
                  value={kiriVoiceMatching}
                  onChange={(e) => setKiriVoiceMatching(e.target.value as KiriVoiceMatching)}
                >
                  <option value="">Account Default</option>
                  <option value="natural">Natural (Voice timbre)</option>
                  <option value="precise">Precise (Mirror sample delivery)</option>
                </select>
              </label>
            </div>
          )}

          <div className="card history-card">
            <div className="card-header-row">
              <h3>Generated Clips ({history.length})</h3>
            </div>

            {history.length === 0 ? (
              <div className="empty-state small">
                Generated audio clips will appear here for instant replay and WAV/MP3 export.
              </div>
            ) : (
              <div className="history-list">
                {history.map((clip) => (
                  <div
                    key={clip.id}
                    className={`history-item ${activeClip?.id === clip.id ? 'active' : ''}`}
                  >
                    <div className="history-item-top" onClick={() => setActiveClip(clip)}>
                      <button className="btn-icon-sm" title="Play clip">
                        <Play size={13} />
                      </button>
                      <div className="history-text">
                        <div className="history-title">{clip.title}</div>
                        <div className="history-meta">
                          {clip.engine === 'local'
                            ? 'Local Clone'
                            : clip.engine === 'edge'
                              ? 'Edge TTS'
                              : clip.engine === 'kiri'
                                ? 'KiriTTS'
                                : 'Gemini'}{' '}
                          • {clip.voiceLabel} • {clip.durationSec}s
                        </div>
                      </div>
                    </div>
                    <div className="history-actions">
                      <button
                        className="btn-ghost btn-xs"
                        disabled={exportingClipId === `${clip.id}-wav`}
                        onClick={() => handleHistoryDownload(clip, 'wav')}
                      >
                        <Download size={12} />{' '}
                        {exportingClipId === `${clip.id}-wav` ? '...' : 'WAV'}
                      </button>
                      <button
                        className="btn-ghost btn-xs"
                        disabled={exportingClipId === `${clip.id}-mp3`}
                        onClick={() => handleHistoryDownload(clip, 'mp3')}
                      >
                        <Download size={12} />{' '}
                        {exportingClipId === `${clip.id}-mp3` ? '...' : 'MP3'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </main>

      <AudioPlayerBar clip={activeClip} />

      <SettingsModal
        isOpen={showSettings}
        onClose={() => setShowSettings(false)}
        apiKey={apiKey}
        hasEnvKey={hasEnvKey}
        onSaveApiKey={handleSaveApiKey}
        kiriApiKey={kiriApiKey}
        hasKiriEnvKey={hasKiriEnvKey}
        onSaveKiriApiKey={handleSaveKiriApiKey}
        initialTab={settingsTab}
      />

      <VoiceDesignModal
        isOpen={showDesignModal}
        onClose={() => setShowDesignModal(false)}
        apiKey={apiKey}
        model={model}
        prebuiltVoices={prebuiltVoices}
        languages={languages}
        initialTab={designModalTab}
        onVoiceCreated={(newVoice) => {
          setCustomVoices((prev) => [newVoice, ...prev.filter((v) => v.id !== newVoice.id)]);
          setEngine('gemini');
          setVoice(newVoice.id);
        }}
      />

      <LocalCloneModal
        isOpen={showLocalCloneModal}
        onClose={() => setShowLocalCloneModal(false)}
        onCreated={(profile) => {
          setLocalProfiles((prev) => [profile, ...prev]);
          setEngine('local');
          setVoice(profile.id);
        }}
      />

      <VoiceLibraryModal
        isOpen={libraryTarget !== null}
        onClose={() => setLibraryTarget(null)}
        apiKey={apiKey}
        languages={languages}
        selectedVoice={
          libraryTarget === 'single'
            ? voice
            : speakers.find((s) => s.id === libraryTarget)?.voice || ''
        }
        onSelectVoice={(chosen) => {
          if (!allGeminiVoices.some((v) => v.id === chosen.id)) {
            setCustomVoices((prev) => [chosen, ...prev]);
          }
          if (libraryTarget === 'single') {
            setVoice(chosen.id);
          } else if (libraryTarget) {
            updateSpeaker(libraryTarget, { voice: chosen.id });
          }
        }}
      />
    </div>
  );
}

export default App;
