import * as api from "./api.js";
import { getPeople } from "./state.js";
import { renderTasks } from "./render-tasks.js";
import { showError, clearError } from "./init.js";
import { escapeHtml } from "./utils.js";

const STATUSES = ["Not Started", "In Progress", "Done", "On Hold", "Cancelled"];

let filters = { owner: "", status: "", project: "", overdue: false };
let filtersDrawn = false;

function projectsFrom(tasks) {
  return [...new Set(tasks.map((t) => t.project).filter(Boolean))].sort();
}

function drawFilters(projects) {
  const bar = document.getElementById("team-filters");
  bar.innerHTML = `
    <div>
      <label for="filter-owner">Person</label>
      <select id="filter-owner">
        <option value="">All</option>
        ${getPeople()
          .map(
            (n) =>
              `<option value="${escapeHtml(n)}"${
                filters.owner === n ? " selected" : ""
              }>${escapeHtml(n)}</option>`
          )
          .join("")}
      </select>
    </div>
    <div>
      <label for="filter-status">Status</label>
      <select id="filter-status">
        <option value="">All</option>
        ${STATUSES.map(
          (s) =>
            `<option value="${s}"${filters.status === s ? " selected" : ""}>${s}</option>`
        ).join("")}
      </select>
    </div>
    <div>
      <label for="filter-project">Project</label>
      <select id="filter-project">
        <option value="">All</option>
        ${projects
          .map(
            (p) =>
              `<option value="${escapeHtml(p)}"${
                filters.project === p ? " selected" : ""
              }>${escapeHtml(p)}</option>`
          )
          .join("")}
      </select>
    </div>
    <div>
      <label for="filter-overdue">Overdue only</label>
      <input id="filter-overdue" type="checkbox" ${filters.overdue ? "checked" : ""} />
    </div>
    <div>
      <label>&nbsp;</label>
      <button type="button" id="filter-clear">Clear filters</button>
    </div>`;

  const update = (key, value) => {
    filters[key] = value;
    renderTeam();
  };

  document
    .getElementById("filter-owner")
    .addEventListener("change", (e) => update("owner", e.target.value));
  document
    .getElementById("filter-status")
    .addEventListener("change", (e) => update("status", e.target.value));
  document
    .getElementById("filter-project")
    .addEventListener("change", (e) => update("project", e.target.value));
  document
    .getElementById("filter-overdue")
    .addEventListener("change", (e) => update("overdue", e.target.checked));
  document.getElementById("filter-clear").addEventListener("click", () => {
    filters = { owner: "", status: "", project: "", overdue: false };
    filtersDrawn = false;
    renderTeam();
  });
}

export async function renderTeam() {
  const container = document.getElementById("team-table");
  try {
    clearError();
    const tasks = await api.listTasks(filters);

    if (!filtersDrawn) {
      // Project options come from the unfiltered set so a filter can never
      // remove the option needed to undo it.
      const all = await api.listTasks({});
      drawFilters(projectsFrom(all));
      filtersDrawn = true;
    }

    renderTasks(container, tasks, { showOwner: true, onChanged: renderTeam });
  } catch (err) {
    showError(err.message);
    container.innerHTML = "";
  }
}
