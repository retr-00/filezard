// MIME types: a list of common types with their file extensions, lookup by
// extension, and detection of a file's real type from its first bytes.

// [type, extensions, description, group]
// Types with an x- prefix are unofficial by definition; they are flagged automatically.
const ROWS = [
  ['text/plain', 'txt text log conf ini', 'Plain text', 'text'],
  ['text/html', 'html htm', 'HTML web page', 'text'],
  ['text/css', 'css', 'CSS style sheet', 'text'],
  ['text/javascript', 'js mjs cjs', 'JavaScript (the current standard type; application/javascript is obsolete)', 'text'],
  ['text/csv', 'csv', 'Comma-separated values', 'text'],
  ['text/tab-separated-values', 'tsv tab', 'Tab-separated values', 'text'],
  ['text/markdown', 'md markdown', 'Markdown', 'text'],
  ['text/calendar', 'ics ifb', 'iCalendar event or calendar', 'text'],
  ['text/vcard', 'vcf vcard', 'vCard contact', 'text'],
  ['text/vtt', 'vtt', 'WebVTT subtitles', 'text'],
  ['text/xml', '', 'XML (application/xml is preferred)', 'text'],
  ['text/event-stream', '', 'Server-sent events stream', 'text'],
  ['text/x-python', 'py', 'Python source', 'text', true],
  ['application/x-sh', 'sh', 'Shell script', 'text', true],
  ['application/x-httpd-php', 'php', 'PHP source (as many servers label it)', 'text', true],

  ['application/json', 'json map', 'JSON data (also source maps)', 'data'],
  ['application/ld+json', 'jsonld', 'JSON-LD linked data', 'data'],
  ['application/manifest+json', 'webmanifest', 'Web app manifest', 'data'],
  ['application/geo+json', 'geojson', 'GeoJSON map data', 'data'],
  ['application/problem+json', '', 'Problem details for HTTP API errors', 'data'],
  ['application/x-ndjson', 'ndjson jsonl', 'Newline-delimited JSON', 'data', true],
  ['application/xml', 'xml xsd xsl xslt', 'XML document', 'data'],
  ['application/xhtml+xml', 'xhtml xht', 'XHTML web page', 'data'],
  ['application/atom+xml', 'atom', 'Atom feed', 'data'],
  ['application/rss+xml', 'rss', 'RSS feed', 'data'],
  ['application/gpx+xml', 'gpx', 'GPS exchange format (tracks and waypoints)', 'data'],
  ['application/vnd.google-earth.kml+xml', 'kml', 'Google Earth KML', 'data'],
  ['application/vnd.google-earth.kmz', 'kmz', 'Google Earth KMZ (zipped KML)', 'data'],
  ['application/yaml', 'yaml yml', 'YAML', 'data'],
  ['application/toml', 'toml', 'TOML configuration', 'data'],
  ['application/sql', 'sql', 'SQL script', 'data'],
  ['application/vnd.sqlite3', 'sqlite sqlite3 db', 'SQLite database', 'data'],
  ['application/wasm', 'wasm', 'WebAssembly module', 'data'],
  ['application/octet-stream', 'bin', 'Any binary data (the fallback when the type is unknown)', 'data'],
  ['application/x-www-form-urlencoded', '', 'HTML form data, name=value pairs', 'data'],
  ['multipart/form-data', '', 'HTML form data with file uploads', 'data'],
  ['multipart/byteranges', '', 'Several parts of a file in one response (Range requests)', 'data'],
  ['application/jwt', 'jwt', 'JSON Web Token', 'data'],

  ['image/png', 'png', 'PNG image', 'image'],
  ['image/jpeg', 'jpg jpeg jpe jfif', 'JPEG image', 'image'],
  ['image/gif', 'gif', 'GIF image', 'image'],
  ['image/webp', 'webp', 'WebP image', 'image'],
  ['image/avif', 'avif', 'AVIF image', 'image'],
  ['image/apng', 'apng', 'Animated PNG', 'image'],
  ['image/svg+xml', 'svg svgz', 'SVG vector image', 'image'],
  ['image/bmp', 'bmp', 'Bitmap image', 'image'],
  ['image/tiff', 'tif tiff', 'TIFF image', 'image'],
  ['image/vnd.microsoft.icon', 'ico', 'Icon (image/x-icon is also common)', 'image'],
  ['image/heic', 'heic', 'HEIC image (iPhone photos)', 'image'],
  ['image/heif', 'heif', 'HEIF image', 'image'],
  ['image/jxl', 'jxl', 'JPEG XL image', 'image'],
  ['image/vnd.adobe.photoshop', 'psd', 'Photoshop document', 'image'],

  ['audio/mpeg', 'mp3', 'MP3 audio', 'audio'],
  ['audio/wav', 'wav', 'WAV audio (audio/x-wav is also common)', 'audio'],
  ['audio/ogg', 'ogg oga opus', 'Ogg audio (Vorbis or Opus)', 'audio'],
  ['audio/flac', 'flac', 'FLAC lossless audio', 'audio'],
  ['audio/aac', 'aac', 'AAC audio (raw ADTS stream)', 'audio'],
  ['audio/mp4', 'm4a', 'MPEG-4 audio (AAC or ALAC)', 'audio'],
  ['audio/webm', 'weba', 'WebM audio', 'audio'],
  ['audio/midi', 'mid midi', 'MIDI music', 'audio'],
  ['audio/aiff', 'aif aiff', 'AIFF audio', 'audio'],

  ['video/mp4', 'mp4 m4v', 'MPEG-4 video', 'video'],
  ['video/webm', 'webm', 'WebM video', 'video'],
  ['video/ogg', 'ogv', 'Ogg video', 'video'],
  ['video/quicktime', 'mov qt', 'QuickTime video', 'video'],
  ['video/x-msvideo', 'avi', 'AVI video', 'video', true],
  ['video/x-matroska', 'mkv', 'Matroska video', 'video', true],
  ['video/mpeg', 'mpeg mpg', 'MPEG-1 or MPEG-2 video', 'video'],
  ['video/mp2t', 'ts m2ts', 'MPEG transport stream (note: .ts is also used for TypeScript)', 'video'],
  ['video/3gpp', '3gp', '3GPP mobile video', 'video'],
  ['video/3gpp2', '3g2', '3GPP2 mobile video', 'video'],
  ['video/x-flv', 'flv', 'Flash video', 'video', true],
  ['application/vnd.apple.mpegurl', 'm3u8', 'HLS streaming playlist', 'video'],
  ['application/dash+xml', 'mpd', 'MPEG-DASH streaming manifest', 'video'],

  ['font/woff2', 'woff2', 'Web font (WOFF 2)', 'font'],
  ['font/woff', 'woff', 'Web font (WOFF)', 'font'],
  ['font/ttf', 'ttf', 'TrueType font', 'font'],
  ['font/otf', 'otf', 'OpenType font', 'font'],
  ['font/collection', 'ttc', 'Font collection', 'font'],
  ['application/vnd.ms-fontobject', 'eot', 'Embedded OpenType font (old Internet Explorer)', 'font'],

  ['application/pdf', 'pdf', 'PDF document', 'document'],
  ['application/msword', 'doc', 'Word 97–2003 document', 'document'],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx', 'Word document', 'document'],
  ['application/vnd.ms-excel', 'xls', 'Excel 97–2003 workbook', 'document'],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx', 'Excel workbook', 'document'],
  ['application/vnd.ms-powerpoint', 'ppt', 'PowerPoint 97–2003 presentation', 'document'],
  ['application/vnd.openxmlformats-officedocument.presentationml.presentation', 'pptx', 'PowerPoint presentation', 'document'],
  ['application/vnd.oasis.opendocument.text', 'odt', 'OpenDocument text', 'document'],
  ['application/vnd.oasis.opendocument.spreadsheet', 'ods', 'OpenDocument spreadsheet', 'document'],
  ['application/vnd.oasis.opendocument.presentation', 'odp', 'OpenDocument presentation', 'document'],
  ['application/rtf', 'rtf', 'Rich Text Format', 'document'],
  ['application/epub+zip', 'epub', 'EPUB e-book', 'document'],
  ['application/postscript', 'ps eps ai', 'PostScript (also EPS and old Illustrator files)', 'document'],

  ['application/zip', 'zip', 'ZIP archive', 'archive'],
  ['application/gzip', 'gz tgz', 'Gzip compressed file', 'archive'],
  ['application/x-tar', 'tar', 'Tar archive', 'archive', true],
  ['application/x-bzip2', 'bz2', 'Bzip2 compressed file', 'archive', true],
  ['application/x-xz', 'xz', 'XZ compressed file', 'archive', true],
  ['application/zstd', 'zst', 'Zstandard compressed file', 'archive'],
  ['application/x-7z-compressed', '7z', '7-Zip archive', 'archive', true],
  ['application/vnd.rar', 'rar', 'RAR archive (application/x-rar-compressed is also common)', 'archive'],
  ['application/java-archive', 'jar', 'Java archive', 'archive'],
  ['application/vnd.android.package-archive', 'apk', 'Android app package', 'archive'],
  ['application/vnd.debian.binary-package', 'deb', 'Debian package', 'archive'],
  ['application/x-apple-diskimage', 'dmg', 'macOS disk image', 'archive', true],
  ['application/vnd.microsoft.portable-executable', 'exe dll', 'Windows program or library (servers often send application/octet-stream)', 'archive'],
  ['application/x-bittorrent', 'torrent', 'BitTorrent file', 'archive', true],
  ['application/pkix-cert', 'cer', 'X.509 certificate', 'archive'],
]

