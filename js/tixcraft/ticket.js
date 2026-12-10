// ticket
addClockWidget();
const indieVoxTicket = globalThis.location?.hostname === 'www.indievox.com';

let ticketOptions = document.querySelectorAll("#ticketPriceList select:first-of-type option");
if (ticketOptions.length) {
  chrome.storage.local.get(indieVoxTicket ? {
    IndieVoxTicketNumber: 0
  } : {
    TicketNumber: 0,
    AutoClickAllowInsufficient: false
  }, items => {
    const target = Number(indieVoxTicket ? items.IndieVoxTicketNumber : items.TicketNumber);
    if (!Number.isInteger(target) || target < 0 || (!indieVoxTicket && target > 4)) return;
    const available = [...ticketOptions].filter(option =>
      !option.disabled && Number.isInteger(Number(option.value)) && Number(option.value) > 0);
    const exact = available.find(option => Number(option.value) === target);
    const lower = available.filter(option => target === 0 || Number(option.value) <= target)
      .sort((a, b) => Number(b.value) - Number(a.value))[0];
    const chosen = target === 0 || items.AutoClickAllowInsufficient ? lower : exact;
    if (chosen && (!indieVoxTicket || !chosen.selected)) {
      chosen.selected = true;
      if (indieVoxTicket) chosen.closest('select').dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
}

// scale 2x
let verifyImage = indieVoxTicket ? null : document.getElementById("TicketForm_verifyCode-image");
if (verifyImage) {
  if (verifyImage.width == 0) {
    verifyImage.width = 240;
    verifyImage.height = 200;
  } else {
    verifyImage.width = verifyImage.width * 2;
  }
}

// ticket agree mode 1
let agreeCheckbox = document.getElementById("TicketForm_agree");
if (agreeCheckbox && !agreeCheckbox.disabled) agreeCheckbox.checked = true;

function captchaPng(img) {
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  canvas.getContext("2d").drawImage(img, 0, 0);
  return new Promise(resolve => {
    canvas.toBlob(async blob => {
      resolve(blob ? new Uint8Array(await blob.arrayBuffer()) : null);
    }, "image/png");
  });
}

// please input verify code
let verifyCodeInput = document.getElementById("TicketForm_verifyCode");
if (verifyCodeInput && indieVoxTicket) verifyCodeInput.maxLength = 4;
verifyCodeInput?.focus();
if (verifyCodeInput && !indieVoxTicket) {
  verifyCodeInput.addEventListener("input", () => {
    verifyCodeInput.value = verifyCodeInput.value.replace(/[^a-zA-Z]/g, "").slice(0, 4);
  });

  let hint = document.createElement("div");
  hint.textContent = "輸入完直接按 Enter 購票";
  hint.style.cssText = "color:#d0333c;font-size:12px;margin-top:4px;";
  verifyCodeInput.insertAdjacentElement("afterend", hint);

  if (verifyImage) {
    chrome.storage.local.get({ TixcraftOcr: true }, items => {
      let enabled = items.TixcraftOcr !== false;
      let generation = 0;
      let filled = "";
      const defaultHint = hint.textContent;
      const showFailure = () => {
        if (verifyCodeInput.disabled || verifyCodeInput.readOnly) return;
        if (!TikitikiOcr.canReplace(verifyCodeInput.value, filled)) return;
        if (filled && verifyCodeInput.value === filled) verifyCodeInput.value = "";
        filled = "";
        hint.textContent = "無法辨識，請手動輸入";
      };
      const recognize = async () => {
        const current = ++generation;
        if (!enabled) return;
        try {
          if (!verifyImage.naturalWidth || !verifyImage.naturalHeight) {
            showFailure();
            return;
          }
          const bytes = await captchaPng(verifyImage);
          if (current !== generation) return;
          const response = bytes?.length
            ? await chrome.runtime.sendMessage({ type: "tikitiki-ocr", bytes: Array.from(bytes) })
            : null;
          if (current !== generation) return;
          const text = response?.text || "";
          const confidence = Number.isInteger(response?.confidence) ? response.confidence : null;
          if (verifyCodeInput.disabled || verifyCodeInput.readOnly || !TikitikiOcr.canReplace(verifyCodeInput.value, filled)) return;
          if (!TikitikiOcr.accept(text)) {
            showFailure();
            return;
          }
          filled = text;
          verifyCodeInput.value = text;
          verifyCodeInput.dispatchEvent(new Event("input", { bubbles: true }));
          hint.textContent = confidence === null
            ? "已填入驗證碼，確認後按 Enter"
            : `已填入驗證碼，信心指數 ${confidence}%，確認後按 Enter`;
        } catch (error) {
          console.error("TikiTiki: 驗證碼辨識失敗", error);
          if (current === generation) showFailure();
        }
      };
      verifyImage.addEventListener("load", recognize);
      // Switching the option takes effect at once: off drops any pending result and our own fill.
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== "local" || !changes.TixcraftOcr) return;
        enabled = changes.TixcraftOcr.newValue !== false;
        generation++;
        if (enabled) {
          if (verifyImage.complete) recognize();
          return;
        }
        if (filled && verifyCodeInput.value === filled) verifyCodeInput.value = "";
        filled = "";
        hint.textContent = defaultHint;
      });
      if (verifyImage.complete) recognize();
    });
  }
}
