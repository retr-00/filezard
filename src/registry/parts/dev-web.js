// Registry entries for the "dev-web" group. See ../index.js and docs/adding-tools.md.
import {
  Braces, Link, Brush, FilterX, Split, ListPlus, Target, Database, DatabaseZap, Parentheses, ListTree, CodeXml, FileCheck,
  CalendarClock, ArrowRightLeft, SquareTerminal, Code, SquareCode, Terminal, FileCode, Minimize2, Paintbrush, Shrink,
  GitCommitHorizontal, GitBranchPlus, Github, Activity, FileType, BookOpen, ScrollText, Table, FolderGit2, Send,
  AppWindow, Palette, Play,
} from 'lucide-react'
import { bindSpec } from '../bind.js'

// Spec modules, loaded on first use.
const jsonSpecs = () => import('../../specs/dev/dev-web-json.js')
const urlSpecs = () => import('../../specs/dev/dev-web-url.js')
const sqlSpecs = () => import('../../specs/dev/dev-web-sql.js')
const yamlSpecs = () => import('../../specs/dev/dev-web-yaml.js')
const xmlSpecs = () => import('../../specs/dev/dev-web-xml.js')
const cronSpecs = () => import('../../specs/dev/dev-web-cron.js')
const requestSpecs = () => import('../../specs/dev/dev-web-request.js')
const htmlSpecs = () => import('../../specs/dev/dev-web-html.js')
const cssSpecs = () => import('../../specs/dev/dev-web-css.js')
const gitSpecs = () => import('../../specs/dev/dev-web-git.js')

// Bespoke components.
const referenceTool = () => import('../../tools/dev/dev-web/ReferenceTool.jsx')
const gitignoreTool = () => import('../../tools/dev/dev-web/GitignoreTool.jsx')
const httpClientTool = () => import('../../tools/dev/dev-web/HttpClientTool.jsx')
const playgroundTool = () => import('../../tools/dev/dev-web/PlaygroundTool.jsx')

// How-to copy for the code playgrounds.
const playgroundGuide = (what, features) => ({
  steps: [`Write or paste ${what} in the editor, or start from the example.`, 'Press Run (or Ctrl+Enter). HTML and CSS can also update as you type.', 'See the result and the console output, and download it as an HTML file.'],
  features,
})

// How-to copy for the searchable reference lists.
const referenceGuide = (what, features) => ({
  steps: [`Type part of ${what} in the search box, or pick a group.`, 'Read the explanation; the list narrows as you type.', 'Press the copy button to copy a value.'],
  features,
})

// How-to copy for the request code generators (form in, code out).
const generatorGuide = (tool, features) => ({
  steps: [
    'Choose the method and enter the URL, headers and body.',
    'Add authentication or a timeout if the API needs them.',
    `Copy the ${tool} or download it.`,
  ],
  features,
})

const text = (module, name) => bindSpec('text', module, name)