const GROUP_LABELS = { text: 'Text and code', data: 'Data and web', image: 'Images', audio: 'Audio', video: 'Video', font: 'Fonts', document: 'Documents', archive: 'Archives and programs' }

export const MIME_TYPES = ROWS.map(([type, ext, description, group, unofficial]) => ({
  type,
  extensions: ext ? ext.split(' ') : [],
  extensionText: ext ? ext.split(' ').map(e => `.${e}`).join(' ') : '—',
  description,
  group,
  unofficial: Boolean(unofficial || /\/x-/.test(type)),
}))

/** MIME type for a file name or extension (".PNG", "photo.jpg", "jpg"), or null. */
export function mimeForName(name) {
  const m = /(?:^|\.)([^./\\]+)$/.exec(String(name).trim().toLowerCase())
  if (!m) return null
  return MIME_TYPES.find(t => t.extensions.includes(m[1])) || null
}

const ascii = (bytes, start, length) => String.fromCharCode(...bytes.slice(start, start + length))
const startsWith = (bytes, signature, offset = 0) => signature.every((b, i) => bytes[offset + i] === b)

const FTYP_BRANDS = [
  [/^(heic|heix|hevc|hevx)/, 'image/heic', 'HEIC image'],
  [/^(mif1|msf1|heim|heis)/, 'image/heif', 'HEIF image'],
  [/^avi[fs]/, 'image/avif', 'AVIF image'],
  [/^M4A /, 'audio/mp4', 'MPEG-4 audio'],
  [/^M4V /, 'video/mp4', 'MPEG-4 video (iTunes)'],
  [/^qt {2}/, 'video/quicktime', 'QuickTime video'],
  [/^3gp/, 'video/3gpp', '3GPP video'],
  [/^3g2/, 'video/3gpp2', '3GPP2 video'],
  [/^crx /, 'image/x-canon-cr3', 'Canon raw photo'],
  [/^./, 'video/mp4', 'MPEG-4 file'],
]

