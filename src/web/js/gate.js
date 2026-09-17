import * as api from "./api.js";
import { setCurrentUser, setPeople } from "./state.js";

const gate = () => document.getElementById("gate");
const select = () => document.getElementById("gate-select");
const newName = () => document.getElementById("gate-new");
const error = () => document.getElementById("gate-error");

export function showGate() {
  gate().hidden = false;
  document.getElementById("app").hidden = true;
}

export function hideGate() {
  gate().hidden = true;
  document.getElementById("app").hidden = false;
}

function showFieldError(message) {
  const node = error();
  node.textContent = message;
  node.hidden = false;
}

export async function populatePeople() {
  const names = await api.listPeople();
  setPeople(names);
  const node = select();
  node.replaceChildren(new Option("-- select --", ""));
  for (const name of names) node.add(new Option(name, name));
}

export function initGate(onSignIn) {
  document.getElementById("gate-submit").addEventListener("click", async () => {
    error().hidden = true;
    const typed = newName().value.trim();
    const picked = select().value;
    const name = typed || picked;

    if (!name) {
      showFieldError("Pick a name or type a new one.");
      return;
    }

    try {
      // The server is the source of truth for spelling: if `typed` matches
      // an existing person under a different casing, addPerson() returns
      // that stored spelling rather than the one just typed. Using the
      // response (not `name`) keeps owner_name writes on one canonical
      // spelling regardless of what the user typed.
      const canonical = typed ? (await api.addPerson(typed)).name : name;
      setCurrentUser(canonical);
      newName().value = "";
      hideGate();
      await onSignIn(canonical);
    } catch (err) {
      showFieldError(err.message);
    }
  });
}
