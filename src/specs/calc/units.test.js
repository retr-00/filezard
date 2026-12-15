import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  convert, QUANTITIES, unitConverter, lengthConverter, weightConverter, temperatureConverter,
  speedConverter, areaConverter, volumeConverter, dataSizeConverter,
} from './units.js'
import { specValues, visibleOptions } from '../util.js'

const close = (actual, expected, rel = 1e-12) =>
  assert.ok(Math.abs(actual - expected) <= Math.abs(expected) * rel + 1e-300, `${actual} ≉ ${expected}`)

test('length uses the exact international inch, foot and mile', () => {
  close(convert(1, 'length', 'in', 'cm'), 2.54)
  close(convert(1, 'length', 'mi', 'km'), 1.609344)
  close(convert(1, 'length', 'mi', 'ft'), 5280)
  close(convert(1, 'length', 'yd', 'in'), 36)
  close(convert(1, 'length', 'nmi', 'm'), 1852)
  close(convert(1000, 'length', 'mil', 'in'), 1)
  close(convert(1, 'length', 'ly', 'km'), 9460730472580.8)
})

test('mass uses the exact avoirdupois pound', () => {
  close(convert(1, 'mass', 'lb', 'kg'), 0.45359237)
  close(convert(1, 'mass', 'kg', 'lb'), 1 / 0.45359237)
  close(convert(1, 'mass', 'st', 'lb'), 14)
  close(convert(1, 'mass', 'oz', 'g'), 28.349523125)
  close(convert(1, 'mass', 'ozt', 'g'), 31.1034768)
  close(convert(1, 'mass', 'ton', 'lb'), 2000)
  close(convert(1, 'mass', 'lton', 'kg'), 1016.0469088)
  close(convert(5, 'mass', 'ct', 'g'), 1)
})

test('temperature is affine, not a single factor', () => {
  close(convert(100, 'temperature', 'c', 'f'), 212)
  close(convert(-40, 'temperature', 'c', 'f'), -40)
  close(convert(98.6, 'temperature', 'f', 'c'), 37)
  close(convert(0, 'temperature', 'k', 'c'), -273.15)
  close(convert(0, 'temperature', 'f', 'r'), 459.67)
  close(convert(20, 'temperature', 'c', 'k'), 293.15)
  const run = o => temperatureConverter.compute(specValues(temperatureConverter, o))
  assert.match(run({ value: -300 }).error, /below absolute zero/)
  assert.equal(run({ value: 20 }).results[0].value, '68 °F')
  assert.equal(run({ value: 20 }).note, '°F = °C × 9/5 + 32')
})

test('speed, area and volume factors', () => {
  close(convert(1, 'speed', 'mph', 'kmh'), 1.609344)
  close(convert(1, 'speed', 'kn', 'kmh'), 1.852)
  close(convert(10, 'speed', 'ms', 'kmh'), 36)
  close(convert(1, 'area', 'ac', 'm2'), 4046.8564224)
  close(convert(1, 'area', 'mi2', 'ac'), 640)
  close(convert(1, 'area', 'ac', 'ft2'), 43560)
  close(convert(1, 'area', 'ha', 'm2'), 10000)
  close(convert(1, 'volume', 'galus', 'in3'), 231)
  close(convert(1, 'volume', 'ft3', 'in3'), 1728)
  close(convert(1, 'volume', 'galus', 'l'), 3.785411784)
  close(convert(1, 'volume', 'galuk', 'l'), 4.54609)
  close(convert(1, 'volume', 'cupus', 'ml'), 236.5882365)
  close(convert(1, 'volume', 'flozus', 'ml'), 29.5735295625)
  close(convert(1, 'volume', 'ptuk', 'flozuk'), 20)
  close(convert(1, 'volume', 'tbspus', 'tspus'), 3)
  close(convert(1, 'volume', 'bbl', 'galus'), 42)
})

test('data sizes: powers of 1000 and of 1024', () => {
  close(convert(1, 'data', 'gib', 'b'), 1073741824)
  close(convert(1, 'data', 'gb', 'gib'), 1e9 / 2 ** 30)
  close(convert(1, 'data', 'b', 'bit'), 8)
  close(convert(100, 'data', 'mbit', 'mb'), 12.5)
  close(convert(1, 'data', 'tib', 'gib'), 1024)
  close(convert(1, 'data', 'b', 'pb'), 1e-15)
})

