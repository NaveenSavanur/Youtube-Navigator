(() => {
  'use strict';

  const extApi = typeof browser !== 'undefined' ? browser : chrome;

  const DEFAULT_SETTINGS = {
    enabled: true,
    showHud: true,
    autoScroll: true,
    accentColor: '#ff0033'
  };

  let isEnabled = true;

  const els = {
    powerBtn: document.getElementById('powerBtn'),
    powerStatus: document.getElementById('powerStatus'),
    showHud: document.getElementById('showHud'),
    autoScroll: document.getElementById('autoScroll'),
    accentColor: document.getElementById('accentColor')
  };

  function renderPowerState(enabled) {
    isEnabled = Boolean(enabled);
    document.body.classList.toggle('is-off', !isEnabled);
    els.powerBtn.classList.toggle('on', isEnabled);
    els.powerBtn.setAttribute('aria-pressed', String(isEnabled));
    els.powerStatus.textContent = isEnabled ? 'Active' : 'Off';
  }

  extApi.storage.local.get(DEFAULT_SETTINGS, (items) => {
    const data = { ...DEFAULT_SETTINGS, ...items };
    renderPowerState(data.enabled);
    els.showHud.checked = Boolean(data.showHud);
    els.autoScroll.checked = Boolean(data.autoScroll);
    els.accentColor.value = data.accentColor || DEFAULT_SETTINGS.accentColor;
  });

  els.powerBtn.addEventListener('click', () => {
    const next = !isEnabled;
    renderPowerState(next);
    extApi.storage.local.set({ enabled: next });
  });

  els.showHud.addEventListener('change', () => {
    extApi.storage.local.set({ showHud: els.showHud.checked });
  });

  els.autoScroll.addEventListener('change', () => {
    extApi.storage.local.set({ autoScroll: els.autoScroll.checked });
  });

  els.accentColor.addEventListener('input', () => {
    extApi.storage.local.set({ accentColor: els.accentColor.value });
  });
})();
