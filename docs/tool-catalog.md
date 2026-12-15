# Filezard tool catalogue

Research date: 8 December 2026. This lists every browser-based tool Filezard could add on top of the 25 it has today, grouped into 12 categories, with what each would be built on and how much work it is.

## Summary

- **266 tools** are listed: 248 new and 18 upgrades to tools that already exist.
- **101 are quick** (about a day each, on browser APIs or libraries already installed), **133 are medium** (a few days, usually one new library) and **32 are heavy** (a large WASM file, an AI model download, or an editor-sized interface).
- **256 run entirely on the device.** 4 are peer-to-peer and need a small signaling service; 6 contact a third-party service.
- Three existing tools did less than their names say. Protect PDF and Unlock PDF were fixed on 8 December 2026 and are marked done below; Remove Background is still simulated. See [Fix first](#fix-first).
- Two constraints shape the roadmap: the ads on the site block multi-threaded WASM, and several popular engines are GPL or AGPL and should stay out of an MIT project. See [Constraints](#constraints).

| Category | Tools | Quick | Medium | Heavy |
|---|---:|---:|---:|---:|
| [PDF](#pdf) | 33 | 13 | 15 | 5 |
| [Image & Photo](#image--photo) | 25 | 10 | 14 | 1 |
| [Video & GIF](#video--gif) | 24 | 4 | 17 | 3 |
| [Audio & Recording](#audio--recording) | 24 | 14 | 10 | 0 |
| [Documents & Data](#documents--data) | 24 | 3 | 15 | 6 |
| [AI (on-device)](#ai-on-device) | 15 | 0 | 2 | 13 |
| [Files & Transfer](#files--transfer) | 17 | 4 | 12 | 1 |
| [Privacy & Security](#privacy--security) | 15 | 7 | 7 | 1 |
| [Text & Writing](#text--writing) | 16 | 9 | 6 | 1 |
| [Design & Colour](#design--colour) | 21 | 9 | 11 | 1 |
| [Developer & Web](#developer--web) | 27 | 15 | 12 | 0 |
| [Calculators & Everyday](#calculators--everyday) | 25 | 13 | 12 | 0 |
| **Total** | **266** | **101** | **133** | **32** |

### How to read the tables

- **Effort.** Quick: about a day, using browser APIs or libraries already in the project. Medium: a few days, or one new library of up to a few MB. Heavy: WASM over about 5 MB, an AI model download, or an editor-class interface.
- **Demand** is an estimate of how often people look for the tool. It was not checked against keyword data.
- **Notes** give the download size, browser limits, licence flags and the main risk. A tool with no privacy label in its notes runs entirely on the device.
- **Also as** lists variants worth their own URL for search traffic; they share one tool underneath.

## Fix first

These were confirmed in the code. The first two are now fixed.

| Tool | Problem today | Fix |
|---|---|---|
| Protect PDF | **Fixed.** It did not encrypt; `ProtectPdfTool.jsx` only added metadata markers. | Now encrypts with AES-256 using qpdf compiled to WebAssembly (`@neslinesli93/qpdf-wasm`, 1.3 MB, loaded on first use). |
| Unlock PDF | **Fixed.** It could not open a PDF that needs a password, and its output for restricted PDFs was still locked. | Now decrypts with the same qpdf engine. `@cantoo/pdf-lib` was tried first and rejected: it failed on every test PDF that uses object streams. |
| Remove Background | Labelled "simulated" in the sidebar; it is canvas colour processing, not a model. | Run a permissively licensed segmentation model with `onnxruntime-web` or `transformers.js`. Avoid `@imgly/background-removal`, which is AGPL. |

## Foundations before scaling

The app is built for 25 tools. These changes come before the catalogue, because each one gets harder with every tool added.

1. **One tool registry.** Tool metadata is spread across `Sidebar.jsx`, `ToolPanel.jsx` and `HomePage.jsx`. Replace it with one file that holds id, URL slug, name, category, keywords, privacy tier, download size and a lazy loader, and drive the sidebar, home page, search, routes and sitemap from it.
2. **Lazy loading.** Every tool is imported statically, so the main JavaScript chunk is already 1.18 MB. Load each tool on demand with `React.lazy`.
3. **A URL per tool.** There is no router; the active tool is React state, so no tool page can be linked or indexed. Add path routes such as `/pdf/merge`, prerender each page with its own title and description, and generate `sitemap.xml` from the registry. This is where most of the search traffic will come from.
4. **Search.** A flat sidebar stops working at about 30 tools. Add a search box or command palette, favourites and recents, and a "drop any file" entry that suggests tools by file type.
5. **A privacy badge on every tool.** Three levels: On-device, Peer-to-peer, Uses a server. See [Constraints](#constraints).
6. **A shared worker pool** so batch jobs do not freeze the page, and a standard tool layout (drop zone, options, preview, result) so a new tool is mostly a config and one processing function.
7. **Lazy downloads for heavy assets.** WASM and models download on first use, with a size label, progress bar and cancel button, and are cached afterwards.
8. **PWA.** Add a manifest and service worker so the site installs and works offline. That also enables "Open with Filezard" file handlers and the phone share sheet.

## Catalogue

### PDF

33 tools. The current strength and the largest search demand. Most of these reuse pdf-lib and pdfjs-dist, which are already installed.

**Scan & OCR**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Document Scanner | Scan paper with a camera or photo: fix perspective, clean up, save a multi-page PDF.<br>*Also as:* Scan to PDF, Photo to Scanned PDF, Phone Camera to PC | Canvas homography with manual corners; jscanify + OpenCV.js for auto edges; pdf-lib | Heavy | High | Download: ~9 MB opencv.js (auto edge mode only). Phone-to-PC bridge mode is peer-to-peer and needs a signaling server; every other mode stays on the device. |
| OCR PDF | Add a hidden text layer to scanned PDFs so they can be searched and copied.<br>*Also as:* Make PDF Searchable | tesseract.js 7 built-in PDF output per pdfjs-rendered page, merged with pdf-lib | Heavy | High | Download: ~3 MB wasm + 3-11 MB per language. Seconds per page; self-host worker, core and language files, or jsDelivr sees every visitor's IP. |

**Security**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Protect PDF<br>*upgrades Protect PDF, done* | Encrypt PDFs with AES-256 behind a password, with optional print, copy and edit restrictions. | qpdf compiled to WebAssembly (`@neslinesli93/qpdf-wasm`), `--encrypt --bits=256` | Medium | High | **Built on 8 December 2026.** Download: 1.3 MB wasm, on first use. Passwords over 127 bytes are refused because qpdf produces an unopenable file for them. |
| Unlock PDF<br>*upgrades Unlock PDF, done* | Remove a known password or printing and copying restrictions from a PDF. | qpdf compiled to WebAssembly, `--decrypt` | Medium | High | **Built on 8 December 2026.** Shares the Protect PDF engine. The user must know the password; no cracking. |
| Redact PDF | Permanently black out text and images so they cannot be recovered or copied. | pdfjs render + text-search boxes; redacted pages rasterized and rebuilt with pdf-lib | Medium | High | Redacted pages become images and lose selectable text; vector-preserving redaction needs AGPL MuPDF. |
| Sanitize PDF | Strip metadata, JavaScript, attachments, comments, links and hidden layers before sharing.<br>*Also as:* Remove PDF Annotations and Comments | pdf-lib low-level catalog edits (Info, XMP, JavaScript, OpenAction, EmbeddedFiles, Annots) | Medium | Low | Offer a paranoid mode that rasterizes every page. |
| Digital Certificate Signing | Apply a cryptographic signature to a PDF using your own PFX/P12 certificate file. | @signpdf/signpdf + signer-p12 + placeholder-pdf-lib in a worker; pkijs + WebCrypto fallback | Heavy | Low | Download: ~0.3 MB. Browsers: Browser use unproven (Node library). Licence: node-forge dual BSD-3-Clause/GPL-2.0: take BSD. Basic PAdES only, no timestamp or LTV (those need a proxy); browser bundling is unproven. |

**Optimize & Repair**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Compress PDF<br>*upgrades Compress PDF* | Shrink PDFs by downsampling and re-encoding embedded images, with target-size presets.<br>*Also as:* Compress PDF to 100 KB, Compress PDF to 200 KB, Compress PDF to 500 KB | pdf-lib image XObject walk + canvas JPEG re-encode; pdfjs raster mode; optional qpdf-wasm | Medium | High | Download: ~1.3 MB wasm if qpdf added. Ghostscript-grade compression needs AGPL WASM, so results on vector-heavy files will be weaker. |
| Repair PDF | Recover damaged or truncated PDFs by rebuilding their structure; also linearize for fast web view.<br>*Also as:* Repair PDF, Linearize PDF | A qpdf WebAssembly build with recovery working, or a pdf-lib / pdfjs re-save | Medium | Med | The `@neslinesli93/qpdf-wasm` build used for Protect and Unlock does **not** repair: tested on 8 December 2026, it rejects files that desktop qpdf recovers. Needs a different build or approach. |

**Organize**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Split PDF<br>*upgrades Split PDF* | Split automatically by bookmarks, file-size target, every N pages, or odd and even pages.<br>*Also as:* Split PDF by Bookmarks, Split PDF by Size, Split PDF Every N Pages | pdfjs getOutline + pdf-lib copyPages + jszip (all existing) | Quick | Med | — |
| Merge PDF<br>*upgrades Merge PDF* | Combine PDFs, images, Word and text files into one PDF in a chosen order. | Chain existing converters (image to PDF, docx-preview + html2canvas-pro), then pdf-lib copyPages | Quick | Med | — |
| N-Up, Booklet and Poster PDF | Put several pages on one sheet, impose booklets, split double-page scans, or tile posters.<br>*Also as:* N-Up PDF, PDF Booklet Maker, Split Double-Page Scans, PDF Poster Tiling | pdf-lib embedPages grid layouts, booklet page-order math, per-copy CropBox | Quick | Med | Links, annotations and form fields do not survive embedPage. |
| Organize PDF<br>*upgrades Rotate Pages* | Reorder, delete, extract, duplicate, rotate, reverse or interleave pages by thumbnail; remove blank pages.<br>*Also as:* Delete PDF Pages, Extract PDF Pages, Rearrange PDF Pages, Reverse PDF Pages, Alternate and Mix PDFs, Remove Blank Pages | pdfjs-dist thumbnails + pdf-lib copyPages/removePage; @dnd-kit or native drag | Medium | High | Virtualize thumbnails for big files; blank-page detection is a threshold, so confirm before deleting. |
| Crop and Resize PDF Pages | Trim margins or crop to an area; change page size, scale content or add margins.<br>*Also as:* Crop PDF, Resize PDF to A4, Add Margins to PDF | pdfjs preview + pdf-lib setCropBox/setMediaBox and embedPages scaling | Medium | Med | Crop hides content rather than deleting it; resizing drops links, annotations and form fields. |

**Edit & Sign**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Watermark PDF<br>*upgrades Page Numbers* | Add text or image watermarks and stamps such as Draft or Confidential across pages.<br>*Also as:* Watermark PDF, Stamp PDF | pdf-lib drawText/drawImage with opacity, rotation and tiling; pdfjs live preview | Quick | High | Overlay watermarks can be removed in editors; offer a flatten-to-image option for stronger marks. |
| Sign PDF<br>*upgrades Edit PDF* | Draw, type or upload a signature, initials and date; place them and save. | Canvas pointer events or signature_pad; IndexedDB saved signatures; pdf-lib embedPng | Quick | High | Visual signature only, not a cryptographic one. |
| Signature Maker | Draw or type a signature, or lift one from a photo, as transparent PNG or SVG.<br>*Also as:* Draw Signature, Extract Signature from Photo | Canvas pointer events (signature_pad optional); luminance threshold to alpha for photos | Quick | High | — |
| Header, Footer and Bates Numbering<br>*upgrades Page Numbers* | Stamp headers, footers, dates or legal Bates numbers on every page, across many files.<br>*Also as:* Add Header and Footer to PDF, Bates Numbering | pdf-lib drawText, extending the existing Page Numbers tool; jszip for batches | Quick | Med | — |
| Make PDF Look Scanned | Give a PDF a scanned look with slight tilt, grain and grey tone. | pdfjs render to canvas, add noise/rotation/contrast, rebuild with pdf-lib | Quick | Med | Output is image-only, so text is not selectable and files grow. |
| PDF Attachments | Embed files inside a PDF or extract existing attachments. | pdf-lib attach(); pdfjs getAttachments() to extract | Quick | Low | — |
| Fill and Flatten PDF | Fill interactive form fields, then flatten fields and annotations so they cannot be edited.<br>*Also as:* Fill PDF Form, Flatten PDF | pdfjs AnnotationLayer or pdf-lib getForm() setters; form.flatten() (@cantoo fork handles orphans) | Medium | High | XFA (LiveCycle) forms are only partly supported; send non-fillable PDFs to the editor. |
| Grayscale and Invert PDF | Convert colour PDFs to black-and-white or inverted colours to save ink.<br>*Also as:* Grayscale PDF, Invert PDF Colours | pdfjs render to canvas, grayscale/invert filter, pdf-lib rebuild | Medium | Med | Raster output loses selectable text; vector-preserving grayscale needs AGPL Ghostscript. |
| PDF Bookmarks Editor | Add, edit or auto-generate a clickable table of contents (bookmarks). | pdfjs getOutline to read; hand-rolled pdf-lib low-level Outlines tree to write | Medium | Low | pdf-lib has no outline API and the helper library is stale, so writing is hand-rolled. |
| PDF Form Creator | Add fillable text fields, checkboxes and dropdowns to any PDF. | pdf-lib form.createTextField/createCheckBox/createDropdown; drag-to-place over pdfjs preview | Heavy | Low | Large build; reuse the existing editor's canvas and placement code. |

**Convert from PDF**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| PDF to Long Image<br>*upgrades PDF to Image* | Stitch all pages into one tall scrolling image for chats and social posts. | pdfjs render + canvas/OffscreenCanvas stitching; PNG, JPEG or WebP export | Quick | Med | Browsers cap canvas size, so long documents must be split or downscaled. |
| PDF to Text, Markdown and HTML | Extract PDF text as TXT, Markdown or HTML with headings and lists.<br>*Also as:* PDF to Text, PDF to Markdown, PDF to HTML | pdfjs getTextContent with line, font-size and indent heuristics | Medium | Med | Tables and multi-column layouts are lossy; scanned PDFs have no text and need OCR first. |
| Extract Images from PDF | Pull out every embedded image at original resolution as a ZIP. | pdf-lib XObject stream dump for JPEG; pdfjs decode for other filters; jszip | Medium | Med | Only JPEG streams export losslessly; Flate, JBIG2 and CCITT images are decoded to PNG. |
| PDF to PowerPoint | Turn each PDF page into a PowerPoint slide. | pdfjs page render to image, one per slide with pptxgenjs (MIT) | Medium | Med | Download: ~0.27 MB. Slides are page images, not editable layouts; pptxgenjs last released 2025-06. |
| PDF to Excel and CSV | Detect tables in PDFs and export them to XLSX or CSV.<br>*Also as:* PDF to Excel, PDF to CSV | pdfjs text coordinates + row/column clustering; write-excel-file (MIT) for XLSX | Heavy | High | Heuristic: fine on aligned text tables, poor on scans and merged cells. |

**Convert to PDF**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Text, Markdown and HTML to PDF | Convert pasted or uploaded HTML, Markdown or plain text into a clean PDF.<br>*Also as:* HTML to PDF, Markdown to PDF, Text to PDF | marked + DOMPurify in sandboxed iframe, print or html2canvas-pro; pdf-lib drawText for text | Quick | Med | Download: ~0.16 MB. Cannot fetch live URLs; the print route needs the user to pick Save as PDF and is weaker on mobile. |
| ID Card to PDF | Place the front and back of an ID card on one A4 page. | Canvas crop/rotate + pdf-lib layout at real card dimensions | Quick | Med | — |

**Inspect & Compare**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| PDF Inspector and Page Counter<br>*upgrades PDF Metadata* | Show page count, sizes, fonts, word count, version, encryption and image resolution, in batches.<br>*Also as:* PDF Page Counter | pdfjs getMetadata/getTextContent + pdf-lib object inspection | Quick | Low | — |
| Compare PDFs | Show text and visual differences between two PDF versions side by side. | pdfjs text + jsdiff for text; pdfjs render + pixelmatch for visual overlay | Medium | Med | Aligning pages after insertions is hard; start with page-by-page comparison. |

### Image & Photo

25 tools. Format coverage (HEIC, AVIF, RAW, SVG) and the small single-purpose tools people search for by name.

**Convert**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| HEIC Converter | Convert iPhone HEIC/HEIF photos to JPG, PNG or PDF, in bulk.<br>*Also as:* HEIC to JPG, HEIC to PNG, HEIC to PDF, HEIF to JPG | libheif-js wasm build with heic-decode in a worker; native decode on Safari | Medium | High | Download: ~1.4 MB wasm + ~90 KB JS. Licence: LGPL-3.0 (libheif-js): load unmodified as a separate file, ship notice. No permissive HEIC decoder exists; software HEVC decoding also carries patent risk that no copyright licence removes. |
| Advanced Image Converter<br>*upgrades Convert Format* | Adds AVIF, JPEG XL, multi-page TIFF and ICO to the existing image converter.<br>*Also as:* JPG to AVIF, AVIF to JPG, TIFF to JPG, TIFF to PDF, PNG to ICO, ICO to PNG | jSquash single-thread AVIF/JXL codecs, utif2 for TIFF, hand-written ICO reader/writer | Medium | High | Download: Per format: AVIF ~3.4 MB encoder, 1.1 MB decoder; JXL ~1.3 MB + 0.8 MB; TIFF ~90 KB. Use single-thread codec builds only; multi-thread builds need cross-origin isolation, which ad pages cannot have. jSquash last published mid-2025. |
| SVG Tools | Convert SVG to PNG/JPG, trace images into SVG and shrink SVG files.<br>*Also as:* SVG to PNG, SVG to JPG, PNG to SVG, JPG to SVG, SVG Optimizer | Canvas for rasterising, imagetracerjs or vectortracer for tracing, svgo for optimising | Medium | High | Download: svgo ~770 KB JS (lazy); tracer ~40-120 KB. Avoid potrace and esm-potrace-wasm (GPL-2.0). External fonts and remote images inside SVGs will not rasterise. |
| Camera RAW to JPG Converter | Convert CR2, CR3, NEF, ARW, DNG and RAF raw photos to JPG or PNG.<br>*Also as:* RAW to JPG, CR2 to JPG, NEF to JPG, ARW to JPG, DNG to JPG | Embedded JPEG preview extraction first; flashraw non-threaded wasm for full decode | Medium | Med | Download: ~4.5 MB wasm (~0.9 MB brotli). flashraw is a young 0.x library; avoid libraw-wasm, whose ISC label hides an LGPL LibRaw binary. |
| PSD Viewer & Converter | Open Photoshop PSD files, preview layers and export PNG, JPG or single layers.<br>*Also as:* PSD Viewer, PSD to PNG, PSD to JPG | ag-psd reading composite and layer bitmaps to canvas | Medium | Med | Download: ~1 MB JS (lazy chunk). Shows the saved composite; layer effects and smart objects are not re-rendered. Avoid psd.js (unlicensed). |
| Legacy Image Format Converter<br>*upgrades Convert Format* | Convert rare formats such as TGA, PNM, PCX, HDR and JP2 to JPG, PNG or WebP.<br>*Also as:* TGA to PNG, HDR to JPG, JP2 to JPG, PNM to PNG | Hand-written JS decoders for TGA, PNM, PCX, HDR; single-codec wasm for JP2 | Heavy | Low | Download: Small JS; 15.5 MB wasm only if DDS/EXR are added. Licence: DDS/EXR need magick-wasm with statically linked LGPL parts; ship its NOTICE. Verification advised deferring: low demand, and DDS/EXR support needs a 15.5 MB LGPL-linked magick-wasm; wasm-vips is no clean alternative. |

**Optimise**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Image DPI Changer | Set 72, 150 or 300 DPI on JPG or PNG without re-encoding pixels.<br>*Also as:* Convert Image to 300 DPI | Native byte patch of JFIF density or PNG pHYs chunk | Quick | Med | — |
| Image Compressor with Target Size<br>*upgrades Compress Image* | Better JPG, PNG and WebP compression with quality preview and an exact target-KB mode.<br>*Also as:* Compress Image to 20 KB, Compress Image to 50 KB, Compress Image to 100 KB, Compress Image to 200 KB, Compress JPEG, Compress PNG | jSquash MozJPEG, OxiPNG and WebP codecs in workers; canvas binary search for target size | Medium | High | Download: ~0.2-0.35 MB wasm per codec. Lossy-PNG libimagequant ports are GPL-3.0, so avoid them. Safari cannot encode WebP from canvas. |

**Metadata & Privacy**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| EXIF Viewer & Remover | See camera, date and GPS metadata in photos and strip it before sharing, in bulk.<br>*Also as:* EXIF Viewer, Remove EXIF Data, Remove GPS Location from Photo, Photo Metadata Viewer | ExifReader or exifr to read; lossless JPEG segment stripping in plain JS | Medium | High | Download: ~30-75 KB (exifr) or ~160 KB (ExifReader). exifr is MIT but unreleased since 2021; ExifReader is maintained (MPL-2.0). Prefer segment stripping over canvas re-encoding. |
| Blur, Pixelate & Redact Image | Hide faces, plates or text with blur, pixelation or solid black boxes.<br>*Also as:* Blur Face in Photo, Pixelate Image, Censor Photo, Redact Image | Canvas region mosaic, blur and opaque fill; optional MediaPipe face detector | Medium | High | Download: None; optional face detection ~15 MB wasm plus model. Use solid fill for text; blurred or pixelated text can be recovered. Optional face detection is a ~15 MB download. Optional auto face detection downloads a small model on first use. |

**Layout & Compose**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Image Splitter | Cut an image into rows and columns, Instagram grid tiles or carousel slides.<br>*Also as:* Instagram Grid Maker, Split Image into Tiles, Instagram Carousel Splitter | Canvas slicing with existing jszip download | Quick | High | — |
| Collage & Combine Images | Arrange photos into grid collages or join them side by side or stacked.<br>*Also as:* Photo Collage Maker, Combine Images Side by Side, Merge Images Vertically, Stitch Screenshots | Canvas layout templates with drag reorder and per-cell pan/zoom | Medium | High | Very long stitched images can exceed canvas size limits, especially on mobile Safari. |
| Sprite Sheet Packer & Splitter | Pack icons into a sprite sheet with CSS/JSON, or slice a sheet apart. | Canvas with shelf or maxrects bin packing; existing jszip export | Medium | Low | — |

**Edit**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Circle Crop, Round Corners & Borders | Make circular profile pictures, round image corners, or add coloured borders and padding.<br>*Also as:* Circle Crop Image, Round Image Corners, Add Border to Image | Canvas clip paths and compositing with transparent PNG export | Quick | High | — |
| Make Colour Transparent | Make a solid colour or clicked region transparent, with adjustable tolerance.<br>*Also as:* Remove White Background, Make Logo Transparent | Canvas getImageData flood fill and colour-distance threshold with feathering | Quick | High | Works for flat colours and logos only; it is not AI background removal. |

**Resize & Presets**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Social Media Image Resizer<br>*upgrades Resize Image* | One-click sizes for Instagram, YouTube thumbnails, LinkedIn, X, Facebook and WhatsApp profile pictures.<br>*Also as:* Resize for Instagram, YouTube Thumbnail Resizer, Resize for LinkedIn, Resize for Facebook, Resize for X, WhatsApp DP Resizer | Preset table with canvas cover, contain or blur-fill; optional smartcrop | Quick | High | Platform sizes go stale; keep presets in one dated data file. |
| Sticker Maker | Export 512px transparent WebP or PNG stickers under WhatsApp, Telegram and Discord size limits.<br>*Also as:* WhatsApp Sticker Maker, Telegram Sticker Maker, Discord Sticker Maker | Canvas fit-to-512 and WebP encode with a size loop | Quick | Med | Browsers: Safari needs a WebP encode fallback. Static stickers only; animated stickers need an animated-WebP encoder. |
| ID & Exam Photo Maker | Crop photos and signatures to passport, visa or exam-form specs: pixels, KB and DPI.<br>*Also as:* Passport Photo Maker, Visa Photo Maker, Signature Resizer, Exam Form Photo Resizer | Canvas crop guides, preset table, target-KB search, DPI header rewrite; pdf-lib print sheet | Medium | High | State clearly that official acceptance is not guaranteed; country and exam presets need upkeep. |

**Compare & Organise**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Image Compare | Compare two images with a before/after slider, overlay or highlighted pixel differences.<br>*Also as:* Image Diff | CSS clip slider plus pixelmatch for the diff mask | Medium | Med | — |
| Duplicate Photo Finder | Scan a folder of photos and group exact and near-duplicate images. | WebCrypto SHA-256 for exact matches; canvas dHash for similar images | Medium | Med | Browsers: Folder picker Chromium only; multi-file input elsewhere. A web page cannot delete duplicates on disk; export a report or a ZIP of keepers. |

**Animation**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Motion Photo Extractor | Split Android motion photos into a still image and an MP4 clip. | Native byte scan for the embedded MP4 in the JPEG/HEIC container | Quick | Low | iPhone Live Photos are already two files (HEIC + MOV), so only Android motion photos apply. |

**Effects**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Image to ASCII Art | Turn a picture into ASCII or Unicode text art to copy or save. | Canvas luminance sampling mapped to a character ramp | Quick | Med | — |
| Date & GPS Stamp on Photos | Burn capture date, time or location text onto photos, singly or in bulk.<br>*Also as:* Add Date Stamp to Photo, Add Timestamp to Photo | Small native JPEG EXIF reader, canvas text, existing jszip for bulk | Quick | Med | — |
| Pixel Art & Dither Converter | Reduce colours with Floyd-Steinberg or ordered dithering, posterising and retro palettes.<br>*Also as:* Image to Pixel Art, Dither Image, Posterize Image | Canvas pixel loops; optional image-q for palette quantisation | Quick | Low | Avoid ditherjs (CC-BY-SA-4.0); image-q was last published in 2022. |
| Photo to Sketch & Cartoon<br>*upgrades Filters & Adjust* | Turn photos into pencil sketches, cartoons or oil-painting style images, without AI.<br>*Also as:* Photo to Sketch, Photo to Cartoon, Photo to Painting | Canvas/WebGL shaders: edge detection, colour-dodge blend, bilateral and Kuwahara filters | Medium | High | — |

### Video & GIF

24 tools. One shared engine (Mediabunny on WebCodecs) sits behind most of these, so the first tool is the expensive one and the rest are cheap.

**GIF & Frames**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Video Frame Extractor | Save single frames or every Nth frame of a video as zipped images.<br>*Also as:* Video Thumbnail Grabber, Video to JPG, Video to PNG Frames | Video seek plus canvas; existing JSZip; Mediabunny frame sinks for exact frames | Quick | Med | Browsers: Exact-frame mode needs WebCodecs. The canvas path needs no new library; exact-frame extraction needs WebCodecs and Mediabunny. |
| GIF Studio | Make GIFs from images, then crop, resize, change speed, reverse, compress or convert to APNG/WebP.<br>*Also as:* GIF Maker, GIF Compressor, GIF Resizer, Reverse GIF, GIF to APNG, GIF to WebP | gifenc or modern-gif, gifuct-js or ImageDecoder; UPNG.js and wasm-webp for APNG/WebP | Medium | High | Download: <100 KB JS; ~0.5 MB wasm for animated WebP. Avoid gifski-wasm (AGPL) and gifsicle-wasm-browser (GPL gifsicle inside an MIT label). wasm-webp is a young 0.1.0 release. |
| Video to GIF | Turn a video clip into an animated GIF with size and frame-rate control.<br>*Also as:* MP4 to GIF, MOV to GIF, WebM to GIF | Video element or Mediabunny for frames; gifenc (MIT) in a Worker | Medium | High | Avoid gifski-wasm (AGPL-3.0); gif.js is unmaintained. gifenc's last release was 2022 but it is stable. |
| GIF to Video | Convert animated GIFs into small MP4 or WebM video files.<br>*Also as:* GIF to MP4, GIF to WebM | Native ImageDecoder, gifuct-js (MIT) fallback; Mediabunny (MPL-2.0) encode | Medium | Med | Download: ~200 KB gzip JS. Browsers: WebCodecs needed for encoding; no Firefox Android. |

**Convert & Compress**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Video Converter | Convert videos between MP4, WebM, MOV and MKV, or extract the audio track.<br>*Also as:* Video to MP3, Extract Audio from Video, MOV to MP4, WebM to MP4, MKV to MP4, MP4 to WebM | Mediabunny (MPL-2.0) on WebCodecs; LAME encoder module for MP3 output | Medium | High | Download: ~200 KB gzip JS, +130 KB MP3 encoder. Browsers: WebCodecs needed; no Firefox Android; codecs vary by device. Licence: LGPL module (LAME) for MP3 output, load separately. Legacy AVI/WMV/FLV need an unbuilt custom libav.js (LGPL) decoder; show unsupported at first, never ship GPL ffmpeg core. |
| Video Compressor | Shrink a video by target size, bitrate, resolution or quality preset.<br>*Also as:* Compress Video to 8 MB, Compress Video to 10 MB, Compress Video to 16 MB, Compress Video to 25 MB, Compress Video for Email, Compress Video for Discord | Mediabunny (MPL-2.0) re-encode through WebCodecs | Medium | High | Download: ~200 KB gzip JS. Browsers: WebCodecs needed; no Firefox Android. Hardware encoders are fast but less efficient than x264; set expectations on quality per MB. |

**Edit**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Video Trimmer | Cut the start, end or a middle section out of a video.<br>*Also as:* Video Cutter, Trim MP4 | Mediabunny (MPL-2.0) trim; packet copy for instant keyframe cuts | Medium | High | Download: ~200 KB gzip JS. Browsers: WebCodecs needed for exact cuts; no Firefox Android. Frame-accurate cuts re-encode; the instant mode can only cut on keyframes. |
| Video Splitter | Cut a long video into equal parts or fixed-length chunks automatically.<br>*Also as:* Split Video into Equal Parts, Split Video by Duration | Mediabunny (MPL-2.0) stream-copy remux at keyframes; WebCodecs for exact cuts | Medium | High | Download: ~200 KB gzip JS. Browsers: Exact cuts need WebCodecs; keyframe cuts work everywhere. Stream-copy cuts land on keyframes; frame-accurate cuts need re-encoding. |
| Video Resizer | Resize or pad video to 9:16, 1:1 or 16:9 for social platforms.<br>*Also as:* Resize Video for Instagram Reels, Resize Video for TikTok, Resize Video for YouTube Shorts, Square Video Maker | Mediabunny (MPL-2.0) resize plus canvas letterbox or blurred-background fill | Medium | High | Download: ~200 KB gzip JS. Browsers: WebCodecs needed; no Firefox Android. Blurred-background fill runs a canvas filter on every frame. |
| Video Crop | Crop a video to a chosen region or aspect ratio. | Mediabunny (MPL-2.0) crop option; existing image-crop overlay for the UI | Medium | Med | Download: ~200 KB gzip JS. Browsers: WebCodecs needed; no Firefox Android. |
| Video Rotate & Flip | Rotate a video by 90, 180 or 270 degrees, or mirror it.<br>*Also as:* Rotate Video, Flip Video, Mirror Video | Mediabunny (MPL-2.0) rotation metadata or re-encode; canvas transform for flip | Medium | Med | Download: ~200 KB gzip JS. Browsers: Flip and real re-encode need WebCodecs; no Firefox Android. Metadata-only rotation is instant but some players ignore it. Small job once the Mediabunny engine exists. |
| Mute Video | Remove the audio track from a video instantly, without re-encoding.<br>*Also as:* Remove Audio from Video | Mediabunny (MPL-2.0) packet copy, dropping the audio track | Medium | Med | Download: ~200 KB gzip JS. Small job once the Mediabunny engine exists; pure remux, so multi-GB files finish in seconds. |
| Video Speed Changer | Speed up or slow down a video, keeping the audio pitch natural.<br>*Also as:* Speed Up Video, Slow Motion Video | Mediabunny (MPL-2.0) retiming; signalsmith-stretch (MIT) for audio time-stretch | Medium | Med | Download: ~250 KB gzip JS. Browsers: WebCodecs needed; no Firefox Android. Avoid soundtouchjs (LGPL-2.1) and rubberband-wasm (GPL) for the audio stretch. |
| Reverse Video | Play a clip backwards and export it, with reversed audio. | Mediabunny (MPL-2.0) GOP-by-GOP decode, OPFS spill, reverse re-encode | Medium | Med | Download: ~200 KB gzip JS. Browsers: WebCodecs needed; no Firefox Android. Memory hungry: cap clip length or resolution, especially on mobile. |
| Loop Video | Repeat a clip a set number of times into one longer file. | Mediabunny (MPL-2.0) packet copy with shifted timestamps | Medium | Low | Download: ~200 KB gzip JS. Small job once the Mediabunny engine exists. |

**Combine & Create**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Video Merger | Join several clips into one video in the order you choose.<br>*Also as:* Join Videos, Merge MP4 Files | Mediabunny (MPL-2.0) concat; canvas to normalise resolution and frame rate | Medium | High | Download: ~200 KB gzip JS. Browsers: WebCodecs needed; no Firefox Android. Mixed resolutions or frame rates force a full re-encode; only same-codec clips can be packet-copied. |
| Photo Slideshow Maker | Turn photos and optional music into an MP4 slideshow with transitions.<br>*Also as:* Images to Video, Photo to Video with Music | Canvas pan and fade transitions encoded with Mediabunny (MPL-2.0) | Medium | Med | Download: ~200 KB gzip JS. Browsers: WebCodecs needed; no Firefox Android; audio encode Safari 26+. |
| Mini Video Editor | Arrange clips, text, logos, subtitles and music on a simple timeline and export.<br>*Also as:* Add Watermark to Video, Add Text to Video, Burn Subtitles into Video, Add Music to Video, Replace Audio in Video, Add Logo to Video | Mediabunny (MPL-2.0) with per-frame canvas overlays; subsrt-ts (MIT) for captions | Heavy | High | Download: ~200 KB gzip JS; optional jassub ~2.1 MB wasm. Browsers: WebCodecs needed; no Firefox Android; audio encode Safari 26+. Licence: Optional jassub (LGPL) and FFmpeg AAC module (LGPL): skip or load separately. Do not use @diffusionstudio/core (watermarks output unless paid). Use native AAC or Opus, not the bundled FFmpeg AAC encoder. |

**Subtitles**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Subtitle Converter | Convert subtitle files between SRT, VTT, ASS, SBV and LRC formats.<br>*Also as:* SRT to VTT, VTT to SRT, ASS to SRT, SBV to SRT, LRC to SRT | subsrt-ts (MIT) parse and build; pure text | Quick | Med | — |
| Subtitle Sync Fixer | Shift or stretch subtitle timings to fix captions that are out of sync.<br>*Also as:* Subtitle Shifter, SRT Time Shift | subsrt-ts (MIT); offset or two-point resync; native video track preview | Quick | Med | Frame-rate drift needs the two-point sync; a plain offset will not fix it. |

**Effects**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Green Screen Remover | Replace a green or blue background with an image, video or transparency.<br>*Also as:* Chroma Key Video | WebCodecs decode, WebGL chroma-key shader, Mediabunny (MPL-2.0) mux | Heavy | Med | Download: ~200 KB gzip JS. Browsers: WebCodecs needed; no Firefox Android. Transparent output is limited to WebM with alpha in Chromium; other browsers get a composited background. |
| Video Blur & Pixelate | Draw boxes over faces, plates or screens and blur them across a clip.<br>*Also as:* Blur Faces in Video, Pixelate Video, Censor Video | WebCodecs frame pipeline, canvas blur with keyframed boxes, Mediabunny (MPL-2.0) mux | Heavy | Med | Download: ~200 KB gzip JS. Browsers: WebCodecs needed; no Firefox Android. Boxes are placed and keyframed by hand; automatic face tracking would be a later on-device AI add-on. |

**Inspect & Play**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Local Media Player | Play local video or audio with subtitles, speed control and frame stepping. | Native video and audio elements, WebVTT tracks, Media Session API | Quick | Med | Browsers: MKV, HEVC and AC-3 often fail to play. Codec support follows the browser; when a file will not play, offer a hand-off to the video converter. |
| Media Info | Show codec, bitrate, resolution, frame rate and track details of any media file. | mediainfo.js 0.3.9 (BSD-2-Clause, MediaInfoLib WASM), chunked reads | Medium | Med | Download: ~2.5 MB wasm. New 2.5 MB wasm dependency, so lazy-load it; gzip size was not measured. |

### Audio & Recording

24 tools. Mostly native Web Audio and MediaRecorder. MP3 export is the one part with a copyleft (LGPL) module.

**Convert & Edit**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Audio Tag Editor | View and edit title, artist, album and cover art of music files.<br>*Also as:* MP3 Tag Editor, ID3 Tag Editor, Add Cover Art to MP3 | mp3tag.js (MIT), or music-metadata plus browser-id3-writer (both MIT) | Quick | Med | Library choice was not independently verified. |
| Audio Converter | Convert audio between MP3, WAV, M4A, OGG, FLAC and Opus, with bitrate control.<br>*Also as:* WAV to MP3, MP3 to WAV, M4A to MP3, FLAC to MP3, OGG to MP3, Compress MP3 | Mediabunny (MPL-2.0) plus its MP3 (LAME) and FLAC (BSD) encoder modules | Medium | High | Download: ~200 KB gzip JS, +130 KB MP3 encoder. Browsers: WebCodecs audio encode: Chrome 94+, Firefox 130+, Safari 26+. Licence: LGPL module (LAME) for MP3 output, load separately. Skip lamejs forks and wasm-media-encoders: all stale and still LGPL despite any MIT label. |
| Audio Cutter & Joiner | Trim audio on a waveform, add fades, join tracks and export ringtones.<br>*Also as:* Audio Trimmer, MP3 Cutter, Audio Joiner, Ringtone Maker, iPhone Ringtone M4R | wavesurfer.js 8 Regions (BSD-3-Clause), OfflineAudioContext, Mediabunny (MPL-2.0) export | Medium | High | Download: ~200 KB gzip JS, +130 KB MP3 encoder. Browsers: M4R (AAC) export needs Chrome 94+, Firefox 130+ or Safari 26+. Licence: LGPL module (LAME) for MP3 export, load separately; skip the LGPL FFmpeg AAC fallback. Decoded audio is about 10 MB per stereo minute, so cap total duration; iPhone ringtones still need GarageBand or Finder to install. |
| Audio Mixer | Layer voice over music, set volumes, add fades and export one file. | OfflineAudioContext mix; native WAV writer; Mediabunny (MPL-2.0) for AAC/Opus | Medium | Med | Download: ~100-200 KB JS (estimate). Browsers: AAC/Opus export needs WebCodecs audio; WAV works everywhere. JS MP3 encoders are often LGPL; WAV and WebCodecs AAC/Opus export avoid the issue. |
| Silence Remover | Cut silent gaps out of recordings and lectures automatically. | RMS threshold scan in plain JS; optional Silero VAD (@ricky0123/vad-web, ISC) | Medium | Med | Download: Native; optional 2.3 MB VAD model plus ONNX runtime. Start with the threshold version; the optional VAD adds a model and ONNX runtime download. |

**Effects**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Volume Booster & Normaliser | Make quiet audio louder or normalise loudness, with fade in and out.<br>*Also as:* MP3 Volume Booster, Normalize Audio | OfflineAudioContext gain and limiter; loudness (LUFS) measured in plain JS | Quick | Med | Download: ~130 KB gzip if MP3 export. Licence: MP3 export needs LGPL module (LAME), load separately. |
| Equaliser & Bass Booster | Shape tone with EQ bands and presets, preview live, then export.<br>*Also as:* Bass Booster, Audio Equaliser | BiquadFilterNode chain rendered through OfflineAudioContext | Quick | Med | Download: ~130 KB gzip if MP3 export. Licence: MP3 export needs LGPL module (LAME), load separately. |
| Reverse Audio | Play any audio backwards and download the result. | decodeAudioData, reversed channel arrays, shared WAV/MP3 export | Quick | Low | Download: ~130 KB gzip if MP3 export. Licence: MP3 export needs LGPL module (LAME), load separately. |
| Slowed + Reverb & 8D Audio Maker | Apply slowed-reverb, 8D panning, nightcore or bass-boost presets to a song.<br>*Also as:* Slowed and Reverb Maker, 8D Audio Maker, Nightcore Maker | OfflineAudioContext playbackRate, ConvolverNode with generated impulse, automated PannerNode | Medium | High | Speed and EQ overlap the other audio tools, so share one engine with them. |
| Audio Speed & Pitch Changer | Change the tempo and key of audio independently of each other.<br>*Also as:* Pitch Shifter, Change Audio Speed, Transpose Song Key | signalsmith-stretch 1.3.2 (MIT, WASM AudioWorklet) | Medium | Med | Avoid soundtouchjs (LGPL-2.1), rubberband-wasm (GPL) and pitchfinder (GPL-3). |
| Voice Changer | Apply robot, chipmunk, deep or echo effects to a recording or live microphone. | Web Audio effects graph plus signalsmith-stretch (MIT) pitch shift | Medium | Med | Keep it clearly an effects toy, not voice cloning. |

**Analyse & Visualise**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| BPM Detector & Tap Tempo | Find the tempo of a song file, or tap it out.<br>*Also as:* BPM Finder, Tap Tempo | web-audio-beat-detector (MIT); realtime-bpm-analyzer (Apache-2.0) for live input | Quick | Med | Avoid essentia.js (AGPL-3.0) despite its richer key and BPM algorithms. |
| Sound Level Meter & Spectrum Analyser | Show approximate loudness and a live frequency spectrum from the microphone.<br>*Also as:* Sound Level Meter, Live Spectrum Analyser | getUserMedia plus Web Audio AnalyserNode drawn on canvas | Quick | Med | Readings are uncalibrated relative levels; label them approximate. |
| Waveform & Spectrogram Image Maker | Render a song as a waveform or spectrogram image in PNG or SVG.<br>*Also as:* Audio Waveform Image, Spectrogram Generator | decodeAudioData peaks on canvas; wavesurfer.js Spectrogram plugin (BSD-3-Clause) | Quick | Low | Avoid audiomotion-analyzer (AGPL-3.0) for the visuals. |
| Audiogram Video Maker | Turn a podcast clip into a waveform video with cover image for social media. | Canvas waveform animation encoded with Mediabunny (MPL-2.0) | Medium | Med | Download: ~200 KB gzip JS. Browsers: WebCodecs needed; no Firefox Android; audio encode Safari 26+. |

**Music Practice & Generators**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Metronome | Accurate click track with tempo, time signature and tap tempo. | Web Audio lookahead scheduler with OscillatorNode clicks; Wake Lock | Quick | High | Schedule clicks on the audio clock, not setInterval alone, or timing drifts. |
| Instrument Tuner | Tune a guitar, ukulele or violin using the microphone.<br>*Also as:* Guitar Tuner, Ukulele Tuner, Violin Tuner, Chromatic Tuner | getUserMedia, AnalyserNode and pitchy (MIT, McLeod pitch method) | Quick | High | Turn off echo cancellation and noise suppression or pitch detection suffers. |
| Tone & Noise Generator | Play pure tones, sweeps, or white, pink and brown noise with a timer.<br>*Also as:* Tone Generator, White Noise Generator, Pink Noise Generator, Brown Noise Generator, Binaural Beats Generator | OscillatorNode, generated noise buffers and BiquadFilter; all native Web Audio | Quick | High | Add a volume-safety warning; high tones at full volume can hurt. |
| Virtual Piano & Drum Pads | Play piano or drum pads with keyboard, touch or a MIDI controller.<br>*Also as:* Virtual Piano, Online Drum Pads | Tone.js 15 (MIT) synths and samplers; Web MIDI API | Medium | Med | Download: ~100 KB gzip JS, +1-10 MB samples if used. Browsers: Web MIDI in Chromium and Firefox, not Safari. Sample-pack licences must be checked per pack; synthesised sounds avoid the question. |

**Record & Capture**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Voice Recorder | Record microphone audio and save it as MP3, WAV or M4A.<br>*Also as:* MP3 Voice Recorder, Microphone Recorder | getUserMedia plus MediaRecorder, or AudioWorklet PCM capture to WAV | Quick | High | Download: ~130 KB gzip if MP3 export. Licence: LGPL module (LAME) for MP3 export, load separately. Recorded container differs per browser (WebM/Opus or MP4/AAC); MP3 needs the separate encoder. |
| Screenshot Capture | Grab a still of a screen, window or tab and annotate it. | getDisplayMedia single frame to canvas; existing annotate tool | Quick | Med | Browsers: Desktop browsers only. Cannot capture full scrolling pages of other sites; that needs a browser extension. |
| Webcam Photo Booth | Take webcam photos with countdown, filters and photo strips. | getUserMedia frame to canvas with existing filter tools | Quick | Med | — |
| Teleprompter | Scrolling script with speed, mirror and font controls, plus optional camera recording. | requestAnimationFrame scroll, CSS mirror, optional MediaRecorder, Wake Lock | Quick | Med | — |
| Screen Recorder | Record screen, window or tab, with optional webcam bubble and microphone, or webcam alone.<br>*Also as:* Screen Recorder with Webcam, Webcam Recorder, Record Screen with Audio | getDisplayMedia, getUserMedia, canvas composite, MediaRecorder; Mediabunny (MPL-2.0) remux to MP4 | Medium | High | Download: Native; optional ~200 KB gzip for MP4 remux. Browsers: Screen capture desktop only; tab/system audio Chromium only. Write long recordings to disk incrementally or the tab runs out of memory; background tabs throttle canvas compositing. |

### Documents & Data

24 tools. Word, Excel, PowerPoint, e-books, CSV and JSON. The high-fidelity office conversions are the heaviest items in the whole catalogue.

**Office**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Compress Word, PowerPoint and Excel | Shrink DOCX, PPTX and XLSX files by recompressing embedded images and media.<br>*Also as:* Compress Word, Compress PowerPoint, Compress Excel | jszip unpack OOXML; canvas/OffscreenCanvas downscale and re-encode images; rezip | Medium | High | EMF and WMF images are left untouched. |
| Office File Viewer | Open and read Word, Excel, PowerPoint and ODT files without installing Office.<br>*Also as:* DOCX Viewer, XLSX Viewer, PPTX Viewer, ODT Viewer | docx-preview (existing) + SheetJS grid + pptxviewjs canvas + odf-kit ODT-to-HTML | Medium | Med | Download: ~0.7-1.6 MB, lazy per format. View-only; pptxviewjs and odf-kit are young libraries, so test fidelity. Install SheetJS from the vendor tarball, not npm. |
| Word, Markdown and HTML Converter | Convert Word documents to HTML, Markdown or text, and Markdown or HTML to Word.<br>*Also as:* DOCX to Markdown, DOCX to HTML, DOCX to TXT, Markdown to Word, HTML to Word | mammoth + turndown for DOCX out; marked tokens into existing docx library | Medium | Med | Download: ~0.5 MB. mammoth ignores visual styling by design; tables and nested lists need care going to Word. Share one conversion module with Markdown Editor. |
| Office File Converter | Convert PowerPoint, Excel, CSV, ODT and RTF files to PDF, and ODT or RTF to Word.<br>*Also as:* PowerPoint to PDF, Excel to PDF, CSV to PDF, ODT to PDF, ODT to Word, RTF to PDF | pptxviewjs; SheetJS CE + jsPDF-autotable; odf-kit; rtf.js; pdf-lib (one per format, lazy) | Heavy | High | Download: ~0.7-2 MB per format, lazy. Slides become images and need bundled fonts; spreadsheets lose charts; pptxviewjs and rtf.js carry maintenance risk. Install SheetJS from the vendor tarball, not npm. |
| High-Fidelity Office Converter | High-fidelity DOC, XLS, PPT, ODT and RTF to PDF and between office formats.<br>*Also as:* DOC to PDF, XLS to PDF, PPT to PDF | LibreOffice WASM via zetajs (MIT) + ZetaOffice, or @matbee/libreoffice-converter | Heavy | High | Download: ~240 MB first download, fonts extra. Browsers: Needs cross-origin isolation; desktop only. Licence: MPL-2.0 claimed, no LICENSE file; ZetaOffice binary licence unpublished. About 240 MB first download; needs an ad-free cross-origin-isolated page and desktop memory. Build last. Needs cross-origin isolation, so it must live on an ad-free page of its own. |
| Rich-Text Document Editor | Write formatted documents in the browser and export DOCX, PDF, HTML or Markdown. | Tiptap/ProseMirror (MIT); export via existing docx and pdf-lib; IndexedDB autosave | Heavy | High | Download: ~150-250 KB gz. Not full Word fidelity; position as a clean writer, not a round-trip DOCX editor. |
| Merge and Split Word Documents | Combine several DOCX files into one, or split one at headings or section breaks.<br>*Also as:* Merge Word Documents, Split Word Document | Custom OOXML merge on jszip: append bodies, remap styles, numbering, relationships | Heavy | High | Style and numbering collisions are hard; page-accurate splitting is not feasible; docx-merger is unmaintained. |

**Spreadsheets & Data**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Remove Excel Sheet Protection | Strip worksheet and workbook edit-protection from your own XLSX files. | jszip + DOMParser: delete sheetProtection and workbookProtection nodes, rezip | Quick | High | Does not open password-to-open (encrypted) workbooks; show an 'only for files you own' notice. |
| Table Generator and Converter | Edit or paste a table; export Markdown, HTML, LaTeX or SQL INSERT statements.<br>*Also as:* Markdown Table Generator, HTML Table Generator, LaTeX Table Generator, CSV to SQL | PapaParse input + native string templating | Quick | Med | — |
| CSV, Excel and JSON Converter | Convert between CSV, XLSX, XLS, ODS, JSON and XML with sheet, delimiter and encoding options.<br>*Also as:* JSON to CSV, CSV to JSON, CSV to Excel, Excel to CSV, XLS to XLSX, ODS to Excel | PapaParse; read-excel-file/write-excel-file (MIT); SheetJS CE vendor tarball for XLS and ODS | Medium | High | Download: ~0.3 MB gz SheetJS (lazy). Never install npm 'xlsx' (frozen 2022, known CVE); use the cdn.sheetjs.com tarball committed to the repo. |
| Spreadsheet Merge, Split, Dedupe and Compare | Merge files or sheets, split by rows or column, remove duplicates, diff two sheets.<br>*Also as:* Merge Excel Files, Split CSV, Remove Duplicate Rows, Compare Excel Sheets | PapaParse for CSV; SheetJS CE vendor tarball for XLSX; Web Worker | Medium | High | Download: ~0.3-0.9 MB SheetJS (lazy). Do not use npm 'xlsx'; get SheetJS from its vendor, or ship CSV-only first. |
| Chart Maker | Paste or upload data and build bar, line, pie or scatter charts; export an image. | Chart.js + PapaParse; canvas.toBlob for export | Medium | Med | — |
| SQLite Database Viewer | Open SQLite database files, browse tables, run queries and export CSV. | sql.js (SQLite WASM) in a Web Worker; shared with Query CSV with SQL | Medium | Med | Download: ~0.7 MB wasm. File loads fully into memory, so cap the size. |
| Large File Viewer | Open multi-gigabyte logs, CSV or JSON Lines without loading them into memory.<br>*Also as:* Log File Viewer, Large CSV Viewer, JSON Lines Viewer | File.slice + worker line-offset index + virtualised rows; PapaParse streaming | Medium | Med | One huge pretty-printed JSON document still needs a full parse. |
| vCard Contacts Converter | Convert VCF contacts to CSV or Excel and back; split, merge and de-duplicate.<br>*Also as:* VCF to CSV, CSV to VCF, VCF to Excel | Own vCard 2.1/3.0/4.0 parser; PapaParse for CSV | Medium | Med | Must handle quoted-printable and folded lines from old Android exports. |
| Query CSV with SQL | Run SQL queries on CSV, JSON or SQLite files locally. | sql.js (SQLite WASM, MIT); DuckDB-Wasm as a later heavier option | Medium | Low | Download: ~0.7 MB wasm. sql.js loads the whole database into memory; DuckDB-Wasm is 34-39 MB, so pin a version if added. |
| CSV and Excel Viewer and Editor | Open large CSV or Excel files; sort, filter, search, edit cells and export. | PapaParse + SheetJS CE + @tanstack/react-table with virtualisation | Heavy | Med | Download: ~0.3 MB gz SheetJS when needed. Avoid Handsontable (non-commercial free licence); share one virtualised grid with Large File Viewer. Install SheetJS from the vendor tarball, not npm. |

**E-books & Comics**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| CBZ and PDF Comic Converter | Convert CBZ comic archives to PDF and PDF pages back to CBZ.<br>*Also as:* CBZ to PDF, PDF to CBZ | jszip + pdf-lib image embed; pdfjs render for PDF to CBZ | Quick | Low | CBZ only: CBR needs unrar code under RARLAB's restricted terms. |
| E-book Converter | Convert EPUB to PDF, documents to EPUB, and DRM-free MOBI or AZW3 to EPUB.<br>*Also as:* EPUB to PDF, DOCX to EPUB, Markdown to EPUB, TXT to EPUB, MOBI to EPUB, AZW3 to EPUB | jszip EPUB writer; mammoth/marked to XHTML; @lingo-reader/mobi-parser; print or html2canvas-pro + pdf-lib | Medium | High | Download: ~0.5 MB. DRM-protected books cannot be converted; MOBI conversion quality is unverified. |
| E-book Reader | Read EPUB, MOBI, AZW3, FB2 and CBZ books with themes, font size and saved progress.<br>*Also as:* EPUB Reader, MOBI Reader | foliate-js vendored from GitHub at a pinned commit; IndexedDB library | Medium | Med | Download: ~0.4 MB. foliate-js API is unstable and the npm copy is third-party; it needs a strict script-blocking CSP. |

**Viewers**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Email File Viewer | Open .eml and Outlook .msg files, read the message, save attachments, export as PDF.<br>*Also as:* EML Viewer, MSG Viewer, EML to PDF, MSG to PDF | postal-mime (MIT-0) for EML; @kenjiuno/msgreader (Apache-2.0) for MSG; print to PDF | Medium | Med | Download: ~150-300 KB. Render HTML bodies in a sandboxed iframe with remote images blocked, or tracking pixels phone home. |

**Generators**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Invoice and Receipt Generator | Fill a form with logo, line items and tax; download an invoice or receipt PDF.<br>*Also as:* Invoice Generator, Receipt Generator, Quote Generator, Purchase Order Generator | pdf-lib (existing) or pdfmake tables; localStorage for business profile and numbering | Medium | High | Download: ~0.9 MB + fonts if pdfmake is used. E-invoice formats (ZUGFeRD, XRechnung, Factur-X) are a separate, harder add-on. |
| Bulk Certificates and Mail Merge | Generate hundreds of personalised certificates or letters from a template and a spreadsheet.<br>*Also as:* Certificate Generator, Mail Merge to PDF, Word Mail Merge | PapaParse + pdf-lib text overlay + jszip; docxtemplater + pizzip for Word templates | Medium | Med | Download: ~0.1 MB. Licence: pizzip dual MIT/GPL-3.0: take MIT. |
| Resume and CV Builder | Fill a form, pick a template and download a polished resume as PDF or Word. | React form + pdfmake or @react-pdf/renderer; existing docx for Word; localStorage drafts | Heavy | High | Download: ~1.75 MB pdfmake + fonts. Effort is templates and ATS-friendly text layout, not the library. |

### AI (on-device)

15 tools. Models run in the browser after a one-time download. Every tool here is heavy, and the models must be self-hosted to keep the privacy promise.

**Image**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| AI Background Remover<br>*upgrades Remove Background* | Cut out people, products and objects with a real model; blur or replace the background.<br>*Also as:* Remove Background from Image, Blur Background, Change Background, Profile Photo Maker, Product Photo Background Remover | transformers.js with MODNet default; ormbg or BiRefNet-lite as WebGPU high-quality option | Heavy | High | Download: ~6 MB model + ~14-26 MB ORT wasm; high-quality models 42-109 MB. Browsers: WebGPU recommended. Self-host model and runtime files; slow without WebGPU. Avoid @imgly (AGPL) and RMBG (non-commercial) models. |
| Image to Text (OCR) | Extract editable text from photos, screenshots and scans in many languages.<br>*Also as:* Image to Text, Screenshot to Text, JPG to Text, Photo to Text, Image to Word | tesseract.js v7 with self-hosted core and language data | Heavy | High | Download: ~3 MB wasm + ~3-10 MB per language. Weak on handwriting. Defaults fetch engine and language data from jsDelivr, so self-host them. |
| AI Image Upscaler | Enlarge and sharpen low-resolution photos 2x or 4x.<br>*Also as:* Upscale Image 2x, Upscale Image 4x | UpscalerJS ESRGAN models on TensorFlow.js; Swin2SR x2 via transformers.js as alternative | Heavy | High | Download: ~4.5-12 MB model + ~1.4 MB TF.js. Browsers: GPU (WebGL or WebGPU) recommended. Slow without a GPU, so cap input size. TensorFlow.js last released 2024. Avoid GPL APISR models. Confirm the model licence on its model card before shipping. |
| AI Object Eraser | Brush over unwanted objects, people, text or blemishes and fill them in.<br>*Also as:* Remove Object from Photo, Remove People from Photo, Remove Text from Image, Blemish Remover | onnxruntime-web running MI-GAN on a crop around the brushed mask | Heavy | High | Download: ~28 MB model + ~14-26 MB ORT wasm. Browsers: WebGPU recommended. Do not copy code from GPL-3.0 inpaint-web. Self-host the model. LaMa at 198 MB is too large. |
| Smart Cutout | Click an object to get a precise mask for cutout, blur or erase.<br>*Also as:* Cut Out Object from Image | transformers.js with SlimSAM; MediaPipe InteractiveSegmenter as a lighter option | Heavy | Med | Download: ~13 MB model + ~14-26 MB ORT wasm. Browsers: WebGPU recommended. Self-host the weights. Most useful when its mask feeds the eraser, redact and background tools. |
| AI Image Caption Generator | Describe an image in a sentence for alt text or SEO.<br>*Also as:* Alt Text Generator, Image Caption Generator | transformers.js with Florence-2-base or SmolVLM-256M on WebGPU | Heavy | Med | Download: ~175-265 MB model + ~26 MB ORT wasm. Browsers: WebGPU only. Practical only on WebGPU desktops. Several model files exceed 100 MB, above some hosts' file limits. |
| AI Photo Colouriser | Add realistic colour to black-and-white photos.<br>*Also as:* Colourise Black and White Photo | onnxruntime-web running a DDColor ONNX export | Heavy | Med | Download: ~55-110 MB model + ~14-26 MB ORT wasm (est.). Browsers: WebGPU recommended. Licence: DDColor model licence unconfirmed (reported Apache-2.0). Model licence and size come from third-party pages; confirm on the model card before building. |
| Depth Map Generator | Estimate depth from one photo; export a depth map or animated parallax.<br>*Also as:* Depth Map Generator, 3D Parallax Photo | transformers.js with Depth Anything V2 Small; WebGL parallax preview | Heavy | Low | Download: ~18-47 MB model + ~14-26 MB ORT wasm. Browsers: WebGPU recommended. Only the Small model is Apache-2.0; Base and Large are non-commercial and must not ship. |

**Audio & Speech**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| AI Noise Remover | Remove background noise from voice recordings or a live microphone.<br>*Also as:* Remove Background Noise from Audio | RNNoise WASM (@shiguredo or @jitsi wrapper) in an AudioWorklet | Medium | Med | Download: ~1.8-4.6 MB. The jitsi wrapper has no licence field on npm; its repo is Apache-2.0. DeepFilterNet3 is a later upgrade. |
| Transcribe Audio & Video | Turn recordings into text or timed subtitles, with TXT, SRT and VTT export.<br>*Also as:* Audio to Text, Video to Text, Auto Subtitle Generator, Video to SRT, Video to VTT | transformers.js Whisper tiny/base in a Worker; Mediabunny audio extraction; subsrt-ts cues | Heavy | High | Download: ~39-73 MB model + ~14-26 MB ORT wasm. Browsers: WebGPU recommended. Licence: Whisper ONNX weight repos carry no licence tag; confirm before shipping. Tiny and base models make visible errors, so include a cue editor. Self-host the weights. |
| AI Vocal Remover | Remove vocals from a song, or split it into vocals, drums, bass and other.<br>*Also as:* Vocal Remover, Stem Splitter | Web Audio centre-channel cancellation first; HTDemucs ONNX on WebGPU as an experiment | Heavy | High | Download: ~172 MB model + ~26 MB ORT wasm (AI mode only). Browsers: WebGPU only for AI mode. Licence: Demucs ONNX weights have no licence tag (upstream Demucs is MIT). Highest-risk item: 172 MB model, WebGPU only, thinly maintained library. Ship the centre-cancel mode first. |

**Text & Language**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Summarise Text & PDF | Summarise long text or a PDF privately in the browser.<br>*Also as:* Summarise Text, Summarise PDF | Chrome Summarizer API; plain-JS extractive fallback; existing pdfjs-dist for PDF text | Medium | High | Browsers: Chrome/Edge 138+ desktop for AI mode. Summarizer API needs desktop Chrome, 22 GB free disk and strong hardware. Chat with PDF is deferred. |
| Offline Translator | Translate text or extracted PDF text between languages, with automatic language detection.<br>*Also as:* Translate Text, Translate PDF Text, Language Detector | Chrome Translator and Language Detector APIs; transformers.js OPUS-MT fallback for few pairs | Heavy | High | Download: native in Chrome/Edge; fallback ~108 MB per language pair + ORT wasm. Browsers: Chrome 138+/Edge 148+ desktop for native API. Licence: OPUS-MT ONNX mirror untagged; check each language pair. Native API is desktop Chrome and Edge only. Fallback costs about 108 MB per language pair; avoid NLLB (non-commercial). |
| Private AI Chat | Chat with a small language model running entirely on your own GPU. | WebLLM on WebGPU with a small instruction-tuned model | Heavy | High | Download: ~0.4-2.5 GB model (est.) + 6.5 MB JS. Browsers: WebGPU required. Licence: Model licence unverified; check each model card. Model licences vary and are unverified. Needs several GB of GPU memory; weak on phones. |
| AI Rewriter | Rephrase, shorten, expand or change the tone of text on your device.<br>*Also as:* Paraphraser, Tone Changer, Text Shortener, Text Expander | WebLLM with task prompts; Chrome Writer/Rewriter APIs as optional fast path | Heavy | High | Download: shares the ~0.4-2.5 GB local LLM download (est.). Browsers: WebGPU required. Licence: Model licence unverified; check each model card. Quality is below cloud paraphrasers; say so. Chrome Writer and Rewriter APIs are still in trials. |

### Files & Transfer

17 tools. Archives and file utilities are fully local. Device-to-device transfer is the one area that needs a small always-on service.

**Archives**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Archive Creator | Bundle files or folders into ZIP, TAR.GZ or 7z archives, with optional password protection.<br>*Also as:* Create ZIP File, Password Protect ZIP, Zip a Folder, Create TAR.GZ, Create 7z Archive, GZIP a File | JSZip (existing), zip.js for AES, client-zip streaming, nanotar plus native CompressionStream; 7z-wasm optional | Medium | High | Download: ~170 KB zip.js; 7z mode ~1.7 MB wasm. Licence: 7z mode only: LGPL + unRAR restriction (7z-wasm); load separately, publish both licence texts. JSZip cannot encrypt and holds archives in memory; use zip.js or client-zip above about 1 GB. Some OS unzippers reject AES. |
| Archive Extractor & Converter | Open ZIP, RAR, 7z, TAR and GZ archives, extract files, or convert them to ZIP.<br>*Also as:* Unzip Files, RAR Extractor, 7z Extractor, RAR to ZIP, 7z to ZIP, TAR.GZ Extractor | JSZip/zip.js for ZIP; libarchive.js worker for RAR/7z/TAR; native DecompressionStream for .gz | Medium | High | Download: ~1.1 MB wasm, lazy-loaded. libarchive.js unmaintained since January 2024; test encrypted RAR5/7z and bare .bz2 first. Entries are held in memory, so no multi-GB archives. |

**File Utilities**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| File Splitter & Joiner | Split a large file into fixed-size parts and join the parts back together.<br>*Also as:* Split File, Join Files | Native Blob.slice and Blob concatenation; showSaveFilePicker for streamed writes | Quick | Med | Browsers: Direct-to-disk streaming Chromium only. Direct-to-disk writing is Chromium only; name parts .001/.002 so 7-Zip and HJSplit can rejoin them. |
| File Type Identifier | Detect a file's real type from its first bytes and flag wrong extensions. | file-type (MIT) or the lighter magic-bytes.js; no WASM | Quick | Med | Signature-based only; plain-text formats such as CSV or JSON need extra heuristics. |
| File Compare | Check whether two files are byte-identical and show where they first differ.<br>*Also as:* Binary File Compare | Native File.slice chunked comparison in a Web Worker | Quick | Low | — |
| Duplicate File Finder | Scan a folder for duplicate files by size, then by content hash. | webkitdirectory or showDirectoryPicker; hash-wasm xxHash/BLAKE3 (MIT) in Web Workers | Medium | Med | Browsers: Delete in place Chromium only. Firefox and Safari get a report or CSV only; browsers refuse to open system folders. |
| Bulk File Renamer | Rename many files with patterns, numbering, find-replace, dates and EXIF tokens, with a preview.<br>*Also as:* Batch Rename Files, Rename Photos by Date Taken | File System Access API; fallback renamed copies zipped with JSZip (existing) | Medium | Med | Browsers: In-place rename Chromium only. Firefox and Safari only get a ZIP of renamed copies; real disk writes trigger a permission prompt. |
| Folder Size Analyzer | Show what fills a folder as a treemap; export the file list to CSV or JSON.<br>*Also as:* Folder Size Treemap, Export Folder File List | webkitdirectory or showDirectoryPicker; hand-rolled squarified treemap on SVG or canvas | Medium | Med | Browsers: Desktop browsers; mobile support patchy. Cannot scan whole drives or system folders; empty folders are invisible to webkitdirectory. |

**Transfer & Share**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Cross-Device Clipboard & Text Share | Type or paste text and links on one device, copy them on another.<br>*Also as:* Online Clipboard, Send Text Phone to PC | Same WebRTC room as link share; Async Clipboard API | Quick | Med | **Peer-to-peer.** Depends on the link-share signaling being built; nothing is stored, so both devices must be online together. |
| Send by Link, Code or QR | Share a link, code or QR; files go directly between browsers while the tab stays open.<br>*Also as:* Send Files by Link, Send File to Phone by QR, Transfer Files PC to Phone, Share File with Code | Trystero (MIT) with own Cloudflare signaling relay; QR library; optional Cloudflare TURN | Medium | High | **Peer-to-peer.** Browsers: Large files best on Chromium; others buffer in memory. Ad scripts can read the room secret in the URL, so keep ads off; opt-in TURN relay is server tier. |
| P2P Screen Share & Video Call | Share your screen or camera with another device through a link or code, no account.<br>*Also as:* Screen Share Without Account, P2P Video Call | WebRTC getDisplayMedia/getUserMedia over the file-transfer signaling service | Medium | Med | **Peer-to-peer.** Browsers: Screen capture desktop only. Needs the shared signaling server first; a minority of networks need an opt-in TURN relay. |
| Animated QR Air-Gap Transfer | Beam a small file from screen to camera using a stream of QR codes. | luby-transform fountain codes (MIT) plus QR encoder and camera QR decoder | Medium | Low | Browsers: Receiver needs camera access. No network at all, but slow and one-way: realistic for text, keys and small files only. |
| Nearby Transfer | Devices on the same network appear automatically; tap one to send files or text.<br>*Also as:* Send Files Phone to PC, AirDrop Alternative | Own WebRTC code (no PairDrop/Snapdrop GPL code); Cloudflare Worker plus Durable Object signaling | Heavy | High | **Peer-to-peer.** Browsers: Mobile tabs must stay in the foreground. Public-IP discovery fails with VPNs, IPv6 and shared networks; about 10-15% of pairs need a TURN relay. Needs a pairing-code fallback. |

**Viewers & Converters**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| 3D Model Viewer & Converter | View STL, OBJ, GLB, PLY and 3MF models, convert between formats, take screenshots.<br>*Also as:* STL Viewer, OBJ Viewer, GLB Viewer, OBJ to STL, STL to OBJ, 3MF Viewer | three.js (MIT) with its bundled loaders and exporters | Medium | Med | Download: ~170-250 KB gzip (estimate). Large meshes must be parsed in a worker to keep the page responsive. |
| DXF Viewer | Open DXF CAD drawings, pan and zoom, toggle layers, export PNG or PDF.<br>*Also as:* DXF Viewer Online, DXF to PDF, DXF to PNG | dxf-viewer (MPL-2.0, used unmodified) on three.js | Medium | Med | Download: ~250-400 KB gzip with three.js (estimate). No DWG support: the only WASM DWG reader found is GPL-3.0 and must not be bundled. |
| GPS Track Viewer & Converter | Convert GPS track files between GPX, KML and GeoJSON; preview routes with distance and elevation.<br>*Also as:* GPX to KML, KML to GPX, GPX to GeoJSON, KML to GeoJSON, GPX Viewer | @tmcw/togeojson (BSD-2-Clause); canvas route preview; optional Leaflet basemap; proj4 | Medium | Med | Download: ~80-150 KB gzip (estimate). Basemap tiles are third-party requests that reveal the viewed area; keep them opt-in and labelled server tier. Map tiles contact a third party, so keep the basemap off until the user clicks. |
| WhatsApp Chat Viewer | Open an exported WhatsApp chat as a readable, searchable conversation with stats; print to PDF.<br>*Also as:* WhatsApp Chat to PDF, WhatsApp Chat Statistics | JSZip (existing) plus own parser for the export text format | Medium | Med | Export date formats vary by locale and OS, so the parser must be tolerant. |

### Privacy & Security

15 tools. Closest to the brand promise. Nearly all of it runs on the browser's built-in Web Crypto.

**Hashes & Checksums**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Hash & Checksum Generator | Compute MD5, SHA, CRC32 and HMAC for text or files of any size; verify checksums.<br>*Also as:* MD5 Generator, SHA-256 Generator, File Checksum Calculator, Checksum Verifier, HMAC Generator, CRC32 Calculator | Web Crypto for SHA/HMAC; hash-wasm (MIT) streaming in a Web Worker | Quick | High | Web Crypto has no MD5 and no streaming digest, so large files need hash-wasm chunking. |
| Bcrypt & Argon2 Hash Generator | Create and verify bcrypt, Argon2 and scrypt password hashes for testing.<br>*Also as:* Bcrypt Generator, Bcrypt Hash Checker, Argon2 Generator, Scrypt Generator | hash-wasm bcrypt/argon2/scrypt modules (MIT) in a Web Worker | Quick | Med | High Argon2 memory settings can crash mobile tabs; cap parameters on small devices. |

**Passwords & Keys**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Pwned Password Check | Check whether a password appears in known breaches without revealing the password. | Web Crypto SHA-1 plus Have I Been Pwned range API (k-anonymity) | Quick | Med | **Uses a server.** Sends the first five SHA-1 hex characters to a third party; run only on an explicit click. |
| 2FA Code Generator | Generate time-based 2FA codes from a secret key or otpauth link.<br>*Also as:* TOTP Generator | otpauth (MIT), or a few dozen lines of Web Crypto HMAC-SHA1 | Quick | Med | Keep secrets in memory only; a test and recovery aid, not an authenticator replacement. |
| Shamir Secret Splitter | Split a secret into several shares so any chosen number can rebuild it. | shamir-secret-sharing (Privy, Apache-2.0, zero dependencies) | Quick | Low | Library is v0.0.4 from January 2025; treat it as young code. |
| Password Generator & Strength Checker | Generate strong random passwords or passphrases and estimate how long they take to crack.<br>*Also as:* Password Generator, Passphrase Generator, Password Strength Checker, Diceware Passphrase Generator | crypto.getRandomValues; EFF wordlist; @zxcvbn-ts/core (MIT) for strength, lazy-loaded | Medium | High | Download: ~160 KB core + 0.4-1.6 MB dictionaries, lazy. Licence: Wordlist data: EFF list is CC BY, attribution needed. Never use Math.random or persist generated values; confirm the wordlist licence text before bundling. |
| SSH Key Generator | Generate Ed25519 or RSA SSH key pairs in OpenSSH format on your device.<br>*Also as:* Ed25519 Key Generator, RSA SSH Key Generator | Web Crypto generateKey; OpenSSH encoding by hand or micro-key-producer (MIT) | Medium | Med | Browsers: Ed25519 needs Chrome 137+, Firefox 129+, Safari 17+. Passphrase-protected keys need bcrypt-pbkdf; first version outputs unencrypted keys with a clear warning. |

**Encryption**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Encrypted Secret Link | Put encrypted text in a link's fragment so no server ever receives it.<br>*Also as:* Share a Secret Link, Self-Decrypting HTML File | Web Crypto AES-GCM plus CompressionStream; ciphertext and key in URL fragment | Quick | Med | Not burn-after-reading; ad scripts can read the URL fragment, so keep ads off this page. Keep ads off this page: third-party scripts can read the key in the URL. |
| Steganography | Hide a secret message or small file inside a PNG image, and extract it later.<br>*Also as:* Hide Text in Image, Steganography Decoder | Canvas ImageData least-significant-bit embedding; optional Web Crypto AES-GCM | Quick | Low | Output must stay lossless PNG; JPEG recompression or chat-app upload destroys the hidden data. |
| File & Text Encryption | Lock any file or message with a password using AES-256-GCM, and unlock it later.<br>*Also as:* Encrypt File with Password, Decrypt File, Encrypt Text, Decrypt Text | Web Crypto AES-GCM in authenticated chunks; PBKDF2, or Argon2id via hash-wasm | Medium | High | Web Crypto cannot stream AES-GCM; publish the chunk format or default to age to avoid lock-in. |
| PGP Encrypt, Decrypt, Sign & Verify | Generate PGP keys; encrypt, decrypt, sign and verify messages or files.<br>*Also as:* PGP Key Generator, PGP Encrypt Message, PGP Decrypt Message, PGP Signature Verify | OpenPGP.js v6 (npm openpgp), lazy-loaded as its own chunk | Medium | Med | Download: ~395 KB min. Licence: LGPL-3.0-or-later (openpgp): separate unmodified chunk, ship licence text. LGPL in an MIT app: keep it an unmodified, replaceable chunk and link the upstream source. |
| age File Encryption | Encrypt and decrypt files in the open age format, compatible with the age command line. | age-encryption (typage, BSD-3-Clause) with noble crypto dependencies | Medium | Low | Download: ~95 KB plus noble crypto dependencies. Browsers: Passkey mode needs WebAuthn PRF extension. Licence checked by registry field and LICENSE file only, not audited inside. |

**Metadata & Redaction**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Office Document Metadata Remover | Remove author, company, revision data and comments from Word, Excel and PowerPoint files.<br>*Also as:* Remove Metadata from Word, Remove Metadata from Excel, Remove Metadata from PowerPoint | JSZip (existing) plus DOMParser rewriting the docProps XML parts | Medium | Med | Tracked changes and embedded-object metadata are harder; state exactly what is and is not removed. |
| Video & Audio Metadata Remover | Strip location, device and title tags from video and audio files without re-encoding.<br>*Also as:* Remove GPS from Video, Remove MP4 Metadata, Remove MP3 Tags | Mediabunny (MPL-2.0) or mp4box (BSD-3-Clause) remux; own ID3 stripping for MP3 | Medium | Med | Download: ~100-200 KB (estimate). Not independently verified; planned as an extension of the EXIF viewer and remover. |
| Auto-Redact Personal Data | Find emails, phone numbers and ID numbers in images and scans, then black them out. | tesseract.js 7 (Apache-2.0) word boxes plus regex; canvas burn-in | Heavy | Low | Download: ~3-5 MB wasm + 2-15 MB per language (estimate). Always require human review; names need an extra NER model. Self-host tesseract files, which default to jsDelivr. |

### Text & Writing

16 tools. Small, fast, high-traffic tools with almost no dependencies.

**Edit & Analyse**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Text Toolkit | Count words, change case, make slugs, sort, dedupe and clean lines, find and replace.<br>*Also as:* Word Counter, Character Counter, Case Converter, Slug Generator, Remove Duplicate Lines, Sort Lines | Native String, RegExp and Intl.Segmenter in a Web Worker | Quick | High | — |
| Extract Emails, Phones & Links | Pull every email address, phone number or URL out of text or files.<br>*Also as:* Email Extractor, Phone Number Extractor, URL Extractor | Native regex and URL API; existing pdfjs-dist for PDF input | Quick | Med | — |
| Text Diff | Compare two texts or files side by side with line and word highlights.<br>*Also as:* Compare Text Online | jsdiff (npm diff) in a Web Worker with custom React view | Medium | High | Very large inputs need line-level mode only. |
| Grammar & Spell Checker | Check English grammar, spelling and style privately, with inline suggestions.<br>*Also as:* Grammar Checker, Spell Checker | harper.js (Rust grammar engine in WASM) in a Web Worker | Heavy | High | Download: ~20.6 MB wasm (~8.4 MB gzip). English only and rule-based, so weaker than AI grammar checkers. |

**Convert & Format**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Text Encoding & Line-Ending Fixer | Detect a text file's encoding, convert to UTF-8, switch line endings, strip BOM.<br>*Also as:* Convert to UTF-8, CRLF to LF Converter, Remove BOM | Native TextDecoder and TextEncoder | Quick | Low | Browsers can only write UTF-8; saving legacy encodings needs an extra library. |
| Markdown Editor | Write Markdown with live preview; export HTML, Word or PDF; convert HTML back to Markdown.<br>*Also as:* Markdown to HTML, HTML to Markdown, Markdown to Word, Markdown to PDF, Rich Text to Markdown, Markdown Table Generator | marked plus DOMPurify, turndown for HTML to Markdown, existing docx library | Medium | High | Always sanitise rendered HTML before showing it. |
| LaTeX Equation Editor | Type LaTeX maths, preview live, download as PNG or SVG.<br>*Also as:* LaTeX to PNG, LaTeX to SVG | KaTeX rendering; SVG serialisation or existing html2canvas-pro for export | Medium | Med | Download: ~380 KB JS and fonts (est.). KaTeX covers most classroom maths, not all LaTeX; MathJax is the heavier fallback. |

**Read & Listen**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Read Aloud | Read pasted text or PDF text aloud with system voices, speed and pitch control.<br>*Also as:* Text to Speech, Read PDF Aloud | Web Speech API speechSynthesis; existing pdfjs-dist for PDF text | Quick | High | Cannot export audio. Offer only local voices; remote voices send text to the browser vendor. |
| Live Dictation | Speak and see live text, using the browser's on-device speech engine.<br>*Also as:* Voice Typing | Web Speech API SpeechRecognition with processLocally on-device mode | Quick | Med | **Uses a server.** Browsers: Desktop Chrome/Edge 139+ and Firefox 160+ only. On-device only in desktop Chrome 139+ and Firefox 160+. Hide elsewhere, where audio goes to Apple or Google. On-device only in desktop Chrome 139+ and Firefox 160+; elsewhere audio goes to the browser vendor, so gate or label it. |
| Speed Reader | Read text one word at a time, or with bolded word beginnings. | Native DOM and timers; existing pdfjs-dist for PDF text | Quick | Low | 'Bionic Reading' is reportedly a trademark; name the mode generically. |

**Generate**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Lorem Ipsum Generator | Generate placeholder paragraphs, sentences or words; copy as text or HTML. | Own bundled word list in plain JS | Quick | High | — |
| Fancy Text & ASCII Art | Turn text into Unicode fancy styles, bubbles, strikethrough and FIGlet banners.<br>*Also as:* Fancy Text Generator, ASCII Art Generator, Strikethrough Text | Native Unicode mapping tables; figlet for banners | Quick | High | Serve FIGlet fonts lazily from the site's own static assets. |
| Text to Handwriting | Render typed text as handwritten notebook pages; download PNG or PDF. | Canvas 2D with bundled handwriting fonts; existing pdf-lib for PDF | Medium | Med | Download: ~50-150 KB per font. Licence: Fonts SIL OFL; check each font. Check the licence of every bundled font. |
| Emoji Picker & Unicode Inspector | Search and copy emoji or symbols; inspect code points, UTF-8 bytes and invisible characters.<br>*Also as:* Emoji Picker, Unicode Character Inspector, Invisible Character Detector | emojibase-data plus native codePointAt, TextEncoder and Intl.Segmenter | Medium | Med | Download: a few hundred KB of emoji data, lazy. |

**Study & Reference**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Word Unscrambler & Wordle Helper | Find words from letters, solve anagrams, filter five-letter words by clues.<br>*Also as:* Word Unscrambler, Anagram Solver, Wordle Helper | Plain JS over a lazily loaded word list, indexed in a worker | Quick | High | Download: ~0.5-1 MB word list (est.). Licence: Word list licence must be checked. Many popular word lists have unclear terms; pick a public-domain or permissive one. |
| Citation & Bibliography Generator | Create APA, MLA, Chicago or Harvard citations and export a reference list.<br>*Also as:* APA Citation Generator, MLA Citation Generator, Chicago Citation Generator, Harvard Citation Generator | citation-js with bundled CSL styles; manual entry by default | Medium | High | Download: ~200-400 KB plus style files (est.). Licence: CSL styles CC BY-SA 3.0 (attribution, share-alike). Keep DOI/ISBN autofill opt-in: it contacts a third-party service. CSL styles need attribution and share-alike. |

### Design & Colour

21 tools. Colour, QR codes, social graphics and canvas tools.

**QR & Barcodes**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| QR & Barcode Generator | Create styled QR codes with logo and EAN, UPC or Code128 barcodes as PNG or SVG.<br>*Also as:* WiFi QR Code Generator, vCard QR Code Generator, UPI QR Code Generator, Barcode Generator, QR Code with Logo, Bulk QR Code Generator | qr-code-styling or paulmillr qr; JsBarcode or bwip-js; existing jszip for bulk | Medium | High | Download: Under ~150 KB; optional bwip-js adds ~254 KB gz. Static codes only; dynamic or trackable QR codes need a redirect server. |
| QR & Barcode Scanner | Read QR codes and barcodes from the camera or an uploaded image.<br>*Also as:* QR Code Scanner, Barcode Scanner, Scan QR Code from Image | Native BarcodeDetector where present; barcode-detector polyfill (zxing-wasm) elsewhere | Medium | High | Download: ~0.95 MB wasm where no native detector. Native BarcodeDetector is missing in Firefox and Safari, so the wasm polyfill is required; camera needs HTTPS and permission. |

**Colour**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Colour Picker & Converter | Pick colours from the screen or an image and convert HEX, RGB, HSL, OKLCH and CMYK.<br>*Also as:* Colour Picker from Image, HEX to RGB, RGB to HSL, Colour Converter | Plain JS colour maths or culori; canvas pixel read; native EyeDropper API | Quick | High | Browsers: Screen eyedropper Chromium desktop only. |
| Contrast Checker | Check text and background contrast against WCAG AA/AAA with fix suggestions.<br>*Also as:* WCAG Contrast Checker | WCAG 2.x relative-luminance formula in plain JS | Quick | Med | Licence: apca-w3 has a non-standard licence; skip APCA or review first. APCA mode depends on apca-w3 under a non-standard Limited W3 License; ship WCAG 2 only unless reviewed. |
| Colour-Blindness Simulator | Preview images or palettes as seen with protanopia, deuteranopia, tritanopia or achromatopsia. | Canvas pixel transform with published matrices, or SVG feColorMatrix | Quick | Low | Do not use the color-blind npm package; its core algorithm is CC-BY-SA-4.0. |
| Colour Palette Generator | Extract palettes from photos or generate harmonies, tints and Tailwind-style scales; export CSS or JSON.<br>*Also as:* Palette from Image, Colour Palette Generator, Tailwind Colour Scale Generator | culori OKLCH interpolation; median-cut or colorthief quantiser in a worker | Medium | High | — |

**CSS & Web Assets**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| CSS Generators | Visual builders for gradients, shadows, glassmorphism and clip-paths that output copy-paste CSS or PNG/SVG.<br>*Also as:* CSS Gradient Generator, Mesh Gradient Generator, Box Shadow Generator, Glassmorphism Generator, Clip-Path Generator | Native CSS preview with React controls; canvas/SVG export | Quick | High | — |
| SVG Shape & Pattern Generator | Generate blobs, section waves, tileable patterns and grain textures as SVG or PNG.<br>*Also as:* SVG Blob Generator, SVG Wave Generator, SVG Pattern Generator, Noise Texture Generator | Procedural SVG paths with seeded randomness; feTurbulence or canvas noise | Quick | Med | — |
| Placeholder Image Generator | Make dummy images of any size, colour and label as PNG, SVG or data URI. | Canvas or inline SVG text rendering | Quick | Med | Produces downloadable files only; hosted placeholder URLs would need a server. |
| Favicon & App Icon Generator | Create favicon.ico, Apple touch, Android/PWA icons and manifest from an image, emoji or text.<br>*Also as:* Favicon Generator, PNG to Favicon, Emoji Favicon Generator, App Icon Generator | Canvas resize, hand-written PNG-in-ICO writer, existing jszip | Medium | High | — |
| Font Converter & Previewer | Convert TTF, OTF, WOFF and WOFF2 fonts and preview glyphs and metadata.<br>*Also as:* TTF to WOFF2, OTF to TTF, WOFF2 to TTF, Font Viewer | fontkit or opentype.js parsing; wawoff2 wasm for WOFF2 | Medium | Low | Download: ~1 MB including wasm (estimate). wawoff2 has been unchanged since 2022. |

**Social & Share Graphics**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Email Signature Generator | Fill a form, pick a layout and copy an HTML signature for Gmail or Outlook.<br>*Also as:* Gmail Signature Generator, Outlook Signature Generator | Native HTML table templates with Clipboard API (text/html) | Quick | High | Logos must be hosted elsewhere or embedded as data URIs, which some mail clients block. |
| Avatar Generator | Generate illustrated avatars from a name or random seed; download SVG or PNG.<br>*Also as:* Profile Picture Generator | DiceBear core with selected style packs rendered locally | Quick | Med | Licence: Style art: 14 CC BY 4.0, 4 artist terms; ship CC0 styles. Ship only the CC0 styles, or display attribution for the CC BY 4.0 styles. |
| Word Cloud Generator | Turn pasted text into a styled word cloud; download PNG or SVG. | d3-cloud layout rendered to SVG or canvas | Quick | Med | — |
| Social Post & Chat Mockup Generator | Make tweet-style cards, quote images and chat screenshots for content creators.<br>*Also as:* Tweet Card Generator, Quote Image Maker, Chat Mockup Generator | HTML templates rendered with existing html2canvas-pro | Medium | High | Fake-chat tools invite deception and trademark complaints; watermark the output or keep designs generic. |
| OG Image Maker | Compose title, logo and background into 1200x630 social share images from templates.<br>*Also as:* Open Graph Image Generator, Social Card Maker | Template DOM rendered with existing html2canvas-pro, or direct canvas text layout | Medium | Med | Fonts must be bundled locally to keep the no-network promise. |
| Screenshot Beautifier | Add gradient backgrounds, padding, shadows and browser or device frames to screenshots.<br>*Also as:* Screenshot Mockup Maker | Canvas compositing with frame templates and clipboard paste input | Medium | Med | One merged row also covered screenshot stitching; build that inside Collage & Combine Images, not here. |
| Code to Image | Turn code snippets into shareable syntax-highlighted images with themes and window frames. | shiki or highlight.js with existing html2canvas-pro or modern-screenshot | Medium | Med | Download: ~100-300 KB gz (estimate), grammars on demand. |

**Canvas & Diagrams**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Whiteboard & Sketch Canvas | Sketch diagrams and wireframes on an infinite hand-drawn canvas; export PNG or SVG.<br>*Also as:* Online Whiteboard | Embedded @excalidraw/excalidraw React component | Medium | Med | Download: ~0.4-0.75 MB gz JS plus fonts (lazy). Do not use tldraw; its licence forbids production use without a paid or trial key. |
| Diagram & Mind Map Maker | Render flowcharts, sequence and Gantt diagrams from Mermaid text, and Markdown into mind maps.<br>*Also as:* Flowchart Maker, Mind Map Maker, Sequence Diagram Maker, Gantt Chart Maker | mermaid ESM build plus markmap, or mind-elixir for click-to-edit maps | Medium | Med | Download: mermaid ~0.2-0.5 MB gz core; markmap ~35 KB gz. Use the mermaid ESM build so diagrams split into chunks; the single-file build is 1.7 MB gz. |
| Graphic Design Canvas | Template-based drag-and-drop designer for posters, flyers, thumbnails and cards; export PNG or PDF.<br>*Also as:* Poster Maker, Flyer Maker, YouTube Thumbnail Maker, Card Maker | Fabric.js object canvas with existing pdf-lib for print PDF | Heavy | High | Download: ~100 KB gz (estimate) plus template assets. Browsers: Local Font Access Chromium only (optional). Template and font licences matter more than the code licence; every bundled asset needs checking. |

### Developer & Web

27 tools. Formatters, encoders, generators and SEO helpers. Mostly quick to build.

**Data Formats**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| JSON & Config Tools | Format, validate, repair and convert JSON, YAML, TOML and XML with a tree view.<br>*Also as:* JSON Formatter, JSON Validator, JSON to YAML, YAML to JSON, XML to JSON, TOML to JSON | Native JSON plus jsonrepair, jsonpath-plus, js-yaml, smol-toml and fast-xml-parser | Medium | High | Parse large files in a Worker; XML to JSON needs attribute-handling options. |
| JSON to Code Types & Schema Validator | Generate TypeScript, Go, Python or Rust types and JSON Schema; validate JSON against a schema.<br>*Also as:* JSON to TypeScript, JSON to Go, JSON to Python, JSON Schema Validator | quicktype-core for type generation and ajv for validation, both lazy-loaded | Medium | Med | Download: ~0.5-1 MB gz JS. quicktype-core is large; load it only on this route. |
| Jupyter Notebook Viewer | Open .ipynb notebooks and export them as HTML or PDF without Python.<br>*Also as:* IPYNB to PDF, IPYNB to HTML | notebookjs or a custom JSON renderer; KaTeX for maths; browser print | Medium | Med | Download: ~400 KB incl. KaTeX fonts. notebookjs has been quiet since 2024; a custom renderer is a realistic alternative. |

**Code**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Code Formatter | Beautify or minify HTML, CSS, JavaScript, TypeScript, SQL, XML and Markdown.<br>*Also as:* HTML Formatter, CSS Minifier, JavaScript Minifier, JavaScript Beautifier, SQL Formatter, XML Formatter | Prettier standalone with plugins, sql-formatter, terser and csso | Medium | High | Download: ~0.3-2 MB JS, lazy per language. Must be code-split per language; csso was last released in 2022, so test its browser build. |
| Regex Tester & Cheat Sheet | Test regular expressions live with match highlighting, groups, replace preview and a cheat sheet.<br>*Also as:* Regex Tester, Regex Cheat Sheet | Native RegExp and matchAll inside a Web Worker with a timeout | Medium | High | JavaScript regex flavour only, no PCRE or Python; the worker timeout guards against catastrophic backtracking. |
| HTML CSS JS Playground | Edit HTML, CSS and JavaScript with an instant sandboxed live preview.<br>*Also as:* Online HTML Editor, JavaScript Playground | Sandboxed iframe srcdoc plus CodeMirror 6 | Medium | High | Download: ~200 KB gz JS. Sandbox the iframe without allow-same-origin so user code cannot read site storage. |
| Cron Expression Helper | Explain cron expressions in plain English and list the next run times.<br>*Also as:* Cron Expression Explainer, Cron Expression Generator | cronstrue and cron-parser | Medium | Med | — |
| cURL to Code Converter | Paste a curl command and get fetch, Python, Go, PHP and other code.<br>*Also as:* cURL to Python, cURL to Fetch, cURL to PHP, cURL to Go | curlconverter with its tree-sitter bash grammar compiled to WASM | Medium | Med | Download: ~1-2 MB incl. tree-sitter wasm. No curlconverter release since Feb 2025; pin the version. |

**Encoding & Keys**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Encode/Decode<br>*upgrades Image to Base64* | Encode and decode Base64, URL, HTML entities, hex, binary, Morse and ROT13 for text or files.<br>*Also as:* Base64 Encode, Base64 Decode, File to Base64, URL Encode, HTML Entity Encode, Text to Morse Code | Native TextEncoder, btoa and FileReader; he library for HTML entities | Quick | High | Encode UTF-8 properly and process large files in chunks to avoid freezing. |
| JWT Tool | Decode JWT header and claims, check expiry, verify signatures and sign test tokens.<br>*Also as:* JWT Decoder, JWT Verifier, JWT Generator | Native base64url decode; jose over Web Crypto for verify and sign | Quick | High | Ad scripts on the page can read the DOM; keep ads off pages that show tokens. |
| Key Pair Generator & PEM/JWK Converter | Generate RSA, ECDSA or Ed25519 key pairs and convert between PEM and JWK.<br>*Also as:* RSA Key Generator, Ed25519 Key Generator, PEM to JWK, JWK to PEM | Web Crypto generateKey and exportKey with PEM wrapping | Quick | Med | Browsers: Ed25519 needs Chrome 137+, Firefox 129+, Safari 17+. Private keys stay in the tab; keep ads off this page, since page scripts can read the DOM. |
| Certificate & CSR Decoder | Paste a PEM certificate or CSR to read subject, SANs, validity and fingerprints.<br>*Also as:* SSL Certificate Decoder, CSR Decoder | @peculiar/x509 parsing plus Web Crypto fingerprints | Quick | Med | Decodes pasted files only; fetching a live site's certificate chain needs a server. |
| CSR & Self-Signed Certificate Generator | Generate a private key with a CSR or self-signed certificate for development servers.<br>*Also as:* CSR Generator, Self-Signed Certificate Generator | Web Crypto key generation plus @peculiar/x509 generators | Medium | Med | Key never leaves the tab; keep ads off this page, since page scripts can read the DOM. |

**Generators & Reference**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Timestamp Converter | Convert Unix timestamps to readable dates and back, in any time zone.<br>*Also as:* Unix Timestamp Converter, Epoch to Date, Date to Epoch | Native Date and Intl.DateTimeFormat | Quick | Med | Auto-detect seconds, milliseconds or microseconds to avoid wrong dates. |
| ID Generator | Generate UUID v4/v7, ULID and NanoID values in bulk; validate and decode them.<br>*Also as:* UUID Generator, UUID v7 Generator, ULID Generator, NanoID Generator, UUID Validator | crypto.randomUUID plus uuid, ulid and nanoid packages | Quick | Med | — |
| Dev Reference Tables | Searchable lookup tables for HTTP status codes, MIME types and ASCII characters.<br>*Also as:* HTTP Status Codes, MIME Types List, ASCII Table | Static JSON tables with client-side search; mime-db optional | Quick | Low | — |
| Fake Data Generator | Generate realistic mock names, addresses and emails as JSON, CSV or SQL.<br>*Also as:* Mock Data Generator, Fake Name Generator, Fake Address Generator | @faker-js/faker with a single locale import | Medium | Med | Download: up to ~0.9 MB gz; less with one locale. Use @faker-js/faker; the old faker npm package is an abandoned stub. |
| Hex Viewer | Inspect any file as hex and ASCII with offset jump and search. | Native File.slice paging with virtualised rows | Medium | Med | Read-only at first; editing needs a patch-overlay model and streamed save. |
| BlurHash & ThumbHash Generator | Encode an image to BlurHash or ThumbHash strings and preview the decoded blur.<br>*Also as:* BlurHash Generator, ThumbHash Generator | blurhash and thumbhash reference encoders on downscaled canvas pixels | Medium | Low | Both packages were last published in 2023; the formats are stable. |

**Web & SEO**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| YouTube Thumbnail Grabber | Paste a video URL and download its thumbnails in all sizes.<br>*Also as:* YouTube Thumbnail Downloader | Local ID parsing; fetch images from i.ytimg.com with size fallback | Quick | High | **Uses a server.** Sends the video ID and visitor IP to Google's CDN; thumbnails are copyrighted; never extend to video downloads. |
| URL Parser & UTM Builder | Break URLs into parts, edit query parameters and build UTM campaign links.<br>*Also as:* URL Parser, UTM Builder, Tracking Parameter Remover | Native URL and URLSearchParams | Quick | Med | No link shortening; that needs a server. |
| Meta Tag Generator | Build title, description, Open Graph and Twitter tags with Google and social card previews.<br>*Also as:* Open Graph Generator, Twitter Card Generator, Google SERP Preview, YouTube Thumbnail Preview | Plain React form with preview mockups | Quick | Med | Previewing a live URL needs a CORS proxy; offer paste-HTML instead. |
| Schema Markup Generator | Form-based JSON-LD generator for FAQ, Article, Product, LocalBusiness and Breadcrumb markup.<br>*Also as:* FAQ Schema Generator, Product Schema Generator, Article Schema Generator, LocalBusiness Schema Generator, Breadcrumb Schema Generator | Native forms and JSON templating | Quick | Med | — |
| Robots.txt & Sitemap Generator | Generate robots.txt and sitemap.xml from rules and a pasted URL list.<br>*Also as:* Robots.txt Generator, XML Sitemap Generator | Plain string templating | Quick | Low | Cannot crawl a site to discover URLs; CORS blocks it without a server. |

**Network**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Internet Speed Test | Measure download and upload speed, latency and jitter. | @cloudflare/speedtest client against Cloudflare's public endpoints | Quick | High | **Uses a server.** Cloudflare receives the IP and results; its terms for third-party sites are unconfirmed, so check first. |
| IP Subnet & CIDR Calculator | Calculate network, broadcast, host range and subnet splits for IPv4 and IPv6.<br>*Also as:* CIDR Calculator, IPv4 Subnet Calculator, IPv6 Subnet Calculator | Native BigInt arithmetic; netmask package optional | Quick | Med | — |
| DNS Lookup & Email Auth Checker | Look up A, MX, TXT and NS records and read SPF and DMARC.<br>*Also as:* DNS Lookup, MX Lookup, SPF Checker, DMARC Checker | fetch to a public DNS-over-HTTPS JSON resolver | Quick | Med | **Uses a server.** A third-party resolver sees the domain and the visitor's IP; run queries only on click. |

### Calculators & Everyday

25 tools. Calculators, converters, timers, device tests and printables. Almost all native JavaScript.

**Calculators**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Calculator Hub | Percentage, discount, tip, GST/VAT, BMI, age and date-difference calculators, one page each.<br>*Also as:* Percentage Calculator, Age Calculator, Days Between Dates, GST Calculator, BMI Calculator, Discount Calculator | Plain JavaScript forms; native Date, date-fns for edge cases | Quick | High | Compute in local calendar dates, not milliseconds; mark health results as informational only. |
| Finance Calculators | Loan EMI, mortgage, SIP and compound interest with amortisation table and chart.<br>*Also as:* EMI Calculator, SIP Calculator, Mortgage Calculator, Compound Interest Calculator | Plain JavaScript; Chart.js for the breakdown chart | Quick | High | Show a not-financial-advice disclaimer and label results as estimates. |
| Student Grade Calculators | GPA, CGPA-to-percentage, attendance and marks-needed calculators for students.<br>*Also as:* GPA Calculator, CGPA to Percentage, Attendance Calculator, Marks Needed Calculator | Native JS forms with editable grading-scale presets | Quick | High | Formulas differ by country and university; keep scales editable. |
| Timesheet & Overtime Calculator | Enter clock-in and clock-out times and breaks; get weekly hours, overtime and pay.<br>*Also as:* Work Hours Calculator, Overtime Calculator | Native JS; existing pdf-lib for PDF export | Quick | Med | Overtime rules vary; keep thresholds editable. |
| Scientific & Graphing Calculator | Evaluate expressions with trig, logs, matrices and units, and plot functions.<br>*Also as:* Scientific Calculator, Graphing Calculator | mathjs expression parser with Canvas plotting | Medium | High | Download: ~200 KB gz JS. Never eval() user input; keep the mathjs Apache-2.0 NOTICE. |
| Algebra, Matrix & Statistics Solver | Solve equations, simplify expressions, compute matrices, derivatives and descriptive statistics.<br>*Also as:* Equation Solver, Matrix Calculator, Derivative Calculator, Statistics Calculator | mathjs for numeric and matrix work; nerdamer for symbolic solving | Medium | High | Download: ~200-300 KB gz JS. No step-by-step working, which students expect; say so on the page. |

**Converters**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Unit Converter | Convert length, weight, temperature, area, volume, speed, data size and more.<br>*Also as:* cm to inches, kg to lbs, Celsius to Fahrenheit, km to miles, feet to meters, MB to GB | Own conversion tables, or the convert library | Quick | High | Avoid convert-units; it was last published in 2018. |
| Currency Converter | Convert currencies using daily central-bank exchange rates.<br>*Also as:* USD to INR, EUR to USD, GBP to USD | fetch to the Frankfurter rates API, cached in localStorage | Quick | High | **Uses a server.** Sends only currency codes to frankfurter.dev; rates are daily, not live; label it as online. |
| Number Converter | Convert between binary, octal, decimal, hex, Roman numerals and number words.<br>*Also as:* Binary to Decimal, Hex to Decimal, Roman Numeral Converter, Number to Words | Native BigInt, toString(radix) and Intl.NumberFormat | Quick | Med | — |
| Time Zone Converter & World Clock | Compare times across cities, plan meetings and view a live world clock.<br>*Also as:* Time Zone Converter, World Clock, Meeting Planner | Native Intl.DateTimeFormat and Intl.supportedValuesOf; luxon optional | Medium | High | — |

**Time & Focus**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Timers | Countdown timer, stopwatch with laps, Pomodoro cycles and classroom timers with alerts.<br>*Also as:* Online Timer, Stopwatch, Pomodoro Timer, Classroom Timer | Timestamps, Notifications API, Screen Wake Lock and Web Audio | Quick | High | Background tabs throttle timers, so compute from timestamps; notification permission must be user-triggered. |
| Alarm Clock, Fullscreen Clock & Countdown | Set alarms, show a fullscreen clock and count down to an event.<br>*Also as:* Online Alarm Clock, Fullscreen Clock, Event Countdown | Native timers, Web Audio, Notifications, Wake Lock and Fullscreen APIs | Quick | High | Only rings while the tab is open and the device is awake; say so on the page. |

**Device Tests**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Device Test Suite | Test microphone, webcam, speakers, keyboard, mouse, screen and gamepad; show device and browser details.<br>*Also as:* Mic Test, Webcam Test, Speaker Test, Keyboard Test, Dead Pixel Test, Screen Resolution Checker | getUserMedia, Web Audio, Gamepad, keyboard and pointer events; bowser for UA | Quick | High | Browsers: Output device choice needs Safari 18.4+; UA hints Chromium only. Avoid ua-parser-js v2 (AGPL); start speaker sweeps quiet, since full gain can damage hearing. |
| Phone Sensor Tools | Bubble level, compass, speedometer and current coordinates using phone sensors.<br>*Also as:* Bubble Level, Online Compass, GPS Speedometer, My Coordinates | DeviceOrientation and DeviceMotion events plus Geolocation API | Medium | Med | Browsers: Mobile only; iOS needs a permission tap; HTTPS required. Compass heading is unreliable on some Android devices. |

**Tests & Fun**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Click Speed, Reaction & Spacebar Tests | Measure clicks per second, reaction time and spacebar speed.<br>*Also as:* CPS Test, Reaction Time Test, Spacebar Counter | Native pointer and keyboard events with performance.now() | Quick | High | — |
| Scoreboard & Tally Counter | Keep score for any game or count items with large tap targets.<br>*Also as:* Online Scoreboard, Tally Counter | Native JS with localStorage, Fullscreen and Screen Wake Lock | Quick | Med | — |
| Typing Test | Measure typing speed and accuracy with timed tests and local history.<br>*Also as:* Typing Speed Test, WPM Test | Plain React, key events and localStorage | Medium | High | Browsers: Best on desktop keyboards. Leaderboards or verified certificates would need a backend; keep history local. |
| Random Pickers | Spin-the-wheel name picker, dice, coin flip, random numbers, list shuffler and team maker.<br>*Also as:* Wheel of Names, Dice Roller, Coin Flip, Random Number Generator, Random Team Generator, List Shuffler | crypto.getRandomValues with Canvas or CSS animation | Medium | High | — |

**Notes & Study**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Notes & To-Do | Private scratchpad, checklists and simple kanban saved only in your browser, with optional passphrase lock.<br>*Also as:* Online Notepad, To-Do List, Kanban Board | localStorage or IndexedDB with idb-keyval; Web Crypto lock; JSON and Markdown export | Medium | Med | Clearing site data deletes notes, so offer backup files; cross-device sync needs a server. |
| Flashcards with Spaced Repetition | Create or import flashcard decks and study with spaced repetition, stored locally.<br>*Also as:* Flashcard Maker, Anki Deck Import | IndexedDB with SM-2 scheduling; optional Anki import via jszip, sql.js, fzstd | Medium | Med | Download: ~1 MB wasm, Anki import only. Clearing browser data deletes decks; add export and backup. |

**Links & Events**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Quick Link Generators | Build WhatsApp click-to-chat, mailto, SMS, tel and review links with QR codes.<br>*Also as:* WhatsApp Link Generator, Mailto Link Generator, SMS Link Generator, Tel Link Generator, Review Link Generator | Native URL building; QR output through the catalog's QR generator | Quick | High | QR output depends on the catalog's QR generator being built first. |
| Calendar Event Maker & ICS Converter | Create .ics events and add-to-calendar links; convert ICS to CSV and back.<br>*Also as:* ICS File Maker, Add to Calendar Link Generator, ICS to CSV, CSV to ICS | ics package for writing events; ical.js for parsing | Medium | Med | ical.js is MPL-2.0; ship it unmodified as its own file. |

**Printables**

| Tool | What it does | Build on | Effort | Demand | Notes |
|---|---|---|---|---|---|
| Printable Calendar, Planner & Paper | Generate printable calendars, planners, timetables, and graph, lined or dot-grid paper.<br>*Also as:* Printable Calendar, Printable Planner, Timetable Maker, Graph Paper, Lined Paper, Dot Grid Paper | Existing pdf-lib vector drawing; Intl for month and day names | Medium | High | — |
| Printable Puzzles & Worksheets | Make bingo cards, word searches, sudoku, maths drills and handwriting practice sheets.<br>*Also as:* Bingo Card Generator, Word Search Maker, Printable Sudoku, Maths Worksheet Generator, Handwriting Practice Sheets | Native generators in a worker; existing pdf-lib for print output | Medium | Med | Word search needs a word list with a checked licence; sudoku needs a uniqueness-checking generator. |
| Label & Sticker Sheet Printer | Lay out address labels, price tags or barcodes on label sheets from CSV.<br>*Also as:* Address Label Maker, Price Tag Maker, Barcode Label Sheet | Existing pdf-lib grid layout; PapaParse for CSV | Medium | Med | Label sizes are public specs; do not imply vendor endorsement. Barcodes need the catalog's barcode generator. |

## Platform features

These are not sidebar tools; they make every tool more useful.

| Feature | What it does | Notes |
|---|---|---|
| Installable offline app (PWA) | Install Filezard and use it with no connection. | Manifest plus service worker (`vite-plugin-pwa`). Cache the app shell; cache heavy files on first use only. |
| Open with Filezard | Right-click a PDF or image on the desktop and open it in the installed app. | File Handling API, Chromium desktop only. |
| Share target | Send a file from the phone's share sheet straight into a tool. | Web Share Target, Android Chrome only; needs the PWA. |
| Share button | Send a result to another app from the result screen. | Web Share API; fall back to download. |
| Tool chaining | Pass one tool's output to the next ("Send to: Compress") without downloading and re-uploading. | In-memory Blobs, or OPFS for large files. |

## What cannot be built this way

| Request | Why not |
|---|---|
| Video downloaders (YouTube, Instagram, TikTok) | Need a server-side extractor, breach those sites' terms, and put the AdSense account at risk. Do not build. |
| Anything that fetches another website: URL to PDF, website screenshot, link preview, redirect or header checker, broken-link checker, SEO crawler | Browsers block cross-origin page reads. Each needs a proxy or a headless browser on a server. |
| URL shortener, share links that outlive the sender's tab, pastebin, temp email, forms and polls | Need storage or messaging servers, plus abuse moderation. |
| Request-a-signature workflows, qualified digital signatures, trusted timestamps | Need a server, an audit trail and a certificate authority. Self-signing a PDF is possible and is in the catalogue. |
| Plagiarism checker, AI-content detector, reverse image search | Need a large external index. |
| AI image generation, cloud-quality AI writing, Whisper-large transcription | Models are several GB and too slow on ordinary devices. Small local models for rewriting, summarising and transcription are in the catalogue. |
| AI text-to-speech with a downloadable file | Every browser engine found ships GPL eSpeak NG. Read Aloud (browser voices, playback only) covers the need without export. |
| Cracking an unknown PDF password, removing e-book DRM, recording DRM video | Not feasible in a tab, and not something to offer. |
| Guaranteed PDF/A conversion; Adobe-grade PDF to Word, Excel or PowerPoint | The engines that do this well are AGPL (Ghostscript, MuPDF) or server products. Basic versions are in the catalogue. |
| Virus scanning, secure file shredding, file recovery | Signature databases are too large, and a web page cannot overwrite or read raw disk sectors. |
| Creating RAR files; converting to HEIC; Apple Pages, Numbers and Keynote; DWG; DjVu | Licence restrictions or no permissive reader. Extracting RAR and reading HEIC are fine. |
| Very large video jobs (multi-GB, 4K transcodes, stabilisation) | Memory limits in the browser, worst on phones. Set and show size limits per tool. |
| Automatic nearby-device discovery with no server at all; Bluetooth, Wi-Fi Direct or NFC transfer | Something has to introduce the two devices. Manual QR pairing works with no server but is slower to use. |
| "What is my IP", port scanner, WHOIS for every domain | A server has to observe or answer the request. DNS lookup and currency rates work against public third-party APIs and are listed as "Uses a server". |

## Constraints

### Ads block multi-threaded WASM

Multi-threaded WASM needs the page to be cross-origin isolated (COOP and COEP headers). Google's publisher tag documentation says it does not support pages served with COEP, and the site loads AdSense on every page. No AdSense-specific statement was found, so assume ads break on an isolated page.

In practice this affects very little. Mediabunny and WebCodecs, tesseract.js, MediaPipe, qpdf-wasm, sql.js, libarchive.js and single-threaded ONNX Runtime all work without isolation. Only three engines require it: LibreOffice WASM, wasm-vips and multi-threaded ffmpeg.wasm. Put the tools that need those on a separate ad-free HTML page or subdomain with its own headers, reached by a full page load. Vercel, where the site is hosted, supports per-path headers in `vercel.json`.

### Licences

The project is MIT and ad-supported, so GPL and AGPL engines should stay out of the main site. Engines to avoid, with the replacement used in this catalogue:

| Avoid | Licence | Use instead |
|---|---|---|
| `@ffmpeg/core` (ffmpeg.wasm) | GPL-2.0-or-later, 30 MB | Mediabunny (MPL-2.0) on WebCodecs |
| `@imgly/background-removal` | AGPL-3.0 | `onnxruntime-web` or `transformers.js` with a permissive model |
| MuPDF, Ghostscript WASM | AGPL-3.0 | pdf-lib, pdfjs-dist, qpdf-wasm |
| tldraw | Needs a paid key in production | Excalidraw (MIT) |
| PairDrop, Snapdrop code | GPL-3.0 | Write the signaling fresh; it is a few hundred lines |
| npm `xlsx` | Frozen at 0.18.5 with a known vulnerability | SheetJS vendor tarball, or `read-excel-file` and `write-excel-file` |
| soundtouchjs, peaks.js | LGPL | signalsmith-stretch, wavesurfer.js |

LGPL modules are acceptable if each is loaded unmodified as its own file with its licence published: the LAME MP3 encoder, libheif for HEIC, and 7z-wasm. They are flagged in the tables. npm licence labels sometimes understate what a package bundles (`heic2any` is labelled MIT and ships LGPL libheif), so add a third-party notices page and a licence check in CI. Model weights carry their own licences, separate from the code that runs them; check each model card. This is not legal advice.

### The privacy promise

"Zero uploads" stops being accurate the day a peer-to-peer or lookup tool ships, and the page already loads ads and analytics. Scope the promise to file contents:

> Your files are processed on your device. We never upload them to our servers. Tools that connect devices or look something up online are clearly labelled.

Then give every tool one of three badges:

- **On-device.** Runs entirely in the browser; the file never leaves the device.
- **Peer-to-peer.** Sent directly between devices, encrypted. A matchmaking server helps them find each other and sees IP addresses, never files.
- **Uses a server.** Names the service and exactly what is sent, and only fires on an explicit click.

Two things undermine the on-device badge if left at their defaults:

- `transformers.js`, `tesseract.js` and MediaPipe fetch their runtime and models from jsDelivr, Hugging Face and Google by default. No file is uploaded, but those hosts see each visitor's IP and which tool they used. Self-host these files.
- Third-party scripts on a page can read the URL. Keep ads off the transfer, clipboard and encryption pages, where the link carries a secret.

### Hosting heavy files

Models and large WASM should not come out of the Vercel bandwidth allowance; 100 GB a month is about 2,000 first-time loads of a 50 MB model. Cloudflare R2 has no egress charge and 10 GB of free storage, so serve them from a bucket on a filezard.com subdomain. Keep WASM under about 5 MB in the normal build.

### Device-to-device transfer

This is the only area that needs an always-on service: a small WebSocket signaling server, plus free public STUN. A Cloudflare Worker with a Durable Object fits the free plan. About 10 to 15 percent of connections also need a TURN relay; file bytes pass through it encrypted and it cannot read them. Grouping devices by public IP misfires on VPNs, mobile networks and office Wi-Fi, so always offer a room code or QR as the fallback and make the receiver accept each transfer.

## Suggested build order

1. **Foundations**: registry, lazy loading, per-tool URLs, search, privacy badge.
2. **Fix first**: real PDF encryption and unlock (done), real background removal.
3. **Quick wins on what is already installed**: Organize PDF, Watermark PDF, Sign PDF, N-up and booklet, the text toolkit, JSON and encode/decode tools, hash and password generators, unit converter and calculators, QR generator, colour picker, screen and voice recorder. These are about a day each and cover the highest-demand searches.
4. **Media engine**: add Mediabunny once, then ship video trim, compress, convert, video to GIF and the audio converter and cutter on top of it.
5. **Format coverage**: HEIC, AVIF and SVG tools, archives, CSV, Excel and JSON conversion.
6. **On-device AI**: OCR first, then transcription and upscaling, once model hosting and the download UI exist.
7. **Transfer**: signaling service, then Send by Link, Code or QR, then Nearby Transfer.
8. **Editor-class tools last**: office converter, resume builder, mini video editor, design canvas.

## How this was researched, and its limits

- Six researchers covered the categories plus a sweep of existing all-in-one tool sites, producing 384 raw ideas. Two reviewers then tried to refute the 93 heavy, copyleft or server-touching ones: 47 were corrected and 6 dropped. A gap check added 59 more. Everything was then merged into the tools above and cross-checked for duplicates.
- The 93 riskier items had their library, licence and size checked against npm and repository pages on 8 December 2026. The lighter items (native APIs and small JavaScript libraries) were checked by the researcher who proposed them but not independently. The 59 tools added by the gap check were not independently reviewed either, and they include some heavy ones: Private AI Chat, AI Photo Colouriser, Green Screen Remover, Video Blur & Pixelate, Rich-Text Document Editor, Merge and Split Word Documents, Graphic Design Canvas and Auto-Redact Personal Data.
- Download sizes are raw file sizes from package metadata, not measured gzip sizes. Nothing was benchmarked, and no tool here has been prototyped.
- Demand ratings are estimates. Check the top of the list against a keyword tool before committing to an order.
- Browser support for newer APIs (WebGPU, WebCodecs, Chrome's built-in AI) changes quickly; re-check before building a tool that depends on one.
