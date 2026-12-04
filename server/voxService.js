import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const venvPython = path.join(rootDir, '.venv-vox', 'Scripts', 'python.exe');
const workerScript = path.join(__dirname, 'voxpocket_worker.py');
const localVoicesDir = path.join(rootDir, 'data', 'local-voices');
const profilesFile = path.join(localVoicesDir, 'profiles.json');

fs.mkdirSync(localVoicesDir, { recursive: true });

let workerProc = null;
let modelReady = false;
let nextId = 1;
const pending = new Map();

function ensureWorker() {
  if (workerProc && !workerProc.killed) return workerProc;

  const pythonBin = fs.existsSync(venvPython) ? venvPython : 'python';
  workerProc = spawn(pythonBin, [workerScript], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
  });

  const rl = readline.createInterface({ input: workerProc.stdout });
  rl.on('line', (line) => {
    try {
      const msg = JSON.parse(line);
      const entry = pending.get(msg.id);
      if (entry) {
        pending.delete(msg.id);
        if (msg.ok) {
          modelReady = true;
          entry.resolve(msg);
        } else {
          entry.reject(new Error(msg.error || 'Local VoxPocket generation failed.'));
        }
      }
    } catch {
      // Ignore malformed lines
    }
  });

  workerProc.stderr.on('data', (chunk) => {
    process.stderr.write(chunk);
  });

  workerProc.on('close', (code) => {
    modelReady = false;
    workerProc = null;
    for (const [, entry] of pending) {
      entry.reject(new Error(`VoxPocket worker stopped unexpectedly (code ${code}).`));
    }
    pending.clear();
  });

  return workerProc;
}

function sendWorkerRequest(payload) {
  return new Promise((resolve, reject) => {
    const proc = ensureWorker();
    const id = `vox-${nextId++}`;
    pending.set(id, { resolve, reject });
    proc.stdin.write(`${JSON.stringify({ id, ...payload })}\n`);
  });
}

export function isVoxVenvInstalled() {
  return fs.existsSync(venvPython);
}

export function isVoxModelReady() {
  return modelReady;
}

export function listLocalVoiceProfiles() {
  if (!fs.existsSync(profilesFile)) return [];
  try {
    const raw = fs.readFileSync(profilesFile, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalVoiceProfile({ name, promptText, wavBase64 }) {
  const id = `local-${Date.now().toString(36)}`;
  const wavFilename = `${id}.wav`;
  const wavPath = path.join(localVoicesDir, wavFilename);
  fs.writeFileSync(wavPath, Buffer.from(wavBase64, 'base64'));

  const profiles = listLocalVoiceProfiles();
  const profile = {
    id,
    display_name: name.trim(),
    promptText: promptText.trim(),
    wavFilename,
    createdAt: new Date().toISOString(),
  };
  profiles.unshift(profile);
  fs.writeFileSync(profilesFile, JSON.stringify(profiles, null, 2));
  return profile;
}

export function deleteLocalVoiceProfile(id) {
  const profiles = listLocalVoiceProfiles();
  const target = profiles.find((p) => p.id === id);
  if (target?.wavFilename) {
    const wavPath = path.join(localVoicesDir, target.wavFilename);
    if (fs.existsSync(wavPath)) fs.unlinkSync(wavPath);
  }
  const remaining = profiles.filter((p) => p.id !== id);
  fs.writeFileSync(profilesFile, JSON.stringify(remaining, null, 2));
}

export function getLocalProfileAudioPath(profileId) {
  const profiles = listLocalVoiceProfiles();
  const found = profiles.find((p) => p.id === profileId);
  if (!found) return null;
  return {
    wavPath: path.join(localVoicesDir, found.wavFilename),
    promptText: found.promptText,
  };
}

export async function warmupVoxModel() {
  return sendWorkerRequest({ action: 'warmup' });
}

export async function synthesizeVoxSpeech(items) {
  return sendWorkerRequest({ action: 'tts', items });
}
