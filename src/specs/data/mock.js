// Mock data generator (TextTool spec, no input): rows of made-up people,
// places, products, numbers and dates as CSV, TSV, JSON, JSON Lines or SQL.
// Values come from a small seeded generator (mulberry32), so the same seed and
// settings always give the same rows; without a seed a random one is chosen
// with Math.random. This is sample data, not security material.
// Emails use example.com/.org/.net, phone numbers the 555-01xx range kept for
// fiction, and IP addresses the documentation ranges, so none of them is real.
import { preset, formatNumber } from '../util.js'
import { WORDS, sentence, paragraph } from '../text/lorem.js'
import { csvLine, splitList, uniqueNames } from './csv-core.js'
import { sqlWriter, columnTracker, DIALECTS } from './sql.js'
import { setOwn } from './objects.js'

/** 32-bit seed from any text (FNV-1a). */
export function hashSeed(text) {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** mulberry32: a small, fast, seedable generator of numbers in [0, 1). */
export function seededRandom(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const FIRST = ['Ada', 'Ben', 'Chloe', 'Daniel', 'Elena', 'Farid', 'Grace', 'Hiro', 'Isla', 'Jamal', 'Kaito', 'Lena', 'Marco', 'Nadia', 'Oscar', 'Priya',
  'Quinn', 'Rosa', 'Samuel', 'Tara', 'Umar', 'Vera', 'William', 'Ximena', 'Yusuf', 'Zoe', 'Amara', 'Bruno', 'Carmen', 'Dmitri', 'Emeka', 'Fatima',
  'Gabriel', 'Hana', 'Ivan', 'Julia', 'Kofi', 'Leila', 'Mateo', 'Nina', 'Omar', 'Paula', 'Ravi', 'Sofia', 'Tomas', 'Ursula', 'Victor', 'Wen',
  'Yara', 'Zane', 'Aisha', 'Diego', 'Ingrid', 'Lucas', 'Mei', 'Noah', 'Olga', 'Pedro', 'Sara', 'Theo', 'Akira', 'Elif', 'Maya', 'Rafael']
const LAST = ['Abbott', 'Bauer', 'Castillo', 'Dubois', 'Eriksen', 'Fischer', 'Garcia', 'Haddad', 'Ito', 'Jensen', 'Kowalski', 'Lopez', 'Moreau',
  'Nakamura', 'Okafor', 'Patel', 'Quintero', 'Rossi', 'Schmidt', 'Tanaka', 'Ueda', 'Varga', 'Wagner', 'Xu', 'Yilmaz', 'Zimmermann', 'Adeyemi',
  'Brennan', 'Chen', 'Delgado', 'Evans', 'Ferreira', 'Gupta', 'Horvat', 'Ivanova', 'Johansson', 'Kim', 'Larsen', 'Mendes', 'Novak', "O'Brien",
  'Petrov', 'Reyes', 'Silva', 'Tran', 'Usman', 'Vasquez', 'Walsh', 'Young', 'Zhang', 'Morales', 'Nguyen', 'Andersson', 'Bianchi', 'Costa',
  'Dimitrov', 'Fraser', 'Hughes', 'Kaur', 'Lindqvist', 'Murphy', 'Sato', 'Torres', 'Moreno']
// [city, country, ISO country code, latitude, longitude]
const PLACES = [
  ['London', 'United Kingdom', 'GB', 51.5072, -0.1276], ['Manchester', 'United Kingdom', 'GB', 53.4808, -2.2426], ['Dublin', 'Ireland', 'IE', 53.3498, -6.2603],
  ['Paris', 'France', 'FR', 48.8566, 2.3522], ['Lyon', 'France', 'FR', 45.764, 4.8357], ['Berlin', 'Germany', 'DE', 52.52, 13.405],
  ['Munich', 'Germany', 'DE', 48.1351, 11.582], ['Madrid', 'Spain', 'ES', 40.4168, -3.7038], ['Barcelona', 'Spain', 'ES', 41.3874, 2.1686],
  ['Lisbon', 'Portugal', 'PT', 38.7223, -9.1393], ['Rome', 'Italy', 'IT', 41.9028, 12.4964], ['Milan', 'Italy', 'IT', 45.4642, 9.19],
  ['Amsterdam', 'Netherlands', 'NL', 52.3676, 4.9041], ['Brussels', 'Belgium', 'BE', 50.8503, 4.3517], ['Vienna', 'Austria', 'AT', 48.2082, 16.3738],
  ['Zurich', 'Switzerland', 'CH', 47.3769, 8.5417], ['Stockholm', 'Sweden', 'SE', 59.3293, 18.0686], ['Oslo', 'Norway', 'NO', 59.9139, 10.7522],
  ['Copenhagen', 'Denmark', 'DK', 55.6761, 12.5683], ['Helsinki', 'Finland', 'FI', 60.1699, 24.9384], ['Warsaw', 'Poland', 'PL', 52.2297, 21.0122],
  ['Prague', 'Czechia', 'CZ', 50.0755, 14.4378], ['Athens', 'Greece', 'GR', 37.9838, 23.7275], ['Istanbul', 'Türkiye', 'TR', 41.0082, 28.9784],
  ['New York', 'United States', 'US', 40.7128, -74.006], ['Chicago', 'United States', 'US', 41.8781, -87.6298], ['San Francisco', 'United States', 'US', 37.7749, -122.4194],
  ['Austin', 'United States', 'US', 30.2672, -97.7431], ['Toronto', 'Canada', 'CA', 43.6532, -79.3832], ['Vancouver', 'Canada', 'CA', 49.2827, -123.1207],
  ['Mexico City', 'Mexico', 'MX', 19.4326, -99.1332], ['São Paulo', 'Brazil', 'BR', -23.5558, -46.6396], ['Buenos Aires', 'Argentina', 'AR', -34.6037, -58.3816],
  ['Bogotá', 'Colombia', 'CO', 4.711, -74.0721], ['Lagos', 'Nigeria', 'NG', 6.5244, 3.3792], ['Nairobi', 'Kenya', 'KE', -1.2921, 36.8219],
  ['Cape Town', 'South Africa', 'ZA', -33.9249, 18.4241], ['Cairo', 'Egypt', 'EG', 30.0444, 31.2357], ['Dubai', 'United Arab Emirates', 'AE', 25.2048, 55.2708],
  ['Mumbai', 'India', 'IN', 19.076, 72.8777], ['Bengaluru', 'India', 'IN', 12.9716, 77.5946], ['Singapore', 'Singapore', 'SG', 1.3521, 103.8198],
  ['Tokyo', 'Japan', 'JP', 35.6762, 139.6503], ['Osaka', 'Japan', 'JP', 34.6937, 135.5023], ['Seoul', 'South Korea', 'KR', 37.5665, 126.978],
  ['Sydney', 'Australia', 'AU', -33.8688, 151.2093], ['Melbourne', 'Australia', 'AU', -37.8136, 144.9631], ['Auckland', 'New Zealand', 'NZ', -36.8485, 174.7633],
]
const STREETS = ['Oak', 'Maple', 'Cedar', 'Elm', 'Pine', 'Willow', 'Birch', 'Mill', 'Church', 'Station', 'Park', 'Lake', 'River', 'Hill', 'Bridge', 'Market', 'School', 'Garden', 'Harbor', 'Meadow', 'Orchard', 'Spring', 'Sunset', 'Valley']
const STREET_TYPES = ['Street', 'Road', 'Avenue', 'Lane', 'Way', 'Drive', 'Place', 'Court']
const COMPANY_A = ['Bright', 'Blue', 'North', 'Summit', 'Pioneer', 'Silver', 'Rapid', 'Green', 'Atlas', 'Harbor', 'Maple', 'Nova', 'Crest', 'Prime', 'Clear', 'Golden', 'Urban', 'Vertex', 'Cobalt', 'Lumen']
const COMPANY_B = ['Systems', 'Labs', 'Works', 'Foods', 'Logistics', 'Analytics', 'Studio', 'Media', 'Health', 'Energy', 'Partners', 'Robotics', 'Textiles', 'Software', 'Outfitters', 'Supply', 'Ventures', 'Design']
const COMPANY_C = ['Ltd', 'Inc.', 'LLC', 'GmbH', 'Group', 'Co.']
const JOBS = ['Software Engineer', 'Data Analyst', 'Product Manager', 'Account Executive', 'Marketing Specialist', 'UX Designer', 'Operations Manager',
  'Customer Success Manager', 'HR Coordinator', 'Financial Analyst', 'Sales Representative', 'Project Manager', 'Content Writer', 'QA Engineer',
  'DevOps Engineer', 'Office Manager', 'Research Scientist', 'Support Specialist', 'Business Analyst', 'Graphic Designer', 'Accountant', 'Nurse',
  'Teacher', 'Electrician', 'Chef', 'Logistics Coordinator', 'Legal Assistant', 'Data Engineer', 'Recruiter', 'Store Manager']
const DEPARTMENTS = ['Engineering', 'Sales', 'Marketing', 'Finance', 'Operations', 'Support', 'Human Resources', 'Legal', 'Product', 'Design', 'Research', 'Logistics']
const PRODUCT_A = ['Compact', 'Classic', 'Ergonomic', 'Wireless', 'Portable', 'Deluxe', 'Smart', 'Recycled', 'Handmade', 'Waterproof']
const PRODUCT_B = ['Oak', 'Steel', 'Cotton', 'Bamboo', 'Leather', 'Ceramic', 'Glass', 'Wool', 'Aluminium', 'Linen']
const PRODUCT_C = ['Desk Lamp', 'Backpack', 'Water Bottle', 'Notebook', 'Chair', 'Headphones', 'Mug', 'Keyboard', 'Jacket', 'Plant Pot', 'Bookshelf', 'Blanket', 'Wallet', 'Sunglasses', 'Speaker']
const CURRENCIES = ['USD', 'EUR', 'GBP', 'JPY', 'CAD', 'AUD', 'CHF', 'SEK', 'INR', 'BRL', 'MXN', 'ZAR', 'SGD', 'NZD']
const MAIL_DOMAINS = ['example.com', 'example.org', 'example.net']
const WEB_HOSTS = ['www.example.com', 'shop.example.org', 'blog.example.net', 'app.example.com']
const AREA_CODES = ['202', '212', '213', '305', '312', '415', '512', '617', '702', '919']
const IP_RANGES = ['192.0.2', '198.51.100', '203.0.113']

const plain = text => text.normalize('NFKD').replace(/[\u0300-\u036F]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '')
const pad = (n, width = 2) => String(n).padStart(width, '0')
const num = (value, fallback) => (value === undefined || value === '' || !Number.isFinite(Number(value)) ? fallback : Number(value))
const day = text => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(text ?? '').trim())
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : NaN
}

