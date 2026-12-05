(() => {
  "use strict";

  const SKIP_BUTTON_SELECTORS = [
    ".ytp-skip-ad-button",
    ".ytp-ad-skip-button",
    ".ytp-ad-skip-button-modern",
    ".ytp-ad-skip-button-slot button",
    'button[id^="skip-button"]'
  ];

  const OVERLAY_CLOSE_SELECTORS = [
    ".ytp-ad-overlay-close-button"
  ];

  let enabled = true;
  let adEpisodeActive = false;
  let savedMuteState = null;
  let savedPlaybackRate = null;
  let rafScheduled = false;
  let adPollTimer = null;

  function applyRootFlag(isOn) {
    if (document.documentElement) {
      document.documentElement.dataset.ytAdblocker = isOn ? "on" : "off";
    }
  }

  function safeSendMessage(payload) {
    try {
      if (chrome?.runtime?.id) {
        chrome.runtime.sendMessage(payload).catch(() => {});
      }
    } catch (_) {
      // Extension context may be invalidated after an update/reload
    }
  }

  function restoreVideoState(video) {
    if (video) {
      if (savedMuteState !== null) {
        video.muted = savedMuteState;
      }
      if (savedPlaybackRate !== null) {
        video.playbackRate = savedPlaybackRate;
      } else if (video.playbackRate > 2) {
        video.playbackRate = 1;
      }
    }
    savedMuteState = null;
    savedPlaybackRate = null;
    adEpisodeActive = false;
  }

  function stopAdPoll() {
    if (adPollTimer !== null) {
      clearInterval(adPollTimer);
      adPollTimer = null;
    }
  }

  function isElementVisible(el) {
    if (!el) return false;
    const style = window.getComputedStyle(el);
    return style.display !== "none" && style.visibility !== "hidden" && el.offsetParent !== null;
  }

  function handlePlayerAds() {
    if (!enabled) {
      stopAdPoll();
      if (adEpisodeActive) {
        const video = document.querySelector(".html5-video-player video");
        restoreVideoState(video);
      }
      return;
    }

    // Close overlay banners if present
    for (const selector of OVERLAY_CLOSE_SELECTORS) {
      const buttons = document.querySelectorAll(selector);
      for (const btn of buttons) {
        if (isElementVisible(btn)) {
          btn.click();
          safeSendMessage({ type: "INCREMENT_BLOCKED", count: 1 });
        }
      }
    }

    const player = document.querySelector(".html5-video-player");
    if (!player) {
      return;
    }

    const video = player.querySelector("video");
    const isAdShowing =
      player.classList.contains("ad-showing") ||
      player.classList.contains("ad-interrupting");

    if (isAdShowing) {
      if (!adEpisodeActive) {
        adEpisodeActive = true;
        if (video) {
          savedMuteState = video.muted;
          savedPlaybackRate = video.playbackRate > 0 && video.playbackRate <= 4 ? video.playbackRate : 1;
        }
        safeSendMessage({ type: "INCREMENT_BLOCKED", count: 1 });
      }

      if (video) {
        if (!video.muted) {
          video.muted = true;
        }
        if (Number.isFinite(video.duration) && video.duration > 0) {
          const targetTime = Math.max(0, video.duration - 0.1);
          if (video.currentTime < targetTime) {
            video.currentTime = targetTime;
          }
          if (video.playbackRate < 16) {
            video.playbackRate = 16;
          }
        }
      }

      for (const selector of SKIP_BUTTON_SELECTORS) {
        const skipBtn = player.querySelector(selector);
        if (skipBtn && !skipBtn.disabled) {
          skipBtn.click();
        }
      }

      if (adPollTimer === null) {
        adPollTimer = setInterval(handlePlayerAds, 150);
      }
    } else if (adEpisodeActive) {
      stopAdPoll();
      restoreVideoState(video);
    }
  }

  function scheduleCheck() {
    if (rafScheduled) return;
    rafScheduled = true;
    requestAnimationFrame(() => {
      rafScheduled = false;
      handlePlayerAds();
    });
  }

  // Forward blocked counts from MAIN-world fetch/XHR interceptor
  window.addEventListener("yt-adblocker-blocked", (event) => {
    if (!enabled) return;
    const count = Number(event?.detail?.count) || 1;
    safeSendMessage({ type: "INCREMENT_BLOCKED", count });
  });

  // Sync enabled state from chrome.storage.local
  try {
    chrome.storage.local.get({ enabled: true }, (result) => {
      enabled = Boolean(result.enabled);
      applyRootFlag(enabled);
      handlePlayerAds();
    });

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !changes.enabled) return;
      enabled = Boolean(changes.enabled.newValue);
      applyRootFlag(enabled);
      handlePlayerAds();
    });
  } catch (_) {
    applyRootFlag(true);
  }

  // Apply optimistically at document_start before storage resolves
  applyRootFlag(true);

  function startObserver() {
    const target = document.body || document.documentElement;
    if (!target) return;

    const observer = new MutationObserver(() => {
      if (enabled) {
        scheduleCheck();
      }
    });

    observer.observe(target, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class"]
    });

    handlePlayerAds();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startObserver, { once: true });
  } else {
    startObserver();
  }

  // Re-check on YouTube SPA navigation events
  window.addEventListener("yt-navigate-finish", scheduleCheck);
})();
