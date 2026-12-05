"use strict";

const toggleSwitch = document.getElementById("toggleSwitch");
const statusBadge = document.getElementById("statusBadge");
const controlHint = document.getElementById("controlHint");
const blockedCountEl = document.getElementById("blockedCount");
const resetBtn = document.getElementById("resetBtn");

function renderState({ enabled, blockedCount }) {
  toggleSwitch.checked = Boolean(enabled);
  blockedCountEl.textContent = Number(blockedCount || 0).toLocaleString();

  if (enabled) {
    statusBadge.textContent = "Active";
    statusBadge.classList.add("active");
    statusBadge.classList.remove("paused");
    controlHint.textContent = "Blocking video, feed & banner ads";
  } else {
    statusBadge.textContent = "Paused";
    statusBadge.classList.add("paused");
    statusBadge.classList.remove("active");
    controlHint.textContent = "Ad blocking is paused";
  }
}

function sendMessage(payload) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(payload, (response) => {
      if (chrome.runtime.lastError || !response) {
        resolve({ enabled: true, blockedCount: 0 });
        return;
      }
      resolve(response);
    });
  });
}

document.addEventListener("DOMContentLoaded", async () => {
  const state = await sendMessage({ type: "GET_STATUS" });
  renderState(state);
});

toggleSwitch.addEventListener("change", async () => {
  const state = await sendMessage({
    type: "SET_ENABLED",
    enabled: toggleSwitch.checked
  });
  renderState(state);
});

resetBtn.addEventListener("click", async () => {
  const state = await sendMessage({ type: "RESET_STATS" });
  renderState(state);
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  chrome.storage.local.get({ enabled: true, blockedCount: 0 }, renderState);
});
