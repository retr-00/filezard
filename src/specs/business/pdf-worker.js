// One pdf.js worker shared by every PDF preview on the page (DOM-free: the pdf.js module
// is passed in, so this also runs in Node tests). Documents opened with openPdf() are
// parsed in that worker, instead of pdf.js starting a new worker for every preview build.
// The worker starts on first use and stops once no preview holds it and every document
// opened in it has been closed; the next openPdf() starts a new one.

let worker = null
let holders = 0
const openTasks = new Set()

function stopIfIdle() {
  if (holders > 0 || openTasks.size > 0 || !worker) return
  worker.destroy()
  worker = null
}

/** The shared worker, started when there is none (or the last one was stopped). */
function sharedWorker(pdfjs) {
  if (!worker || worker.destroyed) {
    const started = new pdfjs.PDFWorker({ name: 'pdf-preview', verbosity: 0 })
    // A worker that fails to start is dropped, so the next document tries a new one.
    started.promise.catch(() => {
      if (worker === started) worker = null
      started.destroy()
    })
    worker = started
  }
  return worker
}

/** Marks a preview as using the worker. Call the returned function when the preview closes. */
export function holdPdfWorker() {
  holders += 1
  let held = true
  return () => {
    if (!held) return
    held = false
    holders -= 1
    // Checked after the preview's other clean-up, which closes its document.
    queueMicrotask(stopIfIdle)
  }
}

/** pdfjs.getDocument(params), parsed in the shared worker. Close the task with closePdf(). */
export function openPdf(pdfjs, params) {
  const task = pdfjs.getDocument({ ...params, worker: sharedWorker(pdfjs) })
  openTasks.add(task)
  return task
}

/**
 * Closes a document opened with openPdf(), cancelling its loading if it has not finished.
 * The worker keeps running for the next document. Resolves when the document is closed.
 */
export async function closePdf(task) {
  try {
    await task.destroy()
  } catch { /* already closed */ }
  openTasks.delete(task)
  stopIfIdle()
}

/** The worker in use, or null when none is running (for tests). */
export const currentPdfWorker = () => worker
