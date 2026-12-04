import React, { useEffect, useRef, useState } from 'react';
import { Mic, Plus, Square, Upload, UserCheck, X } from 'lucide-react';
import { convertBlobTo24kMonoWavBase64, saveLocalVoiceProfileApi } from '../api';
import type { LocalVoiceProfile } from '../types';

interface LocalCloneModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated: (profile: LocalVoiceProfile) => void;
}

export const LocalCloneModal: React.FC<LocalCloneModalProps> = ({
  isOpen,
  onClose,
  onCreated,
}) => {
  const [name, setName] = useState('');
  const [promptText, setPromptText] = useState('');
  const [clip, setClip] = useState<{
    label: string;
    base64: string;
    previewUrl: string;
    durationSec: number;
  } | null>(null);
  const [recording, setRecording] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const fileRef = useRef<HTMLInputElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  if (!isOpen) return null;

  const processBlob = async (blob: Blob, label: string) => {
    setError('');
    setProcessing(true);
    try {
      const converted = await convertBlobTo24kMonoWavBase64(blob);
      if (clip?.previewUrl) URL.revokeObjectURL(clip.previewUrl);
      setClip({
        label,
        base64: converted.base64,
        previewUrl: converted.previewUrl,
        durationSec: converted.durationSec,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to process audio file.');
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
    setError('');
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
        processBlob(recordedBlob, 'Mic Recording');
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Microphone access unavailable.');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clip) {
      setError('Please upload or record a 5–15 second reference audio clip.');
      return;
    }
    setError('');
    setSaving(true);
    try {
      const res = await saveLocalVoiceProfileApi({
        name,
        promptText,
        wavBase64: clip.base64,
      });
      onCreated(res.profile);
      setName('');
      setPromptText('');
      if (clip.previewUrl) URL.revokeObjectURL(clip.previewUrl);
      setClip(null);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save local voice profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-row">
            <UserCheck size={18} className="accent-icon" />
            <h3>New Local Cloned Voice (Offline)</h3>
          </div>
          <button className="btn-ghost btn-sm" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <p className="modal-desc">
          Runs 100% locally on your PC using <strong>VoxPocket-v5</strong> — no API key, no paid
          tier, and no consent script needed. Upload or record 5–15s of speech and enter the exact
          words spoken in that clip.
        </p>

        <form onSubmit={handleSave} className="modal-form">
          <label className="field">
            <span>Voice Profile Name</span>
            <input
              type="text"
              placeholder="e.g., Sambo"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </label>

          <div className="audio-capture-box">
            <div className="audio-capture-header">
              <div>
                <strong>Reference Audio Clip (4–9 seconds recommended)</strong>
                <p className="hint-text">1 clean sentence (WAV, MP3, M4A, or mic).</p>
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
                  <Upload size={13} /> {processing ? 'Converting...' : 'Upload'}
                </button>
                <button
                  type="button"
                  className={recording ? 'btn-primary btn-sm' : 'btn-secondary btn-sm'}
                  onClick={toggleRecording}
                  disabled={processing}
                >
                  {recording ? (
                    <>
                      <Square size={12} /> Stop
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

          <label className="field">
            <span>Exact Words Spoken in the Clip (Khmer or English)</span>
            <textarea
              rows={3}
              placeholder="Type the exact sentence spoken in the audio clip above..."
              value={promptText}
              onChange={(e) => setPromptText(e.target.value)}
              required
            />
          </label>

          {error && <div className="error-banner">{error}</div>}

          <div className="modal-footer">
            <button type="button" className="btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={saving || !clip}>
              <Plus size={15} /> {saving ? 'Saving...' : 'Save Voice Profile'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
