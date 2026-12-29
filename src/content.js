(() => {
  'use strict';

  const extApi = typeof browser !== 'undefined' ? browser : chrome;

  const DEFAULT_SETTINGS = {
    enabled: true,
    showHud: true,
    accentColor: '#ff0033',
    autoScroll: true
  };

  let settings = { ...DEFAULT_SETTINGS };
  let currentElement = null;
  let overlayEl = null;
  let hudEl = null;
  let rafTrackingId = null;
  let hiddenByMouse = false;
  let lastMouseX = null;
  let lastMouseY = null;
  let hudHideTimer = null;
  let logoTargetEl = null;
  let logoObserver = null;
  let highlightDimTimer = null;
  let hoveredPreviewPath = [];
  let hoveredPreviewCard = null;
  let previewHoverTimer = null;
  let previewAutoplayEnabled = true;
  const PREVIEW_HOVER_DELAY_MS = 2000;
  let previewCaptionObserver = null;
  let observedPreviewEl = null;
  let captionCheckTimers = [];
  const captionClickTimestamps = new WeakMap();
  let scrollAnimId = null;
  let scrollAnimStartY = 0;
  let scrollAnimTargetY = 0;
  let scrollAnimStartTime = 0;
  let scrollAnimDuration = 420;

  // Ordered from outer/primary containers to interactive controls.
  const NAV_SELECTORS = [
    'ytd-rich-item-renderer',
    'ytd-video-renderer',
    'ytd-grid-video-renderer',
    'ytd-grid-playlist-renderer',
    'ytd-compact-video-renderer',
    'ytd-compact-playlist-renderer',
    'ytd-playlist-renderer',
    'ytd-radio-renderer',
    'ytd-playlist-video-renderer',
    'ytd-playlist-panel-video-renderer',
    'ytd-reel-item-renderer',
    'ytm-shorts-lockup-view-model-v2',
    'ytm-shorts-lockup-view-model',
    'yt-lockup-view-model',
    'yt-chip-cloud-chip-renderer',
    'yt-tab-shape',
    'ytd-guide-entry-renderer',
    'ytd-mini-guide-entry-renderer',
    'ytd-topbar-logo-renderer a#logo'
  ].join(', ');

  const VIDEO_LINK_SELECTORS = [
    'a#thumbnail[href]',
    'a.yt-lockup-view-model__content-image[href]',
    'a#video-title-link[href]',
    'a#video-title[href]',
    'a.yt-lockup-metadata-view-model__title[href]',
    'a.reel-item-endpoint[href]',
    'a[href*="/watch"]',
    'a[href*="/shorts/"]',
    'a[href*="/live/"]',
    'a[href*="/playlist"]'
  ];

  const GENERIC_CLICK_SELECTORS = [
    'a[href]',
    '[role="tab"]',
    'button:not([aria-haspopup="true"])',
    '[role="button"]:not([aria-haspopup="true"])'
  ];

  function loadSettings() {
    if (!extApi?.storage?.local) return;
    extApi.storage.local.get(DEFAULT_SETTINGS, (items) => {
      if (extApi.runtime?.lastError) return;
      settings = { ...DEFAULT_SETTINGS, ...items };
      applySettings();
    });
  }

  function saveSettings(partial) {
    settings = { ...settings, ...partial };
    applySettings();
    if (extApi?.storage?.local) {
      extApi.storage.local.set(partial);
    }
  }

  function applySettings() {
    document.documentElement.style.setProperty('--yt-nav-accent', settings.accentColor);
    if (!settings.enabled) {
      clearFocus();
    }
    updateHud();
  }

  function ensureOverlay() {
    if (!overlayEl || !document.body.contains(overlayEl)) {
      overlayEl = document.createElement('div');
      overlayEl.id = 'yt-nav-highlight-overlay';
      document.body.appendChild(overlayEl);
    }
    return overlayEl;
  }

  const LOGO_SELECTORS = [
    'ytd-masthead ytd-topbar-logo-renderer a#logo',
    'ytd-topbar-logo-renderer a#logo',
    'ytd-masthead a#logo',
    '#masthead a#logo',
    '#yt-masthead a#logo',
    '#yt-masthead #logo',
    '#logo-container',
    'a#logo-container',
    'a#logo',
    'ytd-topbar-logo-renderer'
  ];

  function findYouTubeLogo() {
    let fallback = null;
    for (const selector of LOGO_SELECTORS) {
      const matches = document.querySelectorAll(selector);
      for (const el of matches) {
        if (!isElementVisible(el)) continue;
        const rect = el.getBoundingClientRect();
        if (rect.top >= -10 && rect.top < 140 && rect.left >= 0 && rect.left < 400) {
          return el;
        }
        if (!fallback) {
          fallback = el;
        }
      }
    }
    return fallback;
  }

  function positionHudAtLogo(logoEl) {
    if (!hudEl || !logoEl || !isElementVisible(logoEl)) return;
    const rect = logoEl.getBoundingClientRect();
    let rightEdge = rect.right;
    const container = logoEl.closest('ytd-topbar-logo-renderer');
    if (container) {
      const countryCode = container.querySelector('#country-code');
      if (countryCode && isElementVisible(countryCode)) {
        rightEdge = Math.max(rightEdge, countryCode.getBoundingClientRect().right);
      }
    }
    const gap = 10;
    const hudHeight = hudEl.offsetHeight || 28;
    const hudWidth = hudEl.offsetWidth || 240;
    const top = Math.max(4, Math.round(rect.top + (rect.height - hudHeight) / 2));
    const maxLeft = Math.max(8, window.innerWidth - hudWidth - 8);
    const left = Math.min(maxLeft, Math.max(8, Math.round(rightEdge + gap)));
    hudEl.style.top = `${top}px`;
    hudEl.style.left = `${left}px`;
  }

  function showHudPopup(logoEl) {
    if (!document.body || !settings.showHud || isFullscreenActive()) return;
    if (hudHideTimer) {
      window.clearTimeout(hudHideTimer);
      hudHideTimer = null;
    }
    const hud = ensureHud();
    const target = logoEl && isElementVisible(logoEl) ? logoEl : findYouTubeLogo();
    if (!target) return;
    logoTargetEl = target;
    positionHudAtLogo(target);
    hud.classList.add('yt-nav-visible');
  }

  function scheduleHudHide() {
    if (hudHideTimer) {
      window.clearTimeout(hudHideTimer);
    }
    hudHideTimer = window.setTimeout(() => {
      hudHideTimer = null;
      if (!hudEl) return;
      const hoveringHud = hudEl.matches(':hover');
      const hoveringLogo = logoTargetEl && logoTargetEl.isConnected && logoTargetEl.matches(':hover');
      if (!hoveringHud && !hoveringLogo) {
        hudEl.classList.remove('yt-nav-visible');
      }
    }, 180);
  }

  function bindYouTubeLogoHover() {
    const found = findYouTubeLogo();
    if (!found) return false;
    if (logoTargetEl === found) return true;

    if (logoTargetEl) {
      logoTargetEl.removeEventListener('mouseenter', onLogoMouseEnter);
      logoTargetEl.removeEventListener('mouseleave', onLogoMouseLeave);
    }

    logoTargetEl = found;
    logoTargetEl.addEventListener('mouseenter', onLogoMouseEnter);
    logoTargetEl.addEventListener('mouseleave', onLogoMouseLeave);
    return true;
  }

  function onLogoMouseEnter() {
    showHudPopup(logoTargetEl);
  }

  function onLogoMouseLeave() {
    scheduleHudHide();
  }

  function ensureLogoHoverBound() {
    if (bindYouTubeLogoHover()) {
      if (logoObserver) {
        logoObserver.disconnect();
        logoObserver = null;
      }
      return;
    }
    if (logoObserver || !document.body) return;
    logoObserver = new MutationObserver(() => {
      if (bindYouTubeLogoHover() && logoObserver) {
        logoObserver.disconnect();
        logoObserver = null;
      }
    });
    logoObserver.observe(document.body, { childList: true, subtree: true });
  }

  function ensureHud() {
    if (!hudEl || !document.body.contains(hudEl)) {
      hudEl = document.createElement('div');
      hudEl.id = 'yt-nav-hud';
      hudEl.title = 'Click to toggle YouTube WASD Navigator';
      hudEl.innerHTML = `
        <span class="yt-nav-dot"></span>
        <span class="yt-nav-label">WASD Nav</span>
        <span class="yt-nav-keys">WASD · Enter · Q/E · R</span>
      `;
      hudEl.addEventListener('click', (e) => {
        e.stopPropagation();
        saveSettings({ enabled: !settings.enabled });
        showHudPopup(logoTargetEl);
      });
      hudEl.addEventListener('mouseenter', () => {
        if (hudHideTimer) {
          window.clearTimeout(hudHideTimer);
          hudHideTimer = null;
        }
      });
      hudEl.addEventListener('mouseleave', () => {
        scheduleHudHide();
      });
      document.body.appendChild(hudEl);
    }
    return hudEl;
  }

  function wakeHud() {
    if (hudEl && hudEl.classList.contains('yt-nav-visible') && logoTargetEl) {
      positionHudAtLogo(logoTargetEl);
    }
  }

  function isFullscreenActive() {
    return Boolean(document.fullscreenElement || document.webkitFullscreenElement);
  }

  function exitFullscreen() {
    if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
      return document.exitFullscreen().catch(() => {});
    }
    if (document.webkitFullscreenElement && typeof document.webkitExitFullscreen === 'function') {
      document.webkitExitFullscreen();
    }
    return Promise.resolve();
  }

  function updateHud() {
    if (!document.body) return;
    const hud = ensureHud();
    const hidden = !settings.showHud || isFullscreenActive();
    hud.classList.toggle('yt-nav-hidden', hidden);
    if (hidden) {
      hud.classList.remove('yt-nav-visible');
    }
    hud.classList.toggle('yt-nav-paused', !settings.enabled);
    const label = hud.querySelector('.yt-nav-label');
    if (label) {
      label.textContent = settings.enabled ? 'WASD: ON' : 'WASD: PAUSED';
    }
  }

  function isElementVisible(el) {
    if (!el || !el.isConnected) return false;
    if (el.closest('[hidden], [aria-hidden="true"], ytd-popup-container[hidden]')) {
      return false;
    }
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    const rect = el.getBoundingClientRect();
    if (rect.width < 12 || rect.height < 12) return false;
    return true;
  }

  function getNavigableCandidates() {
    const raw = Array.from(document.querySelectorAll(NAV_SELECTORS));
    const rawSet = new Set(raw);

    return raw.filter((el) => {
      if (!isElementVisible(el)) return false;

      // Deduplicate nested components (e.g. yt-lockup-view-model inside ytd-rich-item-renderer).
      let parent = el.parentElement;
      while (parent) {
        if (rawSet.has(parent) && isElementVisible(parent)) {
          return false;
        }
        parent = parent.parentElement;
      }

      // Skip empty skeleton/placeholder cards that have no clickable link/button.
      const hasAction = el.matches('a, button, [role="tab"], [role="button"]') ||
        Boolean(el.querySelector('a[href], button, [role="tab"], [role="button"]'));
      return hasAction;
    });
  }

  function updateOverlayPosition() {
    if (hiddenByMouse || !currentElement || !isElementVisible(currentElement)) {
      if (overlayEl) {
        overlayEl.classList.remove('yt-nav-visible');
      }
      return;
    }

    const overlay = ensureOverlay();
    const rect = currentElement.getBoundingClientRect();

    // Hide overlay if element is completely outside the viewport.
    const inView =
      rect.bottom > 0 &&
      rect.right > 0 &&
      rect.top < window.innerHeight &&
      rect.left < window.innerWidth;

    if (!inView) {
      overlay.classList.remove('yt-nav-visible');
      return;
    }

    const pad = 4;
    overlay.style.top = `${Math.max(2, rect.top - pad)}px`;
    overlay.style.left = `${Math.max(2, rect.left - pad)}px`;
    overlay.style.width = `${rect.width + pad * 2}px`;
    overlay.style.height = `${rect.height + pad * 2}px`;
    overlay.classList.add('yt-nav-visible');
  }

  function scheduleOverlayUpdate() {
    if (rafTrackingId !== null) return;
    rafTrackingId = window.requestAnimationFrame(() => {
      rafTrackingId = null;
      updateOverlayPosition();
      if (hudEl && hudEl.classList.contains('yt-nav-visible') && logoTargetEl) {
        positionHudAtLogo(logoTargetEl);
      }
    });
  }

  function cancelSmoothScroll() {
    if (scrollAnimId !== null) {
      window.cancelAnimationFrame(scrollAnimId);
      scrollAnimId = null;
    }
  }

  function easeOutCubic(t) {
    return 1 - Math.pow(1 - t, 3);
  }

  function smoothScrollTo(targetY, durationMs) {
    const maxScrollY = Math.max(
      0,
      document.documentElement.scrollHeight - window.innerHeight
    );
    const clampedTarget = Math.max(0, Math.min(maxScrollY, targetY));
    const currentY = window.scrollY;
    const delta = clampedTarget - currentY;

    if (Math.abs(delta) < 2) {
      cancelSmoothScroll();
      return;
    }

    scrollAnimStartY = currentY;
    scrollAnimTargetY = clampedTarget;
    scrollAnimStartTime = performance.now();
    scrollAnimDuration =
      durationMs || Math.min(620, Math.max(400, Math.round(Math.abs(delta) * 0.75)));

    if (scrollAnimId !== null) {
      return;
    }

    const step = (now) => {
      const elapsed = now - scrollAnimStartTime;
      const progress = Math.min(1, elapsed / scrollAnimDuration);
      const eased = easeOutCubic(progress);
      const nextY = scrollAnimStartY + (scrollAnimTargetY - scrollAnimStartY) * eased;

      window.scrollTo({ top: nextY, behavior: 'instant' });
      updateOverlayPosition();

      if (progress < 1) {
        scrollAnimId = window.requestAnimationFrame(step);
      } else {
        scrollAnimId = null;
        updateOverlayPosition();
      }
    };

    scrollAnimId = window.requestAnimationFrame(step);
  }

  function smoothScrollBy(deltaY, durationMs) {
    const base = scrollAnimId !== null ? scrollAnimTargetY : window.scrollY;
    smoothScrollTo(base + deltaY, durationMs);
  }

  function ensureElementInView(el) {
    const rect = el.getBoundingClientRect();
    const topMargin = 116; // Clears YouTube's sticky masthead + chip bar.
    const bottomMargin = 48;
    const viewportHeight = window.innerHeight;
    const activeTargetY = scrollAnimId !== null ? scrollAnimTargetY : window.scrollY;
    const elDocTop = window.scrollY + rect.top;
    const projectedTop = elDocTop - activeTargetY;
    const projectedBottom = projectedTop + rect.height;

    if (projectedTop < topMargin || projectedBottom > viewportHeight - bottomMargin) {
      const targetTop = Math.max(topMargin, (viewportHeight - rect.height) / 2);
      smoothScrollTo(elDocTop - targetTop);
    } else if (rect.left < 0 || rect.right > window.innerWidth) {
      el.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
        inline: 'nearest'
      });
    }
  }

  function clearHighlightIdleTimers() {
    if (highlightDimTimer) {
      window.clearTimeout(highlightDimTimer);
      highlightDimTimer = null;
    }
  }

  function scheduleHighlightIdleFade() {
    clearHighlightIdleTimers();
    if (overlayEl) {
      overlayEl.classList.remove('yt-nav-idle');
    }

    highlightDimTimer = window.setTimeout(() => {
      highlightDimTimer = null;
      if (!currentElement || hiddenByMouse) return;
      if (overlayEl) {
        overlayEl.classList.add('yt-nav-idle');
      }
    }, 3000);
  }

  function isVideoPlayingPage() {
    const path = window.location.pathname;
    return path.startsWith('/watch') || path.startsWith('/shorts/');
  }

  function isVideoCardElement(el) {
    return Boolean(
      el &&
      el.matches(
        'ytd-rich-item-renderer, ytd-video-renderer, ytd-grid-video-renderer, ytd-compact-video-renderer, ytd-playlist-video-renderer, ytd-reel-item-renderer, ytm-shorts-lockup-view-model-v2, ytm-shorts-lockup-view-model, yt-lockup-view-model'
      )
    );
  }

  function findPreviewHoverTarget(el) {
    if (!el || !isVideoCardElement(el)) return null;
    const container =
      el.querySelector(
        'ytd-thumbnail a#thumbnail, a#thumbnail, ytd-thumbnail, a.yt-lockup-view-model__content-image, yt-thumbnail-view-model, .yt-lockup-view-model__content-image'
      ) || el;
    const inner = container.querySelector('img, yt-image, .yt-thumbnail-view-model__image');
    return inner || container;
  }

  function getHoverPath(rootEl, leafEl) {
    const path = [];
    let node = leafEl;
    while (node && node !== document.body && node !== document.documentElement) {
      path.push(node);
      if (node === rootEl) break;
      node = node.parentElement;
    }
    return path;
  }

  function dispatchSyntheticHover(target, type, bubbles, coords) {
    if (!target || !target.isConnected) return;
    const init = {
      bubbles,
      cancelable: true,
      composed: true,
      view: window,
      clientX: coords.clientX,
      clientY: coords.clientY,
      screenX: coords.clientX,
      screenY: coords.clientY
    };
    if (type.startsWith('pointer') && typeof PointerEvent === 'function') {
      target.dispatchEvent(
        new PointerEvent(type, {
          ...init,
          pointerId: 1,
          width: 1,
          height: 1,
          pointerType: 'mouse',
          isPrimary: true
        })
      );
    } else {
      target.dispatchEvent(new MouseEvent(type, init));
    }
  }

  function clearCaptionCheckTimers() {
    for (const timerId of captionCheckTimers) {
      window.clearTimeout(timerId);
    }
    captionCheckTimers = [];
  }

  function isCaptionButtonOn(btn) {
    if (!btn || !btn.isConnected) return false;
    const pressed = btn.getAttribute('aria-pressed');
    if (pressed === 'true') return true;
    if (pressed === 'false') return false;
    const label = (btn.getAttribute('aria-label') || '').toLowerCase();
    return /\b(turn off|disable|hide)\b/.test(label);
  }

  function disablePreviewCaptions() {
    if (!settings.enabled || isVideoPlayingPage()) return false;

    const preview = document.querySelector('ytd-video-preview');
    const containers = [];
    if (preview && preview.isConnected) containers.push(preview);
    if (currentElement && currentElement.isConnected && currentElement !== preview) {
      containers.push(currentElement);
    }

    let acted = false;
    const now = Date.now();
    const ccSelector = [
      'button.ytp-subtitles-button',
      'button#captions-button',
      '#captions-button button',
      'button[aria-label*="caption" i]',
      'button[aria-label*="subtitle" i]',
      '[role="button"][aria-label*="caption" i]',
      '[role="button"][aria-label*="subtitle" i]',
      'tp-yt-paper-icon-button[aria-label*="caption" i]',
      'tp-yt-paper-icon-button[aria-label*="subtitle" i]'
    ].join(', ');

    for (const container of containers) {
      const ccButtons = container.querySelectorAll(ccSelector);
      for (const btn of ccButtons) {
        if (isCaptionButtonOn(btn)) {
          const lastClick = captionClickTimestamps.get(btn) || 0;
          if (now - lastClick > 300) {
            captionClickTimestamps.set(btn, now);
            btn.click();
            acted = true;
          }
        }
      }
    }

    const video = getActivePreviewVideo();
    if (video && video.textTracks) {
      for (let i = 0; i < video.textTracks.length; i += 1) {
        if (video.textTracks[i].mode === 'showing') {
          video.textTracks[i].mode = 'disabled';
          acted = true;
        }
      }
    }

    return acted;
  }

  function ensurePreviewCaptionObserver() {
    const preview = document.querySelector('ytd-video-preview');
    if (!preview || !preview.isConnected) return;
    if (observedPreviewEl === preview && previewCaptionObserver) return;

    if (previewCaptionObserver) {
      previewCaptionObserver.disconnect();
    }

    observedPreviewEl = preview;
    previewCaptionObserver = new MutationObserver(() => {
      if (!settings.enabled || isVideoPlayingPage()) return;
      disablePreviewCaptions();
    });
    previewCaptionObserver.observe(preview, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['aria-pressed', 'class', 'hidden']
    });
  }

  function schedulePreviewCaptionEnforcement() {
    clearCaptionCheckTimers();
    ensurePreviewCaptionObserver();
    disablePreviewCaptions();

    for (const delay of [200, 500, 900, 1400]) {
      const timerId = window.setTimeout(() => {
        ensurePreviewCaptionObserver();
        disablePreviewCaptions();
      }, delay);
      captionCheckTimers.push(timerId);
    }
  }

  function clearPreviewHover() {
    if (previewHoverTimer) {
      window.clearTimeout(previewHoverTimer);
      previewHoverTimer = null;
    }
    clearCaptionCheckTimers();
    if (hoveredPreviewPath.length > 0) {
      const leaf = hoveredPreviewPath[0];
      const rect = leaf && leaf.isConnected ? leaf.getBoundingClientRect() : { left: 0, top: 0, width: 0, height: 0 };
      const coords = {
        clientX: Math.round(rect.left + rect.width / 2),
        clientY: Math.round(rect.top + rect.height / 2)
      };
      if (leaf) {
        dispatchSyntheticHover(leaf, 'pointerout', true, coords);
        dispatchSyntheticHover(leaf, 'mouseout', true, coords);
      }
      for (const node of hoveredPreviewPath) {
        dispatchSyntheticHover(node, 'pointerleave', false, coords);
        dispatchSyntheticHover(node, 'mouseleave', false, coords);
      }
    }
    hoveredPreviewPath = [];
    hoveredPreviewCard = null;
  }

  function dispatchPreviewHoverNow(el) {
    if (!settings.enabled || hiddenByMouse || currentElement !== el || !isElementVisible(el) || isVideoPlayingPage() || !previewAutoplayEnabled) {
      return;
    }

    const leaf = findPreviewHoverTarget(el);
    if (!leaf) return;

    const path = getHoverPath(el, leaf);
    hoveredPreviewCard = el;
    hoveredPreviewPath = path;

    const rect = leaf.getBoundingClientRect();
    const coords = {
      clientX: Math.round(rect.left + rect.width / 2),
      clientY: Math.round(rect.top + rect.height / 2)
    };

    dispatchSyntheticHover(leaf, 'pointerover', true, coords);
    dispatchSyntheticHover(leaf, 'mouseover', true, coords);
    // Enter events do not bubble, so dispatch from outer card down to leaf.
    for (let i = path.length - 1; i >= 0; i -= 1) {
      dispatchSyntheticHover(path[i], 'pointerenter', false, coords);
      dispatchSyntheticHover(path[i], 'mouseenter', false, coords);
    }
    dispatchSyntheticHover(leaf, 'mousemove', true, coords);
    schedulePreviewCaptionEnforcement();
  }

  function triggerPreviewHover(el) {
    if (isVideoPlayingPage() || !previewAutoplayEnabled) {
      clearPreviewHover();
      return;
    }

    if (hoveredPreviewCard === el && hoveredPreviewPath.length > 0) {
      return;
    }

    clearPreviewHover();
    if (!findPreviewHoverTarget(el)) return;

    previewHoverTimer = window.setTimeout(() => {
      previewHoverTimer = null;
      dispatchPreviewHoverNow(el);
    }, PREVIEW_HOVER_DELAY_MS);
  }

  function getActivePreviewContainer() {
    const preview = document.querySelector('ytd-video-preview');
    if (preview && isElementVisible(preview)) {
      return preview;
    }
    return currentElement;
  }

  function getActivePreviewVideo() {
    const previewVideo = document.querySelector('ytd-video-preview video');
    if (previewVideo && previewVideo.isConnected) {
      return previewVideo;
    }
    if (currentElement) {
      const cardVideo = currentElement.querySelector('video');
      if (cardVideo && cardVideo.isConnected) return cardVideo;
    }
    return null;
  }

  function togglePreviewMute() {
    const container = getActivePreviewContainer();
    if (container) {
      const muteBtn = container.querySelector(
        'button.ytp-mute-button, button[aria-label*="mute" i], [role="button"][aria-label*="mute" i], button[aria-label*="audio" i]'
      );
      if (muteBtn && muteBtn.isConnected) {
        muteBtn.click();
        return true;
      }
    }

    const video = getActivePreviewVideo();
    if (video) {
      video.muted = !video.muted;
      return true;
    }
    return false;
  }

  function togglePreviewPlayPause() {
    previewAutoplayEnabled = !previewAutoplayEnabled;

    if (!previewAutoplayEnabled) {
      clearPreviewHover();
      const video = getActivePreviewVideo();
      if (video && !video.paused) {
        video.pause();
      }
      return true;
    }

    if (currentElement && isElementVisible(currentElement) && isVideoCardElement(currentElement)) {
      const video = getActivePreviewVideo();
      if (video && video.paused && hoveredPreviewCard === currentElement) {
        video.play().catch(() => {});
      } else {
        dispatchPreviewHoverNow(currentElement);
      }
    }
    return true;
  }

  function setFocus(el) {
    if (!el || !isElementVisible(el)) return;
    hiddenByMouse = false;
    currentElement = el;
    wakeHud();
    scheduleHighlightIdleFade();
    triggerPreviewHover(el);

    if (settings.autoScroll) {
      ensureElementInView(el);
    }

    updateOverlayPosition();
  }

  function hideHighlightOnMouse() {
    clearHighlightIdleTimers();
    clearPreviewHover();
    if (overlayEl) {
      overlayEl.classList.remove('yt-nav-visible', 'yt-nav-idle');
    }
    if (!currentElement || hiddenByMouse) return;
    hiddenByMouse = true;
  }

  function clearFocus() {
    clearHighlightIdleTimers();
    clearPreviewHover();
    cancelSmoothScroll();
    hiddenByMouse = false;
    currentElement = null;
    if (overlayEl) {
      overlayEl.classList.remove('yt-nav-visible', 'yt-nav-idle');
    }
  }

  function findInitialCandidate() {
    const candidates = getNavigableCandidates();
    if (candidates.length === 0) return null;

    // Prefer items currently visible in the viewport, starting near top-left of main content.
    const visibleInViewport = candidates.filter((el) => {
      const r = el.getBoundingClientRect();
      return r.top >= 48 && r.bottom <= window.innerHeight && r.left >= 0 && r.right <= window.innerWidth;
    });

    const pool = visibleInViewport.length > 0 ? visibleInViewport : candidates;

    // Prefer video cards over sidebar/logo for the initial pick if available.
    const videoCard = pool.find((el) =>
      el.matches(
        'ytd-rich-item-renderer, ytd-video-renderer, ytd-grid-video-renderer, ytd-compact-video-renderer, ytd-playlist-video-renderer, ytd-playlist-panel-video-renderer, yt-lockup-view-model'
      )
    );
    return videoCard || pool[0];
  }

  function axisOverlap(aStart, aEnd, bStart, bEnd) {
    return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
  }

  function isInSidebar(el) {
    return Boolean(el && el.closest('ytd-guide-renderer, ytd-mini-guide-renderer'));
  }

  function isInStickyTopBar(el) {
    return Boolean(
      el &&
      el.closest(
        'ytd-masthead, #masthead-container, ytd-feed-filter-chip-bar-renderer, #chips-wrapper, #header.ytd-rich-grid-renderer'
      )
    );
  }

  function findRowWrapCandidate(candidates, cur, curCy, curInSidebar, direction) {
    const isNext = direction === 'right';
    const rowCandidates = [];

    for (const el of candidates) {
      if (isInSidebar(el) !== curInSidebar) continue;
      const r = el.getBoundingClientRect();
      const cy = r.top + r.height / 2;
      if (isNext) {
        if (r.top < cur.bottom - 8 || cy <= curCy + 4) continue;
      } else {
        if (r.bottom > cur.top + 8 || cy >= curCy - 4) continue;
      }
      rowCandidates.push({ el, r });
    }

    if (rowCandidates.length === 0) return null;

    // Pick the nearest row (smallest top when advancing, largest bottom when going back).
    let anchor = rowCandidates[0];
    for (let i = 1; i < rowCandidates.length; i += 1) {
      const item = rowCandidates[i];
      if (isNext ? item.r.top < anchor.r.top : item.r.bottom > anchor.r.bottom) {
        anchor = item;
      }
    }

    // Within that row, pick the leftmost item when advancing or rightmost when going back.
    let best = anchor;
    for (const item of rowCandidates) {
      if (axisOverlap(anchor.r.top, anchor.r.bottom, item.r.top, item.r.bottom) <= 0) continue;
      if (isNext ? item.r.left < best.r.left : item.r.right > best.r.right) {
        best = item;
      }
    }

    return best.el;
  }

  function pickDirectionalCandidate(candidates, cur, curCx, curCy, curInSidebar, direction) {
    const isHorizontal = direction === 'left' || direction === 'right';
    let bestEl = null;
    let bestScore = Infinity;

    for (const el of candidates) {
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;

      let primaryDist = 0;
      let perpGap = 0;
      let perpCenterDiff = 0;

      if (direction === 'right') {
        if (cx <= curCx + 4) continue;
        const overlap = axisOverlap(cur.top, cur.bottom, r.top, r.bottom);
        if (overlap <= 0) continue;
        primaryDist = Math.max(0, r.left - cur.right) + (cx - curCx) * 0.25;
        perpCenterDiff = Math.abs(cy - curCy);
      } else if (direction === 'left') {
        if (cx >= curCx - 4) continue;
        const overlap = axisOverlap(cur.top, cur.bottom, r.top, r.bottom);
        if (overlap <= 0) continue;
        primaryDist = Math.max(0, cur.left - r.right) + (curCx - cx) * 0.25;
        perpCenterDiff = Math.abs(cy - curCy);
      } else if (direction === 'down') {
        if (cy <= curCy + 4) continue;
        primaryDist = Math.max(0, r.top - cur.bottom) + (cy - curCy) * 0.25;
        const overlap = axisOverlap(cur.left, cur.right, r.left, r.right);
        perpGap = overlap > 0 ? 0 : Math.min(Math.abs(r.left - cur.right), Math.abs(cur.left - r.right));
        perpCenterDiff = Math.abs(cx - curCx);
      } else if (direction === 'up') {
        if (cy >= curCy - 4) continue;
        primaryDist = Math.max(0, cur.top - r.bottom) + (curCy - cy) * 0.25;
        const overlap = axisOverlap(cur.left, cur.right, r.left, r.right);
        perpGap = overlap > 0 ? 0 : Math.min(Math.abs(r.left - cur.right), Math.abs(cur.left - r.right));
        perpCenterDiff = Math.abs(cx - curCx);
      }

      const score = primaryDist + perpGap * 3.0 + perpCenterDiff * 0.35;
      if (score < bestScore) {
        bestScore = score;
        bestEl = el;
      }
    }

    if (!bestEl && isHorizontal) {
      return findRowWrapCandidate(candidates, cur, curCy, curInSidebar, direction);
    }

    return bestEl;
  }

  function findNextCandidate(direction) {
    if (!currentElement || !isElementVisible(currentElement)) {
      return findInitialCandidate();
    }

    const curInSidebar = isInSidebar(currentElement);
    const curInStickyTopBar = isInStickyTopBar(currentElement);
    const candidates = getNavigableCandidates().filter((el) => {
      if (el === currentElement) return false;
      // Keep W/S within the same region (sidebar vs main content) so S scrolls the feed
      // instead of jumping sideways into the left navigation drawer.
      if ((direction === 'up' || direction === 'down') && isInSidebar(el) !== curInSidebar) {
        return false;
      }
      return true;
    });
    if (candidates.length === 0) return null;

    const cur = currentElement.getBoundingClientRect();
    const curCx = cur.left + cur.width / 2;
    const curCy = cur.top + cur.height / 2;

    // When pressing Up from the main feed, never let the sticky masthead / category chip bar
    // intercept focus while scrolled down. Only allow moving into the sticky top bar when
    // already at the very top of the page with no content items above.
    if (direction === 'up' && !curInStickyTopBar && !curInSidebar) {
      const feedCandidates = candidates.filter((el) => !isInStickyTopBar(el));
      const feedMatch = pickDirectionalCandidate(
        feedCandidates,
        cur,
        curCx,
        curCy,
        curInSidebar,
        direction
      );
      if (feedMatch) return feedMatch;
      if (window.scrollY > 80) return null;
    }

    return pickDirectionalCandidate(candidates, cur, curCx, curCy, curInSidebar, direction);
  }

  function navigate(direction) {
    if (hiddenByMouse && currentElement) {
      const r = currentElement.getBoundingClientRect();
      const inView = r.bottom > 0 && r.top < window.innerHeight;
      if (!inView) {
        currentElement = null;
      }
    }

    const next = findNextCandidate(direction);
    if (next) {
      setFocus(next);
      return;
    }

    if (!hiddenByMouse && currentElement && isElementVisible(currentElement)) {
      wakeHud();
      scheduleHighlightIdleFade();
    }

    // If at the bottom/top edge with no further candidates, scroll to trigger infinite load
    // and pick up newly rendered videos.
    if (direction === 'down') {
      const step = Math.max(420, Math.round(window.innerHeight * 0.65));
      smoothScrollBy(step);
      window.setTimeout(() => {
        const loadedNext = findNextCandidate('down');
        if (loadedNext) setFocus(loadedNext);
      }, 320);
    } else if (direction === 'up') {
      const step = Math.max(420, Math.round(window.innerHeight * 0.65));
      smoothScrollBy(-step);
      window.setTimeout(() => {
        const loadedPrev = findNextCandidate('up');
        if (loadedPrev) setFocus(loadedPrev);
      }, 320);
    }
  }

  function isActionableLink(el) {
    if (!el || !el.isConnected) return false;
    if (el.closest('[hidden], [aria-hidden="true"]')) return false;
    const style = window.getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden';
  }

  function isMenuTrigger(el) {
    return Boolean(
      el.closest('ytd-menu-renderer, yt-button-shape[aria-haspopup="true"], #menu') ||
      el.matches('[aria-haspopup="true"], [aria-label*="More actions"], [aria-label*="Action menu"]')
    );
  }

  function activateCurrent() {
    if (!currentElement || !isElementVisible(currentElement)) return false;

    let target = null;
    if (currentElement.matches('a[href], button, [role="tab"], [role="button"]')) {
      target = currentElement;
    } else {
      for (const selector of VIDEO_LINK_SELECTORS) {
        const found = currentElement.querySelector(selector);
        if (found && isActionableLink(found) && !isMenuTrigger(found)) {
          target = found;
          break;
        }
      }

      if (!target) {
        for (const selector of GENERIC_CLICK_SELECTORS) {
          const matches = currentElement.querySelectorAll(selector);
          for (const found of matches) {
            if (isElementVisible(found) && !isMenuTrigger(found)) {
              target = found;
              break;
            }
          }
          if (target) break;
        }
      }
    }

    const clickTarget = target || currentElement;
    clickTarget.focus({ preventScroll: true });
    clickTarget.click();
    return true;
  }

  function isTypingContext(el) {
    if (!el || !(el instanceof Element)) return false;
    const tag = el.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (el.isContentEditable) return true;
    if (el.closest('[contenteditable="true"], #search-input, yt-searchbox, ytd-commentbox')) {
      return true;
    }
    return false;
  }

  function handleKeyDown(e) {
    if (!settings.enabled) return;
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (isTypingContext(e.target) || isTypingContext(document.activeElement)) return;

    const key = e.key.toLowerCase();

    if (isFullscreenActive()) {
      if (key === 'q' && !e.repeat) {
        e.preventDefault();
        e.stopPropagation();
        exitFullscreen();
      }
      return;
    }

    if (key === 'w') {
      e.preventDefault();
      e.stopPropagation();
      navigate('up');
    } else if (key === 's') {
      e.preventDefault();
      e.stopPropagation();
      navigate('down');
    } else if (key === 'a') {
      e.preventDefault();
      e.stopPropagation();
      navigate('left');
    } else if (key === 'd') {
      e.preventDefault();
      e.stopPropagation();
      navigate('right');
    } else if (key === 'enter') {
      if (!hiddenByMouse && currentElement && isElementVisible(currentElement)) {
        e.preventDefault();
        e.stopPropagation();
        activateCurrent();
      }
    } else if (key === 'f') {
      const onVideoPage =
        window.location.pathname.startsWith('/watch') ||
        window.location.pathname.startsWith('/shorts/');
      if (!onVideoPage && !hiddenByMouse && currentElement && isElementVisible(currentElement)) {
        e.preventDefault();
        e.stopPropagation();
        activateCurrent();
      }
    } else if (key === 'm') {
      if (!isVideoPlayingPage() && !hiddenByMouse && currentElement && isElementVisible(currentElement) && isVideoCardElement(currentElement)) {
        if (togglePreviewMute()) {
          e.preventDefault();
          e.stopPropagation();
          wakeHud();
          scheduleHighlightIdleFade();
        }
      }
    } else if (key === 'k') {
      if (!isVideoPlayingPage() && !hiddenByMouse && currentElement && isElementVisible(currentElement) && isVideoCardElement(currentElement)) {
        if (togglePreviewPlayPause()) {
          e.preventDefault();
          e.stopPropagation();
          wakeHud();
          scheduleHighlightIdleFade();
        }
      }
    } else if (key === 'q') {
      if (e.repeat) return;
      e.preventDefault();
      e.stopPropagation();
      window.history.back();
    } else if (key === 'e') {
      e.preventDefault();
      e.stopPropagation();
      window.history.forward();
    } else if (key === 'r') {
      e.preventDefault();
      e.stopPropagation();
      window.location.reload();
    } else if (key === 'escape') {
      if (currentElement && !document.fullscreenElement) {
        clearFocus();
      }
    }
  }

  function init() {
    loadSettings();
    ensureHud();
    updateHud();
    ensureLogoHoverBound();
    ensurePreviewCaptionObserver();

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('scroll', scheduleOverlayUpdate, { passive: true });
    window.addEventListener('resize', scheduleOverlayUpdate, { passive: true });
    window.addEventListener('mousedown', (e) => {
      if (!e.isTrusted) return;
      cancelSmoothScroll();
      hideHighlightOnMouse();
    }, { passive: true });
    window.addEventListener('wheel', (e) => {
      if (!e.isTrusted) return;
      cancelSmoothScroll();
      hideHighlightOnMouse();
    }, { passive: true });
    window.addEventListener('mousemove', (e) => {
      if (!e.isTrusted) return;
      if (lastMouseX === null || lastMouseY === null) {
        lastMouseX = e.clientX;
        lastMouseY = e.clientY;
        return;
      }
      const dx = Math.abs(e.clientX - lastMouseX);
      const dy = Math.abs(e.clientY - lastMouseY);
      if (dx > 4 || dy > 4) {
        lastMouseX = e.clientX;
        lastMouseY = e.clientY;
        hideHighlightOnMouse();
      }
    }, { passive: true });

    // YouTube SPA navigation event: reset stale focus when switching pages.
    window.addEventListener('yt-navigate-finish', () => {
      clearFocus();
      ensureLogoHoverBound();
      updateHud();
    });

    const onFullscreenChange = () => {
      if (isFullscreenActive()) {
        clearFocus();
      } else if (settings.showHud) {
        wakeHud();
      }
      updateHud();
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);

    if (extApi?.storage?.onChanged) {
      extApi.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== 'local') return;
        for (const [k, v] of Object.entries(changes)) {
          settings[k] = v.newValue;
        }
        applySettings();
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
