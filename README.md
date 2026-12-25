# Filezard

> Free, privacy-first toolkit for images, PDFs, video, text, data and code — **[filezard.com](https://filezard.com)**

**500+ free tools. No account needed.**
Most tools process your files directly in your browser.

---

## What is Filezard?

Filezard is a browser-based toolkit for files, images, PDFs, media, text, data and code. Browse a category or press **Ctrl+K** (⌘K on Mac) to search by name or task. Press Enter to open the top match. Star tools you use often to keep them in Favorites. Recent lists up to 20 tools from this tab.

---

## Features

Filezard has **547 tools** in 13 categories. A few from each:

| Category | Tools | Some of them |
|---|---|---|
| **Image Tools** | 84 | Compress Image, Resize Image, Convert Format, Crop Image, Image Effects, Redact Image, Image Color Extractor, Pixel Art Maker |
| **PDF Tools** | 61 | Merge PDFs, Split PDF, Compress PDF, Edit PDF, Protect PDF, Redact PDF, PDF to Text, Word to PDF |
| **Video & Audio** | 35 | Trim Video, Video to GIF, Compress Video, Audio Converter, Audio Trimmer, Screen Recorder |
| **Text Tools** | 60 | Word Counter, Case Converter, Text Diff, Find and Replace, Markdown Editor, Text Redactor |
| **Data Tools** | 41 | CSV to JSON Converter, JSON Validator, JSON Editor, CSV Viewer, YAML to JSON Converter, CSV Chart Maker |
| **Developer Tools** | 85 | Regex Tester, JWT Decoder, Base64 Encoder / Decoder, Unix Timestamp Converter, Cron Expression Helper, HTML, CSS & JS Playground |
| **Design Tools** | 28 | Color Picker, Color Contrast Checker, CSS Gradient Generator, Box Shadow Generator, Color Palette Generator, SVG Optimizer |
| **File Tools** | 10 | Create ZIP, Extract ZIP, File Type Checker, Duplicate File Finder, Batch Rename Files, Folder Size Analyzer |
| **Security Tools** | 18 | Password Generator, Encrypt File, 2FA Code Generator (TOTP), SSH Key Generator, EXIF Remover, SHA-256 File Checksum |
| **Calculators & Converters** | 60 | Percentage Calculator, Unit Converter, Loan Calculator, Scientific Calculator, Date Difference Calculator, BMI Calculator |
| **Everyday Utilities** | 21 | QR Code Generator, QR Code Scanner, Barcode Generator, Stopwatch, Pomodoro Timer, World Clock |
| **Business & Career** | 25 | Invoice Generator, Receipt Generator, Quote Generator, Resume Builder, Profit Margin Calculator |
| **Social Media** | 19 | Social Media Image Resizer, Open Graph Image Maker, Social Media Character Counter, Thread Maker, Hashtag Organizer & Counter |

Every tool page explains what it does, and the full list is searchable in the app (Ctrl/Cmd+K). How the tools are built and checked is described in [docs/adding-tools.md](docs/adding-tools.md).

---

## Privacy

Tools run locally by default. Tools that use the network explain what they send. The optional server mode for PDF to Word requires an explicit choice. Filezard stores favorite tool IDs in local storage and recent tool IDs in session storage. Neither list contains filenames, file contents or search queries. Clear recent tools from the Recent view and remove favorites with the star button.

---

## Screenshots

![Filezard directory with search, favorites, categories and popular tools](docs/directory.png)

[Mobile directory](docs/directory-mobile.png) · [Merge PDFs workspace](docs/merge-pdfs.png)

> Visit **[filezard.com](https://filezard.com)** to try all tools live.

---

## Tech Stack

- **React** + **Vite** — UI and build tooling
- **MUI (Material UI)** — component library
- **pdf-lib** + **pdfjs-dist** — client-side PDF processing
- **qpdf** (WebAssembly, via @neslinesli93/qpdf-wasm) — PDF encryption and unlocking
- **docx-preview** + **html2canvas-pro** + **docx** — in-browser Word ↔ PDF conversion
- **mediabunny** (on WebCodecs) and the **Web Audio API** — video and audio trimming, conversion and inspection
- **marked** + **DOMPurify**, **papaparse**, **js-yaml**, **fast-xml-parser**, **sql-formatter**, **js-beautify**, **highlight.js**, **svgo** — text, data and code tools
- **qrcode**, **jsQR**, **JsBarcode**, **exifr**, **gifenc**, **gifuct-js**, **chart.js**, **cronstrue**, **bowser** — QR codes, barcodes, photo metadata, GIFs, charts, cron and browser details
- **Web Crypto API** — hashing, key generation and AES-256-GCM encryption
- **@napi-rs/canvas** — image manipulation
- **Tailwind CSS** — utility styling

---

## Getting Started

### Prerequisites

- Node.js 20.19+ or 22.12+
- npm or yarn

### Install & run

```bash
git clone https://github.com/yourusername/filezard.git
cd filezard
npm install
npm run dev
```

### Build for production

```bash
npm run build
```

### Testing

Run these commands from the project root. Use an installed Google Chrome or set the `CHROME` environment variable to a Chromium executable. The extended workflows also use `ffmpeg` and `ffprobe` on PATH with H.264 and AAC support.

```bash
npm test
npm run build
npm run test:browser
npm run test:workflows
```

- `npm test` runs the Node tests, including the assembled registry checks.
- `npm run test:browser` checks navigation, search, favorites, sorting and every tool page at desktop and phone widths. Desktop checks also exercise the shared tool components with generated inputs and examples, then verify downloads from the original image and PDF tools.
- `npm run test:workflows` covers the remaining custom tools and exercises media and archive workflows. It uses simulated camera, microphone and screen capture, a local HTTP endpoint, and generated files. The browser checks block external requests. They do not test an external PDF conversion server or physical hardware.

To rerun selected checks, pass tool IDs directly to the relevant script, for example `node scripts/check-browser.mjs word-counter resize` or `node scripts/check-workflows.mjs trim-video`.

### Optional: high-fidelity PDF to Word server

PDF to Word works fully in the browser. For harder documents you can also run the optional conversion server in [`server/`](server/), which uses [pdf2docx](https://github.com/ArtifexSoftware/pdf2docx). When `VITE_CONVERT_API_URL` is set, the PDF to Word tool offers a **High fidelity (server)** mode next to the default **Private** mode. Users must pick it explicitly and are told their file will be uploaded. Files are converted in a temp folder and deleted immediately.

```bash
cd server
python -m venv .venv && .venv/Scripts/pip install -r requirements.txt   # macOS/Linux: .venv/bin/pip
.venv/Scripts/python -m uvicorn app:app --port 8000
# or: docker build -t filezard-convert . && docker run -p 8000:8000 -e ALLOWED_ORIGINS=https://filezard.com filezard-convert
```

Then copy `.env.example` to `.env.local` (or set `VITE_CONVERT_API_URL` in your host's build settings) and restart the dev server. Leave it unset to keep Filezard 100% in-browser.

> pdf2docx depends on PyMuPDF, which is AGPL-licensed. If you run the server publicly, its source must be available to users (it is, in this repo).

---

## License

Filezard's own code is MIT — see [LICENSE](LICENSE).

The Protect PDF and Unlock PDF tools ship [qpdf](https://github.com/qpdf/qpdf) compiled to WebAssembly, which also contains libjpeg-turbo and zlib. These are under their own licences (Apache 2.0, IJG/BSD and zlib). Every other library bundled into the site is listed with its licence too: the notices are in [public/third-party-licenses.txt](public/third-party-licenses.txt) and are served with the site at `/third-party-licenses.txt`. The JavaScript part of that file is generated from the production build's source maps by `scripts/build-notices.mjs`.
