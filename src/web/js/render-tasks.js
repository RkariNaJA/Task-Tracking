import * as api from "./api.js";
import { getCurrentUser } from "./state.js";
import { showError, clearError } from "./init.js";
import { escapeHtml } from "./utils.js";
import { openTaskForm } from "./form.js";

const STATUSES = [
  "Not Started",
  "In Progress",
  "Done",
  "On Hold",
  "Cancelled",
];

function statusSlug(status) {
  return status.toLowerCase().replaceAll(" ", "-");
}

// Swap the select's select-<slug> tint class for the given status, leaving
// edit-status (the change-handler hook) and any other classes untouched.
function retintStatus(select, status) {
  // classList is live, so collect the names to drop before mutating it —
  // removing while forEach walks the same list can skip entries.
  Array.from(select.classList)
    .filter((cls) => cls.startsWith("select-"))
    .forEach((cls) => select.classList.remove(cls));
  select.classList.add(`select-${statusSlug(status)}`);
}

// table-layout: fixed needs its column widths declared up front (a <col>
// per column) rather than left for the browser to infer from cell content.
// That's deliberate here, not just a style choice: with the browser's
// normal auto layout, a <select> full of status options and a Task column
// that wraps free-form text fight over space in a way that reliably
// mis-measures the status column's real width (verified in the browser —
// the select rendered at its correct CSS width while its cell was
// allocated ~110px more than that, pushing Progress/Actions off-screen at
// 1280px).
//
// Every width below is measured against this app's real seeded data (see
// task-15-report.md, "Fix round 2"), not guessed: e.g. Status is sized to
// "Not Started" at 14px Plus Jakarta Sans plus the native dropdown arrow,
// Project to the longest real project name ("Compare PDF Barcode"). Given
// real content, these 9 columns' honest minimums already sum to more than
// a 1280px viewport leaves for the table, so Task — the one column that's
// supposed to wrap — is deliberately generous rather than squeezed to fit;
// #my-tasks-table/#team-table's overflow-x: auto (table.css) absorbs the
// rest, the same contained scroll used at phone width, rather than
// silently truncating a column that shouldn't truncate.
function colgroup(showOwner) {
  const owner = showOwner ? '<col style="width:75px" />' : "";
  return `<colgroup>
      ${owner}
      <col style="width:230px" />
      <col style="width:115px" />
      <col style="width:190px" />
      <col style="width:90px" />
      <col style="width:125px" />
      <col style="width:125px" />
      <col style="width:125px" />
      <col style="width:190px" />
      <col style="width:124px" />
      <col style="width:165px" />
    </colgroup>`;
}

function progressBar(pct) {
  return `
    <div class="progress" title="${pct}%">
      <div class="progress-fill" style="width:${pct}%"></div>
      <span class="progress-label">${pct}%</span>
    </div>`;
}

function row(task, showOwner) {
  const ownerCell = showOwner
    ? `<td>${escapeHtml(task.owner_name)}</td>`
    : "";
  return `
    <tr data-id="${task.id}" class="${task.is_overdue ? "is-overdue" : ""}">
      ${ownerCell}
      <td class="cell-title">
        ${escapeHtml(task.title)}
        ${task.is_overdue ? '<span class="flag-overdue">Overdue</span>' : ""}
        ${
          task.description
            ? `<div class="cell-note">${escapeHtml(task.description)}</div>`
            : ""
        }
      </td>
      <td title="${escapeHtml(task.given_by)}">${escapeHtml(task.given_by)}</td>
      <td title="${escapeHtml(task.project)}">${escapeHtml(task.project)}</td>
      <td>${escapeHtml(task.priority)}</td>
      <td>${escapeHtml(task.start_date)}</td>
      <td class="cell-due">${escapeHtml(task.due_date)}</td>
      <td>${escapeHtml(task.end_date)}</td>
      <td>
        <select
          class="edit-status select-${statusSlug(task.status)}"
          data-id="${task.id}"
        >
          ${STATUSES.map(
            (s) =>
              `<option value="${s}"${
                s === task.status ? " selected" : ""
              }>${s}</option>`
          ).join("")}
        </select>
      </td>
      <td class="cell-progress">
        <input
          class="edit-progress"
          type="number"
          min="0"
          max="100"
          step="5"
          value="${task.progress_pct}"
          data-id="${task.id}"
        />
        ${progressBar(task.progress_pct)}
      </td>
      <td class="cell-actions">
        <button type="button" class="act-edit" data-id="${task.id}">Edit</button>
        <button type="button" class="act-delete" data-id="${task.id}">
          Delete
        </button>
      </td>
    </tr>`;
}

