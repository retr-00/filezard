import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  parseBigInt, parseExactDecimal, formatExactDecimal, gcd, lcm, modPow, isPrime, factorize, formatFactors, DETERMINISTIC_LIMIT,
  primeChecker, gcdLcmCalculator, factorialCalculator, bigFactorial, factorialTrailingZeros, moduloCalculator, remainders,
} from './integers.js'
import { specValues } from '../util.js'

const run = (spec, overrides = {}) => spec.compute(specValues(spec, overrides))
const result = (out, label) => out.results.find(r => r.label === label)?.value

test('parsing whole numbers and exact decimals', () => {
  assert.equal(parseBigInt('1,234,567'), 1234567n)
  assert.equal(parseBigInt(' -42 '), -42n)
  assert.equal(parseBigInt('12345678901234567890123'), 12345678901234567890123n)
  assert.equal(parseBigInt('1.5'), null)
  assert.equal(parseBigInt('Hello world 123'), null)
  assert.deepEqual(parseExactDecimal('-12.345'), { int: -12345n, scale: 3 })
  assert.deepEqual(parseExactDecimal('.5'), { int: 5n, scale: 1 })
  assert.equal(parseExactDecimal('1.2.3'), null)
  assert.equal(formatExactDecimal(-5n, 1), '-0.5')
  assert.equal(formatExactDecimal(1500n, 3), '1.5')
  assert.equal(formatExactDecimal(0n, 2), '0')
})

test('primality agrees with a sieve and catches pseudoprimes', () => {
  const limit = 50000
  const composite = new Uint8Array(limit)
  for (let i = 2; i * i < limit; i++) if (!composite[i]) for (let j = i * i; j < limit; j += i) composite[j] = 1
  for (let n = 0; n < limit; n++) assert.equal(isPrime(BigInt(n)), n >= 2 && !composite[n], String(n))
  assert.equal(isPrime(561n), false, 'Carmichael number')
  assert.equal(isPrime(3215031751n), false, 'strong pseudoprime to bases 2, 3, 5 and 7')
  assert.equal(isPrime(2147483647n), true, '2^31 − 1')
  assert.equal(isPrime(2n ** 61n - 1n), true, 'Mersenne prime')
  assert.equal(isPrime(2n ** 67n - 1n), false, 'Cole, 1903')
  assert.equal(isPrime(1000000007n * 1000000009n), false)
  assert.ok(2n ** 89n - 1n > DETERMINISTIC_LIMIT)
  assert.equal(isPrime(2n ** 89n - 1n), true)
})

test('factorisation', () => {
  assert.equal(formatFactors(factorize(360n).factors), '2³ × 3² × 5')
  assert.equal(formatFactors(factorize(1001n).factors), '7 × 11 × 13')
  assert.equal(formatFactors(factorize(2n ** 67n - 1n).factors), '193,707,721 × 761,838,257,287')
  assert.deepEqual(factorize(1n), { factors: [], unfactored: [], complete: true })
  for (const n of [9999991n * 9999991n, 600851475143n, 2n ** 64n - 1n, 123456789012345678n]) {
    const { factors, complete } = factorize(n)
    assert.ok(complete)
    assert.equal(factors.reduce((p, [q, e]) => p * q ** BigInt(e), 1n), n)
    for (const [q] of factors) assert.ok(isPrime(q))
  }
  // Two 16-digit primes: too slow to split in the browser, so it says so.
  const hard = factorize(1000000000000037n * 1000000000000091n)
  assert.equal(hard.complete, false)
  assert.equal(hard.unfactored.length, 1)
})

test('prime checker', () => {
  const out = run(primeChecker)
  assert.equal(out.results[0].value, 'Not prime')
  assert.equal(result(out, 'Prime factors'), '7 × 11 × 13')
  assert.equal(result(out, 'Number of divisors'), '8')
  assert.equal(result(out, 'Previous prime'), '997')
  assert.equal(result(out, 'Next prime'), '1,009')
  const prime = run(primeChecker, { number: '97' })
  assert.equal(prime.results[0].value, 'Prime')
  assert.equal(result(prime, 'Previous prime'), '89')
  assert.equal(result(prime, 'Next prime'), '101')
  assert.equal(run(primeChecker, { number: '1' }).results[0].value, 'Not prime')
  assert.equal(run(primeChecker, { number: '2' }).results[0].value, 'Prime')
  assert.equal(run(primeChecker, { number: String(2n ** 89n - 1n) }).results[0].value, 'Probably prime')
  assert.match(run(primeChecker, { number: String(1000000000000037n * 1000000000000091n) }).note, /too long/)
  assert.equal(run(primeChecker, { number: 'Hello world 123' }).error, 'Enter a whole number, such as 97.')
  assert.equal(run(primeChecker, { number: '1'.repeat(101) }).error, 'Enter a number with at most 100 digits.')
})

