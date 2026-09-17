// Every fetch in the application lives here. Nothing else calls the network.

const BASE = "/api";

async function request(path, options = {}) {
  let response;
  try {
    response = await fetch(BASE + path, {
      headers: { "Content-Type": "application/json" },
      ...options,
    });
  } catch (cause) {
    // A network-level failure means the server is not answering at all.
    throw new Error("The server is not responding. Is it running?");
  }

  if (response.status === 204) return null;

  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(readableError(body, response.status));
  }
  return body;
}

// FastAPI returns 422 detail as a list of per-field objects. Turn that into
// one sentence a person can act on.
function readableError(body, status) {
  if (!body) return `Request failed (${status}).`;
  const detail = body.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((item) => {
        const field = (item.loc || []).filter((p) => p !== "body").join(".");
        return field ? `${field}: ${item.msg}` : item.msg;
      })
      .join("; ");
  }
  return `Request failed (${status}).`;
}

function query(filters = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== null && value !== undefined && value !== "" && value !== false) {
      params.set(key, value);
    }
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}

export const listTasks = (filters) => request(`/tasks${query(filters)}`);

export const createTask = (data) =>
  request("/tasks", { method: "POST", body: JSON.stringify(data) });

export const updateTask = (id, changes) =>
  request(`/tasks/${id}`, { method: "PATCH", body: JSON.stringify(changes) });

export const deleteTask = (id) => request(`/tasks/${id}`, { method: "DELETE" });

// Active people only by default. Pass true for a lens onto everyone --
// the response shape then changes from a bare string array to
// [{ name, active }], which is what the Team View filter and the "Manage
// people" panel need to mark who is archived.
export const listPeople = (includeArchived = false) =>
  request(`/people${includeArchived ? "?include_archived=true" : ""}`);

export const addPerson = (name) =>
  request("/people", { method: "POST", body: JSON.stringify({ name }) });

export const setPersonActive = (name, active) =>
  request(`/people/${encodeURIComponent(name)}`, {
    method: "PATCH",
    body: JSON.stringify({ active }),
  });

export const getSummary = () => request("/summary");
