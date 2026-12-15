// Unit converter: one engine for every quantity, and a preset per quantity
// (length, weight, temperature, speed, area, volume, data size).
// Factors are exact by definition unless the label says otherwise
// (1 in = 0.0254 m, 1 lb = 0.45359237 kg, 1 US gal = 231 in³, 1 UK gal = 4.54609 L).
import { preset } from '../util.js'
import { formatSig } from './format.js'

// 12 significant digits: enough for the exact factors, few enough to hide float noise.
const show = value => formatSig(value, 12)

// factor: how many base units one unit is. Non-linear units give toBase/fromBase instead.
const u = (id, label, symbol, factor) => ({ id, label, symbol, factor })

const INCH = 0.0254
const FOOT = 0.3048
const MILE = 1609.344
const POUND = 0.45359237
const US_GALLON = 3.785411784 // litres (231 cubic inches)
const UK_GALLON = 4.54609 // litres
const LBF = POUND * 9.80665 // newtons in a pound-force
const BTU = 1055.05585262 // joules (International Table BTU)

export const QUANTITIES = {
  length: {
    label: 'Length',
    units: [
      u('nm', 'Nanometres', 'nm', 1e-9),
      u('um', 'Micrometres', 'µm', 1e-6),
      u('mm', 'Millimetres', 'mm', 1e-3),
      u('cm', 'Centimetres', 'cm', 1e-2),
      u('m', 'Metres', 'm', 1),
      u('km', 'Kilometres', 'km', 1000),
      u('mil', 'Thou (mil)', 'mil', INCH / 1000),
      u('in', 'Inches', 'in', INCH),
      u('ft', 'Feet', 'ft', FOOT),
      u('yd', 'Yards', 'yd', 0.9144),
      u('mi', 'Miles', 'mi', MILE),
      u('nmi', 'Nautical miles', 'nmi', 1852),
      u('au', 'Astronomical units', 'au', 149597870700),
      u('ly', 'Light-years', 'ly', 9460730472580800),
    ],
    from: 'm',
    to: 'ft',
  },
  mass: {
    label: 'Weight and mass',
    units: [
      u('ug', 'Micrograms', 'µg', 1e-9),
      u('mg', 'Milligrams', 'mg', 1e-6),
      u('g', 'Grams', 'g', 1e-3),
      u('kg', 'Kilograms', 'kg', 1),
      u('t', 'Tonnes (metric tons)', 't', 1000),
      u('gr', 'Grains', 'gr', 64.79891e-6),
      u('ct', 'Carats', 'ct', 0.0002),
      u('oz', 'Ounces', 'oz', POUND / 16),
      u('ozt', 'Troy ounces', 'oz t', 0.0311034768),
      u('lb', 'Pounds', 'lb', POUND),
      u('st', 'Stones', 'st', POUND * 14),
      u('ton', 'US tons (short)', 'US ton', POUND * 2000),
      u('lton', 'UK tons (long)', 'UK ton', POUND * 2240),
    ],
    from: 'kg',
    to: 'lb',
  },
  temperature: {
    label: 'Temperature',
    // Base is kelvin.
    units: [
      { id: 'c', label: 'Celsius', symbol: '°C', toBase: v => v + 273.15, fromBase: k => k - 273.15 },
      { id: 'f', label: 'Fahrenheit', symbol: '°F', toBase: v => ((v - 32) * 5) / 9 + 273.15, fromBase: k => ((k - 273.15) * 9) / 5 + 32 },
      { id: 'k', label: 'Kelvin', symbol: 'K', toBase: v => v, fromBase: k => k },
      { id: 'r', label: 'Rankine', symbol: '°R', toBase: v => (v * 5) / 9, fromBase: k => (k * 9) / 5 },
    ],
    from: 'c',
    to: 'f',
  },
  speed: {
    label: 'Speed',
    units: [
      u('ms', 'Metres per second', 'm/s', 1),
      u('kmh', 'Kilometres per hour', 'km/h', 1000 / 3600),
      u('mph', 'Miles per hour', 'mph', MILE / 3600),
      u('kn', 'Knots', 'kn', 1852 / 3600),
      u('fts', 'Feet per second', 'ft/s', FOOT),
    ],
    from: 'kmh',
    to: 'mph',
  },
  area: {
    label: 'Area',
    units: [
      u('mm2', 'Square millimetres', 'mm²', 1e-6),
      u('cm2', 'Square centimetres', 'cm²', 1e-4),
      u('m2', 'Square metres', 'm²', 1),
      u('ha', 'Hectares', 'ha', 1e4),
      u('km2', 'Square kilometres', 'km²', 1e6),
      u('in2', 'Square inches', 'in²', INCH * INCH),
      u('ft2', 'Square feet', 'ft²', FOOT * FOOT),
      u('yd2', 'Square yards', 'yd²', 0.9144 * 0.9144),
      u('ac', 'Acres', 'ac', 4046.8564224),
      u('mi2', 'Square miles', 'mi²', MILE * MILE),
    ],
    from: 'm2',
    to: 'ft2',
  },
  volume: {
    label: 'Volume',
    // Base is litres.
    units: [
      u('ml', 'Millilitres', 'mL', 1e-3),
      u('cl', 'Centilitres', 'cL', 1e-2),
      u('l', 'Litres', 'L', 1),
      u('m3', 'Cubic metres', 'm³', 1000),
      u('cm3', 'Cubic centimetres', 'cm³', 1e-3),
      u('in3', 'Cubic inches', 'in³', 0.016387064),
      u('ft3', 'Cubic feet', 'ft³', 28.316846592),
      u('yd3', 'Cubic yards', 'yd³', 764.554857984),
      u('tspus', 'US teaspoons', 'tsp', US_GALLON / 768),
      u('tbspus', 'US tablespoons', 'tbsp', US_GALLON / 256),
      u('flozus', 'US fluid ounces', 'US fl oz', US_GALLON / 128),
      u('cupus', 'US cups', 'cup', US_GALLON / 16),
      u('ptus', 'US pints', 'US pt', US_GALLON / 8),
      u('qtus', 'US quarts', 'US qt', US_GALLON / 4),
      u('galus', 'US gallons', 'US gal', US_GALLON),
      u('flozuk', 'UK fluid ounces', 'UK fl oz', UK_GALLON / 160),
      u('ptuk', 'UK pints', 'UK pt', UK_GALLON / 8),
      u('qtuk', 'UK quarts', 'UK qt', UK_GALLON / 4),
      u('galuk', 'UK gallons', 'UK gal', UK_GALLON),
      u('bbl', 'Oil barrels', 'bbl', US_GALLON * 42),
    ],
    from: 'l',
    to: 'galus',
  },
  data: {
    label: 'Data size',
    // Base is bytes. kB, MB … use powers of 1000; KiB, MiB … powers of 1024.
    units: [
      u('bit', 'Bits', 'bit', 1 / 8),
      u('kbit', 'Kilobits (1000 bits)', 'kbit', 125),
      u('mbit', 'Megabits (1000² bits)', 'Mbit', 125e3),
      u('gbit', 'Gigabits (1000³ bits)', 'Gbit', 125e6),
      u('tbit', 'Terabits (1000⁴ bits)', 'Tbit', 125e9),
      u('b', 'Bytes', 'B', 1),
      u('kb', 'Kilobytes (1000 bytes)', 'kB', 1e3),
      u('mb', 'Megabytes (1000² bytes)', 'MB', 1e6),
      u('gb', 'Gigabytes (1000³ bytes)', 'GB', 1e9),
      u('tb', 'Terabytes (1000⁴ bytes)', 'TB', 1e12),
      u('pb', 'Petabytes (1000⁵ bytes)', 'PB', 1e15),
      u('eb', 'Exabytes (1000⁶ bytes)', 'EB', 1e18),
      u('kib', 'Kibibytes (1024 bytes)', 'KiB', 2 ** 10),
      u('mib', 'Mebibytes (1024² bytes)', 'MiB', 2 ** 20),
      u('gib', 'Gibibytes (1024³ bytes)', 'GiB', 2 ** 30),
      u('tib', 'Tebibytes (1024⁴ bytes)', 'TiB', 2 ** 40),
      u('pib', 'Pebibytes (1024⁵ bytes)', 'PiB', 2 ** 50),
      u('eib', 'Exbibytes (1024⁶ bytes)', 'EiB', 2 ** 60),
    ],
    from: 'gb',
    to: 'mb',
  },
  time: {
    label: 'Time',
    units: [
      u('ns', 'Nanoseconds', 'ns', 1e-9),
      u('us', 'Microseconds', 'µs', 1e-6),
      u('ms', 'Milliseconds', 'ms', 1e-3),
      u('s', 'Seconds', 's', 1),
      u('min', 'Minutes', 'min', 60),
      u('h', 'Hours', 'h', 3600),
      u('d', 'Days', 'd', 86400),
      u('wk', 'Weeks', 'wk', 604800),
      u('mo', 'Months (average, 30.44 days)', 'mo', 2629746),
      u('yr', 'Years (average, 365.2425 days)', 'yr', 31556952),
    ],
    from: 'h',
    to: 'min',
  },
  pressure: {
    label: 'Pressure',
    units: [
      u('pa', 'Pascals', 'Pa', 1),
      u('hpa', 'Hectopascals (millibars)', 'hPa', 100),
      u('kpa', 'Kilopascals', 'kPa', 1000),
      u('mpa', 'Megapascals', 'MPa', 1e6),
      u('bar', 'Bars', 'bar', 1e5),
      u('atm', 'Standard atmospheres', 'atm', 101325),
      u('psi', 'Pounds per square inch', 'psi', LBF / (INCH * INCH)),
      u('torr', 'Torr', 'Torr', 101325 / 760),
      u('mmhg', 'Millimetres of mercury', 'mmHg', 133.322387415),
      u('inhg', 'Inches of mercury', 'inHg', 133.322387415 * 25.4),
    ],
    from: 'bar',
    to: 'psi',
  },
  energy: {
    label: 'Energy',
    units: [
      u('j', 'Joules', 'J', 1),
      u('kj', 'Kilojoules', 'kJ', 1000),
      u('mj', 'Megajoules', 'MJ', 1e6),
      u('cal', 'Calories (small)', 'cal', 4.184),
      u('kcal', 'Kilocalories (food calories)', 'kcal', 4184),
      u('wh', 'Watt-hours', 'Wh', 3600),
      u('kwh', 'Kilowatt-hours', 'kWh', 3.6e6),
      u('btu', 'British thermal units', 'BTU', BTU),
      u('ftlbf', 'Foot-pounds', 'ft·lbf', FOOT * LBF),
      u('ev', 'Electronvolts', 'eV', 1.602176634e-19),
    ],
    from: 'kcal',
    to: 'kj',
  },
  power: {
    label: 'Power',
    units: [
      u('w', 'Watts', 'W', 1),
      u('kw', 'Kilowatts', 'kW', 1000),
      u('mw', 'Megawatts', 'MW', 1e6),
      u('hp', 'Horsepower (mechanical)', 'hp', 550 * FOOT * LBF),
      u('ps', 'Metric horsepower', 'PS', 735.49875),
      u('btuh', 'BTU per hour', 'BTU/h', BTU / 3600),
    ],
    from: 'hp',
    to: 'kw',
  },
  angle: {
    label: 'Angle',
    // Base is degrees.
    units: [
      u('deg', 'Degrees', '°', 1),
      u('rad', 'Radians', 'rad', 180 / Math.PI),
      u('grad', 'Gradians', 'grad', 0.9),
      u('turn', 'Turns', 'turn', 360),
      u('arcmin', 'Minutes of arc', '′', 1 / 60),
      u('arcsec', 'Seconds of arc', '″', 1 / 3600),
    ],
    from: 'deg',
    to: 'rad',
  },
  fuel: {
    label: 'Fuel economy',
    // Base is kilometres per litre. L/100 km is the reciprocal.
    units: [
      { id: 'l100km', label: 'Litres per 100 km', symbol: 'L/100 km', toBase: v => 100 / v, fromBase: b => 100 / b },
      u('kml', 'Kilometres per litre', 'km/L', 1),
      u('mpgus', 'Miles per US gallon', 'mpg (US)', (MILE / 1000) / US_GALLON),
      u('mpguk', 'Miles per UK gallon', 'mpg (UK)', (MILE / 1000) / UK_GALLON),
    ],
    from: 'mpgus',
    to: 'l100km',
  },
}

