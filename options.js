const optionDefaults = {
    IndieVoxAutoClickArea: false, IndieVoxAutoClickAreaName: '', IndieVoxHideDisabledArea: true, IndieVoxTicketNumber: 0,
    TicketNumber: 0, HideBadArea: false, HideDisabledArea: false,
    HideSoldOutArea: true, HiddenAreaName: "", AreaName: "", AreaKeywordPriceMatch: true, AutoClickArea: false,
    AutoClickAreaName: "", AutoClickTieBreak: "keyword", AutoClickAllowInsufficient: false,
    VerifyCode: "", TixcraftOcr: true, KktixAutoSelect: false, KktixTicketNumber: "2", KktixQualificationCode: "",
    KktixTieBreak: "top", KktixAllowInsufficient: false, KktixHideDisabledArea: false,
    IbonAutoSelect: false, IbonAreaName: '', IbonTicketNumber: '2', IbonAllowSeparated: false,
    TicketplusAutoSelect: false, TicketplusPrice: '', TicketplusPriceFallback: false, TicketplusPriceRandom: true, TicketplusTicketNumber: '2', TicketplusHideSoldOut: false, TicketplusIgnoreDisabledArea: true, TicketplusSerialNumber: '', TicketplusNextOnlySpecified: true, TicketplusNextUrl: '', TicketplusRefreshMin: 4, TicketplusRefreshMax: 8, TicketplusSoundVolume: 50
};
let optionsReady = false;
let statusTimer;
let saveQueue = Promise.resolve();

// One line per platform: will it run on sale day, on what keywords and how many tickets.
const platformSummary = {
    tixcraft: { on: 'AutoClickArea', label: '自動點擊', tags: 'AutoClickAreaName', unit: '個關鍵字', number: 'TicketNumber' },
    kktix: { on: 'KktixAutoSelect', label: '自動點擊', number: 'KktixTicketNumber' },
    ibon: { on: 'IbonAutoSelect', label: '自動選區', tags: 'IbonAreaName', unit: '個關鍵字', number: 'IbonTicketNumber' },
    ticketplus: { on: 'TicketplusAutoSelect', label: '自動選區', tags: 'TicketplusPrice', unit: '個票價', empty: '票價未設', number: 'TicketplusTicketNumber' },
    indievox: { on: 'IndieVoxAutoClickArea', label: '自動選區', tags: 'IndieVoxAutoClickAreaName', unit: '個關鍵字', number: 'IndieVoxTicketNumber' }
};

function refreshStatus() {
    for (const [tab, rule] of Object.entries(platformSummary)) {
        const chip = document.getElementById('summary-' + tab);
        const toggle = document.getElementById(rule.on);
        if (!chip || !toggle) continue;
        const parts = [`${rule.label}：${toggle.checked ? '開' : '關'}`];
        if (rule.tags) {
            const count = (document.getElementById(rule.tags)?.value || '').split(',').filter(Boolean).length;
            parts.push(count ? `${count} ${rule.unit}` : rule.empty || '不限');
        }
        if (tab === 'ticketplus') {
            const list = document.getElementById('TicketplusScopeList');
            const tickets = [...(list?.children || [])].filter(row => row.className !== 'scope-group').length;
            parts.push(`票種 ${tickets}`);
            const excluded = document.getElementById('TicketplusExcludeScopeList')?.querySelectorAll?.('tr:not(.scope-group)').length || 0;
            if (excluded) parts.push(`排除 ${excluded}`);
            if (document.getElementById('TicketplusPriceFallback')?.checked) parts.push('票價備援 開');
        }
        const picked = document.querySelector(`input[name="${rule.number}"]:checked`);
        if (picked) parts.push(picked.value === '0' ? '最大張數' : picked.value + ' 張');
        chip.textContent = parts.join(' · ');
        chip.dataset.on = toggle.checked;
    }
    document.querySelectorAll('[data-needs]').forEach(el => {
        el.classList.toggle('dormant', !document.getElementById(el.dataset.needs)?.checked);
    });
}

