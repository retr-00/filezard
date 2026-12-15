// Random name generator (TextTool spec, no input).
// Combines common first names and surnames heard in English-speaking countries,
// including names from many family backgrounds. Picks use crypto.getRandomValues.
import { formatNumber } from '../util.js'
import { randomBelow, sample, defaultSource } from './random.js'

export const FEMALE_NAMES = [
  'Olivia', 'Emma', 'Charlotte', 'Amelia', 'Sophia', 'Mia', 'Isabella', 'Ava', 'Evelyn', 'Harper',
  'Luna', 'Ella', 'Grace', 'Chloe', 'Lily', 'Zoe', 'Hannah', 'Nora', 'Aria', 'Layla',
  'Scarlett', 'Ruby', 'Alice', 'Isla', 'Freya', 'Poppy', 'Daisy', 'Ivy', 'Florence', 'Matilda',
  'Rosie', 'Phoebe', 'Sienna', 'Imogen', 'Evie', 'Lucy', 'Emily', 'Jessica', 'Sarah', 'Laura',
  'Rachel', 'Rebecca', 'Megan', 'Natalie', 'Victoria', 'Katherine', 'Elizabeth', 'Anna', 'Maria', 'Sofia',
  'Camila', 'Valentina', 'Gabriela', 'Lucia', 'Elena', 'Leila', 'Amira', 'Aisha', 'Fatima', 'Zara',
  'Yasmin', 'Priya', 'Ananya', 'Diya', 'Meera', 'Kavya', 'Mei', 'Yuki', 'Hana', 'Jia',
  'Ngozi', 'Amara', 'Zainab', 'Imani', 'Nia', 'Maya', 'Naomi', 'Esther', 'Ruth', 'Leah',
  'Abigail', 'Madison', 'Brooke', 'Paige', 'Jasmine', 'Erin', 'Siobhan', 'Niamh', 'Aoife', 'Caitlin',
  'Bethany', 'Holly', 'Jade', 'Kayla', 'Tessa', 'Willow', 'Hazel', 'Violet', 'Clara', 'Eleanor',
  'Julia', 'Ingrid', 'Astrid', 'Chiara', 'Giulia', 'Ines', 'Margot', 'Camille', 'Beatriz', 'Adaeze',
]

export const MALE_NAMES = [
  'Oliver', 'Noah', 'Liam', 'Elijah', 'James', 'William', 'Benjamin', 'Lucas', 'Henry', 'Theodore',
  'Jack', 'Leo', 'Oscar', 'Arthur', 'George', 'Harry', 'Charlie', 'Freddie', 'Alfie', 'Archie',
  'Thomas', 'Jacob', 'Ethan', 'Daniel', 'Samuel', 'Joseph', 'David', 'Matthew', 'Andrew', 'Michael',
  'Christopher', 'Ryan', 'Nathan', 'Adam', 'Luke', 'Owen', 'Dylan', 'Logan', 'Mason', 'Carter',
  'Wyatt', 'Isaac', 'Caleb', 'Aaron', 'Connor', 'Sean', 'Patrick', 'Callum', 'Finn', 'Rory',
  'Ewan', 'Hamish', 'Rhys', 'Gareth', 'Mateo', 'Santiago', 'Diego', 'Gabriel', 'Carlos', 'Javier',
  'Marco', 'Luca', 'Matteo', 'Antonio', 'Pedro', 'Rafael', 'Omar', 'Yusuf', 'Ali', 'Hamza',
  'Ibrahim', 'Karim', 'Arjun', 'Rohan', 'Aarav', 'Vikram', 'Ravi', 'Sanjay', 'Wei', 'Jun',
  'Hiroshi', 'Kenji', 'Takumi', 'Chinedu', 'Emeka', 'Kwame', 'Kofi', 'Tunde', 'Malik', 'Jamal',
  'Darius', 'Andre', 'Marcus', 'Tyler', 'Austin', 'Cameron', 'Elliot', 'Felix', 'Hugo', 'Jonas',
  'Lars', 'Sven', 'Erik', 'Mikhail', 'Ivan', 'Pierre', 'Louis', 'Jules', 'Tomasz', 'Kai',
]

