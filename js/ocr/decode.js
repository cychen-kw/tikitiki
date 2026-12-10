// ddddocr CTC decode for the tixCraft captcha: 4 lowercase letters.
const TikitikiOcr = {
  targetWidth(width, height) {
    if (!width || !height) return 0;
    return Math.floor(width * (64 / height));
  },

  // Match ddddocr's default model: grayscale, then divide by 255.
  grayscale(rgba) {
    const pixels = new Float32Array(rgba.length / 4);
    for (let i = 0, pixel = 0; i < rgba.length; i += 4, pixel++) {
      pixels[pixel] = (0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]) / 255;
    }
    return pixels;
  },

  accept(text) {
    return /^[a-z]{4}$/.test(text);
  },

  // Replace only an empty field or the answer this extension last wrote.
  canReplace(current, previous) {
    return current === '' || current === previous;
  },

  // runtime.sendMessage uses JSON. A Uint8Array arrives as {0: n, 1: n} and cannot be read back.
  bytes(value) {
    if (value instanceof Uint8Array) return value.byteLength ? value : null;
    if (value instanceof ArrayBuffer) return value.byteLength ? new Uint8Array(value) : null;
    if (!Array.isArray(value) || !value.length) return null;
    const bytes = new Uint8Array(value.length);
    for (let index = 0; index < value.length; index++) {
      const item = value[index];
      if ((item | 0) !== item || item < 0 || item > 255) return null;
      bytes[index] = item;
    }
    return bytes;
  },

  // dims are [time, 1, classes] or [1, time, classes]. Index 0 is the CTC blank.
  // a-z compete with the blank before decoding, so a higher-scoring digit cannot erase a letter.
  // Confidence is the lowest softmax probability among the emitted letters, as an integer percent.
  assess(data, dims, charset) {
    const empty = { text: '', confidence: null };
    if (!data || !dims || dims.length !== 3 || !charset?.length) return empty;
    const sequence = dims[1] === 1 ? dims[0] : dims[0] === 1 ? dims[1] : 0;
    const classes = dims[2];
    if (!sequence || classes !== charset.length) return empty;
    const allowed = [0];
    for (let index = 1; index < charset.length; index++) {
      const char = charset[index];
      if (char >= 'a' && char <= 'z' && char.length === 1) allowed.push(index);
    }
    let text = '';
    let last = -1;
    let lowest = 1;
    for (let step = 0; step < sequence; step++) {
      const base = step * classes;
      let best = 0;
      let score = data[base];
      for (let choice = 1; choice < allowed.length; choice++) {
        const index = allowed[choice];
        const value = data[base + index];
        if (value > score) {
          score = value;
          best = index;
        }
      }
      if (best !== last && best !== 0) {
        text += charset[best];
        let sum = 0;
        for (let choice = 0; choice < allowed.length; choice++) {
          sum += Math.exp(data[base + allowed[choice]] - score);
        }
        const probability = 1 / sum;
        if (probability < lowest) lowest = probability;
      }
      last = best;
    }
    if (!TikitikiOcr.accept(text)) return empty;
    return { text, confidence: Math.max(0, Math.min(100, Math.round(lowest * 100))) };
  },

  read(data, dims, charset) {
    return TikitikiOcr.assess(data, dims, charset).text;
  }
};

globalThis.TikitikiOcr = TikitikiOcr;
