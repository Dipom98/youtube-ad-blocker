"use strict";

const RULESET_ID = "ruleset_1";
const DEFAULT_STATE = {
  enabled: true,
  blockedCount: 0
};

let updateQueue = Promise.resolve();

function enqueue(task) {
  updateQueue = updateQueue.then(task, task);
  return updateQueue;
}

function formatBadgeCount(count) {
  if (!count || count <= 0) return "";
  if (count < 1000) return String(count);
  if (count < 1000000) {
    return `${(count / 1000).toFixed(1).replace(/\.0$/, "")}K`;
  }
  return "1M+";
}

async function syncUiAndRuleset(enabled, blockedCount) {
  try {
    await chrome.declarativeNetRequest.updateEnabledRulesets({
      enableRulesetIds: enabled ? [RULESET_ID] : [],
      disableRulesetIds: enabled ? [] : [RULESET_ID]
    });
  } catch (_) {
    // Ignore if ruleset state already matches
  }

  try {
    if (enabled) {
      await chrome.action.setBadgeText({ text: formatBadgeCount(blockedCount) });
      await chrome.action.setBadgeBackgroundColor({ color: "#dc2626" });
    } else {
      await chrome.action.setBadgeText({ text: "OFF" });
      await chrome.action.setBadgeBackgroundColor({ color: "#6b7280" });
    }
  } catch (_) {
    // Ignore badge API errors
  }
}

async function initialize() {
  const state = await chrome.storage.local.get(DEFAULT_STATE);
  await chrome.storage.local.set({
    enabled: Boolean(state.enabled),
    blockedCount: Number(state.blockedCount) || 0
  });
  await syncUiAndRuleset(Boolean(state.enabled), Number(state.blockedCount) || 0);
}

chrome.runtime.onInstalled.addListener(() => {
  enqueue(initialize);
});

chrome.runtime.onStartup.addListener(() => {
  enqueue(initialize);
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message.type !== "string") {
    return false;
  }

  if (message.type === "GET_STATUS") {
    enqueue(async () => {
      const state = await chrome.storage.local.get(DEFAULT_STATE);
      return {
        enabled: Boolean(state.enabled),
        blockedCount: Number(state.blockedCount) || 0
      };
    }).then(sendResponse);
    return true;
  }

  if (message.type === "SET_ENABLED") {
    const nextEnabled = Boolean(message.enabled);
    enqueue(async () => {
      const state = await chrome.storage.local.get(DEFAULT_STATE);
      const blockedCount = Number(state.blockedCount) || 0;
      await chrome.storage.local.set({ enabled: nextEnabled });
      await syncUiAndRuleset(nextEnabled, blockedCount);
      return { enabled: nextEnabled, blockedCount };
    }).then(sendResponse);
    return true;
  }

  if (message.type === "INCREMENT_BLOCKED") {
    const delta = Math.max(1, Math.floor(Number(message.count) || 1));
    enqueue(async () => {
      const state = await chrome.storage.local.get(DEFAULT_STATE);
      if (!state.enabled) {
        return { enabled: false, blockedCount: Number(state.blockedCount) || 0 };
      }
      const nextCount = (Number(state.blockedCount) || 0) + delta;
      await chrome.storage.local.set({ blockedCount: nextCount });
      await syncUiAndRuleset(true, nextCount);
      return { enabled: true, blockedCount: nextCount };
    }).then(sendResponse);
    return true;
  }

  if (message.type === "RESET_STATS") {
    enqueue(async () => {
      const state = await chrome.storage.local.get(DEFAULT_STATE);
      const enabled = Boolean(state.enabled);
      await chrome.storage.local.set({ blockedCount: 0 });
      await syncUiAndRuleset(enabled, 0);
      return { enabled, blockedCount: 0 };
    }).then(sendResponse);
    return true;
  }

  return false;
});
