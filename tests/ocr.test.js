const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const decodeSource = fs.readFileSync(path.join(root, 'js/ocr/decode.js'), 'utf8');
const context = vm.createContext({ globalThis: {} });
context.globalThis = context;
vm.runInContext(decodeSource, context);
const ocr = context.TikitikiOcr;

assert.equal(ocr.targetWidth(80, 32), 160);
assert.equal(ocr.targetWidth(0, 32), 0);
assert.equal(ocr.targetWidth(80, 0), 0);
const white = ocr.grayscale(Uint8ClampedArray.from([255, 255, 255, 255]));
const black = ocr.grayscale(Uint8ClampedArray.from([0, 0, 0, 255]));
assert.ok(Math.abs(white[0] - 1) < 1e-6);
assert.equal(black[0], 0);
assert.equal(ocr.accept('abcd'), true);
assert.equal(ocr.accept('abc'), false);
assert.equal(ocr.accept('ab1d'), false);
assert.equal(ocr.accept('ABCD'), false);
assert.equal(ocr.canReplace('', 'abcd'), true);
assert.equal(ocr.canReplace('abcd', 'abcd'), true);
assert.equal(ocr.canReplace('ab', 'abcd'), false);
const pngBytes = JSON.parse(JSON.stringify(Array.from(Uint8Array.from([137, 80, 78]))));
const restored = ocr.bytes(pngBytes);
assert.equal(restored.length, 3);
assert.equal(restored[0], 137);
assert.equal(ocr.bytes(JSON.parse(JSON.stringify(Uint8Array.from([137, 80])))), null);
assert.equal(ocr.bytes([137, -1]), null);

const charset = ['', 'a', 'b', 'c', 'd', '0'];
function logits(rows) {
  return { data: Float32Array.from(rows.flat()), dims: [rows.length, 1, charset.length] };
}
const answer = logits([
  [0, 9, 0, 0, 0, 0],
  [0, 8, 0, 0, 0, 0],
  [9, 0, 0, 0, 0, 0],
  [0, 0, 9, 0, 0, 0],
  [0, 0, 0, 9, 0, 0],
  [0, 0, 0, 0, 9, 0]
]);
assert.equal(ocr.read(answer.data, answer.dims, charset), 'abcd');
assert.equal(ocr.read(answer.data, [1, answer.dims[0], charset.length], charset), 'abcd');
// A higher-scoring digit must not hide the letter behind it.
const masked = logits([
  [0, 4, 0, 0, 0, 9],
  [0, 0, 4, 0, 0, 9],
  [0, 0, 0, 4, 0, 9],
  [0, 0, 0, 0, 4, 9]
]);
assert.equal(ocr.read(masked.data, masked.dims, charset), 'abcd');
const sure = ocr.assess(answer.data, answer.dims, charset);
assert.equal(sure.text, 'abcd');
assert.equal(sure.confidence >= 99, true);
const unsure = logits([
  [0, 1, 0, 0, 0, 0],
  [0, 0, 1, 0, 0, 0],
  [0, 0, 0, 1, 0, 0],
  [0, 0, 0, 0, 1, 0]
]);
const low = ocr.assess(unsure.data, unsure.dims, charset);
assert.equal(low.text, 'abcd');
assert.equal(low.confidence, 40);
const rejected = ocr.assess(answer.data, [2, 2, charset.length], charset);
assert.equal(rejected.text, '');
assert.equal(rejected.confidence, null);
assert.equal(ocr.read(answer.data, [2, 2, charset.length], charset), '');
assert.equal(ocr.read(logits([[0, 9, 0, 0, 0, 0]]).data, [1, 1, charset.length], charset), '');

const charsetFile = JSON.parse(fs.readFileSync(path.join(root, 'assets/ocr/charset.json'), 'utf8'));
assert.equal(charsetFile[0], ' ');
for (const letter of 'abcdefghijklmnopqrstuvwxyz') assert.equal(charsetFile.includes(letter), true);

function runBackground(chrome) {
  let listener;
  chrome.runtime.onMessage = { addListener(fn) { listener = fn; } };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'background.js'), 'utf8'), vm.createContext({
    chrome, console, setTimeout, clearTimeout
  }));
  return listener;
}

