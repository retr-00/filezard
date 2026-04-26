# Filezard

> Free, privacy-first image and PDF toolkit — **[filezard.com](https://filezard.com)**

**22 tools. Zero uploads. 100% free.**
Every file you process stays on your device. Nothing is ever sent to a server.

---

## What is Filezard?

Filezard is a browser-based toolkit for working with images and PDFs. Open a tool, drop your file in, adjust settings, and download the result — all within seconds, entirely on your machine.

No account. No file size limits enforced by a server. No waiting for uploads or downloads. Because there are none.

---

## Features

### Image Tools (12 tools)

| Tool | What it does |
|---|---|
| **Convert** | Change image format between JPG, PNG, WebP, GIF, BMP |
| **Compress** | Reduce file size with a live quality slider |
| **Resize** | Scale to exact dimensions with aspect-ratio lock |
| **Crop** | Freeform crop or locked aspect-ratio presets |
| **Rotate / Flip** | Rotate by degree, flip horizontally or vertically |
| **Filters** | Adjust brightness, contrast, saturation, blur, and hue |
| **Watermark** | Overlay custom text or an image on any photo |
| **Remove Background** | Strip image backgrounds using canvas processing |
| **Annotate** | Draw, highlight, and add text labels on images |
| **Meme Generator** | Add top/bottom captions with font and size controls |
| **Base64** | Encode images to Base64 or decode Base64 back to an image |
| **Bulk Process** | Apply one operation to multiple images at once |

### PDF Tools (10 tools)

| Tool | What it does |
|---|---|
| **Merge** | Combine multiple PDFs into a single document |
| **Split** | Extract individual pages or ranges into separate files |
| **Compress** | Reduce PDF file size for easier sharing |
| **Protect** | Add a password and restrict permissions |
| **Unlock** | Remove the password from a protected PDF |
| **Image to PDF** | Pack one or more images into a PDF |
| **PDF to Image** | Export every page as a high-resolution image |
| **Rotate Pages** | Rotate individual or all pages in a PDF |
| **Page Numbers** | Stamp page numbers with custom position and style |
| **Edit Metadata** | View and edit title, author, subject, and keywords |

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

---

## License

MIT — see [LICENSE](LICENSE).
