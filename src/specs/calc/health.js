// Health and fitness calculators: BMI, daily calories (TDEE) and running pace.
// The health results are general information, not medical advice; each spec says so.
import { formatNumber, formatSig, clock } from './format.js'
import { readDuration } from './durations.js'

const num = value => (typeof value === 'number' && Number.isFinite(value) ? value : NaN)
const LB = 0.45359237
const INCH = 2.54

const UNIT_CHOICES = [{ value: 'metric', label: 'Metric (kg, cm)' }, { value: 'imperial', label: 'US / imperial (lb, ft, in)' }]
const isImperial = v => v.units === 'imperial'

const bodyInputs = [
  { key: 'units', label: 'Units', type: 'select', default: 'metric', choices: UNIT_CHOICES, wide: true },
  { key: 'weightKg', label: 'Weight', type: 'number', default: 70, min: 0, unit: 'kg', show: v => !isImperial(v) },
  { key: 'heightCm', label: 'Height', type: 'number', default: 175, min: 0, unit: 'cm', show: v => !isImperial(v) },
  { key: 'weightLb', label: 'Weight', type: 'number', default: 154, min: 0, unit: 'lb', show: isImperial },
  { key: 'heightFt', label: 'Height (feet)', type: 'number', default: 5, min: 0, unit: 'ft', show: isImperial },
  { key: 'heightIn', label: 'Height (inches)', type: 'number', default: 9, min: 0, unit: 'in', show: isImperial },
]

/** Weight in kg and height in cm from either unit system, or { error }. */
function readBody(v) {
  const kg = isImperial(v) ? num(v.weightLb) * LB : num(v.weightKg)
  const cm = isImperial(v) ? (num(v.heightFt) * 12 + num(v.heightIn)) * INCH : num(v.heightCm)
  if (!(kg > 0)) return { error: 'Enter your weight.' }
  if (!(cm > 0)) return { error: 'Enter your height.' }
  if (kg < 20 || kg > 400) return { error: 'Enter a weight between 20 and 400 kg (44 and 880 lb).' }
  if (cm < 100 || cm > 250) return { error: 'Enter a height between 100 and 250 cm (3 ft 3 in and 8 ft 2 in).' }
  return { kg, cm }
}

// ── BMI ──────────────────────────────────────────────────────────────────────

const BMI_CATEGORIES = [
  { below: 18.5, label: 'Underweight' },
  { below: 25, label: 'Healthy weight' },
  { below: 30, label: 'Overweight' },
  { below: 35, label: 'Obesity (class 1)' },
  { below: 40, label: 'Obesity (class 2)' },
  { below: Infinity, label: 'Obesity (class 3)' },
]

/** WHO adult category for a BMI, judged on the value rounded to one decimal (as it is shown). */
export function bmiCategory(bmi) {
  const shown = Math.round(bmi * 10) / 10
  return BMI_CATEGORIES.find(c => shown < c.below).label
}

export const bmi = (kg, cm) => kg / ((cm / 100) * (cm / 100))

export const bmiCalculator = {
  inputs: bodyInputs,
  compute(v) {
    const body = readBody(v)
    if (body.error) return body
    const value = bmi(body.kg, body.cm)
    const m2 = (body.cm / 100) ** 2
    const low = 18.5 * m2
    const high = 24.9 * m2
    const weight = kg => (isImperial(v) ? `${formatNumber(kg / LB, 1)} lb` : `${formatNumber(kg, 1)} kg`)
    return {
      results: [
        { label: 'BMI', value: formatNumber(value, 1), primary: true },
        { label: 'Category (adults)', value: bmiCategory(value), primary: true },
        { label: 'Healthy weight for your height (BMI 18.5–24.9)', value: `${weight(low)} to ${weight(high)}` },
        { label: 'BMI Prime (BMI ÷ 25)', value: formatNumber(value / 25, 2) },
      ],
      table: {
        columns: ['BMI', 'Category'],
        rows: [['Below 18.5', 'Underweight'], ['18.5 – 24.9', 'Healthy weight'], ['25 – 29.9', 'Overweight'], ['30 – 34.9', 'Obesity (class 1)'], ['35 – 39.9', 'Obesity (class 2)'], ['40 and over', 'Obesity (class 3)']],
      },
    }
  },
  notes: 'For information only, not medical advice. BMI = weight (kg) ÷ height (m)², with the WHO adult categories. It does not tell muscle from fat, and it is not meant for children, teenagers or pregnancy. Some health bodies use lower thresholds for people of Asian descent. Ask a doctor about your own health.',
}

