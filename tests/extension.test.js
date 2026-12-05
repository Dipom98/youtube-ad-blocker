"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "..");

function createMainWorldContext({ enabled = true, fetchImpl } = {}) {
  const events = [];

  class MockHeaders {
    constructor(init = {}) {
      this._map = new Map();
      if (init instanceof MockHeaders) {
        for (const [k, v] of init._map.entries()) this._map.set(k, v);
      } else {
        for (const [k, v] of Object.entries(init)) {
          this._map.set(k.toLowerCase(), String(v));
        }
      }
    }
    get(key) {
      return this._map.get(key.toLowerCase()) ?? null;
    }
    delete(key) {
      this._map.delete(key.toLowerCase());
    }
  }

  class MockResponse {
    constructor(body, init = {}) {
      this._body = body;
      this.status = init.status ?? 200;
      this.statusText = init.statusText ?? "OK";
      this.headers = init.headers instanceof MockHeaders
        ? init.headers
        : new MockHeaders(init.headers);
      this.ok = this.status >= 200 && this.status < 300;
    }
    clone() {
      return new MockResponse(this._body, {
        status: this.status,
        statusText: this.statusText,
        headers: this.headers
      });
    }
    async text() {
      return typeof this._body === "string"
        ? this._body
        : JSON.stringify(this._body);
    }
    async json() {
      return JSON.parse(await this.text());
    }
  }

  class MockXMLHttpRequest {
    open(method, url) {
      this._method = method;
      this._url = url;
    }
    setMockResponse({ status = 200, responseType = "", text = "", json = null }) {
      this.readyState = 4;
      this.status = status;
      this.responseType = responseType;
      this._rawText = text;
      this._rawJson = json;
    }
  }

  Object.defineProperty(MockXMLHttpRequest.prototype, "responseText", {
    configurable: true,
    enumerable: true,
    get() {
      return this._rawText;
    }
  });

  Object.defineProperty(MockXMLHttpRequest.prototype, "response", {
    configurable: true,
    enumerable: true,
    get() {
      return this.responseType === "json" ? this._rawJson : this._rawText;
    }
  });

  const windowObj = {
    fetch: fetchImpl || (async () => new MockResponse("{}")),
    XMLHttpRequest: MockXMLHttpRequest,
    Response: MockResponse,
    Headers: MockHeaders,
    dispatchEvent(event) {
      events.push(event);
    }
  };
  windowObj.window = windowObj;

  const context = {
    window: windowObj,
    document: {
      documentElement: {
        dataset: { ytAdblocker: enabled ? "on" : "off" }
      }
    },
    Response: MockResponse,
    Headers: MockHeaders,
    CustomEvent: class CustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    },
    structuredClone
  };

  const code = fs.readFileSync(path.join(ROOT, "content-main.js"), "utf8");
  vm.runInNewContext(code, context);

  return { windowObj, events, MockResponse, MockXMLHttpRequest };
}

test("manifest.json is valid MV3 and all referenced files exist", () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8")
  );
  assert.equal(manifest.manifest_version, 3);
  assert.ok(fs.existsSync(path.join(ROOT, manifest.background.service_worker)));
  assert.ok(fs.existsSync(path.join(ROOT, manifest.action.default_popup)));

  for (const iconPath of Object.values(manifest.icons)) {
    const full = path.join(ROOT, iconPath);
    assert.ok(fs.existsSync(full), `Missing icon: ${iconPath}`);
    const header = fs.readFileSync(full).subarray(0, 8);
    assert.deepEqual(
      header,
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      `Invalid PNG signature for ${iconPath}`
    );
  }

  for (const cs of manifest.content_scripts) {
    for (const file of [...(cs.js || []), ...(cs.css || [])]) {
      assert.ok(fs.existsSync(path.join(ROOT, file)), `Missing content script file: ${file}`);
    }
  }
});

test("rules.json contains valid unique declarativeNetRequest rules", () => {
  const rules = JSON.parse(fs.readFileSync(path.join(ROOT, "rules.json"), "utf8"));
  assert.ok(Array.isArray(rules) && rules.length >= 5);

  const ids = new Set();
  for (const rule of rules) {
    assert.equal(typeof rule.id, "number");
    assert.ok(rule.id > 0 && Number.isInteger(rule.id));
    assert.ok(!ids.has(rule.id), `Duplicate rule ID ${rule.id}`);
    ids.add(rule.id);
    assert.equal(rule.action.type, "block");
    assert.ok(rule.condition.urlFilter);
    assert.ok(Array.isArray(rule.condition.resourceTypes));
  }
});

