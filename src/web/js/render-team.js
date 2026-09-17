import * as api from "./api.js";
import { setPeople } from "./state.js";
import { renderTasks } from "./render-tasks.js";
import { showError } from "./init.js";
import { escapeHtml, STATUSES } from "./utils.js";
import { renderManagePeople } from "./manage-people.js";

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

// The Person filter is the one place archived people must still be offered:
// this is exactly the dropdown you'd use to find a departed colleague's
// tasks so they can be reassigned. Archived entries are marked so it's
// clear why a name that can no longer be picked as an owner still shows up
// here. `people` is [{ name, active }] -- the include_archived=true shape.
//
// The change check has to cover `active`, not just which names exist: the
// signature is compared against one stashed on the select itself (rather
// than re-deriving it from the rendered <option> values, the way
// syncOptions does) because a plain option's value can't carry the
// archived flag -- reading values back would never notice an archive/
// restore toggle for a name that was already in the list.
//
// Built with JSON.stringify, not a `${name}:${active}` join: names are free
// text, so a name containing ":" or "|" could collide with the separator
// and make two different lists produce the same signature (the same
// reasoning as keyFor() in render-dashboard.js). JSON.stringify escapes
// anything inside each member, so it can't collide.
function syncOwnerOptions(select, people) {
  const signature = JSON.stringify(people.map((p) => [p.name, p.active]));
  if (select.dataset.signature === signature) {
    return;
  }
  select.dataset.signature = signature;

  const names = people.map((p) => p.name);
  const selectedValue = filters.owner;
  select.innerHTML =
    `<option value="">All</option>` +
    people
      .map((p) => {
        const name = escapeHtml(p.name);
        const label = p.active ? name : `${name} (archived)`;
        return `<option value="${name}"${
          p.name === selectedValue ? " selected" : ""
        }>${label}</option>`;
      })
      .join("");

  if (selectedValue && !names.includes(selectedValue)) {
    filters.owner = "";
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
    //
    // Two people lists, deliberately: `people` (active only) feeds the
    // shared state used by the task form's owner picker, which must not
    // offer someone who has left. `allPeople` (active + archived) feeds the
    // Person filter and the "Manage people" panel below, which both need
    // to see everyone.
    const [all, people, allPeople] = await Promise.all([
      api.listTasks({}),
      api.listPeople(),
      api.listPeople(true),
    ]);
    setPeople(people);
    syncOwnerOptions(document.getElementById("filter-owner"), allPeople);
    syncOptions(
      document.getElementById("filter-project"),
      projectsFrom(all),
      "project"
    );

    renderTasks(container, tasks, { showOwner: true, onChanged: renderTeam });
    await renderManagePeople(allPeople, renderTeam);
  } catch (err) {
    showError(err.message);
    container.innerHTML = "";
  }
}
