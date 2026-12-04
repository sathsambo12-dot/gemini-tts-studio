import { Mp3Encoder } from '@breezystack/lamejs';

/**
 * Create a 44-byte RIFF/WAVE header for PCM audio.
 */
export function buildWavHeader(pcmByteLength, sampleRate = 24000, channels = 1, bitsPerSample = 16) {
  const header = Buffer.alloc(44);
  const blockAlign = (channels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;

  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmByteLength, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // PCM subchunk size
  header.writeUInt16LE(1, 20); // PCM format = 1
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcmByteLength, 40);

  return header;
}

/**
 * Parse a WAV buffer into PCM payload and format metadata.
 * Falls back to treating input as raw 24kHz mono 16-bit PCM if no RIFF header is present.
 */
export function parseWavBuffer(buffer) {
  if (
    buffer.length >= 44 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WAVE'
  ) {
    let offset = 12;
    let channels = 1;
    let sampleRate = 24000;
    let bitsPerSample = 16;

    while (offset + 8 <= buffer.length) {
      const chunkId = buffer.toString('ascii', offset, offset + 4);
      const chunkSize = buffer.readUInt32LE(offset + 4);
      const chunkDataStart = offset + 8;

      if (chunkId === 'fmt ' && chunkSize >= 16 && chunkDataStart + 16 <= buffer.length) {
        channels = buffer.readUInt16LE(chunkDataStart + 2);
        sampleRate = buffer.readUInt32LE(chunkDataStart + 4);
        bitsPerSample = buffer.readUInt16LE(chunkDataStart + 14);
      } else if (chunkId === 'data') {
        const end = Math.min(buffer.length, chunkDataStart + chunkSize);
        return {
          pcm: buffer.subarray(chunkDataStart, end),
          sampleRate,
          channels,
          bitsPerSample,
        };
      }

      offset = chunkDataStart + chunkSize + (chunkSize % 2);
    }
  }

  return {
    pcm: buffer,
    sampleRate: 24000,
    channels: 1,
    bitsPerSample: 16,
  };
}

/**
 * Concatenate raw 16-bit PCM buffers with an optional silence gap and wrap in a WAV header.
 */
export function concatPcmToWav(pcmBuffers, sampleRate = 24000, gapMs = 160) {
  const gapSamples = Math.floor((sampleRate * gapMs) / 1000);
  const gapBuffer = gapSamples > 0 ? Buffer.alloc(gapSamples * 2) : Buffer.alloc(0);

  const parts = [];
  pcmBuffers.forEach((buf, index) => {
    if (buf.length > 0) {
      parts.push(buf);
      if (index < pcmBuffers.length - 1 && gapBuffer.length > 0) {
        parts.push(gapBuffer);
      }
    }
  });

  const combinedPcm = Buffer.concat(parts);
  const header = buildWavHeader(combinedPcm.length, sampleRate, 1, 16);
  return Buffer.concat([header, combinedPcm]);
}

/**
 * Calculate duration in seconds for a WAV buffer.
 */
export function getWavDurationSeconds(wavBuffer) {
  const { pcm, sampleRate, channels, bitsPerSample } = parseWavBuffer(wavBuffer);
  const bytesPerSecond = sampleRate * channels * (bitsPerSample / 8);
  if (!bytesPerSecond) return 0;
  return Number((pcm.length / bytesPerSecond).toFixed(2));
}

/**
 * Convert a WAV buffer (16-bit mono or stereo PCM) to an MP3 buffer.
 */
export function wavBufferToMp3(wavBuffer, kbps = 128) {
  const { pcm, sampleRate, channels } = parseWavBuffer(wavBuffer);
  const encoder = new Mp3Encoder(channels, sampleRate, kbps);

  const sampleCount = Math.floor(pcm.length / 2);
  const int16 = new Int16Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    int16[i] = pcm.readInt16LE(i * 2);
  }

  const mp3Chunks = [];
  const blockSize = 1152;

  if (channels === 1) {
    for (let i = 0; i < int16.length; i += blockSize) {
      const slice = int16.subarray(i, i + blockSize);
      const encoded = encoder.encodeBuffer(slice);
      if (encoded.length > 0) {
        mp3Chunks.push(Buffer.from(encoded));
      }
    }
  } else {
    const left = new Int16Array(Math.floor(int16.length / 2));
    const right = new Int16Array(Math.floor(int16.length / 2));
    for (let i = 0, j = 0; i + 1 < int16.length; i += 2, j++) {
      left[j] = int16[i];
      right[j] = int16[i + 1];
    }
    for (let i = 0; i < left.length; i += blockSize) {
      const lSlice = left.subarray(i, i + blockSize);
      const rSlice = right.subarray(i, i + blockSize);
      const encoded = encoder.encodeBuffer(lSlice, rSlice);
      if (encoded.length > 0) {
        mp3Chunks.push(Buffer.from(encoded));
      }
    }
  }

  const flushed = encoder.flush();
  if (flushed.length > 0) {
    mp3Chunks.push(Buffer.from(flushed));
  }

  return Buffer.concat(mp3Chunks);
}