function applyOption(key, value) {
    if (['AreaName', 'HiddenAreaName', 'AutoClickAreaName', 'IbonAreaName', 'IndieVoxAutoClickAreaName', 'TicketplusPrice'].includes(key)) {
        if (optionsReady && document.getElementById(key).value === value) return;
        renderTags(key + 'Box', key + 'Input', key, value ? value.split(',') : []);
        return;
    }
    const radios = document.querySelectorAll('input[type="radio"]');
    for (const radio of radios) {
        if (radio.name === key) radio.checked = String(value) === radio.value;
    }
    const input = document.getElementById(key);
    if (input) {
        if (optionsReady && input.type === 'text' && document.activeElement === input) return;
        if (input.type === 'checkbox') input.checked = value;
        else input.value = value;
        if (key === 'TicketplusSoundVolume') {
            const level = Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 50;
            input.value = level;
            document.getElementById('TicketplusSoundVolumeValue').textContent = level + '%';
        }
    }
}

// Save only the edited field so another tab's settings cannot be overwritten.
function saveOption(key, value) {
    if (!optionsReady || !Object.hasOwn(optionDefaults, key)) return Promise.resolve();
    const status = document.getElementById('status');
    clearTimeout(statusTimer);
    status.textContent = '儲存中…';
    saveQueue = saveQueue.then(() => chrome.storage.local.set({ [key]: value })).then(() => {
        status.textContent = '設定已儲存';
        clearTimeout(statusTimer);
        statusTimer = setTimeout(() => { status.textContent = ''; }, 1000);
    }).catch(error => {
        clearTimeout(statusTimer);
        status.textContent = '儲存失敗，請重新修改該設定以重試。';
        console.error(error);
    });
    return saveQueue;
}

async function restore_options() {
    scopePlatforms.forEach(renderTicketScope);
    try {
        const items = await chrome.storage.local.get({ ...optionDefaults, OptionsLastTab: 'tixcraft' });
        if (!tabChanged) {
            const sourceTab = typeof location === 'undefined' ? '' : location.hash.slice(1);
            const explicitTab = ['tixcraft', 'kktix', 'ibon', 'ticketplus', 'indievox'].includes(sourceTab);
            selectTab(explicitTab ? sourceTab : items.OptionsLastTab);
            if (explicitTab) {
                chrome.storage.local.set({ OptionsLastTab: sourceTab }).catch(error => {
                    document.getElementById('status').textContent = '分頁記錄儲存失敗，請重試。';
                    console.error(error);
                });
            }
        }
        for (const key of Object.keys(optionDefaults)) applyOption(key, items[key]);
        optionsReady = true;
        refreshStatus();
        document.querySelectorAll('main input, main button').forEach(input => {
            if (!input.id.endsWith('ScopeClear')) input.disabled = false;
        });
    } catch (error) {
        document.getElementById('status').textContent = '讀取設定失敗，請重新開啟設定頁。';
        console.error(error);
    }
}

