import React, { useEffect, useRef, useState } from 'react';
import { Download, Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { downloadClipAsMp3, downloadClipAsWav } from '../api';
import type { HistoryClip } from '../types';

interface AudioPlayerBarProps {
  clip: HistoryClip | null;
}

const SPEED_OPTIONS = [0.5, 0.75, 1.0, 1.25, 1.5, 2.0];

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export const AudioPlayerBar: React.FC<AudioPlayerBarProps> = ({ clip }) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1.0);
  const [muted, setMuted] = useState(false);
  const [exporting, setExporting] = useState<'wav' | 'mp3' | null>(null);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !clip) return;

    audio.src = clip.audioUrl;
    audio.playbackRate = playbackRate;
    setCurrentTime(0);
    setDuration(clip.durationSec || 0);

    audio
      .play()
      .then(() => setIsPlaying(true))
      .catch(() => setIsPlaying(false));
  }, [clip?.id]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  if (!clip) return null;

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      audio.play().then(() => setIsPlaying(true)).catch(() => {});
    } else {
      audio.pause();
      setIsPlaying(false);
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = Number(e.target.value);
    if (audioRef.current) {
      audioRef.current.currentTime = val;
      setCurrentTime(val);
    }
  };

  const toggleMute = () => {
    if (audioRef.current) {
      audioRef.current.muted = !muted;
      setMuted(!muted);
    }
  };

  const safeSlug =
    clip.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 32) || 'tts-audio';

  const handleDownloadWav = async () => {
    setExporting('wav');
    try {
      await downloadClipAsWav(clip.audioBase64, clip.mimeType, `${safeSlug}.wav`);
    } catch (err) {
      console.error('WAV export failed:', err);
    } finally {
      setExporting(null);
    }
  };

  const handleDownloadMp3 = async () => {
    setExporting('mp3');
    try {
      await downloadClipAsMp3(clip.audioBase64, clip.mimeType, `${safeSlug}.mp3`);
    } catch (err) {
      console.error('MP3 export failed:', err);
    } finally {
      setExporting(null);
    }
  };

  const effectiveDuration = duration || clip.durationSec || 0;

  return (
    <div className="player-bar">
      <audio
        ref={audioRef}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || clip.durationSec)}
        onEnded={() => setIsPlaying(false)}
        onPause={() => setIsPlaying(false)}
        onPlay={() => setIsPlaying(true)}
      />

      <div className="player-meta">
        <button className="btn-icon-circle" onClick={togglePlay} title={isPlaying ? 'Pause' : 'Play'}>
          {isPlaying ? <Pause size={18} /> : <Play size={18} />}
        </button>
        <div className="player-info">
          <div className="player-title">{clip.title}</div>
          <div className="player-subtitle">
            {clip.voiceLabel} • {clip.model}
          </div>
        </div>
      </div>

      <div className="player-timeline">
        <span className="time-label">{formatTime(currentTime)}</span>
        <input
          type="range"
          min={0}
          max={effectiveDuration || 1}
          step={0.05}
          value={Math.min(currentTime, effectiveDuration || 1)}
          onChange={handleSeek}
          className="seek-slider"
        />
        <span className="time-label">{formatTime(effectiveDuration)}</span>
      </div>

      <div className="player-actions">
        <div className="speed-group" title="Playback speed">
          {SPEED_OPTIONS.map((spd) => (
            <button
              key={spd}
              className={`speed-pill ${playbackRate === spd ? 'active' : ''}`}
              onClick={() => setPlaybackRate(spd)}
            >
              {spd}x
            </button>
          ))}
        </div>

        <button className="btn-ghost btn-sm" onClick={toggleMute} title={muted ? 'Unmute' : 'Mute'}>
          {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
        </button>

        <button
          className="btn-secondary btn-sm"
          onClick={handleDownloadWav}
          disabled={exporting !== null}
        >
          <Download size={14} /> {exporting === 'wav' ? 'Saving...' : 'WAV'}
        </button>

        <button
          className="btn-primary btn-sm"
          onClick={handleDownloadMp3}
          disabled={exporting !== null}
        >
          <Download size={14} /> {exporting === 'mp3' ? 'Encoding...' : 'MP3'}
        </button>
      </div>
    </div>
  );
};
