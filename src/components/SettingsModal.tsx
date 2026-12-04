import React, { useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, X } from 'lucide-react';
import { fetchKiriVoicesApi, fetchVoices } from '../api';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  apiKey: string;
  hasEnvKey: boolean;
  onSaveApiKey: (key: string) => void;
  kiriApiKey: string;
  hasKiriEnvKey: boolean;
  onSaveKiriApiKey: (key: string) => void;
  initialTab?: 'gemini' | 'kiri';
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  apiKey,
  hasEnvKey,
  onSaveApiKey,
  kiriApiKey,
  hasKiriEnvKey,
  onSaveKiriApiKey,
  initialTab = 'gemini',
}) => {
  const [tab, setTab] = useState<'gemini' | 'kiri'>(initialTab);
  const [draftGeminiKey, setDraftGeminiKey] = useState(apiKey);
  const [draftKiriKey, setDraftKiriKey] = useState(kiriApiKey);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
      setDraftGeminiKey(apiKey);
      setDraftKiriKey(kiriApiKey);
      setStatusMsg('');
      setErrorMsg('');
    }
  }, [isOpen, initialTab, apiKey, kiriApiKey]);

  if (!isOpen) return null;

  const handleVerifyGemini = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg('');
    setErrorMsg('');
    setTesting(true);
    try {
      await fetchVoices(draftGeminiKey, { includeLibrary: true, page_size: 1 });
      onSaveApiKey(draftGeminiKey.trim());
      setStatusMsg('Gemini connection verified! Key saved in browser storage.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gemini verification failed.');
    } finally {
      setTesting(false);
    }
  };

  const handleVerifyKiri = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg('');
    setErrorMsg('');
    setTesting(true);
    try {
      const res = await fetchKiriVoicesApi(draftKiriKey);
      onSaveKiriApiKey(draftKiriKey.trim());
      setStatusMsg(
        `KiriTTS verified! Loaded ${res.voices.length} built-in & cloned voices.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'KiriTTS verification failed.');
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-row">
            <KeyRound size={18} className="accent-icon" />
            <h3>API Key Settings</h3>
          </div>
          <button className="btn-ghost btn-sm" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="mode-tabs" style={{ width: 'fit-content' }}>
          <button
            type="button"
            className={`mode-tab ${tab === 'gemini' ? 'active' : ''}`}
            onClick={() => {
              setTab('gemini');
              setStatusMsg('');
              setErrorMsg('');
            }}
          >
            Gemini API
          </button>
          <button
            type="button"
            className={`mode-tab ${tab === 'kiri' ? 'active' : ''}`}
            onClick={() => {
              setTab('kiri');
              setStatusMsg('');
              setErrorMsg('');
            }}
          >
            KiriTTS API (Khmer Pro)
          </button>
        </div>

        {tab === 'gemini' ? (
          <>
            {hasEnvKey && (
              <div className="info-banner">
                <CheckCircle2 size={16} />
                <span>
                  A server-side <code>GEMINI_API_KEY</code> is active in <code>.env</code>.
                </span>
              </div>
            )}

            <form onSubmit={handleVerifyGemini} className="modal-form">
              <label className="field">
                <span>Gemini API Key</span>
                <input
                  type="password"
                  placeholder="AIza..."
                  value={draftGeminiKey}
                  onChange={(e) => setDraftGeminiKey(e.target.value)}
                />
              </label>
              <p className="hint-text">
                Get a key from{' '}
                <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">
                  Google AI Studio
                </a>
                . Stored locally in your browser and sent only to your local backend.
              </p>

              {errorMsg && <div className="error-banner">{errorMsg}</div>}
              {statusMsg && <div className="success-box">{statusMsg}</div>}

              <div className="modal-footer">
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => {
                    setDraftGeminiKey('');
                    onSaveApiKey('');
                    setStatusMsg('Cleared browser-stored Gemini API key.');
                  }}
                >
                  Clear Key
                </button>
                <button type="submit" className="btn-primary" disabled={testing}>
                  {testing ? 'Verifying...' : 'Verify & Save'}
                </button>
              </div>
            </form>
          </>
        ) : (
          <>
            {hasKiriEnvKey && (
              <div className="info-banner">
                <CheckCircle2 size={16} />
                <span>
                  A server-side <code>KIRITTS_API_KEY</code> is active in <code>.env</code>.
                </span>
              </div>
            )}

            <form onSubmit={handleVerifyKiri} className="modal-form">
              <label className="field">
                <span>KiriTTS API Key</span>
                <input
                  type="password"
                  placeholder="Paste your KiriTTS API key..."
                  value={draftKiriKey}
                  onChange={(e) => setDraftKiriKey(e.target.value)}
                />
              </label>
              <p className="hint-text">
                Create an API key in your{' '}
                <a href="https://www.kiritts.com/dashboard" target="_blank" rel="noreferrer">
                  KiriTTS Dashboard
                </a>{' '}
                (API access is included on Starter plans and above). Automatically loads any cloned voices too.
              </p>

              {errorMsg && <div className="error-banner">{errorMsg}</div>}
              {statusMsg && <div className="success-box">{statusMsg}</div>}

              <div className="modal-footer">
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => {
                    setDraftKiriKey('');
                    onSaveKiriApiKey('');
                    setStatusMsg('Cleared browser-stored KiriTTS API key.');
                  }}
                >
                  Clear Key
                </button>
                <button type="submit" className="btn-primary" disabled={testing}>
                  {testing ? 'Verifying...' : 'Verify & Save'}
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
};
