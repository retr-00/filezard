// Runs regex tasks in a module Web Worker with a time limit, so a pattern that
// backtracks catastrophically (such as (a+)+$ on a long line) is stopped instead
// of freezing the tab. Where Worker does not exist (Node tests, very old
// browsers) tasks run inline, without a time limit.
import { runRegexTask } from './dev-encode-regex-core.js'

export const TIMEOUT_MS = 1500
export const TOO_LONG = 'This pattern took too long (over 1.5 seconds) and was stopped. It probably retries the same text in too many ways; make repeated parts more specific, for example [^,]* instead of .*'
export const NOT_STARTED = 'The pattern checker did not start. Reload the page and try again.'
export const CRASHED = 'The pattern could not be run in this browser.'

/** Creates the worker. Vite bundles the worker file because of this exact expression. */
function createModuleWorker() {
  return new Worker(new URL('./dev-encode-regex.worker.js', import.meta.url), { type: 'module' })
}

function runInline(task) {
  try {
    return runRegexTask(task)
  } catch (e) {
    return { error: e?.message || String(e) }
  }
}

/**
 * Makes a runner: run(task) → Promise<result>. Only one task runs at a time; a
 * new task cancels the one before it (that promise resolves to { cancelled: true }).
 * The time limit starts when the worker reports that it has started the task;
 * a worker that never starts is given up on after `startLimitMs`.
 * createWorker is a factory so tests can pass a fake worker.
 */
export function createRegexRunner({
  createWorker = typeof Worker === 'function' ? createModuleWorker : null,
  timeoutMs = TIMEOUT_MS,
  startLimitMs = 15000,
} = {}) {
  let worker = null
  let pending = null
  let seq = 0
  let make = createWorker

  const stopWorker = () => {
    if (worker) {
      worker.onmessage = null
      worker.onerror = null
      worker.terminate()
      worker = null
    }
  }
  const finish = (job, result) => {
    if (pending !== job) return
    pending = null
    clearTimeout(job.timer)
    job.resolve(result)
  }

  return function run(task) {
    if (!make) return Promise.resolve(runInline(task))
    if (pending) {
      // The previous answer is no longer wanted, and that pattern may be stuck: stop it.
      const old = pending
      pending = null
      clearTimeout(old.timer)
      stopWorker()
      old.resolve({ cancelled: true })
    }
    return new Promise(resolve => {
      const job = { id: ++seq, resolve, timer: null }
      if (!worker) {
        try {
          worker = make()
        } catch {
          // Workers can be blocked (for example by a strict policy); fall back to running inline.
          make = null
          resolve(runInline(task))
          return
        }
      }
      pending = job
      worker.onmessage = event => {
        const data = event.data || {}
        if (data.id !== job.id) return
        if (data.started) {
          clearTimeout(job.timer)
          job.timer = setTimeout(() => {
            stopWorker()
            finish(job, { error: TOO_LONG, timedOut: true })
          }, timeoutMs)
          return
        }
        finish(job, data.result)
      }
      worker.onerror = event => {
        event?.preventDefault?.()
        stopWorker()
        finish(job, { error: CRASHED })
      }
      job.timer = setTimeout(() => {
        stopWorker()
        finish(job, { error: NOT_STARTED })
      }, startLimitMs)
      worker.postMessage({ id: job.id, task })
    })
  }
}

let shared = null
/** Runs a task with the page's shared runner (created on first use). */
export function runRegex(task) {
  shared ||= createRegexRunner()
  return shared(task)
}
