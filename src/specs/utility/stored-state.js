// Saved settings for the utility tools (Pomodoro, World Clock, Countdown to Date): one JSON
// value per key in the browser's storage, used by useStoredState in src/tools/utility/hooks.js.
// DOM-free: `getStorage` returns the storage object (localStorage in the browser, a stand-in
// in tests). It is a function because in some browsers merely reading localStorage throws
// when storage is blocked, and here that happens inside a try.

/** JSON text of a value, or undefined when it cannot be written as JSON. */
function jsonText(value) {
  try {
    return JSON.stringify(value)
  } catch {
    return undefined
  }
}

/**
 * Reads the value saved under `key`, or `initial` when nothing is saved, the saved text is
 * not JSON, or storage is blocked. Returns { value, text }, where `text` is the JSON of that
 * value: pass it to saveStored, which writes only once the value differs from it.
 */
export function loadStored(getStorage, key, initial) {
  try {
    const raw = getStorage()?.getItem(key)
    if (raw !== null && raw !== undefined) {
      const value = JSON.parse(raw)
      return { value, text: jsonText(value) }
    }
  } catch {
    // Blocked storage or a damaged entry: start from the default.
  }
  return { value: initial, text: jsonText(initial) }
}

/**
 * Saves `value` under `key`, unless its JSON equals `savedText` (what was loaded, or saved
 * last). So opening a tool writes nothing, and only real changes are stored, including a
 * change back to the default. Returns the JSON now in storage, for the next call.
 */
export function saveStored(getStorage, key, value, savedText) {
  const text = jsonText(value)
  if (text === undefined || text === savedText) return savedText
  try {
    getStorage().setItem(key, text)
    return text
  } catch {
    // Private mode or storage full: the value is kept for this visit only.
    return savedText
  }
}
