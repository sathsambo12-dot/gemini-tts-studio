import React, { useEffect, useRef, useState } from 'react';
import { Mic, Sparkles, Square, Upload, UserCheck, Volume2, X } from 'lucide-react';
import {
  base64ToBlobUrl,
  convertBlobTo24kMonoWavBase64,
  createDesignedVoice,
  replicateVoice,
} from '../api';
import type { LanguageOption, TtsModel, VoiceOption } from '../types';

interface VoiceDesignModalProps {
  isOpen: boolean;
  onClose: () => void;
  apiKey: string;
  model: TtsModel;
  prebuiltVoices: VoiceOption[];
  languages: LanguageOption[];
  initialTab?: 'design' | 'clone';
  onVoiceCreated: (voice: VoiceOption) => void;
}

interface AudioClipState {
  label: string;
  base64: string;
  previewUrl: string;
  durationSec: number;
}

const CONSENT_PHRASES = [
  {
    lang: 'English (en-US)',
    phrase:
      'I am the owner of this voice and I consent to Google using this voice to create a synthetic voice model.',
  },
  {
    lang: 'Vietnamese (vi-VN)',
    phrase:
      'Tôi là chủ sở hữu giọng nói này và tôi đồng ý cho Google sử dụng giọng nói này để tạo mô hình giọng nói tổng hợp.',
  },
  {
    lang: 'Thai (th-TH)',
    phrase:
      'ฉันเป็นเจ้าของเสียงนี้ และฉันยินยอมให้ Google ใช้เสียงนี้เพื่อสร้างแบบจำลองเสียงสังเคราะห์',
  },
  {
    lang: 'French (fr-FR)',
    phrase:
      "Je suis le propriétaire de cette voix et j'autorise Google à utiliser cette voix pour créer un modèle de voix synthétique.",
  },
];

interface AudioCaptureFieldProps {
  title: string;
  hint: string;
  clip: AudioClipState | null;
  onClipReady: (clip: AudioClipState) => void;
  onError: (msg: string) => void;
}

const AudioCaptureField: React.FC<AudioCaptureFieldProps> = ({
  title,
  hint,
  clip,
  onClipReady,
  onError,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [recording, setRecording] = useState(false);
  const [processing, setProcessing] = useState(false);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const processBlob = async (blob: Blob, label: string) => {
    setProcessing(true);
    try {
      const converted = await convertBlobTo24kMonoWavBase64(blob);
      if (clip?.previewUrl) URL.revokeObjectURL(clip.previewUrl);
      onClipReady({
        label,
        base64: converted.base64,
        previewUrl: converted.previewUrl,
        durationSec: converted.durationSec,
      });
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to decode audio.');
    } finally {
      setProcessing(false);
    }
  };

  const toggleRecording = async () => {
    if (recording && recorderRef.current) {
      recorderRef.current.stop();
      setRecording(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const recordedBlob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        processBlob(recordedBlob, 'Mic Recording (24kHz WAV)');
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch (err) {
      onError(
        err instanceof Error ? err.message : 'Microphone access was denied or unavailable.',
      );
    }
  };

  return (
    <div className="audio-capture-box">
      <div className="audio-capture-header">
        <div>
          <strong>{title}</strong>
          <p className="hint-text">{hint}</p>
        </div>
        <div className="row-actions">
          <input
            ref={fileRef}
            type="file"
            accept="audio/*"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) processBlob(file, file.name);
              e.currentTarget.value = '';
            }}
          />
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={() => fileRef.current?.click()}
            disabled={processing || recording}
          >
            <Upload size={13} /> {processing ? 'Converting...' : 'Upload Audio'}
          </button>
          <button
            type="button"
            className={recording ? 'btn-primary btn-sm' : 'btn-secondary btn-sm'}
            onClick={toggleRecording}
            disabled={processing}
          >
            {recording ? (
              <>
                <Square size={12} /> Stop Mic
              </>
            ) : (
              <>
                <Mic size={13} /> Record
              </>
            )}
          </button>
        </div>
      </div>

      {clip && (
        <div className="audio-capture-preview">
          <span className="stats-text">
            {clip.label} • {clip.durationSec}s (24kHz mono WAV)
          </span>
          <audio controls src={clip.previewUrl} className="preview-audio" />
        </div>
      )}
    </div>
  );
};

