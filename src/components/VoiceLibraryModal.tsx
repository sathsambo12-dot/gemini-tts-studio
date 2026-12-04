import React, { useEffect, useState } from 'react';
import { Check, Library, Search, Trash2, X } from 'lucide-react';
import { deleteCustomVoice, fetchVoices } from '../api';
import type { LanguageOption, VoiceOption } from '../types';

interface VoiceLibraryModalProps {
  isOpen: boolean;
  onClose: () => void;
  apiKey: string;
  selectedVoice: string;
  languages: LanguageOption[];
  onSelectVoice: (voice: VoiceOption) => void;
}

export const VoiceLibraryModal: React.FC<VoiceLibraryModalProps> = ({
  isOpen,
  onClose,
  apiKey,
  selectedVoice,
  languages,
  onSelectVoice,
}) => {
  const [search, setSearch] = useState('');
  const [languageCode, setLanguageCode] = useState('');
  const [gender, setGender] = useState('');
  const [pitch, setPitch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [voices, setVoices] = useState<VoiceOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const loadLibrary = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetchVoices(apiKey, {
        includeLibrary: true,
        search: search.trim() || undefined,
        language_code: languageCode || undefined,
        gender: gender || undefined,
        pitch: pitch || undefined,
        type: typeFilter || undefined,
        page_size: 60,
      });
      setVoices(res.library);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load extended voice library.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadLibrary();
    }
  }, [isOpen, languageCode, gender, pitch, typeFilter]);

  if (!isOpen) return null;

  const handleDelete = async (voiceId: string) => {
    try {
      await deleteCustomVoice(apiKey, voiceId);
      setVoices((prev) => prev.filter((v) => v.id !== voiceId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete voice.');
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-row">
            <Library size={18} className="accent-icon" />
            <h3>Extended Voice Library</h3>
          </div>
          <button className="btn-ghost btn-sm" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="library-filters">
          <div className="search-input-wrap">
            <Search size={15} />
            <input
              type="text"
              placeholder="Search name, accent, or style..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && loadLibrary()}
            />
          </div>

          <select value={languageCode} onChange={(e) => setLanguageCode(e.target.value)}>
            <option value="">All Languages</option>
            {languages
              .filter((l) => l.code)
              .map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label} ({l.code})
                </option>
              ))}
          </select>

          <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
            <option value="">All Types</option>
            <option value="prebuilt">Prebuilt</option>
            <option value="prompted">Designed (Prompted)</option>
            <option value="replicated">Replicated</option>
          </select>

          <select value={gender} onChange={(e) => setGender(e.target.value)}>
            <option value="">All Genders</option>
            <option value="female">Female</option>
            <option value="male">Male</option>
            <option value="neutral">Neutral</option>
          </select>

          <select value={pitch} onChange={(e) => setPitch(e.target.value)}>
            <option value="">All Pitches</option>
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </select>

          <button className="btn-secondary btn-sm" onClick={loadLibrary} disabled={loading}>
            Filter
          </button>
        </div>

        {error && <div className="error-banner">{error}</div>}

        <div className="library-list">
          {loading ? (
            <div className="empty-state">Loading voices from Gemini API...</div>
          ) : voices.length === 0 ? (
            <div className="empty-state">No voices matched your filters.</div>
          ) : (
            voices.map((v) => {
              const isSelected = selectedVoice === v.id;
              const isCustom = v.id.startsWith('voice_');
              return (
                <div key={v.id} className={`library-item ${isSelected ? 'selected' : ''}`}>
                  <div className="library-item-main">
                    <div className="library-item-title">
                      <strong>{v.display_name || v.id}</strong>
                      <span className="badge">{v.type || 'prebuilt'}</span>
                      {v.language_code && <span className="badge badge-muted">{v.language_code}</span>}
                      {v.gender && <span className="badge badge-muted">{v.gender}</span>}
                      {v.pitch && <span className="badge badge-muted">{v.pitch}</span>}
                    </div>
                    {v.description && <p className="library-item-desc">{v.description}</p>}
                  </div>

                  <div className="library-item-actions">
                    {isCustom && (
                      <button
                        className="btn-ghost btn-sm danger-text"
                        onClick={() => handleDelete(v.id)}
                        title="Delete custom voice"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                    <button
                      className={isSelected ? 'btn-primary btn-sm' : 'btn-secondary btn-sm'}
                      onClick={() => {
                        onSelectVoice(v);
                        onClose();
                      }}
                    >
                      {isSelected ? (
                        <>
                          <Check size={14} /> Selected
                        </>
                      ) : (
                        'Use Voice'
                      )}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
