(() => {
  "use strict";

  if (window.__ytAdBlockerMainInstalled) {
    return;
  }
  window.__ytAdBlockerMainInstalled = true;

  const AD_KEYS = [
    "adPlacements",
    "adSlots",
    "playerAds",
    "adBreakHeartbeatParams"
  ];

  function isEnabled() {
    const root = document.documentElement;
    return !root || root.dataset.ytAdblocker !== "off";
  }

  function isPlayerEndpoint(url) {
    if (!url || typeof url !== "string") {
      return false;
    }
    return (
      url.includes("/youtubei/v1/player") ||
      url.includes("/youtubei/v1/get_watch")
    );
  }

  function notifyBlocked(count) {
    if (count <= 0) {
      return;
    }
    try {
      window.dispatchEvent(
        new CustomEvent("yt-adblocker-blocked", {
          detail: { count }
        })
      );
    } catch (_) {
      // Ignore dispatch errors in restricted contexts
    }
  }

  /**
   * Removes ad payload properties from YouTube player JSON objects.
   * Returns the number of ad structures stripped.
   */
  function stripAdFields(obj) {
    if (!obj || typeof obj !== "object") {
      return 0;
    }

    let removed = 0;

    if (Array.isArray(obj)) {
      for (const item of obj) {
        removed += stripAdFields(item);
      }
      return removed;
    }

    for (const key of AD_KEYS) {
      if (Object.prototype.hasOwnProperty.call(obj, key)) {
        const val = obj[key];
        if (Array.isArray(val)) {
          if (val.length > 0) {
            removed += val.length;
          }
        } else if (val != null) {
          removed += 1;
        }
        delete obj[key];
      }
    }

    if (obj.playerResponse && typeof obj.playerResponse === "object") {
      removed += stripAdFields(obj.playerResponse);
    }

    return removed;
  }

  // 1. Intercept window.fetch
  const origFetch = window.fetch;
  if (typeof origFetch === "function") {
    window.fetch = async function patchedFetch(input, init) {
      const url =
        typeof input === "string"
          ? input
          : input && typeof input.url === "string"
            ? input.url
            : "";

      if (!isEnabled() || !isPlayerEndpoint(url)) {
        return origFetch.apply(this, arguments);
      }

      const response = await origFetch.apply(this, arguments);
      try {
        const contentType = response.headers.get("content-type") || "";
        if (!response.ok || !contentType.includes("application/json")) {
          return response;
        }

        const text = await response.clone().text();
        if (!text) {
          return response;
        }

        const data = JSON.parse(text);
        const removed = stripAdFields(data);
        if (removed === 0) {
          return response;
        }

        notifyBlocked(removed);

        const headers = new Headers(response.headers);
        headers.delete("content-length");

        return new Response(JSON.stringify(data), {
          status: response.status,
          statusText: response.statusText,
          headers
        });
      } catch (_) {
        return response;
      }
    };
  }

  // 2. Intercept XMLHttpRequest for player endpoints
  const XHRProto = window.XMLHttpRequest && window.XMLHttpRequest.prototype;
  if (XHRProto) {
    const origOpen = XHRProto.open;
    const origResponseTextDesc = Object.getOwnPropertyDescriptor(
      XHRProto,
      "responseText"
    );
    const origResponseDesc = Object.getOwnPropertyDescriptor(
      XHRProto,
      "response"
    );

    XHRProto.open = function patchedOpen(method, url) {
      this._ytAdBlockerIsPlayer = isPlayerEndpoint(
        typeof url === "string" ? url : String(url || "")
      );
      this._ytAdBlockerSanitizedText = undefined;
      this._ytAdBlockerSanitizedJson = undefined;
      return origOpen.apply(this, arguments);
    };

    if (origResponseTextDesc && origResponseTextDesc.get) {
      Object.defineProperty(XHRProto, "responseText", {
        configurable: true,
        enumerable: origResponseTextDesc.enumerable,
        get() {
          const raw = origResponseTextDesc.get.call(this);
          if (
            !this._ytAdBlockerIsPlayer ||
            this.readyState !== 4 ||
            !isEnabled() ||
            typeof raw !== "string" ||
            !raw
          ) {
            return raw;
          }

          if (this._ytAdBlockerSanitizedText !== undefined) {
            return this._ytAdBlockerSanitizedText;
          }

          try {
            const parsed = JSON.parse(raw);
            const removed = stripAdFields(parsed);
            if (removed > 0) {
              notifyBlocked(removed);
              this._ytAdBlockerSanitizedText = JSON.stringify(parsed);
            } else {
              this._ytAdBlockerSanitizedText = raw;
            }
          } catch (_) {
            this._ytAdBlockerSanitizedText = raw;
          }
          return this._ytAdBlockerSanitizedText;
        }
      });
    }

    if (origResponseDesc && origResponseDesc.get) {
      Object.defineProperty(XHRProto, "response", {
        configurable: true,
        enumerable: origResponseDesc.enumerable,
        get() {
          const raw = origResponseDesc.get.call(this);
          if (
            !this._ytAdBlockerIsPlayer ||
            this.readyState !== 4 ||
            !isEnabled()
          ) {
            return raw;
          }

          if (this.responseType === "json" && raw && typeof raw === "object") {
            if (this._ytAdBlockerSanitizedJson !== undefined) {
              return this._ytAdBlockerSanitizedJson;
            }
            const cloned = structuredClone ? structuredClone(raw) : JSON.parse(JSON.stringify(raw));
            const removed = stripAdFields(cloned);
            if (removed > 0) {
              notifyBlocked(removed);
            }
            this._ytAdBlockerSanitizedJson = cloned;
            return cloned;
          }

          if (
            (this.responseType === "" || this.responseType === "text") &&
            typeof raw === "string"
          ) {
            return this.responseText;
          }

          return raw;
        }
      });
    }
  }

  // 3. Intercept initial inline ytInitialPlayerResponse assignment
  try {
    let currentInitialPlayer = window.ytInitialPlayerResponse;
    if (currentInitialPlayer && typeof currentInitialPlayer === "object" && isEnabled()) {
      const removed = stripAdFields(currentInitialPlayer);
      if (removed > 0) {
        notifyBlocked(removed);
      }
    }

    const existingDesc = Object.getOwnPropertyDescriptor(
      window,
      "ytInitialPlayerResponse"
    );
    if (!existingDesc || existingDesc.configurable) {
      Object.defineProperty(window, "ytInitialPlayerResponse", {
        configurable: true,
        enumerable: true,
        get() {
          return currentInitialPlayer;
        },
        set(value) {
          if (value && typeof value === "object" && isEnabled()) {
            const removed = stripAdFields(value);
            if (removed > 0) {
              notifyBlocked(removed);
            }
          }
          currentInitialPlayer = value;
        }
      });
    }
  } catch (_) {
    // Ignore if property is non-configurable
  }
})();
