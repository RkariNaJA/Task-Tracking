import * as api from "./api.js";
import { getCurrentUser, getPeople } from "./state.js";
import { escapeHtml } from "./utils.js";

const STATUSES = ["Not Started", "In Progress", "Done", "On Hold", "Cancelled"];
const PRIORITIES = ["High", "Medium", "Low"];

// Every user-supplied value in this form is injected into an HTML string,
// most of them inside a double-quoted attribute. Escaping lives in this one
// helper so no field can be added later that forgets it: an unescaped title
// like `" onfocus=alert(1) autofocus="` breaks out of the value attribute,
// and a description containing `</textarea>` breaks out of the textarea.
const value = (v) => (v === null || v === undefined ? "" : escapeHtml(v));

function options(list, selected) {
  return list
    .map(
      (item) =>
        `<option value="${item}"${item === selected ? " selected" : ""}>${item}</option>`
    )
    .join("");
}

export function openTaskForm(task, onSaved) {
  const isEdit = Boolean(task);
  const data = task || {
    owner_name: getCurrentUser(),
    title: "",
    description: "",
    given_by: "",
    project: "",
    priority: "Medium",
    status: "Not Started",
    progress_pct: 0,
    start_date: "",
    due_date: "",
    end_date: "",
  };

  const root = document.getElementById("modal-root");
  root.innerHTML = `
    <div class="modal-backdrop">
      <div class="modal" role="dialog" aria-modal="true">
        <h2>${isEdit ? "Edit task" : "Add task"}</h2>
        <form id="task-form">
          <label for="f-title">Task *</label>
          <input id="f-title" name="title" required value="${value(data.title)}" />

          <label for="f-owner">Owner *</label>
          <input
            id="f-owner"
            name="owner_name"
            list="people-list"
            required
            value="${value(data.owner_name)}"
          />
          <datalist id="people-list">
            ${getPeople()
              .map((n) => `<option value="${escapeHtml(n)}"></option>`)
              .join("")}
          </datalist>

          <label for="f-given">Given by</label>
          <input id="f-given" name="given_by" value="${value(data.given_by)}" />

          <label for="f-project">Project</label>
          <input id="f-project" name="project" value="${value(data.project)}" />

          <div class="modal-row">
            <div>
              <label for="f-priority">Priority</label>
              <select id="f-priority" name="priority">
                ${options(PRIORITIES, data.priority)}
              </select>
            </div>
            <div>
              <label for="f-status">Status</label>
              <select id="f-status" name="status">
                ${options(STATUSES, data.status)}
              </select>
            </div>
            <div>
              <label for="f-progress">Progress %</label>
              <input
                id="f-progress"
                name="progress_pct"
                type="number"
                min="0"
                max="100"
                step="5"
                value="${data.progress_pct}"
              />
            </div>
          </div>

          <div class="modal-row">
            <div>
              <label for="f-start">Start date</label>
              <input id="f-start" name="start_date" type="date" value="${value(
                data.start_date
              )}" />
            </div>
            <div>
              <label for="f-due">Deadline</label>
              <input id="f-due" name="due_date" type="date" value="${value(
                data.due_date
              )}" />
            </div>
            <div>
              <label for="f-end">End date</label>
              <input id="f-end" name="end_date" type="date" value="${value(
                data.end_date
              )}" />
            </div>
          </div>

          <label for="f-description">Notes</label>
          <textarea id="f-description" name="description" rows="3">${value(
            data.description
          )}</textarea>

          <p id="form-error" class="field-error" hidden></p>

          <div class="modal-actions">
            <button type="button" id="form-cancel">Cancel</button>
            <button type="submit" class="primary">
              ${isEdit ? "Save changes" : "Add task"}
            </button>
          </div>
        </form>
      </div>
    </div>`;

  const close = () => {
    root.innerHTML = "";
  };

  document.getElementById("form-cancel").addEventListener("click", close);
  root
    .querySelector(".modal-backdrop")
    .addEventListener("click", (event) => {
      if (event.target.classList.contains("modal-backdrop")) close();
    });

  // Suggest today's end date when the user marks a task done. This only
  // fills the field -- nothing is stored until they save.
  document.getElementById("f-status").addEventListener("change", (event) => {
    const endField = document.getElementById("f-end");
    if (event.target.value === "Done" && !endField.value) {
      endField.value = new Date().toISOString().slice(0, 10);
    }
  });

  document.getElementById("task-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const errorNode = document.getElementById("form-error");
    errorNode.hidden = true;

    const form = new FormData(event.target);
    const body = {};
    for (const [key, raw] of form.entries()) {
      const trimmed = typeof raw === "string" ? raw.trim() : raw;
      body[key] = trimmed === "" ? null : trimmed;
    }
    body.progress_pct = Number(body.progress_pct ?? 0);

    try {
      if (isEdit) {
        await api.updateTask(task.id, body);
      } else {
        await api.createTask(body);
      }
      close();
      await onSaved();
    } catch (err) {
      errorNode.textContent = err.message;
      errorNode.hidden = false;
    }
  });
}
