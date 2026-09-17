import * as api from "./api.js";
import { getCurrentUser, clearCurrentUser } from "./state.js";
import { showGate, hideGate, initGate, populatePeople } from "./gate.js";
import { renderMyTasks } from "./render-tasks.js";
import { renderTeam } from "./render-team.js";
import { openTaskForm } from "./form.js";
import { renderDashboard } from "./render-dashboard.js";

export function showError(message) {
  const banner = document.getElementById("error-banner");
  banner.textContent = message;
  banner.hidden = false;
}

export function clearError() {
  document.getElementById("error-banner").hidden = true;
}

export async function refreshAll() {
  clearError();
  await renderMyTasks();
  await renderTeam();
  await renderDashboard();
}

const RENDERERS = {
  "my-tasks": renderMyTasks,
  team: renderTeam,
  dashboard: renderDashboard,
};

function initTabs() {
  document.querySelectorAll(".tab").forEach((tab) => {
    tab.addEventListener("click", async () => {
      document
        .querySelectorAll(".tab")
        .forEach((other) => other.classList.remove("is-active"));
      tab.classList.add("is-active");

      const target = tab.dataset.screen;
      document.querySelectorAll(".screen").forEach((screen) => {
        screen.hidden = screen.id !== `screen-${target}`;
      });

      const render = RENDERERS[target];
      if (render) {
        try {
          clearError();
          await render();
        } catch (err) {
          showError(err.message);
        }
      }
    });
  });
}

async function boot() {
  initTabs();
  initGate(async (name) => {
    document.getElementById("current-user").textContent = name;
    await refreshAll();
  });

  document.getElementById("add-task").addEventListener("click", () => {
    openTaskForm(null, refreshAll);
  });

  document.getElementById("switch-user").addEventListener("click", async () => {
    clearCurrentUser();
    try {
      await populatePeople();
    } catch (err) {
      showError(err.message);
    }
    showGate();
  });

  try {
    await populatePeople();
  } catch (err) {
    showError(err.message);
    showGate();
    return;
  }

  const user = getCurrentUser();
  if (user) {
    document.getElementById("current-user").textContent = user;
    hideGate();
    await refreshAll();
  } else {
    showGate();
  }
}

boot();
