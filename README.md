# Filezard

> Free, privacy-first toolkit for images, PDFs, video, text, data and code — **[filezard.com](https://filezard.com)**

**500+ tools. Zero uploads. 100% free.**
Every file you process stays on your device. Nothing is ever sent to a server.

---

## What is Filezard?

Filezard is a browser-based toolkit for everyday file, text and data jobs: images, PDFs, video and audio, text, CSV/JSON/YAML, developer utilities, design and CSS generators, security tools, calculators, and more. Open a tool, drop your file in or paste your text, adjust settings, and download the result — all within seconds, entirely on your machine.

No account. No file size limits enforced by a server. No waiting for uploads or downloads. Because there are none.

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

**Nothing is stored. Nothing is uploaded. Everything is processed locally.**

Filezard runs entirely inside your browser using JavaScript and WebAssembly. Your files never leave your device — not to our servers, not to any third party. Once the page loads, the tools work even if you go offline.

| | Filezard | Cloud-based tools |
|---|---|---|
| File privacy | Files never leave your device | Uploaded to remote servers |
| Speed | Instant (local processing) | Depends on your connection |
| File size limit | Limited only by your device RAM | Often 10–50 MB caps |
| Account required | No | Usually yes |
| Daily usage limit | Unlimited | Free tiers are restricted |
| Works offline | Yes | No |

---

## Screenshots

![Filezard homepage — hero section with trust badges and tool tabs](public/screenshots/hero.png)

![Filezard sidebar showing all image and PDF tools](public/screenshots/sidebar.png)

![Why Choose Filezard — feature comparison table](public/screenshots/comparison.png)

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

- Node.js v18+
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
