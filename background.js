// Called when the user clicks on the browser action.
chrome.action.onClicked.addListener(tab => {
  chrome.tabs.create({
    url: chrome.runtime.getURL("options.html")
  })
});

let ocrReady;

function ensureOcr() {
  if (!ocrReady) {
    ocrReady = (async () => {
      const existing = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
      if (!existing.length) {
        await chrome.offscreen.createDocument({
          url: 'offscreen.html',
          reasons: ['BLOBS'],
          justification: '在擴充功能內辨識拓元驗證碼圖片'
        });
      }
      for (let attempt = 0; attempt < 50; attempt++) {
        try {
          const response = await chrome.runtime.sendMessage({ type: 'tikitiki-ocr-ping' });
          if (response?.ok) return;
        } catch (error) {
          // The offscreen document is still loading its listener.
        }
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      throw new Error('驗證碼辨識尚未就緒');
    })().catch(error => {
      ocrReady = null;
      throw error;
    });
  }
  return ocrReady;
}

function captchaReply(response) {
  return {
    text: typeof response?.text === 'string' ? response.text : '',
    confidence: Number.isInteger(response?.confidence) ? response.confidence : null
  };
}

async function recognizeCaptcha(bytes) {
  await ensureOcr();
  try {
    return captchaReply(await chrome.runtime.sendMessage({ type: 'tikitiki-ocr-run', bytes }));
  } catch (error) {
    ocrReady = null;
    throw error;
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.tikitikiOpenOptions) {
    if (['tixcraft', 'kktix', 'ibon', 'ticketplus', 'indievox'].includes(message.platform)) {
      chrome.tabs.create({ url: chrome.runtime.getURL('options.html') + '#' + message.platform });
    } else chrome.runtime.openOptionsPage();
    return;
  }
  if (message?.type !== 'tikitiki-ocr') return;
  recognizeCaptcha(message.bytes).then(sendResponse, error => {
    console.error('TikiTiki: 驗證碼辨識失敗', error);
    sendResponse({ text: '', confidence: null });
  });
  return true;
});
