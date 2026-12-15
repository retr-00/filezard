import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bmi, bmiCategory, bmrMifflin, bmiCalculator, calorieCalculator, paceCalculator, formatPace } from './health.js'
import { specValues, visibleOptions } from '../util.js'

const run = (spec, overrides = {}) => spec.compute(specValues(spec, overrides))
const result = (out, label) => out.results.find(r => r.label === label)?.value

test('BMI formula and WHO categories', () => {
  assert.equal(bmi(70, 175).toFixed(3), '22.857') // 70 ÷ 1.75²
  assert.equal(bmiCategory(18.44), 'Underweight')
  assert.equal(bmiCategory(18.5), 'Healthy weight')
  assert.equal(bmiCategory(24.94), 'Healthy weight')
  assert.equal(bmiCategory(24.96), 'Overweight', 'judged on the value as shown (25.0)')
  assert.equal(bmiCategory(30), 'Obesity (class 1)')
  assert.equal(bmiCategory(35), 'Obesity (class 2)')
  assert.equal(bmiCategory(41.2), 'Obesity (class 3)')
})

test('BMI calculator in both unit systems', () => {
  const metric = run(bmiCalculator)
  assert.equal(result(metric, 'BMI'), '22.9')
  assert.equal(result(metric, 'Category (adults)'), 'Healthy weight')
  assert.equal(result(metric, 'Healthy weight for your height (BMI 18.5–24.9)'), '56.7 kg to 76.3 kg') // 18.5 × 1.75² … 24.9 × 1.75²
  assert.equal(result(metric, 'BMI Prime (BMI ÷ 25)'), '0.91')
  // 154 lb = 69.853 kg; 5 ft 9 in = 175.26 cm
  const imperial = run(bmiCalculator, { units: 'imperial' })
  assert.equal(result(imperial, 'BMI'), '22.7')
  assert.equal(result(imperial, 'Healthy weight for your height (BMI 18.5–24.9)'), '125.3 lb to 168.6 lb')
  assert.deepEqual(visibleOptions(bmiCalculator, specValues(bmiCalculator, { units: 'imperial' })).map(o => o.key), ['units', 'weightLb', 'heightFt', 'heightIn'])
  assert.equal(run(bmiCalculator, { heightCm: 0 }).error, 'Enter your height.')
  assert.match(run(bmiCalculator, { weightKg: 10 }).error, /between 20 and 400 kg/)
  assert.match(bmiCalculator.notes, /not medical advice/)
})

test('Mifflin–St Jeor BMR and TDEE', () => {
  assert.equal(bmrMifflin({ sex: 'male', kg: 80, cm: 180, age: 30 }), 1780) // 800 + 1125 − 150 + 5
  assert.equal(bmrMifflin({ sex: 'female', kg: 60, cm: 165, age: 25 }), 1345.25) // 600 + 1031.25 − 125 − 161
  const male = run(calorieCalculator, { weightKg: 80, heightCm: 180 })
  assert.equal(result(male, 'Basal metabolic rate (BMR, at complete rest)'), '1,780 kcal a day')
  assert.equal(male.results[0].value, '2,759 kcal a day') // 1780 × 1.55
  assert.equal(result(male, 'In kilojoules'), `${Math.round(2759 * 4.184).toLocaleString('en-US')} kJ a day`)
  const female = run(calorieCalculator, { sex: 'female', age: 25, weightKg: 60, heightCm: 165, activity: 'sedentary' })
  assert.equal(female.results[0].value, '1,614 kcal a day') // 1345.25 × 1.2
  assert.deepEqual(female.table.rows[0], ['Lose about 0.5 kg (1 lb) a week', '1,114 kcal (very low: ask a doctor first)'])
  assert.deepEqual(female.table.rows[2], ['Keep your weight', '1,614 kcal'])
  // 130 lb, 5 ft 4 in, 40, light: 10 × 58.967 + 6.25 × 162.56 − 200 − 161
  const imperial = run(calorieCalculator, { sex: 'female', age: 40, units: 'imperial', weightLb: 130, heightFt: 5, heightIn: 4, activity: 'light' })
  const expected = (10 * 130 * 0.45359237 + 6.25 * 162.56 - 200 - 161) * 1.375
  assert.equal(imperial.results[0].value, `${Math.round(expected).toLocaleString('en-US')} kcal a day`)
  assert.match(run(calorieCalculator, { age: 16 }).error, /adults/)
  assert.match(calorieCalculator.notes, /not medical advice/)
})

test('running pace', () => {
  assert.equal(formatPace(300), '5:00')
  assert.equal(formatPace(482.8), '8:03')
  assert.equal(formatPace(3725), '1:02:05')
  const tenK = run(paceCalculator)
  assert.equal(tenK.results[0].value, '5:00')
  assert.equal(result(tenK, 'Pace per mile'), '8:03 /mi') // 300 s × 1.609344
  assert.equal(result(tenK, 'Speed'), '12 km/h (7.46 mph)')
  assert.deepEqual(tenK.table.rows.map(r => r[1]), ['0:08:03', '0:25:00', '0:50:00', '1:45:29', '3:30:59'])
  // Marathon at 4:45 per km: 42.195 × 285 s = 12,025.6 s
  assert.equal(run(paceCalculator, { mode: 'time', race: 'marathon', pace: '4:45' }).results[0].value, '3:20:26')
  const distance = run(paceCalculator, { mode: 'distance', time: '1:00:00', pace: '6:00' })
  assert.equal(distance.results[0].value, '10 km')
  assert.equal(result(distance, 'In the other unit'), '6.21371 mi')
  assert.equal(run(paceCalculator, { unit: 'mi', race: 'custom', distance: 3.1, time: '24:48' }).results[0].value, '8:00')
  assert.equal(run(paceCalculator, { time: '45 min' }).results[0].value, '4:30')
  assert.match(run(paceCalculator, { time: 'fast' }).error, /not a time unit/)
  assert.equal(run(paceCalculator, { time: '0:00' }).error, 'The finish time must be more than 0.')
  assert.deepEqual(visibleOptions(paceCalculator).map(o => o.key), ['mode', 'race', 'unit', 'time'])
})

test('running pace: the distance and pace fields name the chosen unit', () => {
  const input = key => paceCalculator.inputs.find(i => i.key === key)
  const textFor = (key, field, overrides) => input(key)[field](specValues(paceCalculator, overrides))
  assert.equal(textFor('pace', 'label', {}), 'Pace per km')
  assert.equal(textFor('pace', 'label', { unit: 'mi' }), 'Pace per mile')
  assert.equal(input('pace').help, 'mm:ss', 'the unit is in the label, so the help only gives the format')
  assert.equal(textFor('distance', 'unit', {}), 'km')
  assert.equal(textFor('distance', 'unit', { unit: 'mi' }), 'mi')
  // The texts match what compute() does with the same choice: 8:03 a mile is 5:00 a km.
  const perMile = run(paceCalculator, { mode: 'time', unit: 'mi', pace: '8:03', race: 'custom', distance: 1 })
  assert.equal(result(perMile, 'Finish time'), '0:08:03')
  assert.equal(result(perMile, 'Pace per km'), '5:00 /km')
  assert.equal(typeof input('pace').label({}), 'string')
})