/**
 * Field types. make(ctx, args) returns the value; kind is used by JSON and SQL output.
 * ctx: { index, random, pick, int, person(), place() }.
 */
export const FIELD_TYPES = {
  row: { label: 'row number', aliases: ['row', 'row number', 'id', 'index', 'sequence'], kind: 'integer', make: (c, a) => num(a[0], 1) + c.index },
  uuid: { label: 'uuid', aliases: ['uuid', 'guid'], make: c => {
    const hex = Array.from({ length: 32 }, () => c.int(0, 15).toString(16))
    hex[12] = '4'
    hex[16] = (8 + c.int(0, 3)).toString(16)
    const h = hex.join('')
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
  } },
  firstName: { label: 'first name', aliases: ['first name', 'firstname', 'given name'], make: c => c.person().first },
  lastName: { label: 'last name', aliases: ['last name', 'lastname', 'surname', 'family name'], make: c => c.person().last },
  fullName: { label: 'full name', aliases: ['full name', 'name', 'fullname'], make: c => `${c.person().first} ${c.person().last}` },
  email: { label: 'email', aliases: ['email', 'e-mail', 'email address'], make: c => c.person().email },
  username: { label: 'username', aliases: ['username', 'user name', 'login', 'handle'], make: c => c.person().username },
  phone: { label: 'phone', aliases: ['phone', 'phone number', 'telephone', 'mobile'], make: c => `+1 ${c.pick(AREA_CODES)}-555-01${pad(c.int(0, 99))}` },
  company: { label: 'company', aliases: ['company', 'company name', 'organisation', 'organization', 'business'], make: c => `${c.pick(COMPANY_A)} ${c.pick(COMPANY_B)} ${c.pick(COMPANY_C)}` },
  job: { label: 'job title', aliases: ['job title', 'job', 'title', 'position', 'role'], make: c => c.pick(JOBS) },
  department: { label: 'department', aliases: ['department', 'team'], make: c => c.pick(DEPARTMENTS) },
  street: { label: 'street address', aliases: ['street address', 'address', 'street'], make: c => `${c.int(1, 400)} ${c.pick(STREETS)} ${c.pick(STREET_TYPES)}` },
  city: { label: 'city', aliases: ['city', 'town'], make: c => c.place()[0] },
  country: { label: 'country', aliases: ['country'], make: c => c.place()[1] },
  countryCode: { label: 'country code', aliases: ['country code', 'iso country'], make: c => c.place()[2] },
  postcode: { label: 'postcode', aliases: ['postcode', 'zip', 'zip code', 'postal code'], make: c => pad(c.int(1000, 99999), 5) },
  latitude: { label: 'latitude', aliases: ['latitude', 'lat'], kind: 'decimal', make: c => Math.round((c.place()[3] + (c.random() - 0.5) * 0.2) * 1e4) / 1e4 },
  longitude: { label: 'longitude', aliases: ['longitude', 'lng', 'lon', 'long'], kind: 'decimal', make: c => Math.round((c.place()[4] + (c.random() - 0.5) * 0.2) * 1e4) / 1e4 },
  integer: { label: 'integer(min, max)', aliases: ['integer', 'int', 'whole number', 'number'], kind: 'integer', make: (c, a) => {
    const lo = Math.ceil(num(a[0], 1))
    const hi = Math.floor(num(a[1], 1000))
    return c.int(Math.min(lo, hi), Math.max(lo, hi))
  } },
  decimal: { label: 'decimal(min, max, places)', aliases: ['decimal', 'float', 'double'], kind: 'decimal', make: (c, a) => {
    const lo = num(a[0], 0)
    const hi = num(a[1], 100)
    const places = Math.max(0, Math.min(10, Math.round(num(a[2], 2))))
    return Number((lo + c.random() * (hi - lo)).toFixed(places))
  } },
  price: { label: 'price(min, max)', aliases: ['price', 'amount', 'money', 'cost'], kind: 'decimal', make: (c, a) => {
    const lo = num(a[0], 1)
    const hi = num(a[1], 500)
    return Number((lo + c.random() * (hi - lo)).toFixed(2))
  } },
  boolean: { label: 'boolean', aliases: ['boolean', 'bool', 'true/false', 'flag'], kind: 'boolean', make: c => c.random() < 0.5 },
  date: { label: 'date(from, to)', aliases: ['date'], make: (c, a) => {
    const from = Number.isNaN(day(a[0])) ? Date.UTC(2020, 0, 1) : day(a[0])
    const to = Number.isNaN(day(a[1])) ? Date.UTC(2025, 11, 31) : day(a[1])
    const t = Math.min(from, to) + c.int(0, Math.floor(Math.abs(to - from) / 86400000)) * 86400000
    return new Date(t).toISOString().slice(0, 10)
  } },
  datetime: { label: 'datetime(from, to)', aliases: ['datetime', 'date time', 'timestamp'], make: (c, a) => {
    const from = Number.isNaN(day(a[0])) ? Date.UTC(2020, 0, 1) : day(a[0])
    const to = Number.isNaN(day(a[1])) ? Date.UTC(2025, 11, 31) : day(a[1])
    const t = Math.min(from, to) + c.int(0, Math.floor(Math.abs(to - from) / 1000) + 86399) * 1000
    return new Date(t).toISOString().slice(0, 19)
  } },
  time: { label: 'time', aliases: ['time'], make: c => `${pad(c.int(0, 23))}:${pad(c.int(0, 59))}` },
  word: { label: 'word', aliases: ['word'], make: c => c.pick(WORDS) },
  words: { label: 'words(count)', aliases: ['words'], make: (c, a) => Array.from({ length: Math.max(1, Math.min(50, Math.round(num(a[0], 3)))) }, () => c.pick(WORDS)).join(' ') },
  sentence: { label: 'sentence', aliases: ['sentence'], make: c => sentence(c.random) },
  paragraph: { label: 'paragraph', aliases: ['paragraph', 'text', 'description'], make: c => paragraph(c.random, 3) },
  url: { label: 'url', aliases: ['url', 'website', 'link'], make: c => `https://${c.pick(WEB_HOSTS)}/${c.pick(WORDS)}/${c.pick(WORDS)}` },
  domain: { label: 'domain', aliases: ['domain', 'domain name', 'host'], make: c => c.pick(WEB_HOSTS) },
  ip: { label: 'ip address', aliases: ['ip address', 'ip', 'ipv4'], make: c => `${c.pick(IP_RANGES)}.${c.int(1, 254)}` },
  color: { label: 'color', aliases: ['color', 'colour', 'hex color', 'hex colour'], make: c => `#${pad(c.int(0, 0xffffff).toString(16), 6)}` },
  currency: { label: 'currency', aliases: ['currency', 'currency code'], make: c => c.pick(CURRENCIES) },
  product: { label: 'product', aliases: ['product', 'product name', 'item'], make: c => `${c.pick(PRODUCT_A)} ${c.pick(PRODUCT_B)} ${c.pick(PRODUCT_C)}` },
  pick: { label: 'pick(a, b, c)', aliases: ['pick', 'one of', 'choice', 'enum', 'list'], make: (c, a) => (a.length ? c.pick(a) : '') },
}