export const SURNAMES = [
  'Smith', 'Johnson', 'Williams', 'Brown', 'Jones', 'Garcia', 'Miller', 'Davis', 'Rodriguez', 'Martinez',
  'Hernandez', 'Lopez', 'Gonzalez', 'Wilson', 'Anderson', 'Thomas', 'Taylor', 'Moore', 'Jackson', 'Martin',
  'Lee', 'Perez', 'Thompson', 'White', 'Harris', 'Sanchez', 'Clark', 'Ramirez', 'Lewis', 'Robinson',
  'Walker', 'Young', 'Allen', 'King', 'Wright', 'Scott', 'Torres', 'Nguyen', 'Hill', 'Flores',
  'Green', 'Adams', 'Nelson', 'Baker', 'Hall', 'Rivera', 'Campbell', 'Mitchell', 'Carter', 'Roberts',
  'Evans', 'Turner', 'Phillips', 'Parker', 'Edwards', 'Collins', 'Stewart', 'Morris', 'Murphy', 'Cook',
  'Rogers', 'Morgan', 'Peterson', 'Cooper', 'Reed', 'Bailey', 'Bell', 'Gomez', 'Kelly', 'Howard',
  'Ward', 'Cox', 'Diaz', 'Richardson', 'Wood', 'Watson', 'Brooks', 'Bennett', 'Gray', 'Reyes',
  'Cruz', 'Hughes', 'Price', 'Myers', 'Long', 'Foster', 'Sanders', 'Ross', 'Morales', 'Powell',
  'Sullivan', 'Russell', 'Ortiz', 'Jenkins', 'Perry', 'Butler', 'Barnes', 'Fisher', 'Henderson', 'Coleman',
  'Patterson', 'Reynolds', 'Hamilton', 'Graham', 'Kim', 'Wallace', 'Griffin', 'West', 'Cole', 'Hayes',
  'Gibson', 'Ellis', 'Stevens', 'Murray', 'Ford', 'Marshall', 'Owens', 'McDonald', 'Harrison', 'Kennedy',
  'Wells', 'Alvarez', 'Woods', 'Mendoza', 'Castillo', 'Webb', 'Tucker', 'Freeman', 'Burns', 'Simpson',
  'Crawford', 'Porter', 'Shaw', 'Gordon', 'Hunter', 'Palmer', 'Robertson', 'Black', 'Holmes', 'Stone',
  'Fox', 'Rose', 'Patel', 'Ferguson', 'Fernandez', 'Spencer', 'Hawkins', 'Grant', 'Hart', 'Knight',
  "O'Brien", "O'Connor", 'Byrne', 'MacLeod', 'Singh', 'Khan', 'Chen', 'Wang', 'Li', 'Zhang',
  'Liu', 'Yamamoto', 'Tanaka', 'Sato', 'Park', 'Choi', 'Okafor', 'Mensah', 'Novak', 'Kowalski',
  'Rossi', 'Russo', 'Ferrari', 'Müller', 'Schneider', 'Fischer', 'Dubois', 'Moreau', 'Silva', 'Santos',
  'Costa', 'Pereira', 'Andersson', 'Johansson', 'Larsen', 'Nielsen', 'Haddad', 'Hussain', 'Ahmed', 'Sharma',
]

const FIRST_NAMES = { female: FEMALE_NAMES, male: MALE_NAMES, any: [...FEMALE_NAMES, ...MALE_NAMES] }
const INITIALS = 'ABCDEFGHIJKLMNOPRSTW'

export const NAME_FORMATS = [
  { value: 'full', label: 'First and last name' },
  { value: 'middle', label: 'First name, middle initial, last name' },
  { value: 'reverse', label: 'Last name, first name' },
  { value: 'first', label: 'First name only' },
  { value: 'last', label: 'Last name only' },
]

/** One name in the chosen format. */
export function makeName(format, firsts, next = defaultSource) {
  const first = () => firsts[randomBelow(firsts.length, next)]
  const last = () => SURNAMES[randomBelow(SURNAMES.length, next)]
  switch (format) {
    case 'first': return first()
    case 'last': return last()
    case 'reverse': { const f = first(); return `${last()}, ${f}` }
    case 'middle': { const f = first(); const m = INITIALS[randomBelow(INITIALS.length, next)]; return `${f} ${m}. ${last()}` }
    default: { const f = first(); return `${f} ${last()}` }
  }
}

/** How many different names a format can produce. */
export function possibleNames(format, firsts) {
  if (format === 'first') return firsts.length
  if (format === 'last') return SURNAMES.length
  return firsts.length * SURNAMES.length * (format === 'middle' ? INITIALS.length : 1)
}

/** `count` names; with unique, no name appears twice. */
export function generateNames({ count = 10, gender = 'any', format = 'full', unique = true } = {}, next = defaultSource) {
  const firsts = FIRST_NAMES[gender] || FIRST_NAMES.any
  const n = Math.max(1, Math.round(Number(count) || 1))
  if (!unique) return { names: Array.from({ length: n }, () => makeName(format, firsts, next)) }
  const possible = possibleNames(format, firsts)
  if (n > possible) return { error: `Only ${formatNumber(possible)} different names are available in this format. Ask for fewer, or allow repeats.` }
  // Single lists are sampled directly; combinations are far more numerous than any request, so redraws are rare.
  if (format === 'first') return { names: sample(firsts, n, next) }
  if (format === 'last') return { names: sample(SURNAMES, n, next) }
  const seen = new Set()
  while (seen.size < n) seen.add(makeName(format, firsts, next))
  return { names: [...seen] }
}

export const randomNameGenerator = {
  input: false,
  options: [
    { key: 'count', label: 'How many names', type: 'number', min: 1, max: 500, step: 1, default: 10 },
    {
      key: 'gender', label: 'First names', type: 'select', default: 'any',
      choices: [{ value: 'any', label: 'Any' }, { value: 'female', label: 'Usually female' }, { value: 'male', label: 'Usually male' }],
      show: v => v.format !== 'last',
    },
    { key: 'format', label: 'Format', type: 'select', default: 'full', choices: NAME_FORMATS },
    { key: 'unique', label: 'No repeated names', type: 'toggle', default: true },
  ],
  regenerate: 'New names',
  output: { label: 'Random names', rows: 10, filename: 'random-names.txt' },
  run(_input, o) {
    const out = generateNames(o)
    if (out.error) return { output: '', error: out.error }
    return {
      output: out.names.join('\n'),
      stats: [{ label: 'Names', value: formatNumber(out.names.length) }],
      note: 'Names are random combinations of common first names and surnames; any match with a real person is a coincidence.',
    }
  },
}
