/*
 * The function keys of the New Bill screen (OD-4). This is the one place that says which key does what:
 * the keyboard handler and the shortcut bar both read BILL_KEYS, so changing a key means editing this list only.
 * F5 (reload), F11 (full screen) and F12 (developer tools) are never taken, and Esc is left to the popup or list
 * that is open.
 */
export const BILL_KEYS = [
  { key: 'F2', label: 'Search item', action: 'search' },
  { key: 'F3', label: 'Customer', action: 'customer' },
  { key: 'F4', label: 'Round off', action: 'roundOff' },
  { key: 'F8', label: 'Save', action: 'save' },
  { key: 'F9', label: 'Clear', action: 'clear' },
];

/** The action name for a key press, or null when the screen does not use that key (or a modifier is held). */
export function billKeyAction(event) {
  if (event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return null;
  const entry = BILL_KEYS.find((candidate) => candidate.key === event.key);
  return entry ? entry.action : null;
}