// ── Calories (TDEE) ──────────────────────────────────────────────────────────

const ACTIVITY = [
  { value: 'sedentary', label: 'Little or no exercise', factor: 1.2 },
  { value: 'light', label: 'Light exercise 1–3 days a week', factor: 1.375 },
  { value: 'moderate', label: 'Moderate exercise 3–5 days a week', factor: 1.55 },
  { value: 'active', label: 'Hard exercise 6–7 days a week', factor: 1.725 },
  { value: 'athlete', label: 'Very hard exercise or a physical job', factor: 1.9 },
]

/** Basal metabolic rate, Mifflin–St Jeor (1990): 10·kg + 6.25·cm − 5·age + 5 (men) or − 161 (women). */
export function bmrMifflin({ sex, kg, cm, age }) {
  return 10 * kg + 6.25 * cm - 5 * age + (sex === 'female' ? -161 : 5)
}

export const calorieCalculator = {
  inputs: [
    { key: 'sex', label: 'Sex', type: 'select', default: 'male', choices: [{ value: 'male', label: 'Male' }, { value: 'female', label: 'Female' }] },
    { key: 'age', label: 'Age', type: 'number', default: 30, min: 18, max: 100, unit: 'years' },
    ...bodyInputs,
    { key: 'activity', label: 'Activity level', type: 'select', default: 'moderate', choices: ACTIVITY.map(({ value, label }) => ({ value, label })), wide: true },
  ],
  compute(v) {
    const age = num(v.age)
    if (!(age >= 18) || age > 100) return { error: 'This formula is for adults: enter an age from 18 to 100.' }
    const body = readBody(v)
    if (body.error) return body
    const activity = ACTIVITY.find(a => a.value === v.activity) || ACTIVITY[2]
    const bmr = bmrMifflin({ sex: v.sex, kg: body.kg, cm: body.cm, age })
    const tdee = bmr * activity.factor
    const floor = v.sex === 'female' ? 1200 : 1500
    const kcal = n => `${formatNumber(Math.round(n))} kcal`
    const goals = [
      ['Lose about 0.5 kg (1 lb) a week', -500],
      ['Lose about 0.25 kg (0.5 lb) a week', -250],
      ['Keep your weight', 0],
      ['Gain about 0.25 kg (0.5 lb) a week', 250],
      ['Gain about 0.5 kg (1 lb) a week', 500],
    ]
    return {
      results: [
        { label: 'Calories to keep your weight (TDEE)', value: `${kcal(tdee)} a day`, primary: true },
        { label: 'Basal metabolic rate (BMR, at complete rest)', value: `${kcal(bmr)} a day` },
        { label: 'In kilojoules', value: `${formatNumber(Math.round(tdee * 4.184))} kJ a day` },
        { label: 'Activity factor', value: `× ${activity.factor}` },
      ],
      table: {
        columns: ['Goal', 'Calories a day'],
        rows: goals.map(([goal, change]) => [goal, `${kcal(tdee + change)}${tdee + change < floor ? ' (very low: ask a doctor first)' : ''}`]),
      },
    }
  },
  notes: 'For information only, not medical advice. Uses the Mifflin–St Jeor equation times a standard activity factor; real needs can differ by several hundred calories. 500 kcal a day is roughly 0.5 kg (1 lb) a week. Talk to a doctor or dietitian before a big change, especially with a health condition or during pregnancy.',
}

// ── Running pace ─────────────────────────────────────────────────────────────

const MILE = 1.609344
const RACES = {
  '5k': { km: 5, label: '5K' },
  '10k': { km: 10, label: '10K' },
  half: { km: 21.0975, label: 'Half marathon' },
  marathon: { km: 42.195, label: 'Marathon' },
  mile: { km: MILE, label: '1 mile' },
}

