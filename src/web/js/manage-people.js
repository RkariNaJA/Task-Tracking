import * as api from "./api.js";
import { showError, clearError } from "./init.js";
import { escapeHtml } from "./utils.js";

// Renders the "Manage people" panel on Team View: every known person, active
// or archived, with an Archive/Restore button each. `people` is the same
// [{ name, active }] list renderTeam() already fetched for the owner filter
// -- passed in rather than re-fetched here so archiving doesn't cost a
// second round trip for data the caller already has. `onChanged` is called
// after a successful toggle so the caller (renderTeam) can refresh itself:
// archiving/restoring changes who the owner filter and picker offer.
export async function renderManagePeople(people, onChanged) {
  const container = document.getElementById("people-manage-list");

  container.innerHTML = people.length
    ? peopleListHtml(people)
    : '<p class="empty">No one yet.</p>';

  container.querySelectorAll(".act-toggle-active").forEach((button) => {
    button.addEventListener("click", async () => {
      const name = button.dataset.name;
      const isActive = button.dataset.active === "true";
      try {
        clearError();
        await api.setPersonActive(name, !isActive);
        await onChanged();
      } catch (err) {
        showError(err.message);
      }
    });
  });
}

function peopleListHtml(people) {
  return `
    <ul class="people-list">
      ${people.map(personRow).join("")}
    </ul>`;
}

function personRow(person) {
  const name = escapeHtml(person.name);
  return `
    <li class="people-list-row">
      <span class="people-list-name">${name}</span>
      <span class="people-list-state ${person.active ? "is-active" : "is-archived"}">
        ${person.active ? "Active" : "Archived"}
      </span>
      <button
        type="button"
        class="act-toggle-active"
        data-name="${name}"
        data-active="${person.active}"
      >
        ${person.active ? "Archive" : "Restore"}
      </button>
    </li>`;
}
