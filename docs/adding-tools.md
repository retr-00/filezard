# Adding a tool to Filezard

Every tool is one entry in the registry. Most tools are a **shell** plus a **spec**: the shell is a shared React component, the spec is a plain object with the tool's options and its logic. Write a bespoke component only when no shell fits.

## Where things go

| What | Where |
|---|---|
| Registry entries | `src/registry/parts/<group>.js` (default-exported array). Category files (`src/registry/<category>.js`) combine the parts. |
| Specs and pure logic | `src/specs/<category>/` — named exports. When several groups share a category (`dev`, `image`, `pdf`, `media`), prefix files with the group: `src/specs/dev/dev-web-regex.js`. |
| Tests for that logic | Next to the module: `<module>.test.js` |
| Bespoke components | `src/tools/<category>/<Name>Tool.jsx` |
| Shared, DOM-free helpers | `src/specs/util.js`: option defaults, `preset()`, `specValues()`, `formatNumber()`, `formatBytes()` |
| Shells and shared UI | `src/tools/shells/` (maintainer-owned: report what is missing instead of changing them) |

Categories: `image`, `pdf`, `media`, `text`, `data`, `dev`, `design`, `files`, `security`, `calc`, `utility`, `business`, `social`.

Worked examples, one per shell (read these before writing your own):

| Shell | Spec | Registry entry |
|---|---|---|
| text | `src/specs/text/case.js` (presets with `preset()`), `src/specs/text/lines.js` | `src/registry/parts/text.js` |
| calc | `src/specs/calc/percentage.js` (modes, `show()`, a preset) | `src/registry/parts/calc.js` |
| visual | `src/specs/design/border-radius.js` (`previewStyle`, code, `randomize`) | `src/registry/parts/design.js` |
| image | `src/specs/image/image-edit-grayscale.js` (pixel `apply`) | `src/registry/parts/image-edit.js` |
| file | `src/specs/files/zip.js` (`run(files, options, { progress })`) | `src/registry/parts/files.js` |

## Registry entry

```js
// src/registry/parts/text.js
import { CaseSensitive, CaseUpper } from 'lucide-react'
import { bindSpec } from '../bind.js'

const caseSpecs = () => import('../../specs/text/case.js')   // loaded when the tool opens

export default [
  {
    id: 'case-converter',              // lowercase-hyphen, unique across ALL categories, never renamed once shipped
    name: 'Case Converter',            // short title people would search for
    desc: 'Switch text between sentence, lower, UPPER, Title and more',  // one plain line
    icon: CaseSensitive,               // lucide-react component; check the export exists
    kind: 'text',                      // picks the default how-to copy, see below
    keywords: ['uppercase', 'lowercase'],
    load: bindSpec('text', caseSpecs, 'caseConverter'),
  },
  // A preset: the same spec with a fixed mode, on its own page.
  { id: 'uppercase', name: 'Uppercase Converter', desc: '…', icon: CaseUpper, kind: 'text',
    load: bindSpec('text', caseSpecs, 'uppercase') },
]
```

Part files may import statically only `lucide-react`, `../bind.js` and their own `./<group>-*.js` helpers. Everything else (specs, components, libraries) is imported lazily inside `load`, so it stays out of the main bundle.

Optional fields: `color` (defaults to the category colour), `privacy: 'network'` (anything that sends requests off the device), `props` (passed to bespoke components), `guide: { steps: [...], features: [...] }`.

**kind** chooses the default "How to use" copy: `file`, `image`, `text`, `stats` (text in, counts out), `calc`, `generator`, `visual` (live preview with code or image export), `live` (interactive pages: timers, recorders, editors). Add a `guide` only when the default for the kind would be wrong for your tool.

**Presets** are their own spec exports built with `preset()` from `src/specs/util.js`, never copies:

```js
import { preset } from '../util.js'
export const uppercase = preset(caseConverter, { fixed: { mode: 'upper' } })
export const percentageChange = preset(percentageCalculator, { fixed: { mode: 'change' }, notes: '…' })
```

`fixed` values are removed from the form and passed to the spec on every run (and to `show()`); `defaults` changes starting values; `hide` removes options and keeps their default; other fields (`input`, `output`, `notes`, …) replace the spec's. `preset()` works for every shell. In tests, call spec functions with `specValues(spec, overrides)`, which gives exactly what the shell passes.

## Shells and their spec contracts

The full contract is in the comment at the top of each shell file. Summary:

- **`text`** — `TextTool.jsx`. Text in, text out, plus optional stats and tables. `run(input, options)` returns a string or `{ output, stats, table, error, note }`; may be async. `input: false` makes it a generator. `input.sample` and `input.sampleOptions` power "Try an example". `live: false` adds a button (`actionLabel`). `regenerate: true | 'Label'` adds a button that runs a live tool again (random output). `runOnEmpty` runs with an empty input. `output: false` for counters (use kind `stats`).
- **`calc`** — `CalcTool.jsx`. `inputs` (option schema) and `compute(values)` returning `{ results: [{ label, value, primary, hint }], table, error, note }`. Number inputs arrive as numbers, or `''` when empty; they are not clamped, so check ranges and return `{ error }`. `compute` is not called until required inputs are filled. Format values as text (`formatNumber`).
- **`image`** — `ImageOpTool.jsx`. Per-image operations with preview, batch and ZIP. `apply(imageData, options, { scale, preview })` for pixel ops (mutate `imageData.data`, DOM-free); `transform(size, options, { scale, preview })` returning `{ width, height, draw(ctx, source, { scale }) }` for geometry and fixed output sizes. The preview of a large result is drawn smaller: the shell calls `ctx.scale()` before `draw`, so `draw` must not call `setTransform`/`resetTransform`, and must multiply blur radii and `shadowBlur` by the `scale` it is given. `output: { type, quality, suffix, background }`; each may be a function `(options, file) => value`, so a "Format" option can choose PNG, JPEG or WebP.
- **`file`** — `FileTool.jsx`. Files in, files and/or a report out. `run(files, options, { progress, signal })` returns `{ outputs: [{ name, data, type }], stats, table, text, textFilename, error, note }`. Read files with `await file.arrayBuffer()` or `file.text()`, so the same code runs in Node tests (Node has `File`). Long jobs check `signal.aborted` between steps: the page has a Stop button and starting another run stops the last one. Image, audio and video outputs get an inline preview (give each output its MIME `type`). `files: false` makes a generator with no upload (test tones, sample files); `maxFiles` caps the file count (e.g. 2 for a comparison); `monospace: true` for hex dumps and checksums; `auto: true` for inspectors (the old result stays until the new one is ready).
- **`visual`** — `VisualTool.jsx`. Generators with a live preview: `render(options)` returning `{ previewStyle, previewText, svg, code: [{ label, text, filename }], background }`, or `canvas: { size(options), paint(ctx, options, size) }`; `randomize(options)` adds a Shuffle button.

Every shell shows `notes` (a string or a list of strings) under the options: use it for limits, assumptions and what happens to the user's files. Every shell takes `columns` (option grid columns, default 2).

More per-shell details: TextTool results may return `filename` and `type` to name the download after the chosen format (`data.json`, `application/json`). CalcTool shows a copy button on primary results, and on other rows with `copy: true` (or on all rows with `copyResults: true`); hints show on every row. VisualTool code blocks take a download `type` (for example `text/vcard`), and `randomize()` may return extra keys such as a seed, which are kept and passed to `render()`/`paint()`.

Option schema (all shells): `{ key, label, type, default, help, placeholder, wide, show(values) }` with type `select` (`choices: [{ value, label }]`), `toggle`, `number` (`min`, `max`, `step`, `unit`), `range`, `text`, `textarea` (`rows`), `password` (masked, with show/hide; for keys, tokens and passwords), `color`, `date`, `time`, `datetime`. Add `secret: true` to a `text` or `textarea` option that holds a secret but must stay visible (a PEM private key): it turns off spell check, autocorrect, autofill and grammar extensions, which can send text off the device. `label`, `help`, `unit` and `placeholder` may be functions of the current values (`unit: v => v.units`), and so may `min`, `max` and `step` (`max: v => (v.unit === '%' ? 50 : 500)`; give a `default` when `min` is a function). The shells clamp with the limits that apply to the current values. A `color` option sends the spec only text the browser accepts as a colour. Except in CalcTool, the shells clamp numbers to `min`/`max` and turn a cleared number back into its default before calling the spec (a default of `''` stays `''`, for "blank means no limit").

Shared UI for bespoke components is in `src/tools/shells/common.jsx`: `OptionsForm`, `CopyButton`, `CopyIconButton`, `downloadData`, `DownloadTextButton`, `StatGrid`, `ResultTable`, `SpecNotes`, `uniqueFileNames` (ZIP-safe names), `monoStyle`, `panelSx`. Uploads use `UploadZone`, `FilePreview` and `DownloadButton` from `src/components/UploadZone.jsx`. To show user HTML (rendered Markdown, pasted HTML, converted documents) use `src/tools/shells/SafeHtmlFrame.jsx`: `safeFrameHtml(html)` then `<SafeHtmlFrame html={…} />`.