/**
 * The type a file really has, judged by its first bytes (give at least 512 when you can).
 * Returns { type, label } or null when the bytes are not recognised.
 */
export function sniffMime(input) {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input)
  if (!b.length) return null
  const is = (sig, offset) => startsWith(b, sig, offset)
  if (is([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { type: 'image/png', label: 'PNG image' }
  if (is([0xff, 0xd8, 0xff])) return { type: 'image/jpeg', label: 'JPEG image' }
  if (ascii(b, 0, 6) === 'GIF87a' || ascii(b, 0, 6) === 'GIF89a') return { type: 'image/gif', label: 'GIF image' }
  if (ascii(b, 0, 4) === 'RIFF') {
    const kind = ascii(b, 8, 4)
    if (kind === 'WEBP') return { type: 'image/webp', label: 'WebP image' }
    if (kind === 'WAVE') return { type: 'audio/wav', label: 'WAV audio' }
    if (kind === 'AVI ') return { type: 'video/x-msvideo', label: 'AVI video' }
  }
  if (ascii(b, 0, 5) === '%PDF-') return { type: 'application/pdf', label: 'PDF document' }
  if (is([0x50, 0x4b, 0x03, 0x04]) || is([0x50, 0x4b, 0x05, 0x06])) {
    // EPUB and OpenDocument files start with an uncompressed "mimetype" entry.
    if (ascii(b, 30, 8) === 'mimetype') {
      const declared = ascii(b, 38, 80).match(/^[\w.+/-]+/)?.[0]
      if (declared) return { type: declared, label: `ZIP-based document (${declared})` }
    }
    return { type: 'application/zip', label: 'ZIP archive (also .docx, .xlsx, .pptx, .jar, .apk…)' }
  }
  if (is([0x1f, 0x8b])) return { type: 'application/gzip', label: 'Gzip compressed file' }
  if (ascii(b, 0, 3) === 'BZh') return { type: 'application/x-bzip2', label: 'Bzip2 compressed file' }
  if (is([0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00])) return { type: 'application/x-xz', label: 'XZ compressed file' }
  if (is([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])) return { type: 'application/x-7z-compressed', label: '7-Zip archive' }
  if (ascii(b, 0, 6) === 'Rar!\u001a\u0007') return { type: 'application/vnd.rar', label: 'RAR archive' }
  if (is([0x28, 0xb5, 0x2f, 0xfd])) return { type: 'application/zstd', label: 'Zstandard compressed file' }
  if (b.length >= 262 && ascii(b, 257, 5) === 'ustar') return { type: 'application/x-tar', label: 'Tar archive' }
  if (ascii(b, 4, 4) === 'ftyp') {
    const brand = ascii(b, 8, 4)
    const [, type, label] = FTYP_BRANDS.find(([re]) => re.test(brand))
    return { type, label: `${label} (brand "${brand.trim()}")` }
  }
  if (is([0x1a, 0x45, 0xdf, 0xa3])) {
    return ascii(b, 0, Math.min(b.length, 64)).includes('webm') ? { type: 'video/webm', label: 'WebM video or audio' } : { type: 'video/x-matroska', label: 'Matroska video' }
  }
  if (ascii(b, 0, 4) === 'OggS') return { type: 'audio/ogg', label: 'Ogg audio or video' }
  if (ascii(b, 0, 4) === 'fLaC') return { type: 'audio/flac', label: 'FLAC audio' }
  if (ascii(b, 0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe6) === 0xe2)) return { type: 'audio/mpeg', label: 'MP3 audio' }
  if (b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return { type: 'audio/aac', label: 'AAC audio (ADTS)' }
  if (ascii(b, 0, 4) === 'MThd') return { type: 'audio/midi', label: 'MIDI music' }
  if (ascii(b, 0, 4) === 'FORM' && ascii(b, 8, 4) === 'AIFF') return { type: 'audio/aiff', label: 'AIFF audio' }
  if (ascii(b, 0, 2) === 'BM') return { type: 'image/bmp', label: 'Bitmap image' }
  if (is([0x00, 0x00, 0x01, 0x00])) return { type: 'image/vnd.microsoft.icon', label: 'Icon' }
  if (ascii(b, 0, 4) === 'II*\u0000' || ascii(b, 0, 4) === 'MM\u0000*') return { type: 'image/tiff', label: 'TIFF image (or a camera raw file)' }
  if (ascii(b, 0, 4) === '8BPS') return { type: 'image/vnd.adobe.photoshop', label: 'Photoshop document' }
  if (is([0xff, 0x0a]) || is([0x00, 0x00, 0x00, 0x0c, 0x4a, 0x58, 0x4c, 0x20])) return { type: 'image/jxl', label: 'JPEG XL image' }
  if (ascii(b, 0, 4) === 'wOF2') return { type: 'font/woff2', label: 'WOFF 2 font' }
  if (ascii(b, 0, 4) === 'wOFF') return { type: 'font/woff', label: 'WOFF font' }
  if (ascii(b, 0, 4) === 'OTTO') return { type: 'font/otf', label: 'OpenType font' }
  if (is([0x00, 0x01, 0x00, 0x00, 0x00])) return { type: 'font/ttf', label: 'TrueType font' }
  if (ascii(b, 0, 4) === 'ttcf') return { type: 'font/collection', label: 'Font collection' }
  if (is([0x00, 0x61, 0x73, 0x6d])) return { type: 'application/wasm', label: 'WebAssembly module' }
  if (ascii(b, 0, 16) === 'SQLite format 3\u0000') return { type: 'application/vnd.sqlite3', label: 'SQLite database' }
  if (is([0x7f, 0x45, 0x4c, 0x46])) return { type: 'application/x-executable', label: 'Linux or Unix program (ELF)' }
  if (ascii(b, 0, 2) === 'MZ') return { type: 'application/vnd.microsoft.portable-executable', label: 'Windows program or library' }
  if (is([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return { type: 'application/x-cfb', label: 'Old Microsoft Office file (.doc, .xls, .ppt, .msi)' }
  if (ascii(b, 0, 5) === '{\\rtf') return { type: 'application/rtf', label: 'Rich Text Format' }
  return sniffText(b)
}

function sniffText(b) {
  let start = 0
  if (startsWith(b, [0xef, 0xbb, 0xbf])) start = 3
  else if (startsWith(b, [0xff, 0xfe]) || startsWith(b, [0xfe, 0xff])) return { type: 'text/plain', label: 'Text (UTF-16)' }
  let text
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(b.slice(start, b.length >= 4 ? b.length - 3 : b.length))
  } catch {
    return null
  }
  if (/[\u0000-\u0008\u000e-\u001f]/.test(text)) return null
  const head = text.trimStart().slice(0, 512).toLowerCase()
  if (head.startsWith('<?xml')) return head.includes('<svg') ? { type: 'image/svg+xml', label: 'SVG image' } : { type: 'application/xml', label: 'XML document' }
  if (head.startsWith('<svg')) return { type: 'image/svg+xml', label: 'SVG image' }
  if (head.startsWith('<!doctype html') || head.startsWith('<html')) return { type: 'text/html', label: 'HTML page' }
  if (/^[{[]/.test(head)) return { type: 'application/json', label: 'Probably JSON (text starting with { or [)' }
  return { type: 'text/plain', label: 'Text (UTF-8)' }
}

export const reference = {
  title: 'MIME types',
  searchLabel: 'Search by extension, type or description',
  placeholder: '.webp, application/json, font…',
  key: 'type',
  primary: 'type',
  secondary: 'extensionText',
  detail: 'description',
  badge: item => (item.unofficial ? 'Unofficial (x- type)' : ''),
  fields: ['type', 'extensionText', 'description'],
  exact: q => {
    const ext = q.replace(/^\*?\./, '').toLowerCase()
    return MIME_TYPES.filter(t => t.extensions.includes(ext)).map(t => t.type)
  },
  groups: Object.entries(GROUP_LABELS).map(([value, label]) => ({ value, label })),
  items: MIME_TYPES,
  fileCheck: true,
  note: 'The most common types, not the full IANA list. Types with an x- prefix are unofficial but widely used; the others are the names browsers and servers commonly send, most of them registered with IANA.',
}