export const QUANTITY_IDS = Object.keys(QUANTITIES)

export function findUnit(quantity, id) {
  return QUANTITIES[quantity]?.units.find(unit => unit.id === id) || null
}

const toBase = (unit, value) => (unit.toBase ? unit.toBase(value) : value * unit.factor)
const fromBase = (unit, value) => (unit.fromBase ? unit.fromBase(value) : value / unit.factor)

/** Converts `value` from one unit to another of the same quantity. Throws on unknown units. */
export function convert(value, quantity, fromId, toId) {
  const from = findUnit(quantity, fromId)
  const to = findUnit(quantity, toId)
  if (!from || !to) throw new Error(`Unknown unit for ${quantity}: ${fromId} or ${toId}`)
  if (fromId === toId) return value
  return fromBase(to, toBase(from, value))
}

const TEMPERATURE_NOTES = {
  c: { f: '°F = °C × 9/5 + 32', k: 'K = °C + 273.15', r: '°R = (°C + 273.15) × 9/5' },
  f: { c: '°C = (°F − 32) × 5/9', k: 'K = (°F − 32) × 5/9 + 273.15', r: '°R = °F + 459.67' },
  k: { c: '°C = K − 273.15', f: '°F = (K − 273.15) × 9/5 + 32', r: '°R = K × 9/5' },
  r: { c: '°C = °R × 5/9 − 273.15', f: '°F = °R − 459.67', k: 'K = °R × 5/9' },
}