export const VoiceDesignModal: React.FC<VoiceDesignModalProps> = ({
  isOpen,
  onClose,
  apiKey,
  model,
  prebuiltVoices,
  languages,
  initialTab = 'design',
  onVoiceCreated,
}) => {
  const [tab, setTab] = useState<'design' | 'clone'>(initialTab);

  // Shared fields
  const [displayName, setDisplayName] = useState('');
  const [gender, setGender] = useState('female');
  const [languageCode, setLanguageCode] = useState('km-KH');

  // Prompted Design fields
  const [baseVoice, setBaseVoice] = useState('');
  const [prompt, setPrompt] = useState('');

  // Replicated Clone fields
  const [storeMode, setStoreMode] = useState<'stateful' | 'stateless'>('stateful');
  const [consentPhraseIdx, setConsentPhraseIdx] = useState(0);
  const [sourceClip, setSourceClip] = useState<AudioClipState | null>(null);
  const [consentClip, setConsentClip] = useState<AudioClipState | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [createdVoice, setCreatedVoice] = useState<VoiceOption | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
      setError('');
    }
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  const resetPreview = () => {
    setCreatedVoice(null);
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    }
  };

  const handleDesignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    resetPreview();

    try {
      const res = await createDesignedVoice(apiKey, {
        model,
        display_name: displayName,
        gender: gender || undefined,
        language_code: languageCode || 'en-US',
        prompt,
        base_voice: baseVoice || undefined,
      });

      setCreatedVoice(res.voice);
      if (res.sampleAudioBase64) {
        setPreviewUrl(base64ToBlobUrl(res.sampleAudioBase64, res.mimeType || 'audio/wav'));
      }
      onVoiceCreated(res.voice);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create voice.');
    } finally {
      setLoading(false);
    }
  };

  const handleCloneSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!sourceClip || !consentClip) {
      setError('Please upload or record both the reference sample and the consent statement.');
      return;
    }

    setLoading(true);
    resetPreview();

    try {
      const res = await replicateVoice(apiKey, {
        model,
        display_name: displayName,
        gender: gender || undefined,
        language_code: languageCode || 'km-KH',
        store: storeMode === 'stateful',
        sourceAudioBase64: sourceClip.base64,
        sourceMimeType: 'audio/wav',
        consentAudioBase64: consentClip.base64,
        consentMimeType: 'audio/wav',
      });

      setCreatedVoice(res.voice);
      if (res.sampleAudioBase64) {
        setPreviewUrl(base64ToBlobUrl(res.sampleAudioBase64, res.mimeType || 'audio/wav'));
      }
      onVoiceCreated(res.voice);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Voice replication failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-row">
            {tab === 'clone' ? (
              <UserCheck size={18} className="accent-icon" />
            ) : (
              <Sparkles size={18} className="accent-icon" />
            )}
            <h3>
              {tab === 'clone'
                ? 'Gemini Voice Replication (Cloning)'
                : 'Voice Design & Remix Studio'}
            </h3>
          </div>
          <button className="btn-ghost btn-sm" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="mode-tabs" style={{ width: 'fit-content' }}>
          <button
            type="button"
            className={`mode-tab ${tab === 'design' ? 'active' : ''}`}
            onClick={() => {
              setTab('design');
              setError('');
            }}
          >
            <Sparkles size={14} /> Design from Prompt
          </button>
          <button
            type="button"
            className={`mode-tab ${tab === 'clone' ? 'active' : ''}`}
            onClick={() => {
              setTab('clone');
              setError('');
            }}
          >
            <UserCheck size={14} /> Clone Voice (Audio)
          </button>
        </div>

        {tab === 'design' ? (
          <>
            <p className="modal-desc">
              Describe a custom vocal persona in natural language, or optionally pick a base voice
              to remix. Gemini creates a persistent <code>voice_...</code> ID with a preview clip.
            </p>

            <form onSubmit={handleDesignSubmit} className="modal-form">
              <div className="form-grid-2">
                <label className="field">
                  <span>Voice Name</span>
                  <input
                    type="text"
                    placeholder="e.g., Warm Khmer Narrator"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    required
                  />
                </label>

                <label className="field">
                  <span>Gender Presentation</span>
                  <select value={gender} onChange={(e) => setGender(e.target.value)}>
                    <option value="female">Female</option>
                    <option value="male">Male</option>
                    <option value="neutral">Neutral</option>
                  </select>
                </label>
              </div>

              <div className="form-grid-2">
                <label className="field">
                  <span>Primary Language</span>
                  <select value={languageCode} onChange={(e) => setLanguageCode(e.target.value)}>
                    {languages
                      .filter((l) => l.code)
                      .map((lang) => (
                        <option key={lang.code} value={lang.code}>
                          {lang.label} ({lang.code})
                        </option>
                      ))}
                  </select>
                </label>

                <label className="field">
                  <span>Remix Base Voice (Optional)</span>
                  <select value={baseVoice} onChange={(e) => setBaseVoice(e.target.value)}>
                    <option value="">None (Design from scratch)</option>
                    {prebuiltVoices.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.display_name} ({v.tone})
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="field">
                <span>Voice Description Prompt</span>
                <textarea
                  rows={3}
                  placeholder="A clear, warm native Cambodian Khmer speaker with articulate pronunciation and calm, steady pacing."
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  required
                />
              </label>

              {error && <div className="error-banner">{error}</div>}

              {createdVoice && (
                <div className="success-box">
                  <div className="success-box-title">
                    <Volume2 size={16} />
                    <span>
                      Created <strong>{createdVoice.display_name}</strong> (
                      <code>{createdVoice.id}</code>)
                    </span>
                  </div>
                  {previewUrl && <audio controls src={previewUrl} className="preview-audio" />}
                </div>
              )}

              <div className="modal-footer">
                <button type="button" className="btn-secondary" onClick={onClose}>
                  Close
                </button>
                <button type="submit" className="btn-primary" disabled={loading}>
                  <Sparkles size={15} />
                  {loading
                    ? 'Designing Voice...'
                    : baseVoice
                      ? 'Remix & Preview Voice'
                      : 'Create & Preview Voice'}
                </button>
              </div>
            </form>
          </>
        ) : (
          <>
            <div className="info-banner">
              <span>
                Requires a <strong>Paid Tier (Tier 1+)</strong> Gemini API key and two authentic
                adult human recordings from the <strong>same speaker</strong> (synthetic or
                watermarked audio is rejected). Uploaded audio is automatically converted to 24 kHz
                mono WAV.
              </span>
            </div>

            <form onSubmit={handleCloneSubmit} className="modal-form">
              <div className="form-grid-2">
                <label className="field">
                  <span>Voice Name</span>
                  <input
                    type="text"
                    placeholder="e.g., My Khmer Speaker"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    required
                  />
                </label>

                <label className="field">
                  <span>Storage Mode</span>
                  <select
                    value={storeMode}
                    onChange={(e) => setStoreMode(e.target.value as 'stateful' | 'stateless')}
                  >
                    <option value="stateful">Saved to Project (voice_..., 1-year TTL)</option>
                    <option value="stateless">Stateless Key (voicekey_..., 7-day TTL)</option>
                  </select>
                </label>
              </div>

              <div className="form-grid-2">
                <label className="field">
                  <span>Primary Language</span>
                  <select value={languageCode} onChange={(e) => setLanguageCode(e.target.value)}>
                    {languages
                      .filter((l) => l.code)
                      .map((lang) => (
                        <option key={lang.code} value={lang.code}>
                          {lang.label} ({lang.code})
                        </option>
                      ))}
                  </select>
                </label>

                <label className="field">
                  <span>Gender Presentation</span>
                  <select value={gender} onChange={(e) => setGender(e.target.value)}>
                    <option value="female">Female</option>
                    <option value="male">Male</option>
                    <option value="neutral">Neutral</option>
                  </select>
                </label>
              </div>

              <AudioCaptureField
                title="1. Reference Voice Sample (10–30 seconds)"
                hint="Clean, natural speech from the speaker (WAV, MP3, M4A, OGG, or record with mic)."
                clip={sourceClip}
                onClipReady={setSourceClip}
                onError={setError}
              />

              <div className="consent-box">
                <div className="field-label-row">
                  <strong>2. Mandatory Consent Recording (Same Speaker)</strong>
                  <select
                    value={consentPhraseIdx}
                    onChange={(e) => setConsentPhraseIdx(Number(e.target.value))}
                    style={{ width: 'auto', padding: '4px 8px', fontSize: '12px' }}
                  >
                    {CONSENT_PHRASES.map((item, idx) => (
                      <option key={item.lang} value={idx}>
                        {item.lang}
                      </option>
                    ))}
                  </select>
                </div>
                <p className="consent-quote">
                  &ldquo;{CONSENT_PHRASES[consentPhraseIdx].phrase}&rdquo;
                </p>
                <AudioCaptureField
                  title="Consent Audio"
                  hint="The speaker must clearly recite the exact consent sentence shown above."
                  clip={consentClip}
                  onClipReady={setConsentClip}
                  onError={setError}
                />
              </div>

              {error && <div className="error-banner">{error}</div>}

              {createdVoice && (
                <div className="success-box">
                  <div className="success-box-title">
                    <Volume2 size={16} />
                    <span>
                      Cloned <strong>{createdVoice.display_name}</strong> (
                      <code>{createdVoice.id}</code>) — now selected in Gemini 3.8!
                    </span>
                  </div>
                  {previewUrl && <audio controls src={previewUrl} className="preview-audio" />}
                </div>
              )}

              <div className="modal-footer">
                <button type="button" className="btn-secondary" onClick={onClose}>
                  Close
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={loading || !sourceClip || !consentClip}
                >
                  <UserCheck size={15} />
                  {loading ? 'Replicating Voice...' : 'Clone & Save Voice'}
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
};
