import * as api from "./api.js";
import { showError } from "./init.js";
import { escapeHtml } from "./utils.js";
import { renderStatusDonut, initStatusDonut } from "./donut.js";

function tile(label, value, tone = "") {
  return `
    <div class="tile ${escapeHtml(tone)}">
      <div class="tile-value">${escapeHtml(value)}</div>
      <div class="tile-label">${escapeHtml(label)}</div>
    </div>`;
}

function barChart(rows, labelKey) {
  if (!rows.length) return '<p class="empty">No data yet.</p>';
  const max = Math.max(...rows.map((r) => r.count));
  return rows
    .map(
      (r) => `
      <div class="bar-row">
        <span class="bar-label">${escapeHtml(r[labelKey])}</span>
        <span class="bar-track">
          <span class="bar-fill" style="width:${(r.count / max) * 100}%"></span>
        </span>
        <span class="bar-count">${r.count}</span>
      </div>`
    )
    .join("");
}

// Owner names are free text, so a plain "owner|status" join can collide
// (owner "A|" + status "B" == owner "A" + status "|B"). JSON.stringify an
// array instead — used identically by the writer and both readers below so
// they can never drift apart.
const keyFor = (owner, status) => JSON.stringify([owner, status]);

// Group the flat per_person rows into one row per person so a reader sees
// each person's whole workload on one line.
function perPersonTable(rows) {
  if (!rows.length) return '<p class="empty">No data yet.</p>';

  const statuses = [...new Set(rows.map((r) => r.status))].sort();
  const people = [...new Set(rows.map((r) => r.owner_name))].sort();
  const lookup = new Map(
    rows.map((r) => [keyFor(r.owner_name, r.status), r.count])
  );

  const header = statuses.map((s) => `<th>${escapeHtml(s)}</th>`).join("");
  const body = people
    .map((person) => {
      const cells = statuses
        .map((s) => `<td>${lookup.get(keyFor(person, s)) || 0}</td>`)
        .join("");
      const total = statuses.reduce(
        (sum, s) => sum + (lookup.get(keyFor(person, s)) || 0),
        0
      );
      return `<tr><td>${escapeHtml(person)}</td>${cells}<td><strong>${total}</strong></td></tr>`;
    })
    .join("");

  return `
    <table class="task-table">
      <thead><tr><th>Person</th>${header}<th>Total</th></tr></thead>
      <tbody>${body}</tbody>
    </table>`;
}

export async function renderDashboard() {
  const container = document.getElementById("dashboard");
  try {
    const s = await api.getSummary();

    container.innerHTML = `
      <div class="tiles">
        ${tile("Active tasks", s.active_tasks)}
        ${tile("Overdue", s.overdue, s.overdue > 0 ? "tone-danger" : "")}
        ${tile("Due this week", s.due_this_week, s.due_this_week > 0 ? "tone-warning" : "")}
        ${tile("Average progress", `${s.avg_progress}%`)}
      </div>

      <section class="panel">
        <h3>Tasks per person</h3>
        ${perPersonTable(s.per_person)}
      </section>

      <div class="panel-pair">
        <section class="panel">
          <h3>By status</h3>
          ${renderStatusDonut(s.by_status)}
        </section>
        <section class="panel">
          <h3>By project</h3>
          ${barChart(s.by_project, "project")}
        </section>
      </div>`;

    initStatusDonut(container);
  } catch (err) {
    showError(err.message);
    container.innerHTML = "";
  }
}