## Rules

1. **Logic is DOM-free and tested.** Spec modules must not import React, MUI, lucide or anything that needs `window`/`document`, so `node --test` can import them. Use explicit `.js` extensions in relative imports. Every spec with logic gets tests with known answers: formulas against hand-checked values, encoders round-tripping, parsers on edge cases (empty input, unicode, very long input, malformed input).
2. **No fakes.** If a tool cannot do what its name says in the browser, do not add it; report it. Labels must match behaviour (a "secure redaction" removes content; it does not draw a box over it).
3. **Randomness** for passwords, keys, PINs, tokens and IDs uses `crypto.getRandomValues` with rejection sampling (no modulo bias). `Math.random` is only for decoration (shuffled colours, sample data).
4. **Encryption** uses Web Crypto: AES-GCM with a random salt and IV and PBKDF2-SHA-256 (≥ 600,000 iterations), with round-trip, wrong-password and tamper tests.
5. **Untrusted content** (user HTML, Markdown, SVG, code playgrounds) never runs in the page: show HTML through `SafeHtmlFrame`, SVG through `<img>`, and run user code only in an `<iframe sandbox="allow-scripts">` without `allow-same-origin`. Never `dangerouslySetInnerHTML` with user content.
6. **Privacy.** Nothing is sent off the device unless the tool exists to do that, and then the entry has `privacy: 'network'` and the UI says where requests go. Tools add no analytics, remote fonts or third-party CDNs at runtime; dependencies are bundled. (The site shell's analytics, ads and web font are the owner's choice and are described on the privacy page; tool copy must not claim more than the page does, e.g. no "no tracking".)
7. **Dependencies** are added only by the maintainer. A category task lists what it needs (name, version, licence, size) and does not run `npm install`. Installed and available: `pdf-lib`, `pdfjs-dist`, `jszip`, `docx`, `docx-preview`, `html2canvas-pro`, `@neslinesli93/qpdf-wasm` (via `src/utils/qpdf.js`), `marked`, `dompurify`, `turndown`, `js-yaml`, `papaparse`, `diff`, `sql-formatter`, `qrcode`, `jsqr`, `jsbarcode`, `exifr`, `gifenc`, `gifuct-js`, `cronstrue`, `fast-xml-parser`, `js-beautify`, `bowser`, `chart.js`, `highlight.js`, `svgo` (`svgo/browser`), `mediabunny`, `smol-toml`.
8. **Original work.** Write your own names, descriptions, UI copy and code. Do not copy text, code or assets from other tool websites.
9. **Accessibility and mobile.** Every control has a label; layouts work at 360 px wide.
10. **Errors** are shown in plain words in the UI (`error` field or an `Alert`), never as raw exceptions.
11. **Responsiveness.** Spec functions run on the main thread. Anything that can run long on user input (user-supplied regular expressions, huge files, brute-force searches) runs in a Web Worker with a timeout, or caps its work and says so.
12. **Invisible characters** (zero-width spaces, bidi marks, U+2028, soft hyphens, no-break spaces, combining marks, variation selectors; the full list is in `scripts/escapes.mjs`) are written as `\u` escapes, never pasted literally. Emoji may be typed as they are. Some editing tools turn a typed escape into the real character, so after editing run `node scripts/fix-escapes.mjs <files>` on plain `.js` files. In `.jsx` files fix them by hand: inside a string use the escape, and in JSX text use an expression such as `{'\uXXXX'}`. The checker reports every one, in every file your entries reach.
13. **The part file must import at every moment.** Other groups build in the same checkout and the app imports every part, so a part entry that points at a missing file breaks everyone's build. Write the spec module or component first, then add its entry. Never leave an entry whose `import()` path does not exist yet.

## Checking your work

- `node --test "src/specs/<category>/<your files>*.test.js"` — your tests (the directory form `node --test src/specs/x/` does not work on Node 22). `npm test` runs every test in the project.
- `node scripts/check-part.mjs <group>` — imports your registry part in Node and checks every entry: fields, icons, kinds, option schemas, that bespoke components exist, that text, calc, visual and image specs (and file generators) run with their defaults and examples, and that no file your entries reach (helpers, components and workers included) holds a special character. `--all` checks every group, the assembled registry (duplicate ids) and every source file under `src/` and `scripts/`.
- `npx vite build --outDir <some temp folder> --emptyOutDir` — must succeed. Do not build into `dist/` while others are working.
- In the browser, every tool opens at `#/tool/<id>` with no console errors; the maintainer runs this pass for every entry against a production build.
