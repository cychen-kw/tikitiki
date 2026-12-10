let wasmPath = chrome.runtime.getURL('assets/ocr/');
if (!wasmPath.endsWith('/')) wasmPath += '/';
ort.env.wasm.wasmPaths = wasmPath;
ort.env.wasm.numThreads = 1;
ort.env.wasm.simd = true;
ort.env.wasm.proxy = false;

let sessionPromise;
let charsetPromise;
let queue = Promise.resolve();

function loadRuntime() {
  if (!sessionPromise) {
    sessionPromise = fetch(chrome.runtime.getURL('assets/ocr/common_q8.onnx')).then(response => {
      if (!response.ok) throw new Error('無法載入驗證碼模型');
      return response.arrayBuffer();
    }).then(model => ort.InferenceSession.create(model, { executionProviders: ['wasm'] })).catch(error => {
      sessionPromise = null;
      throw error;
    });
  }
  if (!charsetPromise) {
    charsetPromise = fetch(chrome.runtime.getURL('assets/ocr/charset.json')).then(response => {
      if (!response.ok) throw new Error('無法載入驗證碼字元表');
      return response.json();
    }).catch(error => {
      charsetPromise = null;
      throw error;
    });
  }
  return Promise.all([sessionPromise, charsetPromise]);
}

async function tensorFromPng(bytes) {
  const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
  try {
    const width = TikitikiOcr.targetWidth(bitmap.width, bitmap.height);
    if (!width || width > 2000) return null;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = 64;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, width, 64);
    const pixels = TikitikiOcr.grayscale(context.getImageData(0, 0, width, 64).data);
    return new ort.Tensor('float32', pixels, [1, 1, 64, width]);
  } finally {
    bitmap.close?.();
  }
}

function recognize(bytes) {
  const run = queue.then(async () => {
    const image = TikitikiOcr.bytes(bytes);
    const empty = { text: '', confidence: null };
    if (!image) return empty;
    const [session, charset] = await loadRuntime();
    const tensor = await tensorFromPng(image);
    if (!tensor) return empty;
    const results = await session.run({ [session.inputNames[0]]: tensor });
    const output = results[session.outputNames[0]];
    return TikitikiOcr.assess(output.data, output.dims, charset);
  });
  queue = run.catch(() => {});
  return run;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === 'tikitiki-ocr-ping') {
    sendResponse({ ok: true });
    return;
  }
  if (message?.type !== 'tikitiki-ocr-run') return;
  recognize(message.bytes).then(sendResponse, error => {
    console.error('TikiTiki: 驗證碼辨識失敗', error);
    sendResponse({ text: '', confidence: null });
  });
  return true;
});