/** "5:00" (m:ss) or "1:02:03" (h:mm:ss), rounded to whole seconds. */
export function formatPace(seconds) {
  const total = Math.round(seconds)
  if (total >= 3600) return clock(total)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

export const paceCalculator = {
  inputs: [
    { key: 'mode', label: 'Work out', type: 'select', default: 'pace', choices: [{ value: 'pace', label: 'Pace from distance and time' }, { value: 'time', label: 'Finish time from distance and pace' }, { value: 'distance', label: 'Distance from time and pace' }], wide: true },
    { key: 'race', label: 'Distance', type: 'select', default: '10k', choices: [...Object.entries(RACES).map(([value, r]) => ({ value, label: r.label })), { value: 'custom', label: 'Other distance' }], show: v => v.mode !== 'distance' },
    // The distance and the pace follow the Units choice, so their texts name it.
    { key: 'distance', label: 'Distance', type: 'number', default: 10, min: 0, unit: v => (v.unit === 'mi' ? 'mi' : 'km'), show: v => v.mode !== 'distance' && v.race === 'custom' },
    { key: 'unit', label: 'Units', type: 'select', default: 'km', choices: [{ value: 'km', label: 'Kilometres' }, { value: 'mi', label: 'Miles' }] },
    { key: 'time', label: 'Finish time', type: 'text', default: '50:00', placeholder: '1:45:00 or 25:30', help: 'h:mm:ss, or mm:ss', show: v => v.mode !== 'time' },
    { key: 'pace', label: v => (v.unit === 'mi' ? 'Pace per mile' : 'Pace per km'), type: 'text', default: '5:00', placeholder: '5:30', help: 'mm:ss', show: v => v.mode !== 'pace' },
  ],
  required: ['time', 'pace', 'distance'],
  compute(v) {
    const unitKm = v.unit === 'mi' ? MILE : 1
    const unitName = v.unit === 'mi' ? 'mi' : 'km'
    let km
    if (v.mode !== 'distance') {
      km = v.race === 'custom' ? num(v.distance) * unitKm : RACES[v.race]?.km
      if (!(km > 0)) return { error: 'Enter the distance.' }
      if (km > 10000) return { error: 'Enter a distance up to 10,000 km.' }
    }
    let seconds
    let pacePerKm
    if (v.mode !== 'time') {
      const time = readDuration(v.time, { twoPart: 'ms', label: 'finish time' })
      if (time.error) return { error: time.error }
      seconds = time.seconds
      if (!(seconds > 0)) return { error: 'The finish time must be more than 0.' }
    }
    if (v.mode !== 'pace') {
      const pace = readDuration(v.pace, { twoPart: 'ms', label: 'pace' })
      if (pace.error) return { error: pace.error }
      if (!(pace.seconds > 0)) return { error: 'The pace must be more than 0.' }
      pacePerKm = pace.seconds / unitKm
    }
    if (v.mode === 'pace') pacePerKm = seconds / km
    if (v.mode === 'time') seconds = pacePerKm * km
    if (v.mode === 'distance') km = seconds / pacePerKm

    const kmh = 3600 / pacePerKm
    const results = []
    if (v.mode === 'pace') results.push({ label: `Pace per ${unitName}`, value: formatPace(pacePerKm * unitKm), primary: true })
    if (v.mode === 'time') results.push({ label: 'Finish time', value: clock(seconds), primary: true })
    if (v.mode === 'distance') results.push({ label: 'Distance', value: `${formatSig(km / unitKm, 6)} ${unitName}`, primary: true })
    results.push(
      { label: 'Pace per km', value: `${formatPace(pacePerKm)} /km` },
      { label: 'Pace per mile', value: `${formatPace(pacePerKm * MILE)} /mi` },
      { label: 'Speed', value: `${formatNumber(kmh, 2)} km/h (${formatNumber(kmh / MILE, 2)} mph)` },
    )
    if (v.mode === 'distance') results.push({ label: 'In the other unit', value: v.unit === 'mi' ? `${formatSig(km, 6)} km` : `${formatSig(km / MILE, 6)} mi` })
    return {
      results,
      table: {
        columns: ['Distance', 'Time at this pace'],
        rows: ['mile', '5k', '10k', 'half', 'marathon'].map(id => [RACES[id].label, clock(pacePerKm * RACES[id].km)]),
      },
    }
  },
  notes: 'Pace = time ÷ distance. A half marathon is 21.0975 km and a marathon 42.195 km. The table assumes you keep the same pace, which gets harder over longer races.',
}
