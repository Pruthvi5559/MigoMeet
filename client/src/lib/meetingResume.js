// Only pass the server-issued, single-use key across a reload of this tab.
const slot = (room, user) => `resume.${room}.${user}`;

export function saveResume(room, user, key) {
  try {
    sessionStorage.setItem(slot(room, user), JSON.stringify({ key, until: Date.now() + 30000 }));
  } catch { /* Storage is optional. Fall back to normal admission. */ }
}

export function clearResume(room, user) {
  try { sessionStorage.removeItem(slot(room, user)); } catch { /* Storage is optional. */ }
}

export function readResume(room, user) {
  try {
    const name = slot(room, user);
    const saved = sessionStorage.getItem(name);
    if (!saved) return;
    if (performance.getEntriesByType("navigation")[0]?.type !== "reload") return;
    const { key, until } = JSON.parse(saved);
    if (until > Date.now()) return key;
  } catch { /* Ignore unavailable storage and malformed entries. */ }
}