const ALIASES = new Map()
for (const [key, type] of Object.entries(FIELD_TYPES)) for (const alias of type.aliases) ALIASES.set(alias.replace(/[\s_-]+/g, ' '), key)

export const TYPE_HELP = `Types: ${Object.values(FIELD_TYPES).map(t => t.label).join(', ')}. Add ?20% after a type to leave about a fifth of its values empty.`

/**
 * Reads the column list: one "name: type" per line, with optional (arguments)
 * and "?NN%" for empty values. Returns { fields } or { error }.
 */
export function parseFields(text) {
  const fields = []
  const lines = String(text ?? '').split(/\r\n|\r|\n/)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim()
    if (!line || line.startsWith('#')) continue
    const colon = line.indexOf(':')
    const name = colon > 0 ? line.slice(0, colon).trim() : ''
    if (!name) return { error: `Line ${i + 1}: write a column as “name: type”, for example “email: email”.` }
    let rest = line.slice(colon + 1).trim()
    let blank = 0
    const empty = /\?\s*(\d{1,3})\s*%$/.exec(rest)
    if (empty) {
      blank = Math.min(100, Number(empty[1]))
      rest = rest.slice(0, empty.index).trim()
    }
    let args = []
    const paren = rest.indexOf('(')
    if (paren !== -1) {
      if (!rest.endsWith(')')) return { error: `Line ${i + 1}: a closing bracket “)” is missing.` }
      args = splitList(rest.slice(paren + 1, -1))
      rest = rest.slice(0, paren).trim()
    }
    const type = ALIASES.get(rest.toLowerCase().replace(/[\s_-]+/g, ' ').trim())
    if (!type) return { error: `Line ${i + 1}: there is no type called “${rest}”. ${TYPE_HELP}` }
    fields.push({ name, type, args, blank })
  }
  if (!fields.length) return { error: 'Add at least one column, for example “name: full name”.' }
  return { fields }
}