function unitInputs() {
  const inputs = []
  for (const [key, q] of Object.entries(QUANTITIES)) {
    const choices = q.units.map(unit => ({ value: unit.id, label: `${unit.label} (${unit.symbol})` }))
    inputs.push({ key: `${key}From`, label: 'From', type: 'select', default: q.from, choices, show: v => v.quantity === key })
    inputs.push({ key: `${key}To`, label: 'To', type: 'select', default: q.to, choices, show: v => v.quantity === key })
  }
  return inputs
}

export const unitConverter = {
  inputs: [
    { key: 'quantity', label: 'Quantity', type: 'select', default: 'length', choices: QUANTITY_IDS.map(id => ({ value: id, label: QUANTITIES[id].label })) },
    { key: 'value', label: 'Value', type: 'number', default: 1 },
    ...unitInputs(),
  ],
  compute(v) {
    const quantity = QUANTITIES[v.quantity]
    if (!quantity) return { error: 'Choose what to convert.' }
    if (typeof v.value !== 'number' || !Number.isFinite(v.value)) return { error: 'Enter a number to convert.' }
    const from = findUnit(v.quantity, v[`${v.quantity}From`])
    const to = findUnit(v.quantity, v[`${v.quantity}To`])
    if (!from || !to) return { error: 'Choose both units.' }

    if (v.quantity === 'temperature' && toBase(from, v.value) < -1e-9) {
      return { error: `${show(v.value)} ${from.symbol} is below absolute zero (−273.15 °C, −459.67 °F, 0 K).` }
    }
    if (v.quantity === 'fuel' && v.value <= 0) return { error: 'Fuel economy must be greater than 0.' }

    const result = convert(v.value, v.quantity, from.id, to.id)
    if (!Number.isFinite(result)) return { error: 'The result is too large to show.' }

    const results = [{ label: `${show(v.value)} ${from.symbol} =`, value: `${show(result)} ${to.symbol}`, primary: true }]
    if (from.factor && to.factor && from.id !== to.id) {
      results.push({ label: `1 ${from.symbol}`, value: `${show(from.factor / to.factor)} ${to.symbol}` })
      results.push({ label: `1 ${to.symbol}`, value: `${show(to.factor / from.factor)} ${from.symbol}` })
    }
    const note = v.quantity === 'temperature' ? TEMPERATURE_NOTES[from.id]?.[to.id] : undefined

    const base = toBase(from, v.value)
    const table = {
      columns: ['Unit', `${show(v.value)} ${from.symbol} is`],
      rows: quantity.units.map(unit => [`${unit.label} (${unit.symbol})`, show(fromBase(unit, base))]),
    }
    return { results, table, note }
  },
  notes: 'Conversion factors are exact by definition (1 inch = 2.54 cm, 1 pound = 0.45359237 kg, 1 US gallon = 231 cubic inches). Results show up to 12 significant digits.',
}

