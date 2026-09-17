// Who is using the app, and the names we know about.
// localStorage is a convenience only: losing it costs one dropdown click,
// never any task data.

const USER_KEY = "webTracking.currentUser";

let people = [];

export function getCurrentUser() {
  try {
    return localStorage.getItem(USER_KEY);
  } catch {
    return null;
  }
}

export function setCurrentUser(name) {
  try {
    localStorage.setItem(USER_KEY, name);
  } catch {
    // Private browsing or blocked storage. The session still works; the
    // user just re-picks their name next visit.
  }
}

export function clearCurrentUser() {
  try {
    localStorage.removeItem(USER_KEY);
  } catch {
    // Nothing to do.
  }
}

export const getPeople = () => people;
export const setPeople = (list) => {
  people = list;
};
