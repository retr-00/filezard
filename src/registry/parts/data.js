// Registry entries for the "data" group. See ../index.js and docs/adding-tools.md.
import {
  FileJson, FileSpreadsheet, Table, WandSparkles, CopyMinus, FilePenLine, FileJson2, Dices, ScanSearch, ChartColumn,
  FileSearch, TableColumnsSplit, Combine, ListFilter, FileCheck, ListTree, FileCog, GitCompareArrows, ArrowRightLeft,
  ArrowLeftRight, SeparatorVertical, FileCheck2, AlignJustify, Sigma, ChartSpline, Gauge, FileCode, FileType, Minimize2,
  ArrowDownUp, Layers, Network, MessageSquareQuote, SquareSlash, Route, FileType2, Database, DatabaseZap, TableProperties,
  Sheet, Boxes,
} from 'lucide-react'
import { bindSpec } from '../bind.js'

// Spec modules, loaded on first use.
const convertSpecs = () => import('../../specs/data/csv-convert.js')
const cleanSpecs = () => import('../../specs/data/csv-clean.js')
const inspectSpecs = () => import('../../specs/data/csv-inspect.js')
const sqlSpecs = () => import('../../specs/data/sql.js')
const jsonCsvSpecs = () => import('../../specs/data/json-csv.js')
const jsonToolSpecs = () => import('../../specs/data/json-tools.js')
const yamlSpecs = () => import('../../specs/data/yaml.js')
const jsonPathSpecs = () => import('../../specs/data/jsonpath.js')
const typescriptSpecs = () => import('../../specs/data/json-typescript.js')
const schemaSpecs = () => import('../../specs/data/json-schema.js')
const statSpecs = () => import('../../specs/data/stats.js')
const mockSpecs = () => import('../../specs/data/mock.js')

// Bespoke components.
const csvTableTool = () => import('../../tools/data/CsvTableTool.jsx')
const csvChartTool = () => import('../../tools/data/CsvChartTool.jsx')
const jsonStudioTool = () => import('../../tools/data/JsonStudioTool.jsx')
const jsonDiffTool = () => import('../../tools/data/JsonDiffTool.jsx')

const file = (module, name) => bindSpec('file', module, name)
const text = (module, name) => bindSpec('text', module, name)