(async () => {
  const sent = [];
  let created = 0;
  const contexts = [];
  const listener = runBackground({
    action: { onClicked: { addListener() {} } },
    tabs: { create() {} },
    offscreen: { async createDocument(options) {
      created++;
      assert.equal(options.reasons[0], 'BLOBS');
      assert.equal(options.reasons.length, 1);
      assert.equal(options.url, 'offscreen.html');
      contexts.push({});
    } },
    runtime: {
      getURL: file => 'chrome-extension://test/' + file,
      openOptionsPage() {},
      async getContexts() { return contexts; },
      async sendMessage(message) {
        sent.push(message.type);
        if (message.type === 'tikitiki-ocr-ping') return { ok: true };
        assert.equal(message.bytes[0], 9);
        return { text: 'mnop', confidence: 80 };
      }
    }
  });
  const first = await new Promise(resolve => {
    assert.equal(listener({ type: 'tikitiki-ocr', bytes: Uint8Array.from([9]) }, {}, resolve), true);
  });
  const second = await new Promise(resolve => listener({ type: 'tikitiki-ocr', bytes: Uint8Array.from([9]) }, {}, resolve));
  assert.equal(first.text, 'mnop');
  assert.equal(first.confidence, 80);
  assert.equal(second.text, 'mnop');
  assert.equal(second.confidence, 80);
  assert.equal(created, 1);
  assert.deepEqual(sent, ['tikitiki-ocr-ping', 'tikitiki-ocr-run', 'tikitiki-ocr-run']);

  const failed = runBackground({
    action: { onClicked: { addListener() {} } },
    tabs: { create() {} },
    offscreen: { createDocument() { return Promise.reject(new Error('offscreen failed')); } },
    runtime: {
      getURL: file => 'chrome-extension://test/' + file,
      openOptionsPage() {},
      async getContexts() { return []; },
      async sendMessage() { return { ok: false }; }
    }
  });
  const empty = await new Promise(resolve => failed({ type: 'tikitiki-ocr', bytes: new Uint8Array() }, {}, resolve));
  assert.equal(empty.text, '');
  assert.equal(empty.confidence, null);

  const messages = [];
  let changed;
  function installTicket(value, enabled, complete, replies = [{ text: 'wxyz', confidence: 91 }]) {
    messages.length = 0;
    const handlers = {};
    const hint = { textContent: '', style: {} };
    const input = {
      value, disabled: false, readOnly: false,
      addEventListener(type, fn) { handlers[type] = fn; },
      dispatchEvent(event) { handlers[event.type]?.(); },
      focus() {},
      insertAdjacentElement() {}
    };
    const image = {
      naturalWidth: complete ? 80 : 0,
      naturalHeight: complete ? 32 : 0,
      complete,
      width: 80,
      addEventListener(type, fn) { handlers[type] = fn; }
    };
    const page = vm.createContext({
      Event, console, addClockWidget() {},
      location: { hostname: 'tixcraft.com' },
      TikitikiOcr: ocr,
      document: {
        querySelectorAll: () => [],
        getElementById: id => ({ 'TicketForm_verifyCode-image': image, TicketForm_verifyCode: input })[id],
        createElement: tag => tag === 'canvas' ? {
          getContext: () => ({ drawImage() {} }),
          toBlob(callback) { callback(new Blob([Uint8Array.from([1, 2, 3])])); }
        } : hint
      },
      chrome: {
        storage: {
          local: { get(defaults, callback) { callback({ ...defaults, TixcraftOcr: enabled }); } },
          onChanged: { addListener(fn) { changed = fn; } }
        },
        runtime: { async sendMessage(message) { messages.push(message); return replies.shift() ?? { text: '' }; } }
      }
    });
    page.globalThis = page;
    vm.runInContext(fs.readFileSync(path.join(root, 'js/tixcraft/ticket.js'), 'utf8'), page);
    return { input, hint, handlers, changed: value => changed({ TixcraftOcr: { newValue: value } }, 'local') };
  }

  const kept = installTicket('user', true, true);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(messages.length, 1);
  assert.equal(messages[0].type, 'tikitiki-ocr');
  assert.equal(Array.isArray(messages[0].bytes), true);
  assert.equal(messages[0].bytes.length, 3);
  assert.equal(messages[0].bytes[0], 1);
  assert.equal(messages[0].bytes[2], 3);
  assert.equal(kept.input.value, 'user');
  assert.equal(kept.hint.textContent, '輸入完直接按 Enter 購票');

  const filled = installTicket('', true, true);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(filled.input.value, 'wxyz');
  assert.equal(filled.hint.textContent, '已填入驗證碼，信心指數 91%，確認後按 Enter');

  const missed = installTicket('', true, true, [{ text: '' }]);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(missed.input.value, '');
  assert.equal(missed.hint.textContent, '無法辨識，請手動輸入');

  const refreshed = installTicket('', true, true, [{ text: 'wxyz', confidence: 91 }, { text: '' }]);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(refreshed.input.value, 'wxyz');
  refreshed.handlers.load();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(refreshed.input.value, '', 'a failed refresh clears only the previous OCR answer');
  assert.equal(refreshed.hint.textContent, '無法辨識，請手動輸入');

  const disabled = installTicket('', false, true);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(messages.length, 0);
  assert.equal(disabled.input.value, '');

  const live = installTicket('', true, true, [{ text: 'wxyz', confidence: 91 }, { text: 'abcd', confidence: 80 }]);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(live.input.value, 'wxyz');
  live.changed(false);
  assert.equal(live.input.value, '', 'turning OCR off removes only its own fill');
  assert.equal(live.hint.textContent, '輸入完直接按 Enter 購票');
  live.handlers.load();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(live.input.value, '', 'no recognition while off');
  live.changed(true);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(live.input.value, 'abcd', 'turning OCR on recognizes the current image');

  const waiting = installTicket('', true, false);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(messages.length, 0);
  waiting.handlers.load();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(messages.length, 0, 'an image without pixels is not sent');
  assert.equal(waiting.hint.textContent, '無法辨識，請手動輸入');
  console.log('OCR checks passed');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