export default [
  // ── Formatters ──────────────────────────────────────────────────────────
  {
    id: 'json-formatter', name: 'JSON Formatter', icon: Braces, kind: 'text',
    desc: 'Beautify, minify and validate JSON, with the exact line and column of any error',
    keywords: ['json beautifier', 'json validator', 'json minify', 'pretty print json', 'json lint', 'format json', 'jsonc'],
    load: text(jsonSpecs, 'jsonFormatter'),
  },
  {
    id: 'yaml-formatter', name: 'YAML Formatter', icon: ListTree, kind: 'text',
    desc: 'Check and re-indent YAML, keeping anchors, aliases and tags such as !Ref (comments are removed)',
    keywords: ['yaml beautifier', 'yaml validator', 'yaml lint', 'format yaml', 'yml formatter', 'docker compose', 'kubernetes yaml'],
    load: text(yamlSpecs, 'yamlFormatter'),
  },
  {
    id: 'xml-formatter', name: 'XML Formatter', icon: CodeXml, kind: 'text',
    desc: 'Indent or minify XML, keeping text, CDATA and xml:space="preserve" content exactly',
    keywords: ['xml beautifier', 'pretty print xml', 'xml minify', 'format xml', 'xml indent', 'svg formatter'],
    load: text(xmlSpecs, 'xmlFormatter'),
  },
  {
    id: 'xml-validator', name: 'XML Validator', icon: FileCheck, kind: 'stats',
    desc: 'Check that XML is well-formed and see exactly where it breaks',
    keywords: ['validate xml', 'xml checker', 'well-formed xml', 'xml syntax check', 'xml lint'],
    guide: {
      steps: ['Paste XML or open an .xml file.', 'See at once whether it is well-formed, or the line and column of the first problem with the text around it.', 'When it is valid, read the counts and the outline of its element structure.'],
      features: ['Exact line and column', 'Plain-words explanations', 'Checks entities, roots and characters', 'Nothing is sent to a server'],
    },
    load: text(xmlSpecs, 'xmlValidator'),
  },
  {
    id: 'html-formatter', name: 'HTML Formatter', icon: FileCode, kind: 'text',
    desc: 'Indent messy or minified HTML, including inline CSS and JavaScript',
    keywords: ['html beautifier', 'pretty print html', 'format html', 'html indent', 'unminify html'],
    load: text(htmlSpecs, 'htmlFormatter'),
  },
  {
    id: 'html-minifier', name: 'HTML Minifier', icon: Minimize2, kind: 'text',
    desc: 'Shrink HTML by removing comments and extra spaces, without touching <pre> or scripts',
    keywords: ['minify html', 'compress html', 'html compressor', 'remove whitespace html'],
    load: text(htmlSpecs, 'htmlMinifier'),
  },
  {
    id: 'css-formatter', name: 'CSS Formatter', icon: Paintbrush, kind: 'text',
    desc: 'Indent and tidy CSS, one declaration per line',
    keywords: ['css beautifier', 'pretty print css', 'format css', 'unminify css', 'css indent'],
    load: text(cssSpecs, 'cssFormatter'),
  },
  {
    id: 'css-minifier', name: 'CSS Minifier', icon: Shrink, kind: 'text',
    desc: 'Shrink CSS by removing comments and spaces, keeping the ones that change meaning',
    keywords: ['minify css', 'compress css', 'css compressor', 'css optimizer'],
    load: text(cssSpecs, 'cssMinifier'),
  },
  {
    id: 'sql-formatter', name: 'SQL Formatter', icon: Database, kind: 'text',
    desc: 'Indent and tidy SQL queries for PostgreSQL, MySQL, SQL Server, Oracle, SQLite and more',
    keywords: ['sql beautifier', 'format sql', 'pretty print sql', 'sql indent', 'query formatter', 'postgres formatter'],
    load: text(sqlSpecs, 'sqlFormatter'),
  },
  {
    id: 'sql-minifier', name: 'SQL Minifier', icon: DatabaseZap, kind: 'text',
    desc: 'Remove comments and extra whitespace from SQL without touching strings or quoted names',
    keywords: ['minify sql', 'compress sql', 'sql one line', 'remove sql comments'],
    load: text(sqlSpecs, 'sqlMinifier'),
  },
  {
    id: 'sql-in-clause', name: 'SQL IN Clause Generator', icon: Parentheses, kind: 'text',
    desc: 'Turn a pasted list of IDs or names into a quoted, escaped SQL IN (…) list',
    keywords: ['in clause', 'sql in list', 'where in', 'list to sql', 'quote values', 'comma separated values sql'],
    load: text(sqlSpecs, 'sqlInClause'),
  },

  // ── Playgrounds ─────────────────────────────────────────────────────────
  {
    id: 'html-playground', name: 'HTML, CSS & JS Playground', icon: AppWindow, kind: 'live', props: { mode: 'html' },
    desc: 'Write HTML, CSS and JavaScript and see the page and its console output as you type',
    keywords: ['code playground', 'html editor online', 'codepen alternative', 'jsfiddle', 'live html preview', 'web editor'],
    guide: playgroundGuide('HTML, CSS and JavaScript', ['Live preview', 'Console output and errors', 'Sandboxed: cannot reach this page or your files', 'Download as one HTML file']),
    load: playgroundTool,
  },
  {
    id: 'css-playground', name: 'CSS Playground', icon: Palette, kind: 'live', props: { mode: 'css' },
    desc: 'Try out CSS on a small HTML page and see the result instantly',
    keywords: ['css editor', 'css sandbox', 'test css online', 'css live preview', 'flexbox playground'],
    guide: playgroundGuide('CSS (and the HTML it styles)', ['Updates as you type', 'Example page to restyle', 'Sandboxed: cannot reach this page or your files', 'Download as one HTML file']),
    load: playgroundTool,
  },
  {
    id: 'javascript-playground', name: 'JavaScript Playground', icon: Play, kind: 'live', props: { mode: 'js' },
    desc: 'Run JavaScript in your browser and see console.log output and errors',
    keywords: ['js console', 'run javascript online', 'javascript sandbox', 'js repl', 'test javascript'],
    guide: playgroundGuide('JavaScript', ['console.log, warnings and errors', 'Optional page preview', 'Sandboxed: cannot reach this page or your files', 'Download as one HTML file']),
    load: playgroundTool,
  },

  // ── Scheduling ──────────────────────────────────────────────────────────
  {
    id: 'cron-helper', name: 'Cron Expression Helper', icon: CalendarClock, kind: 'text',
    desc: 'Explain a crontab schedule in plain English and list its next run times in your time zone',
    keywords: ['crontab', 'cron explainer', 'cron schedule', 'cron next run', 'cron parser', 'crontab guru', 'cron syntax'],
    guide: {
      steps: ['Type or paste a five-field cron expression such as 30 9 * * 1-5, or a shortcut like @daily.', 'Read what it means, field by field, and the next times it runs in your time zone or in UTC.', 'Pick a start date to check a particular day, such as a daylight-saving change.'],
      features: ['Plain-English description', 'Next runs with UTC offsets', 'Handles daylight-saving changes', 'Nothing is sent to a server'],
    },
    load: text(cronSpecs, 'cronHelper'),
  },

  // ── HTTP requests ───────────────────────────────────────────────────────
  {
    id: 'http-client', name: 'HTTP Client', icon: Send, kind: 'live', privacy: 'network',
    desc: 'Send GET, POST and other HTTP requests to an API from your browser and read the response',
    keywords: ['api tester', 'rest client', 'postman alternative', 'send http request', 'test api', 'http request online', 'cors'],
    guide: {
      steps: [
        'Choose the method, enter the URL, and add headers, a body or authentication if the API needs them.',
        'Press Send. The request goes straight from your browser to that address.',
        'Read the status, headers and body. If the server does not allow requests from other websites (CORS), copy the request as cURL and run it in a terminal.',
      ],
      features: ['JSON, form and text bodies', 'Bearer and Basic authentication', 'Never sends your cookies', 'Copy as cURL or fetch()'],
    },
    load: httpClientTool,
  },
  {
    id: 'curl-converter', name: 'cURL Converter', icon: ArrowRightLeft, kind: 'text',
    desc: 'Turn a curl command into JavaScript fetch(), Axios or HTTPie code',
    keywords: ['curl to fetch', 'curl to axios', 'curl to httpie', 'convert curl', 'copy as curl', 'curl to javascript'],
    guide: {
      steps: ['Paste a curl command, for example from your browser’s “Copy as cURL” or an API’s documentation.', 'Choose the language to convert it to.', 'Copy the code, and check the notes for anything that could not be carried over.'],
      features: ['Reads bash, zsh and Windows cmd quoting', 'Headers, JSON, forms and uploads', 'Shows what was understood', 'Nothing is sent to a server'],
    },
    load: text(requestSpecs, 'curlConverter'),
  },
  {
    id: 'curl-generator', name: 'cURL Command Generator', icon: SquareTerminal, kind: 'generator',
    desc: 'Build a curl command from a method, URL, headers, body and authentication',
    keywords: ['curl builder', 'make curl command', 'curl post json', 'curl headers', 'curl generator'],
    guide: generatorGuide('curl command', ['Correct shell quoting', 'JSON, forms and file uploads', 'Bearer and Basic authentication', 'Nothing is sent to a server']),
    load: text(requestSpecs, 'curlGenerator'),
  },
  {
    id: 'fetch-generator', name: 'fetch() Code Generator', icon: Code, kind: 'generator',
    desc: 'Write JavaScript fetch() code for an HTTP request, with headers, JSON body and auth',
    keywords: ['fetch api', 'javascript fetch example', 'fetch post json', 'fetch headers', 'http request javascript'],
    guide: generatorGuide('fetch() code', ['Ready-to-run async code', 'JSON, forms and file uploads', 'Timeouts with AbortSignal', 'Nothing is sent to a server']),
    load: text(requestSpecs, 'fetchGenerator'),
  },
  {
    id: 'axios-generator', name: 'Axios Code Generator', icon: SquareCode, kind: 'generator',
    desc: 'Write an Axios request for JavaScript or Node.js from a method, URL, headers and body',
    keywords: ['axios example', 'axios post', 'axios headers', 'axios request config', 'node http request'],
    guide: generatorGuide('Axios code', ['One request config object', 'JSON, forms and file uploads', 'Basic auth and timeouts', 'Nothing is sent to a server']),
    load: text(requestSpecs, 'axiosGenerator'),
  },
  {
    id: 'httpie-generator', name: 'HTTPie Command Generator', icon: Terminal, kind: 'generator',
    desc: 'Build an HTTPie (http) command line from a method, URL, headers and body',
    keywords: ['httpie', 'http command', 'httpie post json', 'httpie headers', 'command line http client'],
    guide: generatorGuide('HTTPie command', ['JSON fields written the HTTPie way', 'Forms and file uploads', 'Correct shell quoting', 'Nothing is sent to a server']),
    load: text(requestSpecs, 'httpieGenerator'),
  },

  // ── References ──────────────────────────────────────────────────────────
  {
    id: 'http-status', name: 'HTTP Status Codes', icon: Activity, kind: 'live', props: { dataset: 'http-status' },
    desc: 'Look up what an HTTP status code such as 404, 429 or 503 means and when servers send it',
    keywords: ['http status', 'status code', '404', '500 error', 'http error codes', 'response codes', 'redirect codes'],
    guide: referenceGuide('a code, name or meaning', ['All registered status codes', 'Plain-English explanations', 'Common nginx and Cloudflare codes', 'Works offline once loaded']),
    load: referenceTool,
  },
  {
    id: 'mime-lookup', name: 'MIME Type Lookup', icon: FileType, kind: 'live', props: { dataset: 'mime' },
    desc: 'Find the MIME type for a file extension or the extension for a type, and check a file’s real type',
    keywords: ['mime type', 'content type', 'media type', 'file extension', 'mime type list', 'file signature', 'magic bytes'],
    guide: {
      steps: ['Type an extension such as .webp or a type such as application/json.', 'Read the matching types and extensions.', 'Or choose a file to compare its extension with what its first bytes say it is.'],
      features: ['Common types by extension', 'Detects the real type from the content', 'Files are never uploaded', 'Works offline once loaded'],
    },
    load: referenceTool,
  },
  {
    id: 'http-headers-reference', name: 'HTTP Headers Reference', icon: BookOpen, kind: 'live', props: { dataset: 'http-headers' },
    desc: 'What common HTTP request and response headers do, with an example of each',
    keywords: ['http headers', 'request headers', 'response headers', 'cors headers', 'security headers', 'cache-control', 'content-type'],
    guide: referenceGuide('a header name or what it is for', ['Request and response headers', 'Examples you can copy', 'Shows which headers browsers control', 'Works offline once loaded']),
    load: referenceTool,
  },
  {
    id: 'git-commands', name: 'Git Command Reference', icon: ScrollText, kind: 'live', props: { dataset: 'git' },
    desc: 'Find the git command for a task, from undoing a commit to renaming a branch',
    keywords: ['git cheat sheet', 'git commands', 'undo git commit', 'git reset', 'git rebase', 'git stash', 'git help'],
    guide: referenceGuide('what you want to do, such as “undo commit”, or a command', ['Organised by task', 'Warnings for commands that rewrite history', 'Copy-ready commands', 'Works offline once loaded']),
    load: referenceTool,
  },
  {
    id: 'ascii-table', name: 'ASCII Table', icon: Table, kind: 'live', props: { dataset: 'ascii' },
    desc: 'All 128 ASCII codes plus Latin-1, in decimal, hex, octal and binary, with names and HTML entities',
    keywords: ['ascii codes', 'ascii chart', 'character codes', 'control characters', 'hex to ascii', 'html entities', 'latin-1'],
    guide: referenceGuide('a character, a number (65, 0x41) or a name', ['Decimal, hex, octal and binary', 'Escape sequences and HTML entities', 'Latin-1 and Windows-1252', 'Works offline once loaded']),
    load: referenceTool,
  },

  // ── Git ─────────────────────────────────────────────────────────────────
  {
    id: 'conventional-commit', name: 'Conventional Commit Builder', icon: GitCommitHorizontal, kind: 'generator',
    desc: 'Write commit messages in the Conventional Commits format, with scope, body and issue footers',
    keywords: ['commit message', 'conventional commits', 'semantic commit', 'git commit message', 'commitlint', 'breaking change'],
    guide: {
      steps: ['Pick the type of change and, if you like, a scope.', 'Write a short description, and add a body, a breaking-change note or issue numbers.', 'Copy the message or the ready-made git commit command.'],
      features: ['Follows Conventional Commits 1.0', 'Checks length and wording', 'Body wrapped at 72 characters', 'Nothing is sent to a server'],
    },
    load: text(gitSpecs, 'conventionalCommit'),
  },
  {
    id: 'gitignore-generator', name: 'Gitignore Generator', icon: FolderGit2, kind: 'generator',
    desc: 'Build a .gitignore file for your languages, frameworks, operating systems and editors',
    keywords: ['gitignore', '.gitignore', 'gitignore template', 'ignore node_modules', 'git ignore file'],
    guide: {
      steps: ['Pick the languages, frameworks, operating systems and editors your project uses.', 'Add any rules of your own.', 'Copy the result or download it, and save it as .gitignore in the top folder of your repository.'],
      features: ['Over 40 templates', 'Repeated rules merged', 'Keeps exceptions like !.env.example', 'Nothing is sent to a server'],
    },
    load: gitignoreTool,
  },
  {
    id: 'git-branch-name', name: 'Git Branch Name Generator', icon: GitBranchPlus, kind: 'text',
    desc: 'Turn task or issue titles into clean, valid git branch names like feature/PROJ-42-add-search',
    keywords: ['branch name', 'git branch naming', 'branch name from issue', 'slugify branch', 'git switch -c'],
    load: text(gitSpecs, 'gitBranchName'),
  },
  {
    id: 'github-url-parser', name: 'GitHub URL Parser', icon: Github, kind: 'text',
    desc: 'Split a GitHub link into owner, repository, branch and path, and get raw, clone and API URLs',
    keywords: ['github raw url', 'github clone url', 'github link', 'raw.githubusercontent', 'github ssh url', 'github api url'],
    guide: {
      steps: ['Paste any GitHub link: a file, folder, pull request, commit, raw file or clone URL.', 'Read the owner, repository, branch, path and line numbers in the table.', 'Copy the raw, clone, CLI or API address you need.'],
      features: ['Files, folders, issues, pull requests', 'SSH and HTTPS clone URLs', 'Raw and API links', 'Nothing is sent to GitHub'],
    },
    load: text(gitSpecs, 'githubUrlParser'),
  },

  // ── URLs ────────────────────────────────────────────────────────────────
  {
    id: 'url-parser', name: 'URL Parser', icon: Link, kind: 'text',
    desc: 'Split a URL into scheme, host, port, path, query parameters and fragment',
    keywords: ['parse url', 'url breakdown', 'url components', 'url decoder', 'punycode', 'query parameters'],
    guide: {
      steps: ['Paste a web address.', 'Read its parts in the table: host, port, path, each query parameter and the fragment.', 'Copy the parts as JSON if you need them in code.'],
      features: ['Decodes %-encoding', 'Shows international domain names', 'Lists repeated parameters', 'Nothing is sent to a server'],
    },
    load: text(urlSpecs, 'urlParser'),
  },
  {
    id: 'url-cleaner', name: 'URL Cleaner', icon: Brush, kind: 'text',
    desc: 'Strip tracking parameters such as utm_, fbclid and gclid from links, and unwrap redirect links',
    keywords: ['remove tracking from url', 'clean link', 'fbclid remover', 'gclid', 'tracking parameters', 'link cleaner', 'safe links'],
    load: text(urlSpecs, 'urlCleaner'),
  },
  {
    id: 'utm-cleaner', name: 'UTM Parameter Remover', icon: FilterX, kind: 'text',
    desc: 'Remove utm_source, utm_medium, utm_campaign and other utm_ tags from links',
    keywords: ['utm remover', 'remove utm', 'strip utm', 'utm cleaner', 'campaign parameters'],
    load: text(urlSpecs, 'utmCleaner'),
  },
  {
    id: 'query-string-parser', name: 'Query String Parser', icon: Split, kind: 'text',
    desc: 'Decode the ?name=value part of a URL into a table and JSON',
    keywords: ['parse query string', 'url parameters', 'query to json', 'decode query', 'search params'],
    load: text(urlSpecs, 'queryStringParser'),
  },
  {
    id: 'query-string-builder', name: 'Query String Builder', icon: ListPlus, kind: 'text',
    desc: 'Turn name=value lines or a JSON object into a correctly encoded query string',
    keywords: ['build query string', 'url parameters', 'json to query string', 'encode url parameters', 'urlencode'],
    load: text(urlSpecs, 'queryStringBuilder'),
  },
  {
    id: 'utm-builder', name: 'UTM Link Builder', icon: Target, kind: 'generator',
    desc: 'Add utm_source, utm_medium and utm_campaign tags to a link for campaign tracking',
    keywords: ['utm generator', 'campaign url builder', 'google analytics utm', 'tracking link', 'utm tags'],
    load: text(urlSpecs, 'utmBuilder'),
  },
]