// KKTIX and ticketplus share the added-ticket list; ticketplus saves its order page URL with each ticket.
const scopePlatforms = ['Kktix', 'Ticketplus', 'TicketplusExclude'];
async function renderTicketScope(platform) {
    // The exclusion list has no order: no number column, no drag handle.
    const ordered = !platform.endsWith('Exclude');
    const status = document.getElementById(platform + 'ScopeStatus');
    try {
        const items = await chrome.storage.local.get(null);
        const body = document.getElementById(platform + 'ScopeList');
        const focused = document.activeElement?.dataset;
        let restoreHandle;
        body.replaceChildren();
        let count = 0;
        for (const [key, ids] of Object.entries(items)) {
            if (!key.startsWith(platform + 'TicketScope:') || !Array.isArray(ids)) continue;
            const tickets = ids.filter(id => typeof id === 'string');
            if (!tickets.length) continue;
            const eventId = key.slice((platform + 'TicketScope:').length);
            const infos = tickets.map(id => items[platform + 'TicketInfo:' + eventId + ':' + id]);
            const eventName = infos.map(info => info?.eventName).find(Boolean) || eventId;
            const group = document.createElement('tr');
            group.className = 'scope-group';
            const heading = document.createElement('th');
            heading.colSpan = ordered ? 3 : 2;
            heading.setAttribute('scope', 'rowgroup');
            const title = document.createElement('a');
            title.textContent = `${eventName}（${tickets.length} ${ordered ? '個票種' : '項'}）`;
            title.href = platform === 'Kktix' ? 'https://kktix.com/events/' + encodeURIComponent(eventId) + '/registrations/new' :
                infos.map(info => info?.url).find(url => /^https:\/\/ticketplus\.com\.tw\//.test(url || '')) || 'https://ticketplus.com.tw/';
            title.target = '_blank';
            title.rel = 'noopener noreferrer';
            heading.appendChild(title);
            const clear = document.createElement('button');
            clear.type = 'button';
            clear.className = 'clear-btn';
            clear.textContent = '清空此活動';
            clear.setAttribute('aria-label', '清空 ' + eventName);
            clear.addEventListener('click', () => deleteTicketScope(platform, key));
            heading.appendChild(clear);
            group.appendChild(heading);
            body.appendChild(group);
            let draggedId = null;
            for (const [index, id] of tickets.entries()) {
                const info = infos[index];
                const row = document.createElement('tr');
                for (const value of [index + 1]) {
                    const cell = document.createElement('td');
                    cell.className = 'scope-order';
                    cell.textContent = value;
                    row.appendChild(cell);
                }
                const handle = document.createElement('button');
                handle.type = 'button';
                handle.className = 'clear-btn scope-drag';
                handle.textContent = '⠿';
                handle.draggable = true;
                handle.dataset.scopeKey = key;
                handle.dataset.ticketId = id;
                if (focused?.scopeKey === key && focused.ticketId === id) restoreHandle = handle;
                handle.title = '拖曳排序，或按 Alt + 上下方向鍵移動';
                handle.setAttribute('aria-label', '移動 ' + (info?.ticketName || id));
                row.children[0].appendChild(handle);
                handle.addEventListener('dragstart', event => {
                    draggedId = id;
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('text/plain', id);
                });
                handle.addEventListener('dragend', () => { draggedId = null; });
                row.addEventListener('dragover', event => {
                    if (draggedId === null) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = 'move';
                });
                row.addEventListener('drop', event => {
                    if (draggedId === null) return;
                    event.preventDefault();
                    const source = draggedId;
                    draggedId = null;
                    return moveTicketScope(platform, key, source, id);
                });
                handle.addEventListener('keydown', event => {
                    if (!event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
                    event.preventDefault();
                    const target = tickets[index + (event.key === 'ArrowUp' ? -1 : 1)];
                    if (target) return moveTicketScope(platform, key, id, target);
                });
                const nameCell = document.createElement('td');
                nameCell.textContent = info?.ticketName || '重新開啟報名頁後補上名稱';
                const ticketId = document.createElement('small');
                ticketId.className = 'scope-ticket-id';
                ticketId.textContent = id;
                if (id !== info?.ticketName) nameCell.appendChild(ticketId);
                row.appendChild(nameCell);
                const cell = document.createElement('td');
                const remove = document.createElement('button');
                remove.type = 'button';
                remove.className = 'clear-btn';
                remove.textContent = '×';
                remove.title = '移除票種';
                remove.setAttribute('aria-label', `移除 ${info?.eventName || eventId} ${info?.ticketName || id}`);
                remove.addEventListener('click', () => deleteTicketScope(platform, key, id));
                cell.appendChild(remove);
                row.appendChild(cell);
                if (!ordered) row.firstElementChild.remove();
                body.appendChild(row);
                count++;
            }
        }
        document.getElementById(platform + 'ScopeClear').disabled = count === 0;
        status.textContent = ordered ? (count ? `已加入 ${count} 個票種` : '尚未加入任何票種') : (count ? `已排除 ${count} 項` : '尚未排除任何區域');
        restoreHandle?.focus();
        refreshStatus();
    } catch (error) {
        status.textContent = '讀取清單失敗，請重新開啟設定頁。';
        console.error(error);
    }
}

// Deleting a ticket list autosaves at once, so offer a short window to take it back.
let undoTimer;
function offerUndo(text, snapshot) {
    const bar = document.getElementById('undoBar');
    clearTimeout(undoTimer);
    document.getElementById('undoText').textContent = text;
    bar.hidden = false;
    document.getElementById('undoBtn').onclick = async () => {
        bar.hidden = true;
        try {
            await chrome.storage.local.set(snapshot);
        } catch (error) {
            document.getElementById('status').textContent = '復原失敗，請重新加入票種。';
            console.error(error);
        }
    };
    undoTimer = setTimeout(() => { bar.hidden = true; }, 8000);
}

async function deleteTicketScope(platform, key, id) {
    try {
        const items = await chrome.storage.local.get(null);
        const updates = {};
        const snapshot = {};
        for (const [scopeKey, ids] of Object.entries(items)) {
            if (!scopeKey.startsWith(platform + 'TicketScope:') || !Array.isArray(ids)) continue;
            if (!key || key === scopeKey) {
                updates[scopeKey] = key && id !== undefined ? ids.filter(value => value !== id) : [];
                if (updates[scopeKey].length !== ids.length) snapshot[scopeKey] = ids;
            }
        }
        await chrome.storage.local.set(updates);
        if (Object.keys(snapshot).length) {
            const excluding = platform.endsWith('Exclude');
            offerUndo(key ? (id !== undefined ? (excluding ? '已取消排除' : '已移除票種') : `已清空此活動的${excluding ? '排除' : '票種'}`) :
                `已清空所有活動的${excluding ? '排除' : '票種'}`, snapshot);
        }
    } catch (error) {
        document.getElementById(platform + 'ScopeStatus').textContent = '移除失敗，請重試。';
        console.error(error);
    }
}

async function moveTicketScope(platform, key, id, targetId) {
    try {
        const items = await chrome.storage.local.get(key);
        const ids = items[key];
        if (!Array.isArray(ids)) return;
        const from = ids.indexOf(id), to = ids.indexOf(targetId);
        if (from < 0 || to < 0 || from === to) return;
        ids.splice(to, 0, ids.splice(from, 1)[0]);
        await chrome.storage.local.set({ [key]: ids });
    } catch (error) {
        document.getElementById(platform + 'ScopeStatus').textContent = '排序儲存失敗，請重試。';
        console.error(error);
    }
}

for (const platform of scopePlatforms) {
    document.getElementById(platform + 'ScopeClear').addEventListener('click', () => deleteTicketScope(platform));
}
chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && optionsReady) {
        for (const [key, change] of Object.entries(changes)) {
            if (Object.hasOwn(optionDefaults, key)) applyOption(key, change.newValue ?? optionDefaults[key]);
        }
        refreshStatus();
    }
    for (const platform of scopePlatforms) {
        if (area === 'local' && Object.keys(changes).some(key => key.startsWith(platform + 'TicketScope:') || key.startsWith(platform + 'TicketInfo:'))) renderTicketScope(platform);
    }
});

