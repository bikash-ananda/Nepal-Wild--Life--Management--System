// Converts microphone audio to 8 kHz G.711 A-law, the format the camera speaker accepts.
const chunkSize = 320; // 40 ms

export function encodeALaw(sample) {
  let value = Math.round(Math.max(-1, Math.min(1, sample)) * 32767) >> 3;
  let mask = 0xd5;
  if (value < 0) {
    mask = 0x55;
    value = -value - 1;
  }
  let segment = 0;
  while (segment < 8 && value > (0x20 << segment) - 1) segment++;
  if (segment >= 8) return 0x7f ^ mask;
  const low = segment < 2 ? (value >> 1) & 0x0f : (value >> segment) & 0x0f;
  return ((segment << 4) | low) ^ mask;
}

export function createDownsampler(inputRate, emit) {
  const ratio = inputRate / 8000;
  let chunk = new Uint8Array(chunkSize);
  let length = 0;
  let sum = 0;
  let count = 0;
  let position = 0;
  return (samples) => {
    for (const sample of samples) {
      sum += sample;
      count++;
      position++;
      if (position < ratio) continue;
      position -= ratio;
      chunk[length++] = encodeALaw(sum / count);
      sum = 0;
      count = 0;
      if (length === chunkSize) {
        emit(chunk);
        chunk = new Uint8Array(chunkSize);
        length = 0;
      }
    }
  };
}

if (typeof registerProcessor === "function") {
  registerProcessor("camera-talk", class extends AudioWorkletProcessor {
    constructor() {
      super();
      this.push = createDownsampler(sampleRate, (chunk) => this.port.postMessage(chunk.buffer, [chunk.buffer]));
    }

    process(inputs) {
      if (inputs[0]?.[0]) this.push(inputs[0][0]);
      return true;
    }
  });
}
