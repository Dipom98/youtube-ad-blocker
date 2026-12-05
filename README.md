# YT Shield — YouTube Ad Blocker (Chrome Manifest V3)

**YT Shield** is a lightweight, privacy-focused Chrome Manifest V3 extension that blocks YouTube video ads, sponsored feed cards, banner promos, and ad-tracking requests with zero external dependencies.

---

## Download & Install (For Users)

### 1. Download the Extension
- **Direct Download (Latest Release):** [`youtube-ad-blocker.zip`](https://github.com/Dipom98/youtube-ad-blocker/releases/latest/download/youtube-ad-blocker.zip)
- **From Repository:** [`dist/youtube-ad-blocker.zip`](dist/youtube-ad-blocker.zip)

### 2. Unzip the File
- **macOS:** Double-click `youtube-ad-blocker.zip` to extract it.
- **Windows:** Right-click `youtube-ad-blocker.zip` → **Extract All...**.

### 3. Load into Chrome (or Brave / Edge / Arc)
1. Open your browser and go to `chrome://extensions` (or `edge://extensions` / `brave://extensions`).
2. Turn on **Developer mode** using the toggle in the top-right corner.
3. Click **Load unpacked**.
4. Select the extracted **`youtube-ad-blocker`** folder (the folder that directly contains `manifest.json`).
5. Open or reload **YouTube** (`https://www.youtube.com`).

> **Tip:** Click the **Puzzle / Extensions** icon in Chrome's toolbar and pin **YT Shield** so you can see the blocked-ad counter badge and toggle protection anytime.

---

## How to Use It

- **Automatic Protection:** Once loaded, YT Shield starts blocking ads immediately—no setup required.
- **Toolbar Badge:** Displays the total number of ads blocked/skipped (or `OFF` when paused).
- **Popup Controls:** Click the YT Shield icon in your toolbar to:
  - **Toggle Ad Protection On/Off** using the switch.
  - **View Stats** for total ads blocked/skipped.
  - **Reset** the counter back to `0`.
- **Toggling on an Open Tab:** If you toggle YT Shield on or off while a YouTube video is already open, reload the tab if preloaded ad metadata is still active in the page.

---

## How It Works

YT Shield uses a 3-layer Manifest V3 architecture to block ads before they play and clean up anything left in the page:

```
YouTube Page Load / Navigation
  │
  ├─► 1. Network Layer (rules.json via declarativeNetRequest)
  │      Blocks Google/DoubleClick ad servers & YouTube ad/telemetry endpoints
  │
  ├─► 2. Player Payload Layer (content-main.js in MAIN world)
  │      Strips adPlacements, adSlots, playerAds & adBreakHeartbeatParams
  │      from /youtubei/v1/player (fetch/XHR) and ytInitialPlayerResponse
  │
  └─► 3. DOM & Fallback Layer (content.js + styles.css in ISOLATED world)
         • Hides sponsored feed cards, masthead banners & overlay ads via CSS
         • If an in-stream ad slips through: mutes, fast-forwards, clicks skip,
           then restores your original mute state & playback speed
```

### Component Breakdown

1. **Network Blocking ([`rules.json`](rules.json))**
   - Uses Chrome's native `declarativeNetRequest` API (`ruleset_1`) to block requests to `doubleclick.net`, `googlesyndication.com`, `googleadservices.com`, and `adservice.google.com` initiated from YouTube, plus YouTube ad endpoints (`/pagead/`, `/api/stats/ads`, `/ptracking`, `/get_midroll_info`, `/api/stats/qoe*adformat`).
2. **Player Payload Sanitization ([`content-main.js`](content-main.js))**
   - Runs in the page's `MAIN` world at `document_start`.
   - Intercepts `window.fetch`, `XMLHttpRequest`, and `window.ytInitialPlayerResponse` assignments for `/youtubei/v1/player` and `/youtubei/v1/get_watch` to strip ad metadata (`adPlacements`, `adSlots`, `playerAds`, `adBreakHeartbeatParams`) before YouTube's player initializes.
3. **Cosmetic Hiding & Fallback Skipper ([`content.js`](content.js), [`styles.css`](styles.css))**
   - Scopes CSS rules under `html[data-yt-adblocker="on"]` to hide sponsored feed items (`ytd-ad-slot-renderer`, `ytd-in-feed-ad-layout-renderer`, `#masthead-ad`, `#player-ads`, overlay containers, etc.). When paused, toggling the attribute immediately restores normal rendering.
   - Observes `.html5-video-player` for `.ad-showing` / `.ad-interrupting` states as a fallback: saves your mute state and playback speed, mutes and fast-forwards the ad, clicks skip buttons automatically, closes overlay banners, and restores your audio/speed once the main video resumes.
4. **State & Badge Management ([`background.js`](background.js), [`popup.html`](popup.html), [`popup.js`](popup.js))**
   - Persists `enabled` and `blockedCount` in `chrome.storage.local`, enables/disables the `declarativeNetRequest` ruleset when toggled, and updates the extension badge.

---

## Permissions Explained

YT Shield requests only the minimum permissions needed:

- `declarativeNetRequest` — Enables static network ad-blocking rules without reading your browsing traffic.
- `storage` — Saves your on/off toggle state and blocked-ad counter locally in Chrome.
- **Host permissions** (`youtube.com`, `youtu.be`, `youtube-nocookie.com`, `doubleclick.net`, `googlesyndication.com`, `googleadservices.com`) — Required to apply ad-blocking rules and content scripts only on YouTube and its ad domains.

---

## Project Structure

```text
youtube-ad-blocker/
├── manifest.json          # Chrome Manifest V3 configuration
├── rules.json             # Declarative Net Request blocking rules
├── background.js          # Service worker (state, ruleset toggle, badge)
├── content-main.js        # MAIN-world fetch/XHR/ytInitialPlayerResponse sanitizer
├── content.js             # ISOLATED-world fallback ad skipper & state sync
├── styles.css             # Cosmetic ad-hiding CSS rules
├── popup.html             # Extension popup markup
├── popup.css              # Extension popup styles
├── popup.js               # Extension popup logic
├── icons/                 # Extension icons (16px, 48px, 128px)
├── dist/
│   └── youtube-ad-blocker.zip  # Pre-packaged zip for direct user download
└── tests/
    └── extension.test.js  # Node unit tests for manifest, rules & interceptors
```

## Running Tests (For Developers)

Requires Node.js 20+:

```bash
node --test tests/extension.test.js
```