// generic keyword tag input: chips are the display, the hidden input stays
// the comma-joined value that save/restore and area.js already expect.
function renderTags(boxId, inputId, hiddenId, tags) {
    let box = document.getElementById(boxId);
    box.querySelectorAll('.tag').forEach(el => el.remove());
    let input = document.getElementById(inputId);
    let draggedIndex = null;
    function moveTag(from, to, direction) {
        if (from === to || to < 0 || to >= tags.length) return;
        tags.splice(to, 0, tags.splice(from, 1)[0]);
        renderTags(boxId, inputId, hiddenId, tags);
        saveOption(hiddenId, tags.join(','));
        const moved = box.querySelectorAll('.tag')[to];
        const button = direction && moved?.children[direction === -1 ? 0 : 1];
        (button && !button.disabled ? button : moved)?.focus();
    }

    tags.forEach((tag, index) => {
        let chip = document.createElement('span');
        chip.className = 'tag';
        chip.textContent = tag;
        if (['AutoClickAreaName', 'IbonAreaName', 'IndieVoxAutoClickAreaName', 'TicketplusPrice'].includes(hiddenId)) {
            chip.draggable = true;
            chip.tabIndex = 0;
            chip.title = '拖曳換順序';
            chip.addEventListener('dragstart', event => {
                draggedIndex = index;
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', tag);
            });
            chip.addEventListener('dragover', event => {
                if (draggedIndex === null) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
            });
            chip.addEventListener('drop', event => {
                if (draggedIndex === null) return;
                event.preventDefault();
                moveTag(draggedIndex, index);
                draggedIndex = null;
            });
            chip.addEventListener('dragend', () => { draggedIndex = null; });
        }

        if (hiddenId === 'TicketplusPrice') {
            for (const [direction, label, symbol] of [[-1, '上移', '↑'], [1, '下移', '↓']]) {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'tag-move';
                button.textContent = symbol;
                button.title = label;
                button.setAttribute('aria-label', label + '票價 ' + tag);
                button.disabled = index + direction < 0 || index + direction >= tags.length;
                button.addEventListener('click', () => moveTag(index, index + direction, direction));
                chip.appendChild(button);
            }
        }

        let remove = document.createElement('button');
        remove.type = 'button';
        remove.setAttribute('aria-label', '移除 ' + tag);
        remove.className = 'tag-remove';
        remove.textContent = '×';
        remove.addEventListener('click', () => {
            tags.splice(index, 1);
            renderTags(boxId, inputId, hiddenId, tags);
            saveOption(hiddenId, tags.join(','));
        });

        chip.appendChild(remove);
        box.insertBefore(chip, input);
    });

    document.getElementById(hiddenId).value = tags.join(',');
    refreshStatus();
}

