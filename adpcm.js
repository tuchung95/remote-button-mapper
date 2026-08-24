// Standard IMA ADPCM decoder. This algorithm (step/index tables) is the
// well-known public ITU/IMA reference implementation used across countless
// open-source codecs — not vendor-specific.

const IMA_INDEX_TABLE = [-1, -1, -1, -1, 2, 4, 6, 8, -1, -1, -1, -1, 2, 4, 6, 8];

const IMA_STEP_TABLE = [
  7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73,
  80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494,
  544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499,
  2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487,
  12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767,
];

class ImaAdpcmDecoder {
  constructor() {
    this.reset();
  }

  reset(predictor = 0, index = 0) {
    this.predictor = predictor;
    this.index = index;
  }

  // Decode one 4-bit nibble into a 16-bit signed PCM sample.
  decodeNibble(nibble) {
    const step = IMA_STEP_TABLE[this.index];
    let diff = step >> 3;
    if (nibble & 4) diff += step;
    if (nibble & 2) diff += step >> 1;
    if (nibble & 1) diff += step >> 2;
    if (nibble & 8) diff = -diff;

    this.predictor += diff;
    if (this.predictor > 32767) this.predictor = 32767;
    if (this.predictor < -32768) this.predictor = -32768;

    this.index += IMA_INDEX_TABLE[nibble];
    if (this.index < 0) this.index = 0;
    if (this.index > 88) this.index = 88;

    return this.predictor;
  }

  // Decode a Uint8Array of packed nibbles into Int16Array PCM.
  // Confirmed against a public reference implementation for this exact
  // remote family: high nibble decoded before low nibble.
  decodeBlock(bytes, resetPerFrame) {
    if (resetPerFrame) this.reset();
    const out = new Int16Array(bytes.length * 2);
    let o = 0;
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i];
      out[o++] = this.decodeNibble((b >> 4) & 0x0f); // high nibble first
      out[o++] = this.decodeNibble(b & 0x0f);         // then low nibble
    }
    return out;
  }
}

// Light 3-point smoothing to reduce ADPCM step artifacts, matching the
// post-processing described in the reference implementation's docs.
function smoothPcm(int16) {
  const out = new Int16Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    const prev = int16[Math.max(0, i - 1)];
    const cur = int16[i];
    const next = int16[Math.min(int16.length - 1, i + 1)];
    out[i] = Math.round((prev + cur + next) / 3);
  }
  return out;
}

// Build a WAV file (16-bit PCM mono) from concatenated Int16Array frames.
function encodeWav(int16Frames, sampleRate) {
  let totalSamples = 0;
  for (const f of int16Frames) totalSamples += f.length;

  const buffer = new ArrayBuffer(44 + totalSamples * 2);
  const view = new DataView(buffer);

  function writeStr(offset, str) {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  }

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + totalSamples * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, "data");
  view.setUint32(40, totalSamples * 2, true);

  let offset = 44;
  for (const f of int16Frames) {
    for (let i = 0; i < f.length; i++) {
      view.setInt16(offset, f[i], true);
      offset += 2;
    }
  }
  return new Blob([buffer], { type: "audio/wav" });
}