// How-to copy for pages where the default for their kind does not fit.
const REPORT_GUIDE = {
  steps: [
    'Drop a CSV or TSV file into the area above, or click to choose one.',
    'The report appears as soon as the file is read; change the options to read it differently.',
    'Download the report as a CSV file if you want to keep it.',
  ],
  features: ['Reads large files in chunks', 'Nothing is uploaded', 'Delimiter detected automatically', 'Free, no sign-up required'],
}
const MISSING_GUIDE = {
  steps: [
    'Drop a CSV or TSV file into the area above, or click to choose one.',
    'Read how many values are missing in each column, and which rows have gaps.',
    'To fix them, choose to remove those rows or fill the gaps, then download the new file.',
  ],
  features: ['Counts empty cells and words like N/A', 'Fill with a value, the value above, an average or the most common value', 'Nothing is uploaded', 'Free, no sign-up required'],
}
const TABLE_GUIDE = {
  steps: [
    'Paste CSV into the box or open a CSV or TSV file.',
    'Sort by clicking a column name, search the rows, and page through the table. Very large files show their first 100,000 rows.',
    'Download the rows as CSV, TSV or JSON.',
  ],
  features: ['Sort and search', 'Large files are read in chunks', 'Nothing is uploaded', 'Free, no sign-up required'],
}
const JSON_EDITOR_GUIDE = {
  steps: [
    'Paste JSON, open a .json file or try the example.',
    'Format, minify or sort the keys, and see problems with their line and column.',
    'Browse the tree, copy a value or its path, and download the result.',
  ],
  features: ['Exact error positions', 'Collapsible tree with paths', 'Formatting keeps numbers exactly as written', 'Nothing is sent to a server'],
}
const JSON_VIEWER_GUIDE = {
  steps: [
    'Paste JSON, open a .json file or try the example.',
    'Expand and collapse the tree, or search names and values to jump to them.',
    'Select a value to copy it, its JSONPath or its JSON Pointer.',
  ],
  features: ['Collapsible tree', 'Search names and values', 'Copy paths and values', 'Nothing is sent to a server'],
}
const JSON_DIFF_GUIDE = {
  steps: [
    'Paste the original JSON on one side and the changed JSON on the other, or open two files.',
    'Choose whether the order of list items matters.',
    'Read the list of added, removed and changed values, or copy them as a JSON Patch.',
  ],
  features: ['Key order is ignored', 'Inserted and removed list items are lined up', 'JSON Patch (RFC 6902) export', 'Nothing is sent to a server'],
}
const VALIDATOR_GUIDE = {
  steps: [
    'Paste JSON or open a .json file.',
    'If something is wrong, read the line, the column and what to fix, with the spot marked.',
    'If it is valid, copy the formatted JSON or check the warnings about repeated names.',
  ],
  features: ['Plain-words error messages', 'Repeated name warnings', 'Optional comments and trailing commas', 'Nothing is sent to a server'],
}
const CHART_GUIDE = {
  steps: [
    'Paste CSV or open a CSV file.',
    'Pick the label column, the number columns, the chart type and how to group rows.',
    'Download the chart as a PNG image.',
  ],
  features: ['Bar, line, pie and scatter charts', 'Group with sum, average or count', 'PNG download', 'Nothing is uploaded'],
}

const csvKeywords = ['csv', 'spreadsheet', 'excel', 'comma separated values']
const jsonKeywords = ['json', 'javascript object notation']