/** Generates rows (arrays of typed values, null for empty) for the fields. */
export function generateRows(fields, count, seed) {
  const random = seededRandom(seed)
  const int = (lo, hi) => lo + Math.floor(random() * (hi - lo + 1))
  const pick = list => list[Math.floor(random() * list.length)]
  const rows = []
  for (let index = 0; index < count; index++) {
    let person = null
    let place = null
    const ctx = {
      index, random, int, pick,
      person() {
        if (!person) {
          const first = pick(FIRST)
          const last = pick(LAST)
          const style = int(0, 2)
          const local = style === 0 ? `${plain(first)}.${plain(last)}` : style === 1 ? `${plain(first)[0]}${plain(last)}` : `${plain(first)}${int(1, 99)}`
          person = { first, last, email: `${local}@${pick(MAIL_DOMAINS)}`, username: `${plain(first)}_${plain(last).slice(0, 4)}${int(1, 999)}` }
        }
        return person
      },
      place() { return place || (place = pick(PLACES)) },
    }
    rows.push(fields.map(field => {
      const value = FIELD_TYPES[field.type].make(ctx, field.args)
      return field.blank && random() * 100 < field.blank ? null : value
    }))
  }
  return rows
}

/** Writes generated rows in a format: csv | tsv | json | jsonl | sql. */
export function formatMock(names, fields, rows, { format = 'csv', table = 'mock_data', dialect = 'mysql' } = {}) {
  const cell = v => (v === null ? '' : String(v))
  if (format === 'csv' || format === 'tsv') {
    const delimiter = format === 'tsv' ? '\t' : ','
    return [names, ...rows.map(r => r.map(cell))].map(r => csvLine(r, { delimiter })).join('\n') + '\n'
  }
  const objects = () => rows.map(row => {
    const obj = {}
    names.forEach((name, i) => setOwn(obj, name, row[i]))
    return obj
  })
  if (format === 'json') return `${JSON.stringify(objects(), null, 2)}\n`
  if (format === 'jsonl') return objects().map(o => JSON.stringify(o)).join('\n') + '\n'
  const tracker = columnTracker()
  for (const row of rows) tracker.add(row, true)
  // Columns with a fixed kind keep it even when every sampled value happened to be empty.
  fields.forEach((field, i) => { if (FIELD_TYPES[field.type].kind && !tracker.columns[i]?.kind) (tracker.columns[i] ||= {}).kind = FIELD_TYPES[field.type].kind })
  let sql = ''
  const writer = sqlWriter({ table: table || 'mock_data', names, columns: tracker.columns, dialect, options: { create: true, batch: 100, types: true }, fromJson: true, write: t => { sql += t } })
  writer.start()
  for (const row of rows) writer.add(row)
  writer.finish()
  return sql
}

