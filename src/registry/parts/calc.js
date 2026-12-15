// Registry entries for the "calc" group. See ../index.js and docs/adding-tools.md.
import {
  Percent, TrendingUp,
  ArrowLeftRight, Ruler, Weight, Thermometer, Gauge, LandPlot, Beaker, HardDrive,
  Calculator,
  Landmark, HandCoins, House, Coins, ChartColumnIncreasing, ChartNoAxesCombined, ChartLine, TrendingDown, Target, Hourglass, BadgeDollarSign,
  CircleDollarSign, Users, ShoppingCart, ReceiptText, Fuel, Zap, Wallet, BriefcaseBusiness,
  CalendarRange, CalendarPlus, CalendarCheck, CalendarDays, Cake,
  Globe, Timer, Clock, History, CalendarClock,
  HeartPulse, Flame, Footprints,
  Hash, Divide, Asterisk, Repeat,
  SquareDivide, Superscript, SquareFunction, Spline,
  Sigma, Scale, Ratio, Proportions, RectangleHorizontal, Monitor,
  ScrollText, Type, Banknote,
} from 'lucide-react'
import { bindSpec } from '../bind.js'

// Spec modules, loaded on first use.
const percentSpecs = () => import('../../specs/calc/percentage.js')
const unitSpecs = () => import('../../specs/calc/units.js')
const financeSpecs = () => import('../../specs/calc/finance.js')
const everydaySpecs = () => import('../../specs/calc/everyday.js')
const dateSpecs = () => import('../../specs/calc/date-tools.js')
const timeSpecs = () => import('../../specs/calc/time-tools.js')
const healthSpecs = () => import('../../specs/calc/health.js')
const integerSpecs = () => import('../../specs/calc/integers.js')
const fractionSpecs = () => import('../../specs/calc/fractions.js')
const algebraSpecs = () => import('../../specs/calc/algebra.js')
const statsSpecs = () => import('../../specs/calc/stats.js')
const ratioSpecs = () => import('../../specs/calc/ratio.js')
const screenSpecs = () => import('../../specs/calc/screen.js')
const wordSpecs = () => import('../../specs/calc/words.js')

const calc = (module, name) => bindSpec('calc', module, name)

const converterKeywords = ['unit converter', 'convert units', 'metric to imperial', 'imperial to metric']

// How-to copy where the default calculator guide (fill in the fields) does not fit.
const SCIENTIFIC_GUIDE = {
  steps: [
    'Type an expression such as 2 × sin(30) + √16, or build it with the keypad.',
    'Choose degrees or radians for sin, cos and tan. The result updates as you type.',
    'Press = or Enter to keep the result in the history; tap a history line to reuse it.',
  ],
  features: ['Trig, logs, powers, roots and factorials', 'Correct order of operations', 'Degrees or radians', 'Nothing is sent to a server'],
}

