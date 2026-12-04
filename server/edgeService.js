import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const bridgePath = path.join(__dirname, 'edge_tts_bridge.py');

let cachedVoices = null;
let cachedAt = 0;

function runEdgeBridge(action, stdinPayload = null) {
  return new Promise((resolve, reject) => {
    const proc = spawn('python', [bridgePath, action], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
    });

    const stdoutChunks = [];
    const stderrChunks = [];

    proc.stdout.on('data', (chunk) => stdoutChunks.push(chunk));
    proc.stderr.on('data', (chunk) => stderrChunks.push(chunk));

    proc.on('error', (err) => {
      reject(new Error(`Failed to launch Python edge-tts bridge: ${err.message}`));
    });

    proc.on('close', (code) => {
      const stdout = Buffer.concat(stdoutChunks).toString('utf8').trim();
      const stderr = Buffer.concat(stderrChunks).toString('utf8').trim();
      if (code !== 0) {
        reject(new Error(stderr || stdout || `Edge TTS exited with code ${code}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout));
      } catch {
        reject(new Error(`Invalid JSON from Edge TTS bridge: ${stdout.slice(0, 200)}`));
      }
    });

    if (stdinPayload !== null) {
      proc.stdin.write(JSON.stringify(stdinPayload));
    }
    proc.stdin.end();
  });
}

export function formatEdgeRate(speed = 1.0) {
  const pct = Math.round((Number(speed || 1.0) - 1.0) * 100);
  const clamped = Math.max(-50, Math.min(100, pct));
  return `${clamped >= 0 ? '+' : ''}${clamped}%`;
}

export function formatEdgePitch(pitchHz = 0) {
  const hz = Math.round(Number(pitchHz || 0));
  const clamped = Math.max(-50, Math.min(50, hz));
  return `${clamped >= 0 ? '+' : ''}${clamped}Hz`;
}

export async function getEdgeVoices() {
  const now = Date.now();
  if (cachedVoices && now - cachedAt < 10 * 60 * 1000) {
    return cachedVoices;
  }
  const data = await runEdgeBridge('voices');
  cachedVoices = data.voices || [];
  cachedAt = now;
  return cachedVoices;
}

export async function synthesizeEdgeSpeech(items) {
  return runEdgeBridge('tts', { items });
}