const DEFAULT_FIELDS = `id: row
first_name: first name
last_name: last name
email: email
city: city
country: country
signup_date: date(2022-01-01, 2025-12-31)
plan: pick(free, pro, team)
monthly_spend: price(0, 250)
active: boolean`

// The download follows the format (MIME types as listed in dev-web-mime.js).
export const MOCK_DOWNLOADS = {
  csv: { filename: 'mock-data.csv', type: 'text/csv' },
  tsv: { filename: 'mock-data.tsv', type: 'text/tab-separated-values' },
  json: { filename: 'mock-data.json', type: 'application/json' },
  jsonl: { filename: 'mock-data.jsonl', type: 'application/x-ndjson' },
  sql: { filename: 'mock-data.sql', type: 'application/sql' },
}

export const mockDataGenerator = {
  input: false,
  options: [
    { key: 'fields', label: 'Columns (one per line, “name: type”)', type: 'textarea', rows: 10, default: DEFAULT_FIELDS, help: TYPE_HELP, wide: true },
    { key: 'count', label: 'Rows', type: 'number', default: 25, min: 1, max: 10000, step: 1 },
    {
      key: 'format', label: 'Format', type: 'select', default: 'csv',
      choices: [{ value: 'csv', label: 'CSV' }, { value: 'tsv', label: 'TSV (tab-separated)' }, { value: 'json', label: 'JSON' }, { value: 'jsonl', label: 'JSON Lines' }, { value: 'sql', label: 'SQL INSERT statements' }],
    },
    { key: 'table', label: 'Table name', type: 'text', default: 'mock_data', show: v => v.format === 'sql' },
    { key: 'dialect', label: 'Database', type: 'select', default: 'mysql', show: v => v.format === 'sql', choices: Object.entries(DIALECTS).map(([value, d]) => ({ value, label: d.label })) },
    { key: 'seed', label: 'Seed (optional)', type: 'text', default: '', placeholder: 'Empty: new data each time', help: 'The same seed and settings always give the same data.' },
  ],
  regenerate: 'New data',
  // Shown just above the New data button, which cannot be disabled from the options.
  notes: 'With a seed, New data gives the same rows again. Clear the seed to get new data.',
  monospace: true,
  output: { label: 'Mock data', filename: 'mock-data.txt' },
  run(input, options) {
    const parsed = parseFields(options.fields)
    if (parsed.error) return { error: parsed.error }
    const count = Math.max(1, Math.min(10000, Math.round(Number.isFinite(options.count) ? options.count : 25)))
    const seedText = String(options.seed ?? '').trim()
    // Sample data only: Math.random picks a seed when none is given.
    const seed = seedText ? hashSeed(seedText) : Math.floor(Math.random() * 2 ** 32)
    const names = uniqueNames(parsed.fields.map(f => f.name)).names
    const rows = generateRows(parsed.fields, count, seed)
    return {
      output: formatMock(names, parsed.fields, rows, options),
      // formatMock writes CSV when no format is given and SQL for anything it does not list.
      ...(MOCK_DOWNLOADS[options.format ?? 'csv'] || MOCK_DOWNLOADS.sql),
      stats: [
        { label: 'Rows', value: formatNumber(count, 0) },
        { label: 'Columns', value: formatNumber(names.length, 0) },
        { label: 'Seed', value: seedText || String(seed) },
      ],
      note: `Made-up sample data: emails use example.com, phone numbers the 555-01xx range kept for fiction, and IP addresses the documentation ranges.${seedText ? '' : ' Type the seed shown above into the seed box to get the same rows again.'}`,
    }
  },
}

export const mockCsvGenerator = preset(mockDataGenerator, {
  fixed: { format: 'csv' },
  output: { label: 'Mock CSV', filename: 'mock-data.csv', type: 'text/csv' },
})

export const mockJsonGenerator = preset(mockDataGenerator, {
  fixed: { format: 'json' },
  output: { label: 'Mock JSON', filename: 'mock-data.json', type: 'application/json' },
})
