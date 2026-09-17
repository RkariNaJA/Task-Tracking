import * as api from "./api.js";
import { setPeople } from "./state.js";
import { renderTasks } from "./render-tasks.js";
import { showError } from "./init.js";
import { escapeHtml, STATUSES } from "./utils.js";

let filters = { owner: "", status: "", project: "", overdue: false };
let filterBarDrawn = false;

function projectsFrom(tasks) {
  return [...new Set(tasks.map((t) => t.project).filter(Boolean))].sort();
}

// The static parts of the filter bar -- Status, Overdue, Clear -- plus
// empty Person/Project selects, drawn once. Person and Project options are
// filled in by syncOptions() below, on this call and every one after, so
// they never depend on this initial draw for their content.
function drawFilterShell() {
  const bar = document.getElementById("team-filters");
  bar.innerHTML = `
    <div>
      <label for="filter-owner">Person</label>
      <select id="filter-owner">
        <option value="">All</option>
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
    renderTeam();
  });
}

// Rebuild a <select>'s options only when the option set actually changed,
// so a render triggered elsewhere on the page doesn't disturb an open
// dropdown or reset a selection the user hasn't touched. The currently
// selected value is preserved across a rebuild; if it no longer appears in
// the new set, the filter resets to "All" so the select and `filters`
// can't disagree.
function syncOptions(select, values, filterKey) {
  const current = Array.from(select.options)
    .map((o) => o.value)
    .filter((v) => v !== "");
  if (
    current.length === values.length &&
    current.every((v, i) => v === values[i])
  ) {
    return;
  }

  const selectedValue = filters[filterKey];
  select.innerHTML =
    `<option value="">All</option>` +
    values
      .map(
        (v) =>
          `<option value="${escapeHtml(v)}"${
            v === selectedValue ? " selected" : ""
          }>${escapeHtml(v)}</option>`
      )
      .join("");

  if (selectedValue && !values.includes(selectedValue)) {
    filters[filterKey] = "";
    select.value = "";
  }
}

export async function renderTeam() {
  const container = document.getElementById("team-table");
  try {
    const tasks = await api.listTasks(filters);

    if (!filterBarDrawn) {
      drawFilterShell();
      filterBarDrawn = true;
    }

    // Recomputed on every render, not just the first, so a project or
    // person introduced by a task added elsewhere (or by another person
    // signing in) appears in these filters without a reload. Project
    // options come from the unfiltered set so a filter can never remove
    // the option needed to undo it. The people cache is refreshed here too
    // -- populatePeople() only runs at boot and switch-user, but the
    // backend auto-registers a task's owner as a person on every create.
    const [all, people] = await Promise.all([
      api.listTasks({}),
      api.listPeople(),
    ]);
    setPeople(people);
    syncOptions(document.getElementById("filter-owner"), people, "owner");
    syncOptions(
      document.getElementById("filter-project"),
      projectsFrom(all),
      "project"
    );

    renderTasks(container, tasks, { showOwner: true, onChanged: renderTeam });
  } catch (err) {
    showError(err.message);
    container.innerHTML = "";
  }
}
