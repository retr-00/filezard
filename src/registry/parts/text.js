// Registry entries for the "text" group. See ../index.js and docs/adding-tools.md.
import {
  CaseSensitive, CaseLower, CaseUpper, Heading, Baseline, Variable, Braces, Code, Minus, Binary, Dot, Slash,
  WholeWord, LetterText, Timer, TextQuote, Pilcrow, Rows3, ChartBar,
  ArrowDownAZ, ListX, ArrowUpDown, ListMinus, Shuffle, ListOrdered,
  Eraser, Scissors, Space, RemoveFormatting, Quote, Eye,
  Link, Mail, Hash, AtSign, Sigma, Phone,
  Replace, EyeOff, Repeat, Repeat2,
  NotebookPen, BookOpenText, CodeXml, FileCode, TableOfContents, Link2, AlignLeft, FileDiff, GitCompare,
  Sparkles, Bold, Italic, Signature, Strikethrough, FlipVertical2, ALargeSmall, CircleDot, TypeOutline, Text,
} from 'lucide-react'
import { bindSpec } from '../bind.js'

// Spec modules, loaded on first use.
const caseSpecs = () => import('../../specs/text/case.js')
const statSpecs = () => import('../../specs/text/stats.js')
const lineSpecs = () => import('../../specs/text/lines.js')
const cleanSpecs = () => import('../../specs/text/clean.js')
const whitespaceSpecs = () => import('../../specs/text/whitespace.js')
const extractSpecs = () => import('../../specs/text/extract.js')
const findSpecs = () => import('../../specs/text/find.js')
const repeatSpecs = () => import('../../specs/text/repeats.js')
const markdownSpecs = () => import('../../specs/text/markdown.js')
const htmlToMarkdownSpecs = () => import('../../specs/text/html-to-markdown.js')
const fancySpecs = () => import('../../specs/text/fancy.js')
const loremSpecs = () => import('../../specs/text/lorem.js')

// Bespoke components.
const markdownTool = () => import('../../tools/text/MarkdownTool.jsx')
const diffTool = () => import('../../tools/text/TextDiffTool.jsx')
const fancyTool = () => import('../../tools/text/FancyTextTool.jsx')

// Binds a spec to the TextTool shell (bindSpec records the module and export
// name, so the registry checks can import every spec in Node).
function textSpec(module, name) {
  return bindSpec('text', module, name)
}

// How-to copy for pages where the default text guide (paste, convert, copy) does not fit.
const DIFF_GUIDE = {
  steps: [
    'Paste the original on the left (or top) and the changed version on the right, or open two files.',
    'Choose whether to compare lines, words or characters, and what to ignore.',
    'Read the highlighted differences, or copy or download them as a patch.',
  ],
  features: ['Word-level highlights', 'Ignore case or spacing', 'Patch export', 'Nothing is sent to a server'],
}
const FANCY_GUIDE = {
  steps: [
    'Type or paste your text.',
    'Every style updates as you type.',
    'Press the copy button next to the style you like and paste it anywhere.',
  ],
  features: ['Real Unicode characters', 'Works in bios, posts and chats', 'One-click copy', 'Nothing is sent to a server'],
}

const caseKeywords = ['case converter', 'change case', 'convert case']
const fancyKeywords = ['fancy text', 'font generator', 'unicode text', 'instagram fonts', 'copy and paste fonts']