test("fetch interceptor strips ad fields from /youtubei/v1/player responses", async () => {
  const payload = {
    videoDetails: { videoId: "abc123", title: "Test Video" },
    adPlacements: [{ adPlacementRenderer: {} }, { adPlacementRenderer: {} }],
    adSlots: [{ adSlotRenderer: {} }],
    playerAds: [{ playerLegacyDesktopWatchAdsRenderer: {} }],
    adBreakHeartbeatParams: "heartbeat",
    streamingData: { formats: [] }
  };

  const { windowObj, events, MockResponse } = createMainWorldContext({
    enabled: true,
    fetchImpl: async () =>
      new MockResponse(JSON.stringify(payload), {
        status: 200,
        headers: {
          "content-type": "application/json; charset=UTF-8",
          "content-length": "999"
        }
      })
  });

  const res = await windowObj.fetch("https://www.youtube.com/youtubei/v1/player?key=123");
  const json = await res.json();

  assert.equal(json.videoDetails.videoId, "abc123");
  assert.deepEqual(json.streamingData, { formats: [] });
  assert.equal("adPlacements" in json, false);
  assert.equal("adSlots" in json, false);
  assert.equal("playerAds" in json, false);
  assert.equal("adBreakHeartbeatParams" in json, false);
  assert.equal(res.headers.get("content-length"), null);
  assert.equal(events.length, 1);
  assert.equal(events[0].detail.count, 5);
});

test("fetch interceptor leaves non-player endpoints and disabled mode untouched", async () => {
  const payload = { adPlacements: [{ id: 1 }] };

  const disabledCtx = createMainWorldContext({
    enabled: false,
    fetchImpl: async () =>
      new disabledCtx.MockResponse(JSON.stringify(payload), {
        headers: { "content-type": "application/json" }
      })
  });

  const disabledRes = await disabledCtx.windowObj.fetch("https://www.youtube.com/youtubei/v1/player");
  assert.deepEqual(await disabledRes.json(), payload);
  assert.equal(disabledCtx.events.length, 0);

  const otherCtx = createMainWorldContext({
    enabled: true,
    fetchImpl: async () =>
      new otherCtx.MockResponse(JSON.stringify(payload), {
        headers: { "content-type": "application/json" }
      })
  });

  const otherRes = await otherCtx.windowObj.fetch("https://www.youtube.com/youtubei/v1/browse");
  assert.deepEqual(await otherRes.json(), payload);
  assert.equal(otherCtx.events.length, 0);
});

test("XHR interceptor strips ad fields for player endpoint", () => {
  const { windowObj, events } = createMainWorldContext({ enabled: true });
  const xhr = new windowObj.XMLHttpRequest();
  xhr.open("POST", "https://www.youtube.com/youtubei/v1/player");
  xhr.setMockResponse({
    responseType: "",
    text: JSON.stringify({
      videoDetails: { videoId: "xyz" },
      adPlacements: [{ a: 1 }],
      playerAds: [{ b: 2 }]
    })
  });

  const parsed = JSON.parse(xhr.responseText);
  assert.equal(parsed.videoDetails.videoId, "xyz");
  assert.equal("adPlacements" in parsed, false);
  assert.equal("playerAds" in parsed, false);
  assert.equal(events.length, 1);
  assert.equal(events[0].detail.count, 2);
});

test("ytInitialPlayerResponse setter strips ad fields immediately", () => {
  const { windowObj, events } = createMainWorldContext({ enabled: true });
  windowObj.ytInitialPlayerResponse = {
    videoDetails: { title: "Demo" },
    adPlacements: [{ ad: 1 }],
    adSlots: [{ slot: 1 }]
  };

  assert.equal(windowObj.ytInitialPlayerResponse.videoDetails.title, "Demo");
  assert.equal("adPlacements" in windowObj.ytInitialPlayerResponse, false);
  assert.equal("adSlots" in windowObj.ytInitialPlayerResponse, false);
  assert.equal(events.length, 1);
  assert.equal(events[0].detail.count, 2);
});
