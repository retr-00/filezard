// PDF to Word's optional conversion server (DOM-free, used by the registry entry and the tool).
//
// By default PDF to Word converts in the browser and nothing is uploaded. A build made with
// VITE_CONVERT_API_URL set also offers a server mode that uploads the PDF to that address. Then
// the tool must say so before anything is sent (naming the server), and its registry entry must
// not present it as a local-only tool.

const LOOPBACK = /^(localhost|127(?:\.\d{1,3}){3}|\[::1\])$/i

/**
 * The configured server: { url (no trailing slash), host, local } or null when none is set or the
 * address cannot be used (then only the in-browser mode is offered). `local`: a server on this
 * computer (localhost).
 */
export function convertServer(address) {
  const text = String(address ?? '').trim().replace(/\/+$/, '')
  if (!text) return null
  let url
  try {
    url = new URL(text)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  return { url: text, host: url.host, local: LOOPBACK.test(url.hostname) || url.hostname.toLowerCase().endsWith('.localhost') }
}

/** Where the server is, in words: "convert.example.com", or "localhost:8000 (on this computer)". */
export const serverName = server => (server.local ? `${server.host} (on this computer)` : server.host)

/** The PDF to Word registry fields that depend on the server: { privacy, desc, guide }. */
export function pdfToWordEntry(address) {
  const server = convertServer(address)
  const steps = [
    'Upload the PDF you want to turn into a Word document.',
    'Fonts, colours, alignment, spacing, images and tables are rebuilt as an editable Word document.',
    'Download the editable .docx file and open it in Word, Google Docs or LibreOffice.',
  ]
  if (!server) {
    return {
      privacy: 'local',
      desc: 'Convert PDF to an editable DOCX file in your browser',
      guide: { steps, features: ['Keeps fonts & colours', 'Same page size & margins', 'Images & tables', 'Private, in-browser conversion'] },
    }
  }
  return {
    privacy: 'network',
    networkNote: `Private mode converts in your browser and sends nothing. Server mode uploads your PDF to ${server.host} to convert it there; that server is set up by whoever runs this copy of Filezard.`,
    desc: 'Convert PDF to an editable DOCX file in your browser, or optionally on a conversion server',
    guide: {
      steps: [
        steps[0],
        `Choose Private mode (in your browser, nothing is uploaded) or Server mode, which uploads the PDF to ${serverName(server)} and converts it there.`,
        steps[2],
      ],
      features: ['Keeps fonts & colours', 'Same page size & margins', 'Private mode: nothing is uploaded', `Server mode uploads to ${server.host}`],
    },
  }
}