test('GCD and LCM', () => {
  assert.equal(gcd(48n, 180n), 12n)
  assert.equal(lcm(48n, 180n), 720n)
  assert.equal(gcd(0n, 5n), 5n)
  assert.equal(lcm(0n, 5n), 0n)
  assert.equal(modPow(2n, 100n, 97n), 16n) // Fermat: 2^96 ≡ 1 (mod 97)
  // gcd × lcm = |a × b|
  for (const [a, b] of [[12n, 18n], [-21n, 6n], [2n ** 64n, 3n * 2n ** 32n], [987654321987654321n, 123456789123456789n]]) {
    assert.equal(gcd(a, b) * lcm(a, b), a * b < 0n ? -a * b : a * b)
  }
  const out = run(gcdLcmCalculator)
  assert.equal(out.results[0].value, '6')
  assert.equal(out.results[1].value, '180')
  const steps = run(gcdLcmCalculator, { numbers: '48 180' })
  assert.deepEqual(steps.table.rows.map(r => r[0]), ['180 = 3 × 48 + 36', '48 = 1 × 36 + 12', '36 = 3 × 12 + 0'])
  assert.equal(result(run(gcdLcmCalculator, { numbers: '7, 13' }), 'Coprime (GCD is 1)'), 'Yes')
  assert.equal(run(gcdLcmCalculator, { numbers: '0, 5' }).results[1].value, '0')
  assert.equal(run(gcdLcmCalculator, { numbers: `${2n ** 64n}, ${3n * 2n ** 32n}` }).results[0].value, '4,294,967,296')
  assert.match(run(gcdLcmCalculator, { numbers: '1.5, 3' }).error, /not a whole number/)
  assert.equal(run(gcdLcmCalculator, { numbers: '5' }).error, 'Enter at least two numbers.')
})

test('factorials are exact', () => {
  const runF = options => factorialCalculator.run('', specValues(factorialCalculator, options))
  assert.equal(runF({ n: 20 }).output, '2432902008176640000')
  assert.equal(runF({ n: 25 }).output, '15511210043330985984000000')
  assert.equal(runF({ n: 0 }).output, '1')
  assert.equal(runF({ n: 20, group: true }).output, '2,432,902,008,176,640,000')
  const hundred = runF({ n: 100 })
  assert.equal(hundred.output, '93326215443944152681699238856266700490715968264381621468592963895217599993229915608941463976156518286253697920827223758251185210916864000000000000000000000000')
  assert.deepEqual(hundred.stats.map(s => s.value), ['158 digits', '24', '9.332621544 × 10^157'])
  assert.equal(bigFactorial(1000).toString().length, 2568)
  assert.equal(factorialTrailingZeros(1000), 249)
  assert.equal(factorialTrailingZeros(10000), 2499)
  assert.equal(runF({ n: 2.5 }).error, 'Factorials are for whole numbers: enter 0, 1, 2, …')
})

test('modulo in every convention', () => {
  const r = (a, n) => { const out = remainders(a, n); return [out.euclid, out.floored, out.truncated].map(([q, rem]) => [Number(q), Number(rem)]) }
  assert.deepEqual(r(17n, 5n), [[3, 2], [3, 2], [3, 2]])
  assert.deepEqual(r(-17n, 5n), [[-4, 3], [-4, 3], [-3, -2]])
  assert.deepEqual(r(17n, -5n), [[-3, 2], [-4, -3], [-3, 2]])
  assert.deepEqual(r(-17n, -5n), [[4, 3], [3, -2], [3, -2]])
  const out = run(moduloCalculator)
  assert.equal(out.results[0].label, '17 mod 5')
  assert.equal(out.results[0].value, '2')
  assert.equal(result(out, 'Check'), '3 × 5 + 2 = 17')
  const negative = run(moduloCalculator, { a: '-7.5', n: '2' })
  assert.equal(negative.results[0].value, '0.5')
  assert.deepEqual(negative.table.rows.map(row => row[1]), ['0.5', '0.5', '-1.5'])
  assert.equal(run(moduloCalculator, { a: '0.3', n: '0.1' }).results[0].value, '0', 'exact, unlike 0.3 % 0.1 in floating point')
  assert.equal(run(moduloCalculator, { a: '5.5', n: '2' }).results[0].value, '1.5')
  assert.equal(run(moduloCalculator, { a: String(2n ** 100n), n: '97' }).results[0].value, '16')
  assert.equal(run(moduloCalculator, { n: '0' }).error, 'The modulus cannot be 0.')
  assert.match(run(moduloCalculator, { a: 'Hello world 123' }).error, /number to divide/)
})
