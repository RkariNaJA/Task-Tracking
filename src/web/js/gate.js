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
  const options = ['<option value="">-- select --</option>'].concat(
    names.map((name) => `<option value="${name}">${name}</option>`)
  );
  select().innerHTML = options.join("");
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
      if (typed) await api.addPerson(typed);
      setCurrentUser(name);
      newName().value = "";
      hideGate();
      await onSignIn(name);
    } catch (err) {
      showFieldError(err.message);
    }
  });
}