export default [
  // ── CSV conversion ──────────────────────────────────────────────────────
  {
    id: 'csv-to-json', name: 'CSV to JSON Converter', icon: FileJson, kind: 'file',
    desc: 'Turn CSV or TSV files into JSON objects, lists or JSON Lines, with numbers and true/false detected',
    keywords: [...csvKeywords, 'csv to json', 'convert csv', 'json lines', 'ndjson', 'tsv to json'],
    load: file(convertSpecs, 'csvToJson'),
  },
  {
    id: 'json-to-csv', name: 'JSON to CSV Converter', icon: FileSpreadsheet, kind: 'text',
    desc: 'Turn a JSON list of objects or JSON Lines into CSV, with nested values spread into columns',
    keywords: [...jsonKeywords, 'json to csv', 'json to excel', 'export json', 'flatten json to csv'],
    load: text(jsonCsvSpecs, 'jsonToCsv'),
  },
  {
    id: 'csv-delimiter-converter', name: 'CSV Delimiter Converter', icon: SeparatorVertical, kind: 'file',
    desc: 'Switch a delimited file between commas, semicolons, tabs and pipes without breaking quoted values',
    keywords: [...csvKeywords, 'change delimiter', 'semicolon csv', 'comma to semicolon', 'pipe delimited', 'separator'],
    load: file(convertSpecs, 'csvDelimiterConverter'),
  },
  {
    id: 'tsv-to-csv', name: 'TSV to CSV Converter', icon: ArrowRightLeft, kind: 'file',
    desc: 'Turn tab-separated text into a comma-separated CSV file',
    keywords: ['tsv', 'tab separated', 'tab delimited', 'tsv to csv', 'tabs to commas', 'text to csv'],
    load: file(convertSpecs, 'tsvToCsv'),
  },
  {
    id: 'csv-to-tsv', name: 'CSV to TSV Converter', icon: ArrowLeftRight, kind: 'file',
    desc: 'Turn a CSV file into tab-separated values for pasting into spreadsheets',
    keywords: [...csvKeywords, 'csv to tsv', 'tab separated', 'tab delimited', 'commas to tabs'],
    load: file(convertSpecs, 'csvToTsv'),
  },
  {
    id: 'csv-formatter', name: 'CSV Formatter', icon: AlignJustify, kind: 'file',
    desc: 'Tidy CSV quoting and spacing, line up columns, or turn the file into a Markdown table',
    keywords: [...csvKeywords, 'format csv', 'csv beautifier', 'align csv columns', 'csv to markdown table'],
    load: file(convertSpecs, 'csvFormatter'),
  },
  {
    id: 'csv-to-sql', name: 'CSV to SQL Converter', icon: Database, kind: 'file',
    desc: 'Create CREATE TABLE and INSERT statements from a CSV file for MySQL, PostgreSQL, SQLite or SQL Server',
    keywords: [...csvKeywords, 'csv to sql', 'import csv into database', 'insert statements', 'mysql', 'postgresql', 'sqlite'],
    load: file(sqlSpecs, 'csvToSql'),
  },
  {
    id: 'json-to-sql', name: 'JSON to SQL Converter', icon: DatabaseZap, kind: 'text',
    desc: 'Create CREATE TABLE and INSERT statements from a JSON list of objects',
    keywords: [...jsonKeywords, 'json to sql', 'insert statements', 'mysql', 'postgresql', 'sqlite', 'sql server'],
    load: text(sqlSpecs, 'jsonToSql'),
  },
  {
    id: 'sql-insert-generator', name: 'SQL INSERT Generator', icon: TableProperties, kind: 'text',
    desc: 'Paste rows as CSV or JSON and get ready-to-run SQL INSERT statements',
    keywords: ['sql insert', 'insert into', 'generate insert statements', 'rows to sql', 'bulk insert', 'seed data'],
    load: text(sqlSpecs, 'sqlInsertGenerator'),
  },

  // ── CSV viewing and editing ─────────────────────────────────────────────
  {
    id: 'csv-viewer', name: 'CSV Viewer', icon: Table, kind: 'file', props: { mode: 'viewer' }, guide: TABLE_GUIDE,
    desc: 'Open a CSV or TSV file as a sortable, searchable table; very large files show their first 100,000 rows',
    keywords: [...csvKeywords, 'csv preview', 'open csv', 'view csv online', 'csv reader', 'large csv'],
    load: csvTableTool,
  },
  {
    id: 'csv-editor', name: 'CSV Editor', icon: FilePenLine, kind: 'live', props: { mode: 'editor' },
    desc: 'Edit cells, add or remove rows and columns, sort, find and replace, then save as CSV, TSV or JSON',
    keywords: [...csvKeywords, 'edit csv', 'csv studio', 'csv table editor', 'online csv editor'],
    guide: {
      steps: [
        'Paste CSV or open a file of up to 50,000 rows.',
        'Click a cell to edit it; use the toolbar to add, remove, move or rename rows and columns, sort, or find and replace.',
        'Download the result as CSV, TSV or JSON. Undo is one click away.',
      ],
      features: ['Undo every change', 'Find and replace', 'Export to CSV, TSV or JSON', 'Nothing is uploaded'],
    },
    load: csvTableTool,
  },
  {
    id: 'csv-chart-maker', name: 'CSV Chart Maker', icon: ChartColumn, kind: 'visual', guide: CHART_GUIDE,
    desc: 'Make bar, line, pie and scatter charts from CSV columns and download them as PNG images',
    keywords: [...csvKeywords, 'csv chart', 'csv graph', 'plot csv', 'bar chart', 'line chart', 'pie chart'],
    load: csvChartTool,
  },

  // ── CSV clean-up ────────────────────────────────────────────────────────
  {
    id: 'csv-cleaner', name: 'CSV Cleaner', icon: WandSparkles, kind: 'file',
    desc: 'Trim spaces, remove empty rows and columns, fix ragged rows and tidy column names in one pass',
    keywords: [...csvKeywords, 'clean csv', 'tidy data', 'remove empty rows', 'trim csv', 'fix csv'],
    load: file(cleanSpecs, 'csvCleaner'),
  },
  {
    id: 'csv-duplicate-remover', name: 'CSV Duplicate Remover', icon: CopyMinus, kind: 'file',
    desc: 'Remove duplicate rows from a CSV file, comparing whole rows or only the columns you choose',
    keywords: [...csvKeywords, 'remove duplicates', 'dedupe csv', 'duplicate rows', 'unique rows'],
    load: file(cleanSpecs, 'csvDuplicateRemover'),
  },
  {
    id: 'csv-missing-values', name: 'CSV Missing Values Finder', icon: FileSearch, kind: 'file', guide: MISSING_GUIDE,
    desc: 'Find empty and N/A cells in each column, then remove those rows or fill the gaps',
    keywords: [...csvKeywords, 'missing values', 'blank cells', 'null values', 'fill missing data', 'na values'],
    load: file(cleanSpecs, 'csvMissingValues'),
  },
  {
    id: 'csv-split-column', name: 'Split CSV Column', icon: TableColumnsSplit, kind: 'file',
    desc: 'Split one CSV column into several, for example a full name into first and last names',
    keywords: [...csvKeywords, 'split column', 'text to columns', 'separate column', 'split full name'],
    load: file(cleanSpecs, 'csvSplitColumn'),
  },
  {
    id: 'csv-merge-columns', name: 'Merge CSV Columns', icon: Combine, kind: 'file',
    desc: 'Join two or more CSV columns into one, with the separator you choose',
    keywords: [...csvKeywords, 'merge columns', 'combine columns', 'concatenate columns', 'join columns'],
    load: file(cleanSpecs, 'csvMergeColumns'),
  },
  {
    id: 'csv-sort-filter', name: 'Sort and Filter CSV', icon: ListFilter, kind: 'file',
    desc: 'Sort CSV rows by one or two columns and keep only the rows that match a condition',
    keywords: [...csvKeywords, 'sort csv', 'filter csv', 'csv query', 'top rows'],
    load: file(cleanSpecs, 'csvSortFilter'),
  },

  // ── CSV inspection ──────────────────────────────────────────────────────
  {
    id: 'csv-analyzer', name: 'CSV Analyzer', icon: ScanSearch, kind: 'file', guide: REPORT_GUIDE,
    desc: 'Profile every CSV column: type, empty cells, distinct values, min, max, average and most common values',
    keywords: [...csvKeywords, 'csv statistics', 'column profile', 'data profiling', 'csv summary'],
    load: file(inspectSpecs, 'csvAnalyzer'),
  },
  {
    id: 'csv-validator', name: 'CSV Validator', icon: FileCheck2, kind: 'file', guide: REPORT_GUIDE,
    desc: 'Check a CSV file for unclosed quotes, rows with the wrong number of values and other structural problems',
    keywords: [...csvKeywords, 'validate csv', 'csv lint', 'check csv', 'csv errors', 'broken csv'],
    load: file(inspectSpecs, 'csvValidator'),
  },

  // ── JSON ────────────────────────────────────────────────────────────────
  {
    id: 'json-editor', name: 'JSON Editor', icon: FileJson2, kind: 'text', guide: JSON_EDITOR_GUIDE,
    desc: 'Format, minify, sort and explore JSON in one place, with a collapsible tree and exact error locations',
    keywords: [...jsonKeywords, 'json studio', 'json formatter', 'json beautifier', 'pretty print json', 'json tree'],
    load: jsonStudioTool,
  },
  {
    id: 'json-viewer', name: 'JSON Viewer', icon: ListTree, kind: 'text', props: { mode: 'viewer' }, guide: JSON_VIEWER_GUIDE,
    desc: 'Browse JSON as a collapsible tree, search it and copy the path of any value',
    keywords: [...jsonKeywords, 'json tree viewer', 'json explorer', 'view json online', 'json browser'],
    load: jsonStudioTool,
  },
  {
    id: 'json-validator', name: 'JSON Validator', icon: FileCheck, kind: 'text', guide: VALIDATOR_GUIDE,
    desc: 'Check JSON and get the line, column and a plain explanation of any mistake',
    keywords: [...jsonKeywords, 'validate json', 'json lint', 'jsonlint', 'json checker', 'json syntax error'],
    load: text(jsonToolSpecs, 'jsonValidator'),
  },
  {
    id: 'json-diff', name: 'JSON Diff', icon: GitCompareArrows, kind: 'text', guide: JSON_DIFF_GUIDE,
    desc: 'Compare two JSON documents and list what was added, removed or changed, path by path',
    keywords: [...jsonKeywords, 'compare json', 'json compare', 'json difference', 'json patch'],
    load: jsonDiffTool,
  },
  {
    id: 'json-minifier', name: 'JSON Minifier', icon: Minimize2, kind: 'text',
    desc: 'Remove all spaces and line breaks from JSON without changing a single value',
    keywords: [...jsonKeywords, 'minify json', 'compress json', 'json one line'],
    load: text(jsonToolSpecs, 'jsonMinifier'),
  },
  {
    id: 'json-sort-keys', name: 'Sort JSON Keys', icon: ArrowDownUp, kind: 'text',
    desc: 'Put the keys of JSON objects in A to Z order, at every level or only the top',
    keywords: [...jsonKeywords, 'sort json', 'alphabetize json keys', 'order json keys'],
    load: text(jsonToolSpecs, 'jsonSortKeys'),
  },
  {
    id: 'json-flatten', name: 'Flatten JSON', icon: Layers, kind: 'text',
    desc: 'Turn nested JSON into one level of path keys such as "user.address.city"',
    keywords: [...jsonKeywords, 'flatten json', 'dot notation', 'nested to flat'],
    load: text(jsonToolSpecs, 'jsonFlatten'),
  },
  {
    id: 'json-unflatten', name: 'Unflatten JSON', icon: Network, kind: 'text',
    desc: 'Turn path keys such as "user.address.city" back into nested JSON objects and lists',
    keywords: [...jsonKeywords, 'unflatten json', 'dot notation to json', 'flat to nested', 'expand json'],
    load: text(jsonToolSpecs, 'jsonUnflatten'),
  },
  {
    id: 'json-escape', name: 'JSON Escape', icon: MessageSquareQuote, kind: 'text',
    desc: 'Escape quotes, backslashes and line breaks so text fits inside a JSON string',
    keywords: [...jsonKeywords, 'escape json', 'json string', 'stringify', 'escape quotes'],
    load: text(jsonToolSpecs, 'jsonEscape'),
  },
  {
    id: 'json-unescape', name: 'JSON Unescape', icon: SquareSlash, kind: 'text',
    desc: 'Turn an escaped JSON string back into plain text, and format it when it holds JSON',
    keywords: [...jsonKeywords, 'unescape json', 'unstringify', 'remove backslashes', 'decode json string'],
    load: text(jsonToolSpecs, 'jsonUnescape'),
  },
  {
    id: 'jsonpath-tester', name: 'JSONPath Tester', icon: Route, kind: 'text',
    desc: 'Try JSONPath expressions with filters, slices and wildcards on your JSON and see every match',
    keywords: [...jsonKeywords, 'jsonpath', 'json path', 'json query', 'jsonpath evaluator', 'json path finder'],
    load: text(jsonPathSpecs, 'jsonPathTester'),
  },
  {
    id: 'json-to-typescript', name: 'JSON to TypeScript', icon: FileType2, kind: 'text',
    desc: 'Generate TypeScript interfaces from sample JSON, with optional keys and union types',
    keywords: [...jsonKeywords, 'json to ts', 'typescript interface', 'json to types', 'type generator'],
    load: text(typescriptSpecs, 'jsonToTypescript'),
  },
  {
    id: 'json-schema-generator', name: 'JSON Schema Generator', icon: FileCog, kind: 'text',
    desc: 'Generate a draft-07 JSON Schema from sample JSON (types, required keys, common formats); it does not validate',
    keywords: [...jsonKeywords, 'json schema', 'generate schema', 'schema from json', 'draft-07'],
    load: text(schemaSpecs, 'jsonSchemaGenerator'),
  },
  {
    id: 'yaml-to-json', name: 'YAML to JSON Converter', icon: FileCode, kind: 'text',
    desc: 'Convert YAML to JSON, including anchors, merge keys and several documents',
    keywords: ['yaml', 'yml', 'yaml to json', 'convert yaml', 'docker compose', 'kubernetes yaml'],
    load: text(yamlSpecs, 'yamlToJson'),
  },
  {
    id: 'json-to-yaml', name: 'JSON to YAML Converter', icon: FileType, kind: 'text',
    desc: 'Convert JSON to clean YAML, quoting values that YAML would misread',
    keywords: [...jsonKeywords, 'yaml', 'yml', 'json to yaml', 'convert json'],
    load: text(yamlSpecs, 'jsonToYaml'),
  },

  // ── Statistics ──────────────────────────────────────────────────────────
  {
    id: 'statistics-calculator', name: 'Statistics Calculator', icon: Sigma, kind: 'stats',
    desc: 'Mean, median, mode, range, quartiles, variance and standard deviation for a list of numbers',
    keywords: ['descriptive statistics', 'mean median mode', 'average', 'quartiles', 'variance', 'stats'],
    load: text(statSpecs, 'statisticsCalculator'),
  },
  {
    id: 'standard-deviation-calculator', name: 'Standard Deviation Calculator', icon: ChartSpline, kind: 'stats',
    desc: 'Sample or population standard deviation and variance, worked out step by step',
    keywords: ['standard deviation', 'std dev', 'variance', 'stdev.s', 'stdev.p', 'sigma'],
    load: text(statSpecs, 'standardDeviation'),
  },
  {
    id: 'percentile-calculator', name: 'Percentile Calculator', icon: Gauge, kind: 'stats',
    desc: 'Find any percentile of a list of numbers, or the percentile rank of a value, with Excel-compatible methods',
    keywords: ['percentile', 'percentile rank', 'quartile', '90th percentile', 'percentile.inc', 'percentile.exc'],
    load: text(statSpecs, 'percentileCalculator'),
  },

  // ── Mock data ───────────────────────────────────────────────────────────
  {
    id: 'mock-data-generator', name: 'Mock Data Generator', icon: Dices, kind: 'generator',
    desc: 'Generate made-up rows of names, emails, places, numbers and dates as CSV, JSON or SQL',
    keywords: ['fake data', 'dummy data', 'test data', 'sample data', 'random data', 'seed data'],
    load: text(mockSpecs, 'mockDataGenerator'),
  },
  {
    id: 'mock-csv-generator', name: 'Mock CSV Generator', icon: Sheet, kind: 'generator',
    desc: 'Generate a CSV file of made-up test data with the columns you choose',
    keywords: [...csvKeywords, 'fake csv', 'dummy csv', 'sample csv', 'test csv data'],
    load: text(mockSpecs, 'mockCsvGenerator'),
  },
  {
    id: 'mock-json-generator', name: 'Mock JSON Generator', icon: Boxes, kind: 'generator',
    desc: 'Generate a JSON list of made-up records for testing APIs and apps',
    keywords: [...jsonKeywords, 'fake json', 'dummy json', 'sample json', 'mock api data'],
    load: text(mockSpecs, 'mockJsonGenerator'),
  },
]