test('time, pressure, energy, power, angle and fuel economy', () => {
  close(convert(1, 'time', 'wk', 'h'), 168)
  close(convert(1, 'time', 'yr', 'd'), 365.2425)
  close(convert(1, 'pressure', 'atm', 'kpa'), 101.325)
  close(convert(1, 'pressure', 'atm', 'torr'), 760)
  close(convert(1, 'pressure', 'psi', 'pa'), 6894.757293168361)
  close(convert(1, 'energy', 'kcal', 'kj'), 4.184)
  close(convert(1, 'energy', 'kwh', 'mj'), 3.6)
  close(convert(1, 'power', 'hp', 'w'), 745.6998715822702)
  close(convert(Math.PI, 'angle', 'rad', 'deg'), 180)
  close(convert(90, 'angle', 'deg', 'grad'), 100)
  // 1 mpg (US) = 1.609344 km / 3.785411784 L, so L/100 km = 235.2145833… / mpg.
  close(convert(30, 'fuel', 'mpgus', 'l100km'), 100 / (30 * 1.609344 / 3.785411784))
  close(convert(1, 'fuel', 'mpgus', 'l100km'), 235.21458333333334, 1e-9)
  close(convert(10, 'fuel', 'l100km', 'kml'), 10)
  close(convert(40, 'fuel', 'mpguk', 'mpgus'), 40 * 3.785411784 / 4.54609)
})

test('every unit converts to itself and back', () => {
  for (const [quantity, q] of Object.entries(QUANTITIES)) {
    for (const unit of q.units) {
      const there = convert(7.25, quantity, unit.id, q.units[0].id)
      close(convert(there, quantity, q.units[0].id, unit.id), 7.25, 1e-12)
    }
  }
})

test('the converter formats results and lists every unit', () => {
  const run = o => unitConverter.compute(specValues(unitConverter, o))
  const out = run({})
  assert.deepEqual(out.results[0], { label: '1 m =', value: '3.28083989501 ft', primary: true })
  assert.equal(out.results[1].value, '3.28083989501 ft')
  assert.equal(out.results[2].value, '0.3048 m')
  assert.equal(out.table.rows.length, QUANTITIES.length.units.length)
  assert.equal(run({ quantity: 'data', value: 1, dataFrom: 'b', dataTo: 'pb' }).results[0].value, '1e-15 PB')
  assert.equal(run({ quantity: 'length', value: 1, lengthFrom: 'ly', lengthTo: 'km' }).results[0].value, '9,460,730,472,580 km')
  assert.equal(run({ quantity: 'fuel', value: 0 }).error, 'Fuel economy must be greater than 0.')
  assert.equal(run({ value: '' }).error, 'Enter a number to convert.')
  assert.equal(run({ value: 1e308, lengthFrom: 'ly', lengthTo: 'nm' }).error, 'The result is too large to show.')
})

test('presets fix the quantity and show only its units', () => {
  const keys = spec => visibleOptions(spec).map(o => o.key)
  assert.deepEqual(keys(lengthConverter), ['value', 'lengthFrom', 'lengthTo'])
  assert.deepEqual(keys(weightConverter), ['value', 'massFrom', 'massTo'])
  assert.deepEqual(keys(dataSizeConverter), ['value', 'dataFrom', 'dataTo'])
  for (const spec of [lengthConverter, weightConverter, temperatureConverter, speedConverter, areaConverter, volumeConverter, dataSizeConverter]) {
    assert.equal(spec.inputs.some(i => i.key === 'quantity'), false)
    const out = spec.compute(specValues(spec))
    assert.equal(out.error, undefined)
    assert.ok(out.results[0].primary)
  }
  assert.equal(weightConverter.compute(specValues(weightConverter)).results[0].value, '2.20462262185 lb')
  assert.equal(speedConverter.compute(specValues(speedConverter)).results[0].value, '62.1371192237 mph')
  assert.equal(dataSizeConverter.compute(specValues(dataSizeConverter)).results[0].value, '1,000 MB')
})