export default [
  // Maintainer exemplar for the calc shell (keep as is; add entries below).
  {
    id: 'percentage-calculator', name: 'Percentage Calculator', icon: Percent, kind: 'calc',
    desc: 'Work out X% of a number, what percent one number is of another, or add and remove a percentage',
    keywords: ['percent', 'percent of', 'what percent', 'percentage increase', 'discount', 'markup'],
    load: bindSpec('calc', percentSpecs, 'percentageCalculator'),
  },
  {
    id: 'percentage-change', name: 'Percentage Change Calculator', icon: TrendingUp, kind: 'calc',
    desc: 'Find the percentage increase or decrease between two values',
    keywords: ['percent change', 'percentage increase', 'percentage decrease', 'growth rate', 'percent difference'],
    load: bindSpec('calc', percentSpecs, 'percentageChange'),
  },

  // ── Unit conversion ─────────────────────────────────────────────────────
  {
    id: 'unit-converter', name: 'Unit Converter', icon: ArrowLeftRight, kind: 'calc',
    desc: 'Convert length, weight, temperature, speed, area, volume, data, time, pressure, energy and more',
    keywords: [...converterKeywords, 'measurement converter', 'pressure', 'energy', 'power', 'angle', 'fuel economy', 'mpg', 'time units'],
    load: calc(unitSpecs, 'unitConverter'),
  },
  {
    id: 'length-converter', name: 'Length Converter', icon: Ruler, kind: 'calc',
    desc: 'Convert between metres, feet, inches, miles, kilometres and other units of length',
    keywords: [...converterKeywords, 'distance', 'cm to inches', 'feet to meters', 'km to miles', 'inches to cm', 'meters to feet'],
    load: calc(unitSpecs, 'lengthConverter'),
  },
  {
    id: 'weight-converter', name: 'Weight Converter', icon: Weight, kind: 'calc',
    desc: 'Convert between kilograms, pounds, ounces, stones, grams and tons',
    keywords: [...converterKeywords, 'mass', 'kg to lbs', 'lbs to kg', 'grams to ounces', 'stone to kg', 'troy ounce'],
    load: calc(unitSpecs, 'weightConverter'),
  },
  {
    id: 'temperature-converter', name: 'Temperature Converter', icon: Thermometer, kind: 'calc',
    desc: 'Convert between Celsius, Fahrenheit, Kelvin and Rankine',
    keywords: [...converterKeywords, 'celsius to fahrenheit', 'fahrenheit to celsius', 'kelvin', 'degrees'],
    load: calc(unitSpecs, 'temperatureConverter'),
  },
  {
    id: 'speed-converter', name: 'Speed Converter', icon: Gauge, kind: 'calc',
    desc: 'Convert between km/h, mph, metres per second, knots and feet per second',
    keywords: [...converterKeywords, 'velocity', 'kmh to mph', 'mph to kmh', 'knots', 'm/s'],
    load: calc(unitSpecs, 'speedConverter'),
  },
  {
    id: 'area-converter', name: 'Area Converter', icon: LandPlot, kind: 'calc',
    desc: 'Convert between square metres, square feet, acres, hectares and other units of area',
    keywords: [...converterKeywords, 'square feet to square meters', 'acres to hectares', 'sq ft', 'land area'],
    load: calc(unitSpecs, 'areaConverter'),
  },
  {
    id: 'volume-converter', name: 'Volume Converter', icon: Beaker, kind: 'calc',
    desc: 'Convert between litres, gallons, cups, fluid ounces, cubic metres and more',
    keywords: [...converterKeywords, 'liters to gallons', 'gallons to liters', 'cups to ml', 'fl oz', 'cooking measurements', 'capacity'],
    load: calc(unitSpecs, 'volumeConverter'),
  },
  {
    id: 'byte-converter', name: 'Byte Converter', icon: HardDrive, kind: 'calc',
    desc: 'Convert bits, bytes, KB, MB, GB and TB, in 1000-based or 1024-based (KiB, MiB, GiB) units',
    keywords: ['bytes converter', 'data size', 'file size', 'kb to mb', 'mb to gb', 'gb to tb', 'kib', 'mib', 'gib', 'bits to bytes', 'storage'],
    load: calc(unitSpecs, 'dataSizeConverter'),
  },

  // ── Maths ───────────────────────────────────────────────────────────────
  {
    id: 'scientific-calculator', name: 'Scientific Calculator', icon: Calculator, kind: 'calc',
    desc: 'Calculate with trig, logarithms, powers, roots and factorials, in degrees or radians',
    keywords: ['calculator', 'online calculator', 'sin cos tan', 'trigonometry', 'log', 'square root', 'exponent', 'factorial', 'ncr', 'npr'],
    load: () => import('../../tools/calc/ScientificCalculatorTool.jsx'),
    guide: SCIENTIFIC_GUIDE,
  },
  {
    id: 'prime-number-checker', name: 'Prime Number Checker', icon: Hash, kind: 'calc',
    desc: 'Check whether a number is prime, see its prime factors and the nearest primes',
    keywords: ['is it prime', 'prime factorization', 'prime factors', 'next prime', 'composite number', 'primality test'],
    load: calc(integerSpecs, 'primeChecker'),
  },
  {
    id: 'gcd-lcm-calculator', name: 'GCD & LCM Calculator', icon: Divide, kind: 'calc',
    desc: 'Find the greatest common divisor and least common multiple of two or more numbers',
    keywords: ['gcd', 'lcm', 'hcf', 'gcf', 'greatest common factor', 'lowest common multiple', 'euclidean algorithm'],
    load: calc(integerSpecs, 'gcdLcmCalculator'),
  },
  {
    id: 'factorial-calculator', name: 'Factorial Calculator', icon: Asterisk, kind: 'calc',
    desc: 'Work out n! exactly, with every digit, for any n up to 10,000',
    keywords: ['factorial', 'n factorial', '100 factorial', 'big numbers', 'trailing zeros'],
    load: bindSpec('text', integerSpecs, 'factorialCalculator'),
  },
  {
    id: 'modulo-calculator', name: 'Modulo Calculator', icon: Repeat, kind: 'calc',
    desc: 'Find the remainder of a division (a mod n), with negative numbers and decimals handled',
    keywords: ['mod', 'modulus', 'remainder', 'modular arithmetic', 'mod operator', 'division remainder'],
    load: calc(integerSpecs, 'moduloCalculator'),
  },
  {
    id: 'fraction-calculator', name: 'Fraction Calculator', icon: SquareDivide, kind: 'calc',
    desc: 'Add, subtract, multiply, divide and simplify fractions and mixed numbers, with the working',
    keywords: ['fractions', 'simplify fraction', 'mixed numbers', 'decimal to fraction', 'fraction to decimal', 'lowest terms', 'repeating decimal'],
    load: calc(fractionSpecs, 'fractionCalculator'),
  },
  {
    id: 'exponent-calculator', name: 'Exponent & Root Calculator', icon: Superscript, kind: 'calc',
    desc: 'Raise a number to any power or take any root, with exact values for whole numbers',
    keywords: ['power calculator', 'exponent', 'square root', 'cube root', 'nth root', 'x to the power of y', 'radical'],
    load: calc(algebraSpecs, 'exponentCalculator'),
  },
  {
    id: 'logarithm-calculator', name: 'Logarithm Calculator', icon: SquareFunction, kind: 'calc',
    desc: 'Find the logarithm of a number in base 10, e, 2 or any other base',
    keywords: ['log', 'ln', 'natural log', 'log base 2', 'log base 10', 'logarithm'],
    load: calc(algebraSpecs, 'logarithmCalculator'),
  },
  {
    id: 'quadratic-equation-solver', name: 'Quadratic Equation Solver', icon: Spline, kind: 'calc',
    desc: 'Solve ax² + bx + c = 0 with real or complex roots, exact forms and the vertex',
    keywords: ['quadratic formula', 'solve quadratic', 'roots', 'discriminant', 'complex roots', 'parabola vertex'],
    load: calc(algebraSpecs, 'quadraticSolver'),
  },
  {
    id: 'average-calculator', name: 'Average Calculator', icon: Sigma, kind: 'calc',
    desc: 'Find the mean, median, mode, range and standard deviation of a list of numbers',
    keywords: ['mean', 'median', 'mode', 'average', 'standard deviation', 'range', 'statistics'],
    load: calc(statsSpecs, 'averageCalculator'),
  },
  {
    id: 'weighted-average-calculator', name: 'Weighted Average Calculator', icon: Scale, kind: 'calc',
    desc: 'Average values that count for different amounts, such as grades with weights',
    keywords: ['weighted mean', 'weighted grade', 'grade calculator', 'weights', 'gpa', 'weighted score'],
    load: calc(statsSpecs, 'weightedAverage'),
  },
  {
    id: 'ratio-calculator', name: 'Ratio Calculator', icon: Ratio, kind: 'calc',
    desc: 'Simplify a ratio, split an amount in a ratio, or solve A : B = C : D',
    keywords: ['ratio', 'simplify ratio', 'divide in ratio', 'share in ratio', 'ratios', 'scale ratio'],
    load: calc(ratioSpecs, 'ratioCalculator'),
  },
  {
    id: 'proportion-calculator', name: 'Proportion Calculator', icon: Proportions, kind: 'calc',
    desc: 'Solve a proportion for the missing value by cross-multiplying, or check one',
    keywords: ['proportion', 'cross multiply', 'solve for x', 'rule of three', 'direct proportion', 'equivalent ratios'],
    load: calc(ratioSpecs, 'proportionCalculator'),
  },
  {
    id: 'aspect-ratio-calculator', name: 'Aspect Ratio Calculator', icon: RectangleHorizontal, kind: 'calc',
    desc: 'Find the aspect ratio of a width and height, or resize while keeping the ratio',
    keywords: ['aspect ratio', '16:9', '4:3', 'resize keep ratio', 'screen ratio', 'video dimensions', 'image ratio'],
    load: calc(screenSpecs, 'aspectRatioCalculator'),
  },
  {
    id: 'screen-resolution-calculator', name: 'Screen Resolution & PPI Calculator', icon: Monitor, kind: 'calc',
    desc: 'Work out pixel density (PPI) and screen size, or the print size of an image at a DPI',
    keywords: ['ppi', 'pixel density', 'dpi', 'print size', 'megapixels', 'screen size', 'resolution', 'dot pitch'],
    load: calc(screenSpecs, 'resolutionCalculator'),
  },

  // ── Numbers in words ────────────────────────────────────────────────────
  {
    id: 'roman-numeral-converter', name: 'Roman Numeral Converter', icon: ScrollText, kind: 'calc',
    desc: 'Convert numbers to Roman numerals and Roman numerals back to numbers',
    keywords: ['roman numerals', 'roman to number', 'number to roman', 'mmxxvi', 'year in roman numerals'],
    load: calc(wordSpecs, 'romanNumeralConverter'),
  },
  {
    id: 'number-to-words', name: 'Number to Words Converter', icon: Type, kind: 'calc',
    desc: 'Write any number out in English words, in the international or Indian (lakh, crore) system',
    keywords: ['number in words', 'spell number', 'numbers to text', 'lakh crore in words', 'ordinal words', 'write numbers'],
    load: calc(wordSpecs, 'numberToWords'),
  },
  {
    id: 'amount-in-words', name: 'Amount in Words (Cheque Writer)', icon: Banknote, kind: 'calc',
    desc: 'Write a money amount in words for a cheque, in dollars, rupees, euros, pounds and more',
    keywords: ['cheque writer', 'check writer', 'amount in words', 'rupees in words', 'dollars in words', 'currency to words'],
    load: calc(wordSpecs, 'amountInWords'),
  },

  // ── Loans, interest and investing ───────────────────────────────────────
  {
    id: 'loan-calculator', name: 'Loan Calculator', icon: Landmark, kind: 'calc',
    desc: 'Work out the payment, total interest and amortisation schedule of any loan',
    keywords: ['loan payment', 'car loan', 'personal loan', 'amortization schedule', 'amortisation', 'interest', 'extra payments'],
    load: calc(financeSpecs, 'loanCalculator'),
  },
  {
    id: 'emi-calculator', name: 'EMI Calculator', icon: HandCoins, kind: 'calc',
    desc: 'Find the equated monthly instalment and total interest of a home, car or personal loan',
    keywords: ['emi', 'equated monthly instalment', 'loan emi', 'home loan emi', 'car loan emi', 'personal loan', 'monthly instalment'],
    load: calc(financeSpecs, 'emiCalculator'),
  },
  {
    id: 'mortgage-calculator', name: 'Mortgage Calculator', icon: House, kind: 'calc',
    desc: 'Estimate the monthly payment on a home with tax, insurance, HOA fees and PMI',
    keywords: ['home loan', 'house payment', 'mortgage payment', 'down payment', 'pmi', 'property tax', 'amortization'],
    load: calc(financeSpecs, 'mortgageCalculator'),
  },
  {
    id: 'compound-interest-calculator', name: 'Compound Interest Calculator', icon: ChartColumnIncreasing, kind: 'calc',
    desc: 'See how savings grow with compound interest and regular deposits, year by year',
    keywords: ['compound interest', 'savings growth', 'interest calculator', 'apy', 'future value', 'monthly deposits', 'compounding'],
    load: calc(financeSpecs, 'compoundInterest'),
  },
  {
    id: 'simple-interest-calculator', name: 'Simple Interest Calculator', icon: Coins, kind: 'calc',
    desc: 'Calculate simple interest on a principal over years, months or days',
    keywords: ['simple interest', 'interest', 'principal rate time', 'si formula'],
    load: calc(financeSpecs, 'simpleInterest'),
  },
  {
    id: 'sip-calculator', name: 'SIP Calculator', icon: ChartNoAxesCombined, kind: 'calc',
    desc: 'Estimate what a monthly SIP grows to, with an optional yearly step-up',
    keywords: ['sip', 'systematic investment plan', 'mutual fund', 'step up sip', 'monthly investment', 'returns'],
    load: calc(financeSpecs, 'sipCalculator'),
  },
  {
    id: 'cagr-calculator', name: 'CAGR Calculator', icon: ChartLine, kind: 'calc',
    desc: 'Find the compound annual growth rate between a starting and an ending value',
    keywords: ['cagr', 'compound annual growth rate', 'annual growth', 'investment growth', 'annualized return'],
    load: calc(financeSpecs, 'cagrCalculator'),
  },
  {
    id: 'inflation-calculator', name: 'Inflation Calculator', icon: TrendingDown, kind: 'calc',
    desc: 'Estimate future prices and lost buying power at a steady inflation rate',
    keywords: ['inflation', 'purchasing power', 'future value of money', 'cost of living', 'buying power'],
    load: calc(financeSpecs, 'inflationCalculator'),
  },
  {
    id: 'savings-goal-calculator', name: 'Savings Goal Calculator', icon: Target, kind: 'calc',
    desc: 'Work out how much to save each month to reach a goal, or how long it will take',
    keywords: ['savings goal', 'how much to save', 'save for', 'monthly savings', 'time to save'],
    load: calc(financeSpecs, 'savingsGoalCalculator'),
  },
  {
    id: 'rule-of-72-calculator', name: 'Rule of 72 Calculator', icon: Hourglass, kind: 'calc',
    desc: 'Estimate how long money takes to double, and compare with the exact answer',
    keywords: ['rule of 72', 'doubling time', 'double my money', 'rule of 70'],
    load: calc(financeSpecs, 'ruleOf72'),
  },
  {
    id: 'roi-calculator', name: 'ROI Calculator', icon: BadgeDollarSign, kind: 'calc',
    desc: 'Calculate return on investment, the gain or loss, and the annualised return',
    keywords: ['roi', 'return on investment', 'investment return', 'annualized return', 'profit'],
    load: calc(financeSpecs, 'roiCalculator'),
  },

  // ── Everyday money ──────────────────────────────────────────────────────
  {
    id: 'tip-calculator', name: 'Tip Calculator', icon: CircleDollarSign, kind: 'calc',
    desc: 'Work out the tip and total, split it between people and round up if you like',
    keywords: ['tip', 'gratuity', 'restaurant tip', 'how much to tip', 'tip percentage', 'split tip'],
    load: calc(everydaySpecs, 'tipCalculator'),
  },
  {
    id: 'split-bill-calculator', name: 'Split Bill Calculator', icon: Users, kind: 'calc',
    desc: 'Divide a bill and tip evenly between people, to the cent or rounded up',
    keywords: ['split the bill', 'bill splitter', 'divide bill', 'share cost', 'group dinner', 'split check'],
    load: calc(everydaySpecs, 'splitBillCalculator'),
  },
  {
    id: 'unit-price-calculator', name: 'Unit Price Calculator', icon: ShoppingCart, kind: 'calc',
    desc: 'Compare pack sizes by price per kg, litre or item to find the best value',
    keywords: ['unit price', 'price per kg', 'price per ounce', 'best buy', 'compare prices', 'grocery', 'value for money'],
    load: calc(everydaySpecs, 'unitPriceCalculator'),
  },
  {
    id: 'vat-calculator', name: 'VAT, GST & Sales Tax Calculator', icon: ReceiptText, kind: 'calc',
    desc: 'Add tax to a price or take it out of a tax-inclusive total',
    keywords: ['vat', 'gst', 'sales tax', 'tax inclusive', 'tax exclusive', 'remove vat', 'add gst', 'reverse sales tax'],
    load: calc(everydaySpecs, 'salesTaxCalculator'),
  },
  {
    id: 'fuel-cost-calculator', name: 'Fuel Cost Calculator', icon: Fuel, kind: 'calc',
    desc: 'Estimate the fuel and cost of a trip from distance, fuel economy and price',
    keywords: ['gas cost', 'petrol cost', 'trip cost', 'fuel calculator', 'mpg', 'road trip', 'gas money'],
    load: calc(everydaySpecs, 'fuelCostCalculator'),
  },
  {
    id: 'electricity-cost-calculator', name: 'Electricity Cost Calculator', icon: Zap, kind: 'calc',
    desc: 'Find what an appliance costs to run per day, month and year',
    keywords: ['energy cost', 'power consumption', 'kwh cost', 'appliance cost', 'electric bill', 'watts to kwh'],
    load: calc(everydaySpecs, 'electricityCostCalculator'),
  },
  {
    id: 'salary-converter', name: 'Hourly to Salary Converter', icon: Wallet, kind: 'calc',
    desc: 'Convert pay between hourly, daily, weekly, monthly and yearly amounts',
    keywords: ['salary calculator', 'hourly to annual', 'annual to hourly', 'wage converter', 'pay calculator', 'salary to hourly'],
    load: calc(everydaySpecs, 'salaryConverter'),
  },
  {
    id: 'freelance-rate-calculator', name: 'Freelance Rate Calculator', icon: BriefcaseBusiness, kind: 'calc',
    desc: 'Work out the hourly and day rate you need from income goals, costs, tax and time off',
    keywords: ['freelance rate', 'hourly rate', 'day rate', 'consulting rate', 'contractor rate', 'what to charge'],
    load: calc(everydaySpecs, 'freelanceRateCalculator'),
  },

  // ── Dates ───────────────────────────────────────────────────────────────
  {
    id: 'date-difference-calculator', name: 'Date Difference Calculator', icon: CalendarRange, kind: 'calc',
    desc: 'Count the days, weeks, months and years between two dates',
    keywords: ['days between dates', 'how many days', 'date duration', 'days until', 'days since', 'date calculator'],
    load: calc(dateSpecs, 'dateDifference'),
  },
  {
    id: 'add-subtract-days', name: 'Add & Subtract Days Calculator', icon: CalendarPlus, kind: 'calc',
    desc: 'Add or subtract days, weeks, months or years from a date',
    keywords: ['add days to date', 'subtract days', 'date plus days', 'days from today', 'date calculator', 'what date is'],
    load: calc(dateSpecs, 'addSubtractDays'),
  },
  {
    id: 'working-days-calculator', name: 'Working Days Calculator', icon: CalendarCheck, kind: 'calc',
    desc: 'Count business days between dates, or add working days, skipping weekends and holidays',
    keywords: ['business days', 'workdays', 'networkdays', 'workday', 'weekdays between dates', 'exclude weekends', 'holidays'],
    load: calc(dateSpecs, 'workingDays'),
  },
  {
    id: 'week-number-calculator', name: 'Week Number Calculator', icon: CalendarDays, kind: 'calc',
    desc: 'Find the ISO week number of any date, or the dates of a week number',
    keywords: ['week number', 'what week is it', 'iso week', 'calendar week', 'kw', 'week of the year'],
    load: calc(dateSpecs, 'weekNumber'),
  },
  {
    id: 'age-calculator', name: 'Age Calculator', icon: Cake, kind: 'calc',
    desc: 'Work out an exact age in years, months and days, and the days until the next birthday',
    keywords: ['how old am i', 'age in days', 'birthday', 'date of birth', 'age calculator'],
    load: calc(dateSpecs, 'ageCalculator'),
  },

  // ── Times and time zones ────────────────────────────────────────────────
  {
    id: 'time-zone-converter', name: 'Time Zone Converter', icon: Globe, kind: 'calc',
    desc: 'Convert a date and time between any two time zones, with daylight saving handled',
    keywords: ['timezone', 'time difference', 'utc', 'gmt', 'est to ist', 'pst', 'world time', 'meeting time', 'dst'],
    load: calc(timeSpecs, 'timeZoneConverter'),
  },
  {
    id: 'duration-calculator', name: 'Duration Calculator', icon: Timer, kind: 'calc',
    desc: 'Find the hours and minutes between two times, or between two dates and times',
    keywords: ['hours between times', 'time between', 'elapsed time', 'hours calculator', 'shift length', 'time difference'],
    load: calc(timeSpecs, 'durationCalculator'),
  },
  {
    id: 'time-calculator', name: 'Time Calculator', icon: Clock, kind: 'calc',
    desc: 'Add and subtract hours, minutes and seconds, like 2h 45m + 1:30:15',
    keywords: ['add time', 'subtract time', 'hours and minutes', 'hh:mm:ss', 'time addition', 'total hours'],
    load: calc(timeSpecs, 'timeCalculator'),
  },
  {
    id: 'relative-time-calculator', name: 'Relative Time Calculator', icon: History, kind: 'calc',
    desc: 'See how long ago or how far ahead a date is, worded as "3 days ago" in many languages',
    keywords: ['time ago', 'how long ago', 'from now', 'relative time format', 'intl relativetimeformat', 'days ago'],
    load: calc(timeSpecs, 'relativeTime'),
  },
  {
    id: 'iso-8601-formatter', name: 'ISO 8601 Date Formatter', icon: CalendarClock, kind: 'calc',
    desc: 'Format a date and time as ISO 8601 and RFC 3339, or check and read an ISO 8601 string',
    keywords: ['iso 8601', 'rfc 3339', 'datetime format', 'utc timestamp', 'week date', 'iso duration', 'timestamp'],
    load: calc(timeSpecs, 'iso8601Formatter'),
  },

  // ── Health and fitness ──────────────────────────────────────────────────
  {
    id: 'bmi-calculator', name: 'BMI Calculator', icon: HeartPulse, kind: 'calc',
    desc: 'Work out body mass index and the healthy weight range for your height',
    keywords: ['body mass index', 'bmi', 'healthy weight', 'overweight', 'ideal weight', 'kg', 'lbs'],
    load: calc(healthSpecs, 'bmiCalculator'),
  },
  {
    id: 'calorie-calculator', name: 'Calorie Calculator (TDEE)', icon: Flame, kind: 'calc',
    desc: 'Estimate the calories you burn each day and targets to lose, keep or gain weight',
    keywords: ['tdee', 'bmr', 'daily calories', 'maintenance calories', 'calorie deficit', 'weight loss calories', 'mifflin st jeor'],
    load: calc(healthSpecs, 'calorieCalculator'),
  },
  {
    id: 'running-pace-calculator', name: 'Running Pace Calculator', icon: Footprints, kind: 'calc',
    desc: 'Work out running pace, finish time or distance for 5K, 10K, half and full marathons',
    keywords: ['pace calculator', 'min per km', 'min per mile', 'marathon pace', 'race time', '5k pace', 'running speed'],
    load: calc(healthSpecs, 'paceCalculator'),
  },
]
