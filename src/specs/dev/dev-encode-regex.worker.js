// Runs regex tasks off the main thread, so a pattern that backtracks for a long
// time cannot freeze the page; dev-encode-regex-run.js stops this worker after a
// time limit. It says "started" first, so the limit does not count loading time.
import { runRegexTask } from './dev-encode-regex-core.js'

self.onmessage = event => {
  const { id, task } = event.data || {}
  self.postMessage({ id, started: true })
  let result
  try {
    result = runRegexTask(task)
  } catch (e) {
    result = { error: e?.message || String(e) }
  }
  self.postMessage({ id, result })
}