export default [
  // ── Case ────────────────────────────────────────────────────────────────
  {
    id: 'case-converter', name: 'Case Converter', icon: CaseSensitive, kind: 'text',
    desc: 'Switch text between sentence, lower, UPPER, Title, camelCase, snake_case and more',
    keywords: ['uppercase', 'lowercase', 'title case', 'sentence case', 'camelcase', 'snake case', 'capitalize', 'alternating case', 'swap case'],
    load: textSpec(caseSpecs, 'caseConverter'),
  },
  {
    id: 'lowercase', name: 'Lowercase Converter', icon: CaseLower, kind: 'text',
    desc: 'Turn every letter in your text into lowercase',
    keywords: [...caseKeywords, 'lower case', 'small letters', 'caps lock'],
    load: textSpec(caseSpecs, 'lowercase'),
  },
  {
    id: 'uppercase', name: 'Uppercase Converter', icon: CaseUpper, kind: 'text',
    desc: 'Turn every letter in your text into CAPITALS',
    keywords: [...caseKeywords, 'upper case', 'all caps', 'capital letters'],
    load: textSpec(caseSpecs, 'uppercase'),
  },
  {
    id: 'title-case', name: 'Title Case Converter', icon: Heading, kind: 'text',
    desc: 'Capitalize headlines and titles, keeping short words like “of” and “the” lowercase',
    keywords: [...caseKeywords, 'headline', 'capitalize title', 'title capitalization'],
    load: textSpec(caseSpecs, 'titleCase'),
  },
  {
    id: 'sentence-case', name: 'Sentence Case Converter', icon: Baseline, kind: 'text',
    desc: 'Fix text typed in capitals: lowercase it and capitalize each sentence',
    keywords: [...caseKeywords, 'caps lock fix', 'capitalize sentences'],
    load: textSpec(caseSpecs, 'sentenceCase'),
  },
  {
    id: 'camel-case', name: 'Camel Case Converter', icon: Variable, kind: 'text',
    desc: 'Turn phrases into camelCase names for variables and functions',
    keywords: [...caseKeywords, 'camelcase', 'lower camel case', 'variable name'],
    load: textSpec(caseSpecs, 'camelCase'),
  },
  {
    id: 'pascal-case', name: 'Pascal Case Converter', icon: Braces, kind: 'text',
    desc: 'Turn phrases into PascalCase names for classes and components',
    keywords: [...caseKeywords, 'pascalcase', 'upper camel case', 'class name'],
    load: textSpec(caseSpecs, 'pascalCase'),
  },
  {
    id: 'snake-case', name: 'Snake Case Converter', icon: Code, kind: 'text',
    desc: 'Turn phrases into snake_case names joined by underscores',
    keywords: [...caseKeywords, 'snake_case', 'underscore', 'python variable'],
    load: textSpec(caseSpecs, 'snakeCase'),
  },
  {
    id: 'kebab-case', name: 'Kebab Case Converter', icon: Minus, kind: 'text',
    desc: 'Turn phrases into kebab-case names joined by hyphens, as used in URLs and CSS',
    keywords: [...caseKeywords, 'kebab-case', 'hyphen case', 'dash case', 'spinal case'],
    load: textSpec(caseSpecs, 'kebabCase'),
  },
  {
    id: 'constant-case', name: 'Constant Case Converter', icon: Binary, kind: 'text',
    desc: 'Turn phrases into CONSTANT_CASE names for constants and environment variables',
    keywords: [...caseKeywords, 'screaming snake case', 'upper snake case', 'env variable'],
    load: textSpec(caseSpecs, 'constantCase'),
  },
  {
    id: 'dot-case', name: 'Dot Case Converter', icon: Dot, kind: 'text',
    desc: 'Turn phrases into dot.case names for config keys and translation strings',
    keywords: [...caseKeywords, 'dot.case', 'dot notation', 'period case'],
    load: textSpec(caseSpecs, 'dotCase'),
  },
  {
    id: 'path-case', name: 'Path Case Converter', icon: Slash, kind: 'text',
    desc: 'Turn phrases into path/case segments joined by slashes',
    keywords: [...caseKeywords, 'path/case', 'slash case', 'url path'],
    load: textSpec(caseSpecs, 'pathCase'),
  },

  // ── Counting and analysis ───────────────────────────────────────────────
  {
    id: 'word-counter', name: 'Word Counter', icon: WholeWord, kind: 'stats',
    desc: 'Count words, characters, sentences and paragraphs as you type',
    keywords: ['word count', 'count words', 'essay length', 'character count'],
    load: textSpec(statSpecs, 'wordCounter'),
  },
  {
    id: 'character-counter', name: 'Character Counter', icon: LetterText, kind: 'stats',
    desc: 'Count characters, letters, spaces and bytes, and check text against a length limit',
    keywords: ['letter count', 'count characters', 'character limit', 'tweet length', 'meta description length'],
    load: textSpec(statSpecs, 'characterCounter'),
  },
  {
    id: 'reading-time', name: 'Reading Time Estimator', icon: Timer, kind: 'stats',
    desc: 'Estimate how long your text takes to read silently or to say out loud',
    keywords: ['reading time', 'speaking time', 'speech length', 'words per minute', 'how long to read'],
    load: textSpec(statSpecs, 'readingTime'),
  },
  {
    id: 'sentence-counter', name: 'Sentence Counter', icon: TextQuote, kind: 'stats',
    desc: 'Count sentences and see how long each one is',
    keywords: ['count sentences', 'sentence length', 'number of sentences'],
    load: textSpec(statSpecs, 'sentenceCounter'),
  },
  {
    id: 'paragraph-counter', name: 'Paragraph Counter', icon: Pilcrow, kind: 'stats',
    desc: 'Count the paragraphs in your text and the words in each',
    keywords: ['count paragraphs', 'number of paragraphs', 'paragraph length'],
    load: textSpec(statSpecs, 'paragraphCounter'),
  },
  {
    id: 'line-counter', name: 'Line Counter', icon: Rows3, kind: 'stats',
    desc: 'Count lines, empty lines and the longest line in any text',
    keywords: ['count lines', 'number of lines', 'line count'],
    load: textSpec(statSpecs, 'lineCounter'),
  },
  {
    id: 'text-analyzer', name: 'Text Analyzer', icon: ChartBar, kind: 'stats',
    desc: 'See word frequency, readability, vocabulary and length statistics for your text',
    keywords: ['word frequency', 'readability', 'flesch', 'keyword density', 'text statistics'],
    load: textSpec(statSpecs, 'textAnalyzer'),
  },

  // ── Lines ───────────────────────────────────────────────────────────────
  {
    id: 'sort-lines', name: 'Sort Lines', icon: ArrowDownAZ, kind: 'text',
    desc: 'Sort lines alphabetically, naturally, by number or by length',
    keywords: ['alphabetize', 'sort alphabetically', 'sort list', 'a to z', 'natural sort'],
    load: textSpec(lineSpecs, 'sortLinesSpec'),
  },
  {
    id: 'remove-duplicate-lines', name: 'Remove Duplicate Lines', icon: ListX, kind: 'text',
    desc: 'Delete repeated lines, or list only the lines that repeat or appear once',
    keywords: ['dedupe', 'unique lines', 'remove duplicates', 'deduplicate list', 'distinct lines'],
    load: textSpec(lineSpecs, 'removeDuplicateLines'),
  },
  {
    id: 'reverse-lines', name: 'Reverse Lines', icon: ArrowUpDown, kind: 'text',
    desc: 'Flip the order of lines, or reverse the words or letters in each line',
    keywords: ['reverse order', 'flip lines', 'reverse text', 'backwards text', 'reverse words'],
    load: textSpec(lineSpecs, 'reverseLines'),
  },
  {
    id: 'remove-empty-lines', name: 'Remove Empty Lines', icon: ListMinus, kind: 'text',
    desc: 'Delete blank lines, or squeeze runs of them into one',
    keywords: ['blank lines', 'delete empty lines', 'remove blank lines'],
    load: textSpec(lineSpecs, 'removeEmptyLines'),
  },
  {
    id: 'shuffle-lines', name: 'Shuffle Lines', icon: Shuffle, kind: 'text',
    desc: 'Put lines in a fair random order, for draws, quizzes and playlists',
    keywords: ['randomize lines', 'random order', 'shuffle list', 'randomize list'],
    guide: {
      steps: ['Paste one item per line, or open a text file.', 'Press Shuffle lines; press it again for a new order.', 'Copy the result or download it as a file.'],
      features: ['Fair shuffle using your browser’s secure random numbers', 'Keeps every line', 'Nothing is sent to a server', 'Free, no sign-up required'],
    },
    load: textSpec(lineSpecs, 'shuffleLines'),
  },
  {
    id: 'add-line-numbers', name: 'Line Numbers', icon: ListOrdered, kind: 'text',
    desc: 'Number each line of text, or strip existing line numbers',
    keywords: ['add line numbers', 'number lines', 'remove line numbers', 'numbered list'],
    load: textSpec(lineSpecs, 'lineNumbers'),
  },

  // ── Cleaning ────────────────────────────────────────────────────────────
  {
    id: 'text-cleaner', name: 'Text Cleaner', icon: Eraser, kind: 'text',
    desc: 'Remove invisible characters, extra spaces and blank lines, and straighten quotes in one go',
    keywords: ['clean text', 'remove formatting', 'zero width space', 'fix pasted text', 'pdf line breaks'],
    load: textSpec(cleanSpecs, 'textCleaner'),
  },
  {
    id: 'trim-whitespace', name: 'Trim Whitespace', icon: Scissors, kind: 'text',
    desc: 'Remove spaces and tabs from the start and end of every line',
    keywords: ['trim', 'leading spaces', 'trailing spaces', 'strip whitespace'],
    load: textSpec(cleanSpecs, 'trimWhitespace'),
  },
  {
    id: 'remove-extra-spaces', name: 'Remove Extra Spaces', icon: Space, kind: 'text',
    desc: 'Replace double spaces and tabs with single spaces',
    keywords: ['double spaces', 'multiple spaces', 'collapse whitespace', 'remove spaces'],
    load: textSpec(cleanSpecs, 'removeExtraSpacesSpec'),
  },
  {
    id: 'strip-html-tags', name: 'Strip HTML Tags', icon: RemoveFormatting, kind: 'text',
    desc: 'Turn HTML into readable plain text, keeping paragraphs and decoding entities',
    keywords: ['html to text', 'remove html', 'html stripper', 'plain text'],
    load: textSpec(cleanSpecs, 'stripHtmlTags'),
  },
  {
    id: 'smart-quotes', name: 'Smart Quotes Converter', icon: Quote, kind: 'text',
    desc: 'Change straight quotes to curly “typographic” quotes, or back again',
    keywords: ['curly quotes', 'straight quotes', 'typographic quotes', 'apostrophe', 'em dash'],
    load: textSpec(cleanSpecs, 'smartQuotes'),
  },
  {
    id: 'whitespace-visualizer', name: 'Whitespace Visualizer', icon: Eye, kind: 'text',
    desc: 'Show spaces, tabs, line breaks and hidden characters such as zero-width spaces',
    keywords: ['invisible characters', 'show whitespace', 'zero width space detector', 'tabs vs spaces', 'crlf'],
    load: textSpec(whitespaceSpecs, 'whitespaceVisualizer'),
  },

  // ── Extracting ──────────────────────────────────────────────────────────
  {
    id: 'extract-urls', name: 'Extract URLs', icon: Link, kind: 'text',
    desc: 'Pull every web link out of text, HTML or an email',
    keywords: ['url extractor', 'link extractor', 'find links', 'get urls'],
    load: textSpec(extractSpecs, 'extractUrls'),
  },
  {
    id: 'extract-emails', name: 'Extract Emails', icon: Mail, kind: 'text',
    desc: 'Pull every email address out of text, a CSV or a document',
    keywords: ['email extractor', 'find email addresses', 'email list'],
    load: textSpec(extractSpecs, 'extractEmails'),
  },
  {
    id: 'extract-hashtags', name: 'Extract Hashtags', icon: Hash, kind: 'text',
    desc: 'List every #hashtag used in a post, caption or comment thread',
    keywords: ['hashtag extractor', 'find hashtags', 'hashtag list'],
    load: textSpec(extractSpecs, 'extractHashtags'),
  },
  {
    id: 'extract-mentions', name: 'Extract Mentions', icon: AtSign, kind: 'text',
    desc: 'List every @username mentioned in a post or chat',
    keywords: ['mention extractor', 'find usernames', 'at mentions', 'handles'],
    load: textSpec(extractSpecs, 'extractMentions'),
  },
  {
    id: 'extract-numbers', name: 'Extract Numbers', icon: Sigma, kind: 'text',
    desc: 'Pull every number out of text and see their sum, average and range',
    keywords: ['number extractor', 'find numbers', 'sum numbers in text', 'get digits'],
    load: textSpec(extractSpecs, 'extractNumbers'),
  },
  {
    id: 'extract-phone-numbers', name: 'Extract Phone Numbers', icon: Phone, kind: 'text',
    desc: 'Find text shaped like phone numbers and list it',
    keywords: ['phone number extractor', 'find phone numbers', 'telephone numbers'],
    load: textSpec(extractSpecs, 'extractPhoneNumbers'),
  },

  // ── Find, replace and redact ────────────────────────────────────────────
  {
    id: 'find-and-replace', name: 'Find and Replace', icon: Replace, kind: 'text',
    desc: 'Replace words or patterns throughout a text, with optional regular expressions',
    keywords: ['search and replace', 'replace text', 'regex replace', 'substitute'],
    load: textSpec(findSpecs, 'findReplace'),
  },
  {
    id: 'text-redactor', name: 'Text Redactor', icon: EyeOff, kind: 'text',
    desc: 'Replace words you list, plus email addresses, phone and card numbers, with [REDACTED] before sharing',
    keywords: ['redact', 'anonymize', 'remove personal data', 'mask', 'pii', 'censor'],
    load: textSpec(findSpecs, 'textRedactor'),
  },
  {
    id: 'duplicate-word-finder', name: 'Duplicate Word Finder', icon: Repeat, kind: 'text',
    desc: 'Find overused words and accidental doubles like “the the”',
    keywords: ['repeated words', 'word repetition', 'doubled words', 'overused words'],
    load: textSpec(repeatSpecs, 'duplicateWordFinder'),
  },
  {
    id: 'repeated-phrase-finder', name: 'Repeated Phrase Finder', icon: Repeat2, kind: 'text',
    desc: 'Find phrases of two or more words that you use more than once',
    keywords: ['repeated phrases', 'phrase frequency', 'n-grams', 'cliches'],
    load: textSpec(repeatSpecs, 'repeatedPhraseFinder'),
  },

  // ── Markdown ────────────────────────────────────────────────────────────
  {
    id: 'markdown-editor', name: 'Markdown Editor', icon: NotebookPen, kind: 'text',
    desc: 'Write Markdown with a formatting toolbar and a live preview, then save it as .md or HTML',
    keywords: ['md editor', 'markdown writer', 'readme editor', 'markdown online'],
    guide: {
      steps: [
        'Write in the editor, use the toolbar or shortcuts (Ctrl+B, Ctrl+I, Ctrl+K), or open a .md file.',
        'Watch the preview update beside the text, or switch between Write and Preview.',
        'Download the result as Markdown or as an HTML page, or copy the HTML.',
      ],
      features: ['Live, safe preview', 'Tables, task lists and code blocks', 'Download .md or .html', 'Never contacts other sites'],
    },
    load: markdownTool,
  },
  {
    id: 'markdown-preview', name: 'Markdown Preview', icon: BookOpenText, kind: 'text', props: { mode: 'preview' },
    desc: 'Paste Markdown and see it rendered the way GitHub-style viewers show it',
    keywords: ['markdown viewer', 'md viewer', 'render markdown', 'readme preview'],
    guide: {
      steps: ['Paste Markdown or open a .md file.', 'See it rendered below as you type.', 'Copy the HTML or download it as a page if you need it.'],
      features: ['Safe, sandboxed preview', 'Tables, task lists and code blocks', 'Section links work', 'Never contacts other sites'],
    },
    load: markdownTool,
  },
  {
    id: 'markdown-to-html', name: 'Markdown to HTML', icon: CodeXml, kind: 'text', props: { mode: 'html' },
    desc: 'Convert Markdown into clean HTML code, with a preview',
    keywords: ['md to html', 'markdown converter', 'convert markdown'],
    guide: {
      steps: ['Paste Markdown or open a .md file.', 'Choose whether to remove unsafe HTML and whether to build a complete page.', 'Copy the HTML or download it as a file.'],
      features: ['Removes scripts by default', 'Heading ids for section links', 'Complete page option', 'Nothing is sent to a server'],
    },
    load: markdownTool,
  },
  {
    id: 'html-to-markdown', name: 'HTML to Markdown', icon: FileCode, kind: 'text',
    desc: 'Convert HTML, including tables and task lists, into clean Markdown',
    keywords: ['html to md', 'convert html', 'web page to markdown'],
    load: textSpec(htmlToMarkdownSpecs, 'htmlToMarkdownSpec'),
  },
  {
    id: 'markdown-toc', name: 'Markdown Table of Contents', icon: TableOfContents, kind: 'text',
    desc: 'Build a linked table of contents from the headings in a Markdown file',
    keywords: ['markdown toc', 'toc generator', 'readme contents', 'table of contents generator'],
    load: textSpec(markdownSpecs, 'markdownTocSpec'),
  },
  {
    id: 'markdown-link-extractor', name: 'Markdown Link Extractor', icon: Link2, kind: 'text',
    desc: 'List every link and image in a Markdown document, including reference links',
    keywords: ['markdown links', 'extract links from markdown', 'readme links', 'link checker list'],
    load: textSpec(markdownSpecs, 'markdownLinkExtractor'),
  },
  {
    id: 'markdown-formatter', name: 'Markdown Formatter', icon: AlignLeft, kind: 'text',
    desc: 'Tidy Markdown: consistent headings and bullets, aligned tables, clean spacing',
    keywords: ['markdown beautifier', 'format markdown', 'markdown lint', 'align markdown table'],
    load: textSpec(markdownSpecs, 'markdownFormatter'),
  },
  {
    id: 'markdown-diff', name: 'Markdown Diff', icon: FileDiff, kind: 'text', props: { markdown: true }, guide: DIFF_GUIDE,
    desc: 'Compare two Markdown documents, by source or by the text readers see',
    keywords: ['compare markdown', 'markdown compare', 'md diff', 'readme diff'],
    load: diffTool,
  },

  // ── Compare ─────────────────────────────────────────────────────────────
  {
    id: 'text-diff', name: 'Text Diff', icon: GitCompare, kind: 'text', guide: DIFF_GUIDE,
    desc: 'Compare two texts and see what was added, removed or changed',
    keywords: ['diff checker', 'compare text', 'text compare', 'difference checker', 'compare documents'],
    load: diffTool,
  },

  // ── Fancy text ──────────────────────────────────────────────────────────
  {
    id: 'fancy-text-generator', name: 'Fancy Text Generator', icon: Sparkles, kind: 'text', guide: FANCY_GUIDE,
    desc: 'Turn text into 30 Unicode styles you can copy and paste anywhere',
    keywords: [...fancyKeywords, 'cool text', 'stylish text', 'aesthetic text'],
    load: fancyTool,
  },
  {
    id: 'bold-text-generator', name: 'Bold Text Generator', icon: Bold, kind: 'text', props: { group: 'bold' }, guide: FANCY_GUIDE,
    desc: 'Make bold text you can paste where formatting is not allowed',
    keywords: [...fancyKeywords, 'bold font', 'bold letters', 'bold unicode'],
    load: fancyTool,
  },
  {
    id: 'italic-text-generator', name: 'Italic Text Generator', icon: Italic, kind: 'text', props: { group: 'italic' }, guide: FANCY_GUIDE,
    desc: 'Make italic text you can paste into bios, posts and chats',
    keywords: [...fancyKeywords, 'italic font', 'slanted text'],
    load: fancyTool,
  },
  {
    id: 'cursive-text-generator', name: 'Cursive Text Generator', icon: Signature, kind: 'text', props: { group: 'cursive' }, guide: FANCY_GUIDE,
    desc: 'Turn text into flowing script letters you can copy and paste',
    keywords: [...fancyKeywords, 'cursive font', 'script font', 'handwriting text'],
    load: fancyTool,
  },
  {
    id: 'strikethrough-text', name: 'Strikethrough Text Generator', icon: Strikethrough, kind: 'text', props: { group: 'strike' }, guide: FANCY_GUIDE,
    desc: 'Cross out or underline text with characters that paste anywhere',
    keywords: [...fancyKeywords, 'strike through', 'crossed out text', 'underline text'],
    load: fancyTool,
  },
  {
    id: 'upside-down-text', name: 'Upside Down Text Generator', icon: FlipVertical2, kind: 'text', props: { group: 'upsideDown' }, guide: FANCY_GUIDE,
    desc: 'Flip text upside down or write it backwards',
    keywords: [...fancyKeywords, 'flip text', 'backwards text', 'mirror text', 'rotate text'],
    load: fancyTool,
  },
  {
    id: 'small-caps-text', name: 'Small Caps Generator', icon: ALargeSmall, kind: 'text', props: { group: 'smallCaps' }, guide: FANCY_GUIDE,
    desc: 'Write in small capital letters (sᴍᴀʟʟ ᴄᴀᴘs) or tiny superscript letters',
    keywords: [...fancyKeywords, 'small capitals', 'tiny text', 'superscript text'],
    load: fancyTool,
  },
  {
    id: 'bubble-text', name: 'Bubble Text Generator', icon: CircleDot, kind: 'text', props: { group: 'bubble' }, guide: FANCY_GUIDE,
    desc: 'Put letters in white or black circles and squares (ⓑⓤⓑⓑⓛⓔ)',
    keywords: [...fancyKeywords, 'circle letters', 'bubble letters', 'square letters'],
    load: fancyTool,
  },
  {
    id: 'fancy-to-plain-text', name: 'Fancy Text to Plain Text', icon: TypeOutline, kind: 'text',
    desc: 'Turn bold, cursive, bubble and other fancy Unicode letters back into normal text',
    keywords: ['unfancy', 'normal text', 'remove font', 'unicode to text', 'plain letters'],
    load: textSpec(fancySpecs, 'fancyToPlainSpec'),
  },

  // ── Generators ──────────────────────────────────────────────────────────
  {
    id: 'lorem-ipsum', name: 'Lorem Ipsum Generator', icon: Text, kind: 'generator',
    desc: 'Generate placeholder paragraphs, sentences or words as text or HTML',
    keywords: ['placeholder text', 'dummy text', 'filler text', 'lipsum'],
    load: textSpec(loremSpecs, 'loremIpsum'),
  },
]
