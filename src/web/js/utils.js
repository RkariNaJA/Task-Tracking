// Shared helpers. Imported by every renderer.

export function escapeHtml(value) {
  if (value === null || value === undefined) return "";
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

// The one list of task statuses. Paired with the `Status` literal in
// src/schemas.py -- if a status is added there and not here, the <select>
// has no matching <option>, the browser silently falls back to displaying
// the first option, and the next edit on that row PATCHes the task to that
// wrong status. Keep the two in sync.
export const STATUSES = [
  "Not Started",
  "In Progress",
  "Done",
  "On Hold",
  "Cancelled",
];