function setupTagInput(boxId, inputId, hiddenId) {
    const input = document.getElementById(inputId);
    const priceError = hiddenId === 'TicketplusPrice' ? document.getElementById('TicketplusPriceError') : null;
    function showPriceError(message) {
        if (!priceError) return;
        priceError.textContent = message;
        input.setAttribute('aria-invalid', String(Boolean(message)));
    }
    if (priceError) {
        input.addEventListener('input', () => showPriceError(''));
    }
    input.addEventListener('keydown', e => {
        if (e.key !== 'Enter' || e.isComposing) return;
        e.preventDefault();
        commit(e);
    });
    // Leaving the field counts as Enter, since users often forget to press it.
    input.addEventListener('blur', commit);

    function commit(e) {
        let value = e.target.value.trim();
        if (!value) {
            e.target.value = '';
            showPriceError('');
            return;
        }
        // Normalize a formatted price before using the legacy comma delimiter.
        if (/^\d{1,3}(,\d{3})+$/.test(value)) value = value.replace(/,/g, '');
        const added = value.split(',').map(word => word.trim()).filter(Boolean);
        if (priceError && (!added.length || added.some(price => !/^\d+$/.test(price) ||
            !Number.isSafeInteger(Number(price)) || Number(price) <= 0))) {
            showPriceError('請輸入大於 0 的整數票價。');
            return;
        }
        e.target.value = '';
        showPriceError('');
        const tags = document.getElementById(hiddenId).value.split(',').filter(Boolean);
        tags.push(...added);
        renderTags(boxId, inputId, hiddenId, tags);
        saveOption(hiddenId, tags.join(','));
    }
}

function setupClearButton(clearBtnId, boxId, inputId, hiddenId) {
    document.getElementById(clearBtnId).addEventListener('click', () => {
        renderTags(boxId, inputId, hiddenId, []);
        document.getElementById(inputId).value = '';
        if (hiddenId === 'TicketplusPrice') {
            document.getElementById(inputId).setAttribute('aria-invalid', 'false');
            document.getElementById('TicketplusPriceError').textContent = '';
        }
        saveOption(hiddenId, '');
    });
}

setupTagInput('AreaNameBox', 'AreaNameInput', 'AreaName');
setupTagInput('HiddenAreaNameBox', 'HiddenAreaNameInput', 'HiddenAreaName');
setupClearButton('HiddenAreaNameClear', 'HiddenAreaNameBox', 'HiddenAreaNameInput', 'HiddenAreaName');
setupTagInput('AutoClickAreaNameBox', 'AutoClickAreaNameInput', 'AutoClickAreaName');
setupClearButton('AreaNameClear', 'AreaNameBox', 'AreaNameInput', 'AreaName');
setupClearButton('AutoClickAreaNameClear', 'AutoClickAreaNameBox', 'AutoClickAreaNameInput', 'AutoClickAreaName');
setupTagInput('IndieVoxAutoClickAreaNameBox', 'IndieVoxAutoClickAreaNameInput', 'IndieVoxAutoClickAreaName');
setupClearButton('IndieVoxAutoClickAreaNameClear', 'IndieVoxAutoClickAreaNameBox', 'IndieVoxAutoClickAreaNameInput', 'IndieVoxAutoClickAreaName');
setupTagInput('IbonAreaNameBox', 'IbonAreaNameInput', 'IbonAreaName');
setupClearButton('IbonAreaNameClear', 'IbonAreaNameBox', 'IbonAreaNameInput', 'IbonAreaName');
setupTagInput('TicketplusPriceBox', 'TicketplusPriceInput', 'TicketplusPrice');
setupClearButton('TicketplusPriceClear', 'TicketplusPriceBox', 'TicketplusPriceInput', 'TicketplusPrice');