export function renderTasks(container, tasks, options = {}) {
  const { showOwner = false, onChanged = () => {} } = options;

  if (!tasks.length) {
    container.innerHTML = '<p class="empty">No tasks yet.</p>';
    return;
  }

  container.innerHTML = `
    <table class="task-table">
      ${colgroup(showOwner)}
      <thead>
        <tr>
          ${showOwner ? "<th>Owner</th>" : ""}
          <th>Task</th>
          <th>Given by</th>
          <th>Project</th>
          <th>Priority</th>
          <th>Start</th>
          <th>Due</th>
          <th>End</th>
          <th>Status</th>
          <th>Progress</th>
          <th></th>
        </tr>
      </thead>
      <tbody>${tasks.map((task) => row(task, showOwner)).join("")}</tbody>
    </table>`;

  container.querySelectorAll(".edit-status").forEach((select) => {
    select.addEventListener("change", async (event) => {
      const target = event.target;
      const task = tasks.find((t) => String(t.id) === target.dataset.id);
      // The select carries its own status tint now that there's no separate
      // pill, so re-tint it the moment the user picks a value rather than
      // waiting on the round trip — and swap it back if the write fails.
      retintStatus(target, target.value);
      await patch(target.dataset.id, { status: target.value }, onChanged, () => {
        if (task) {
          target.value = task.status;
          retintStatus(target, task.status);
        }
      });
    });
  });

  container.querySelectorAll(".edit-progress").forEach((input) => {
    input.addEventListener("change", async (event) => {
      const target = event.target;
      const task = tasks.find((t) => String(t.id) === target.dataset.id);
      const value = Number(target.value);
      if (Number.isNaN(value) || value < 0 || value > 100) {
        showError("Progress must be between 0 and 100.");
        if (task) target.value = task.progress_pct;
        return;
      }
      await patch(target.dataset.id, { progress_pct: value }, onChanged, () => {
        if (task) target.value = task.progress_pct;
      });
    });
  });

  container.querySelectorAll(".act-edit").forEach((button) => {
    button.addEventListener("click", (event) => {
      const id = Number(event.target.dataset.id);
      const task = tasks.find((candidate) => candidate.id === id);
      openTaskForm(task, onChanged);
    });
  });

  container.querySelectorAll(".act-delete").forEach((button) => {
    button.addEventListener("click", async (event) => {
      const id = event.target.dataset.id;
      if (!confirm("Delete this task?")) return;
      try {
        clearError();
        await api.deleteTask(id);
        await onChanged();
      } catch (err) {
        showError(err.message);
      }
    });
  });
}

async function patch(id, changes, onChanged, onFail) {
  clearError();
  try {
    await api.updateTask(id, changes);
  } catch (err) {
    // The write did not land — put the control back.
    showError(err.message);
    if (onFail) onFail();
    return;
  }
  try {
    await onChanged();
  } catch (err) {
    // The write DID land. Report the refresh failure, but never revert:
    // the server holds the new value and the control is already correct.
    showError(err.message);
  }
}

export async function renderMyTasks() {
  const container = document.getElementById("my-tasks-table");
  try {
    clearError();
    const tasks = await api.listTasks({ owner: getCurrentUser() });
    renderTasks(container, tasks, { showOwner: false, onChanged: renderMyTasks });
  } catch (err) {
    showError(err.message);
    container.innerHTML = "";
  }
}
