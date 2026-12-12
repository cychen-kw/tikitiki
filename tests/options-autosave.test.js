const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const elements = new Map(), handlers = {}, writes = [];
function element(id) {
  if (!elements.has(id)) elements.set(id, {
    id, value: '', type: 'text', children: [], dataset: {},
    addEventListener(type, fn) { this[type] = fn; },
    querySelectorAll() { return this.children.filter(child => child.className === 'tag'); }, replaceChildren() {},
    appendChild(child) { this.children.push(child); },
    insertBefore(child) { this.children.push(child); child.parent = this; },
    remove() { this.parent.children = this.parent.children.filter(child => child !== this); },
    focus() {}, setAttribute() {}
  });
  return elements.get(id);
}
let changed;
const tabs = ['tixcraft', 'kktix', 'ibon'].map(tab => ({
  dataset: { tab }, classList: { toggle(name, value) { this.active = value; } },
  setAttribute(name, value) { this[name] = value; }, removeAttribute(name) { delete this[name]; },
  addEventListener(type, fn) { this[type] = fn; }
}));
const panels = ['tixcraft', 'kktix', 'ibon'].map(tab => ({ id: 'tab-' + tab }));
let lastTab = 'kktix';
const stored = {};
const context = vm.createContext({
  console, setTimeout: () => 0, clearTimeout() {},
  location: { hash: '' },
  document: { getElementById: element, createElement: () => element(Symbol()),
    querySelector: () => null,
    querySelectorAll: selector => selector === '.tab-btn' ? tabs : selector === 'main.sections' ? panels : [],
    addEventListener(type, fn) { handlers[type] = fn; } },
  chrome: { runtime: { getManifest: () => ({ version: 'test' }) }, storage: {
    local: { async get(defaults) { return defaults === null ? { ...stored } : { ...defaults, OptionsLastTab: lastTab }; }, async set(value) { writes.push(value); if (value.OptionsLastTab) lastTab = value.OptionsLastTab; } },
    onChanged: { addListener(fn) { changed = fn; } }
  } }
});
vm.runInContext(fs.readFileSync(require('node:path').join(__dirname, '../options.js'), 'utf8'), context);
(async () => {
  await handlers.DOMContentLoaded();
  assert.equal(writes.length, 0, 'loading does not write defaults');
  assert.equal(panels[1].hidden, false, 'restores KKTIX tab');
  assert.equal(tabs[1].classList.active, true);
  assert.equal(tabs[1]['aria-current'], 'page', 'current tab is announced');
  assert.equal(tabs[0]['aria-current'], undefined);
  handlers.change({ target: { id: 'AutoClickArea', type: 'checkbox', checked: true } });
  handlers.change({ target: { name: 'KktixTieBreak', type: 'radio', value: 'bottom', checked: true } });
  handlers.input({ target: { id: 'VerifyCode', type: 'text', value: 'abc' } });
  await vm.runInContext('saveQueue', context);
  assert.equal(JSON.stringify(writes), JSON.stringify([{ AutoClickArea: true }, { KktixTieBreak: 'bottom' }, { VerifyCode: 'abc' }]));
  element('AutoClickArea').type = 'checkbox';
  changed({ AutoClickArea: { newValue: false } }, 'local');
  assert.equal(element('AutoClickArea').checked, false);
  const beforePrice = writes.length;
  element('AreaNameInput').keydown({ key: ',', target: { value: '2' }, preventDefault() { throw Error('comma must remain editable'); } });
  element('AreaNameInput').keydown({ key: 'Enter', isComposing: true, target: { value: '中文' }, preventDefault() { throw Error('IME confirmation must not add a tag'); } });
  assert.equal(writes.length, beforePrice);
  element('AreaNameInput').keydown({ key: 'Enter', target: { value: '2,800' }, preventDefault() {} });
  await vm.runInContext('saveQueue', context);
  assert.equal(writes.at(-1).AreaName, '2800');
  changed({ AreaName: { newValue: '2800' } }, 'local');
  assert.equal(element('AreaNameBox').children.length, 1);
  element('HiddenAreaNameInput').keydown({ key: 'Enter', target: { value: '視線不良' }, preventDefault() {} });
  await vm.runInContext('saveQueue', context);
  assert.equal(JSON.stringify(writes.at(-1)), JSON.stringify({ HiddenAreaName: '視線不良' }));
  changed({ HiddenAreaName: { newValue: '紅區,黃區' } }, 'local');
  assert.equal(element('HiddenAreaName').value, '紅區,黃區');
  element('HiddenAreaNameBox').children[0].children[0].click();
  await vm.runInContext('saveQueue', context);
  assert.equal(writes.at(-1).HiddenAreaName, '黃區');
  element('HiddenAreaNameClear').click();
  await vm.runInContext('saveQueue', context);
  assert.equal(writes.at(-1).HiddenAreaName, '');
  element('AutoClickAreaNameInput').keydown({ key: 'Enter', target: { value: 'VIP' }, preventDefault() {} });
  await vm.runInContext('saveQueue', context);
  assert.equal(writes.at(-1).AutoClickAreaName, 'VIP');
  element('AutoClickAreaNameClear').click();
  await vm.runInContext('saveQueue', context);
  assert.equal(writes.at(-1).AutoClickAreaName, '');
  context.renderTags('AutoClickAreaNameBox', 'AutoClickAreaNameInput', 'AutoClickAreaName', ['A', 'B', 'C']);
  const box = element('AutoClickAreaNameBox');
  const drag = { dataTransfer: { setData() {} }, preventDefault() {} };
  box.children[0].dragstart(drag);
  box.children[2].drop(drag);
  await vm.runInContext('saveQueue', context);
  assert.equal(writes.at(-1).AutoClickAreaName, 'B,C,A');
  box.children[2].dragstart(drag);
  box.children[0].drop(drag);
  await vm.runInContext('saveQueue', context);
  assert.equal(writes.at(-1).AutoClickAreaName, 'A,B,C');
  const count = writes.length;
  box.children[0].drop(drag);
  await vm.runInContext('saveQueue', context);
  assert.equal(writes.length, count, 'external drops do not change keywords');
  await tabs[0].click();
  assert.equal(lastTab, 'tixcraft');
  assert.equal(panels[0].hidden, false);
  assert.equal(panels[1].hidden, true);
  context.selectTab('invalid');
  assert.equal(tabs[0].classList.active, true, 'invalid saved tab falls back to tixCraft');
  vm.runInContext('tabChanged = false; location.hash = "#kktix"', context);
  await handlers.DOMContentLoaded();
  assert.equal(panels[1].hidden, false, 'widget source overrides remembered tab');
  assert.equal(lastTab, 'kktix');
  context.location.hash = '';
  await handlers.DOMContentLoaded();
  assert.equal(panels[1].hidden, false, 'toolbar restores last opened tab');
  await tabs[2].click();
  assert.equal(lastTab, 'ibon');
  assert.equal(panels[2].hidden, false);
  handlers.change({ target: { id: 'IbonAllowSeparated', type: 'checkbox', checked: true } });
  element('IbonAreaNameInput').keydown({ key: 'Enter', target: { value: 'B1' }, preventDefault() {} });
  await vm.runInContext('saveQueue', context);
  assert.equal(writes.at(-1).IbonAreaName, 'B1');
  const pending = { value: '5,480' };
  element('TicketplusPriceInput').blur({ target: pending });
  await vm.runInContext('saveQueue', context);
  assert.equal(writes.at(-1).TicketplusPrice, '5480', 'leaving the field adds the typed value');
  assert.equal(pending.value, '');
  element('TicketplusPriceInput').blur({ target: { value: '  ' } });
  await vm.runInContext('saveQueue', context);
  assert.equal(writes.at(-1).TicketplusPrice, '5480', 'leaving an empty field changes nothing');
  const invalidPrice = { value: '0,abc' };
  const writesBeforeInvalid = writes.length;
  element('TicketplusPriceInput').blur({ target: invalidPrice });
  await vm.runInContext('saveQueue', context);
  assert.equal(writes.length, writesBeforeInvalid, 'invalid prices are not saved');
  assert.equal(invalidPrice.value, '0,abc', 'invalid input remains available for correction');
  assert.match(element('TicketplusPriceError').textContent, /大於 0/);
  element('TicketplusPriceInput').blur({ target: { value: '3880' } });
  const priceBox = element('TicketplusPriceBox');
  priceBox.children[1].children[0].click();
  await vm.runInContext('saveQueue', context);
  assert.equal(writes.at(-1).TicketplusPrice, '3880,5480', 'the move button updates the price order');
  element('TicketplusHideSoldOut').type = 'checkbox';
  handlers.change({ target: { id: 'TicketplusHideSoldOut', type: 'checkbox', checked: true } });
  await vm.runInContext('saveQueue', context);
  assert.equal(JSON.stringify(writes.at(-1)), JSON.stringify({ TicketplusHideSoldOut: true }));
  changed({ TicketplusHideSoldOut: { newValue: false } }, 'local');
  assert.equal(element('TicketplusHideSoldOut').checked, false);
  element('TicketplusIgnoreDisabledArea').type = 'checkbox';
  handlers.change({ target: { id: 'TicketplusIgnoreDisabledArea', type: 'checkbox', checked: false } });
  await vm.runInContext('saveQueue', context);
  assert.equal(JSON.stringify(writes.at(-1)), JSON.stringify({ TicketplusIgnoreDisabledArea: false }));
  changed({ TicketplusIgnoreDisabledArea: { newValue: true } }, 'local');
  assert.equal(element('TicketplusIgnoreDisabledArea').checked, true);
  handlers.input({ target: { id: 'TicketplusSerialNumber', type: 'text', value: 'AbC-12+!' } });
  await vm.runInContext('saveQueue', context);
  assert.equal(JSON.stringify(writes.at(-1)), JSON.stringify({ TicketplusSerialNumber: 'AbC-12+!' }));
  changed({ TicketplusSerialNumber: { newValue: 'New-Code' } }, 'local');
  assert.equal(element('TicketplusSerialNumber').value, 'New-Code');
  handlers.input({ target: { id: 'TicketplusNextUrl', type: 'text', value: 'https://ticketplus.com.tw/order/abc/def' } });
  await vm.runInContext('saveQueue', context);
  assert.equal(writes.at(-1).TicketplusNextUrl, 'https://ticketplus.com.tw/order/abc/def');
  handlers.change({ target: { id: 'TicketplusNextOnlySpecified', type: 'checkbox', checked: false } });
  await vm.runInContext('saveQueue', context);
  assert.equal(JSON.stringify(writes.at(-1)), JSON.stringify({ TicketplusNextOnlySpecified: false }));
  for (const [value, expected] of [['0', 1], ['3.8', 3], ['', 4], ['bad', 4], ['7', 7]]) {
    const input = { id: 'TicketplusRefreshMin', type: 'number', value };
    handlers.change({ target: input });
    await vm.runInContext('saveQueue', context);
    assert.equal(writes.at(-1).TicketplusRefreshMin, expected);
    assert.equal(Object.keys(writes.at(-1)).length, 1);
  }
  element('TicketplusRefreshMax').type = 'number';
  changed({ TicketplusRefreshMax: { newValue: 12 } }, 'local');
  assert.equal(element('TicketplusRefreshMax').value, 12);
  element('TicketplusSoundVolume').type = 'range';
  assert.equal(element('TicketplusSoundVolume').value, 50);
  handlers.input({ target: { id: 'TicketplusSoundVolume', type: 'range', value: '25' } });
  await vm.runInContext('saveQueue', context);
  assert.equal(JSON.stringify(writes.at(-1)), JSON.stringify({ TicketplusSoundVolume: 25 }));
  assert.equal(element('TicketplusSoundVolumeValue').textContent, '25%');
  changed({ TicketplusSoundVolume: { newValue: 0 } }, 'local');
  assert.equal(element('TicketplusSoundVolume').value, 0);
  assert.equal(element('TicketplusSoundVolumeValue').textContent, '0%');
  let previewLevel;
  context.AudioContext = class { state = 'running'; };
  context.playTikitikiDing = (audio, level) => { previewLevel = level; };
  await element('TicketplusSoundPreview').click();
  assert.equal(previewLevel, 0, 'preview uses the slider volume');
  // Undo wording follows the list that was edited.
  stored['TicketplusExcludeTicketScope:abc'] = ['A1', 'A2'];
  await context.deleteTicketScope('TicketplusExclude');
  assert.equal(element('undoText').textContent, '已清空所有活動的排除');
  await context.deleteTicketScope('TicketplusExclude', 'TicketplusExcludeTicketScope:abc', 'A1');
  assert.equal(element('undoText').textContent, '已取消排除');
  stored['TicketplusTicketScope:abc'] = ['A1'];
  await context.deleteTicketScope('Ticketplus');
  assert.equal(element('undoText').textContent, '已清空所有活動的票種');
  console.log('Options autosave checks passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