const quantityPreset = (quantity, extra = {}) => preset(unitConverter, { fixed: { quantity }, ...extra })

export const lengthConverter = quantityPreset('length', {
  notes: '1 inch = 2.54 cm exactly, 1 foot = 12 inches, 1 yard = 3 feet, 1 mile = 1,760 yards (1.609344 km) and 1 nautical mile = 1,852 m.',
})

export const weightConverter = quantityPreset('mass', {
  notes: '1 pound = 0.45359237 kg exactly, 1 ounce = 1/16 lb, 1 stone = 14 lb. Troy ounces (precious metals) are 31.1034768 g; a carat is 0.2 g.',
})

export const temperatureConverter = quantityPreset('temperature', {
  defaults: { value: 20 },
  notes: 'Temperature scales have different zero points, so they are converted with a formula, not a single factor. Water freezes at 0 °C (32 °F) and boils at 100 °C (212 °F) at sea level.',
})

export const speedConverter = quantityPreset('speed', {
  defaults: { value: 100 },
  notes: '1 mph = 1.609344 km/h exactly, 1 knot = 1 nautical mile (1,852 m) per hour, and 1 m/s = 3.6 km/h.',
})

export const areaConverter = quantityPreset('area', {
  notes: '1 hectare = 10,000 m², 1 acre = 43,560 ft² (4,046.8564224 m²) and 1 square mile = 640 acres.',
})

export const volumeConverter = quantityPreset('volume', {
  notes: 'US and UK (imperial) gallons, pints and fluid ounces differ: 1 US gallon = 3.785411784 L, 1 UK gallon = 4.54609 L. A US cup here is 1/16 US gallon (236.6 mL).',
})

export const dataSizeConverter = quantityPreset('data', {
  notes: 'kB, MB, GB and TB use powers of 1,000, as drive makers and network speeds do. KiB, MiB, GiB and TiB use powers of 1,024; Windows shows those but labels them KB, MB and GB. 1 byte = 8 bits.',
})