document.addEventListener('DOMContentLoaded', restore_options);
document.querySelectorAll('main input, main button').forEach(input => { input.disabled = true; });
document.addEventListener('change', event => {
    const input = event.target;
    if (['TicketplusRefreshMin', 'TicketplusRefreshMax'].includes(input.id)) {
        const value = Number(input.value);
        input.value = Number.isFinite(value) && input.value !== '' ? Math.max(1, Math.floor(value)) : optionDefaults[input.id];
        saveOption(input.id, Number(input.value));
    }
    if (input.type === 'checkbox') saveOption(input.id, input.checked);
    if (input.type === 'radio' && input.checked) saveOption(input.name, input.value);
    refreshStatus();
});
document.addEventListener('input', event => {
    const input = event.target;
    if (input.id === 'TicketplusSoundVolume') {
        const value = Number(input.value);
        const level = Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 50;
        applyOption(input.id, level);
        saveOption(input.id, level);
    }
    if (input.type === 'text' && !event.isComposing) saveOption(input.id, input.value);
});
document.addEventListener('compositionend', event => {
    const input = event.target;
    if (input.type === 'text') saveOption(input.id, input.value);
});
document.getElementById('ver').textContent = " v" + chrome.runtime.getManifest().version;

let tabChanged = false;
function selectTab(tab) {
    if (!['tixcraft', 'kktix', 'ibon', 'ticketplus', 'indievox'].includes(tab)) tab = 'tixcraft';
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.tab === tab);
        if (btn.dataset.tab === tab) btn.setAttribute('aria-current', 'page');
        else btn.removeAttribute('aria-current');
    });
    document.querySelectorAll('main.sections').forEach(main => {
        main.hidden = main.id !== 'tab-' + tab;
    });
}
document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
        tabChanged = true;
        selectTab(btn.dataset.tab);
        try {
            await chrome.storage.local.set({ OptionsLastTab: btn.dataset.tab });
        } catch (error) {
            document.getElementById('status').textContent = '分頁記錄儲存失敗，請重試。';
            console.error(error);
        }
    });
});

const easterEggs = [
    { text: '有票 +1', weight: 0.90 },
    { text: 'I 💜 Mingyu', weight: 0.08 },
    { text: 'CCY No.1', weight: 0.02 },
];
function pickEasterEgg() {
    let roll = Math.random() * easterEggs.reduce((sum, e) => sum + e.weight, 0);
    for (const egg of easterEggs) {
        if (roll < egg.weight) return egg.text;
        roll -= egg.weight;
    }
    return easterEggs[0].text;
}

document.getElementById('brandLogo').addEventListener('click', () => {
    let logo = document.getElementById('brandLogo');
    let wrap = document.getElementById('brandLogoWrap');

    logo.classList.remove('shake');
    void logo.offsetWidth; // restart the animation even if clicked again mid-shake
    logo.classList.add('shake');

    for (let i = 0; i < 14; i++) {
        let particle = document.createElement('span');
        particle.className = 'spray-particle';

        let size = 2 + Math.random() * 3;
        particle.style.width = size + 'px';
        particle.style.height = size + 'px';
        particle.style.top = (35 + Math.random() * 30) + '%';

        // mostly leftward with some vertical scatter, like a mist cone
        let tx = -(14 + Math.random() * 26) + 'px';
        let ty = (Math.random() * 24 - 12) + 'px';
        particle.style.setProperty('--tx', tx);
        particle.style.setProperty('--ty', ty);
        particle.style.animationDelay = (Math.random() * 80) + 'ms';
        particle.style.animationDuration = (0.45 + Math.random() * 0.3) + 's';

        wrap.appendChild(particle);
        particle.addEventListener('animationend', () => particle.remove());
    }

    let bubble = document.createElement('span');
    bubble.className = 'tiki-bubble';
    bubble.textContent = pickEasterEgg();
    let drift = () => (Math.random() * 36 - 18) + 'px';
    bubble.style.setProperty('--bx1', (10 + Math.random() * 14) + 'px');
    for (const name of ['--bx2', '--bx3', '--bx4', '--bx5']) bubble.style.setProperty(name, drift());
    bubble.style.setProperty('--float-duration', (2.4 + Math.random() * 0.6) + 's');
    wrap.appendChild(bubble);
    bubble.addEventListener('animationend', () => bubble.remove());
});

let previewAudio;
document.getElementById('TicketplusSoundPreview').addEventListener('click', async () => {
    const status = document.getElementById('TicketplusSoundStatus');
    try {
        previewAudio ??= new AudioContext();
        if (previewAudio.state === 'suspended') await previewAudio.resume();
        if (previewAudio.state !== 'running') throw new Error('Audio is not running');
        playTikitikiDing(previewAudio, Number(document.getElementById('TicketplusSoundVolume').value));
        status.textContent = '已播放提示音';
    } catch (error) {
        status.textContent = '無法播放提示音，請檢查瀏覽器與系統音量後重試。';
        console.error('TikiTiki: 無法試聽提示音', error);
    }
});
