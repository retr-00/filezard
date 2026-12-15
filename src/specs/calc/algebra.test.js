import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  exactPower, ordinal, exponentCalculator, logBase, logarithmCalculator, isqrt, simplifyRoot, exactRoots, solveQuadratic, quadraticSolver,
} from './algebra.js'
import { specValues } from '../util.js'

const run = (spec, overrides = {}) => spec.compute(specValues(spec, overrides))
const result = (out, label) => out.results.find(r => r.label === label)?.value

test('powers', () => {
  assert.equal(run(exponentCalculator).results[0].value, '1,024')
  const big = run(exponentCalculator, { exponent: 100 })
  assert.equal(big.results[0].value, '1.26765060023e+30')
  assert.equal(big.results[1].label, 'Exact value (31 digits)')
  assert.equal(big.results[1].value, '1,267,650,600,228,229,401,496,703,205,376')
  assert.equal(exactPower(3, 40), '12157665459056928801')
  assert.equal(exactPower(-2, 3), '-8')
  assert.equal(exactPower(2.5, 2), null)
  const negative = run(exponentCalculator, { exponent: -3 })
  assert.equal(negative.results[0].value, '0.125')
  assert.equal(result(negative, 'As a fraction'), '1/8')
  assert.equal(run(exponentCalculator, { base: -8, exponent: 1 / 3 }).results[0].value, '-2', 'odd root of a negative number')
  assert.match(run(exponentCalculator, { base: -8, exponent: 0.5 }).error, /not a real number/)
  assert.match(run(exponentCalculator, { base: 0, exponent: -1 }).error, /divide by zero/)
  assert.equal(run(exponentCalculator, { base: 0, exponent: 0 }).results[0].value, '1')
  assert.match(run(exponentCalculator, { base: 10, exponent: 400 }).error, /too large/)
  assert.equal(run(exponentCalculator, { base: 1.5, exponent: 2 }).results[0].value, '2.25')
})

test('roots', () => {
  const cube = run(exponentCalculator, { mode: 'root' })
  assert.equal(cube.results[0].label, 'Cube root of 27')
  assert.equal(cube.results[0].value, '3')
  assert.equal(cube.results[0].hint, 'Exact')
  assert.equal(result(cube, 'Check'), '3^3 = 27')
  const sqrt2 = run(exponentCalculator, { mode: 'root', radicand: 2, degree: 2 })
  assert.equal(sqrt2.results[0].value, '1.41421356237')
  assert.equal(sqrt2.results[0].hint, undefined)
  assert.equal(run(exponentCalculator, { mode: 'root', radicand: 32, degree: 5 }).results[0].label, '5th root of 32')
  assert.equal(run(exponentCalculator, { mode: 'root', radicand: -27, degree: 3 }).results[0].value, '-3')
  assert.match(run(exponentCalculator, { mode: 'root', radicand: -16, degree: 2 }).error, /even root/)
  assert.match(run(exponentCalculator, { mode: 'root', degree: 0 }).error, /0th root/)
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st', '111th'])
})

test('logarithms', () => {
  const common = run(logarithmCalculator)
  assert.equal(common.results[0].label, 'log₁₀(1,000)')
  assert.equal(common.results[0].value, '3')
  assert.equal(run(logarithmCalculator, { x: Math.E, base: 'e' }).results[0].value, '1')
  assert.equal(run(logarithmCalculator, { x: Math.E, base: 'e' }).results[0].label, 'ln(2.71828182846)')
  assert.equal(run(logarithmCalculator, { x: 1024, base: '2' }).results[0].value, '10')
  const three = run(logarithmCalculator, { x: 81, base: 'custom', customBase: 3 })
  assert.equal(three.results[0].label, 'log₃(81)')
  assert.equal(three.results[0].value, '4')
  assert.equal(run(logarithmCalculator, { x: 8, base: 'custom', customBase: 0.5 }).results[0].value, '-3')
  assert.equal(logBase(0.001, 10), -3)
  assert.match(run(logarithmCalculator, { x: 0 }).error, /greater than 0/)
  assert.match(run(logarithmCalculator, { x: -5 }).error, /greater than 0/)
  assert.match(run(logarithmCalculator, { base: 'custom', customBase: 1 }).error, /not 1/)
})

test('integer square roots and surds', () => {
  assert.equal(isqrt(0n), 0n)
  assert.equal(isqrt(15n), 3n)
  assert.equal(isqrt(16n), 4n)
  assert.equal(isqrt(10n ** 24n), 10n ** 12n)
  assert.deepEqual(simplifyRoot(8n), { k: 2n, m: 2n })
  assert.deepEqual(simplifyRoot(72n), { k: 6n, m: 2n })
  assert.deepEqual(simplifyRoot(17n), { k: 1n, m: 17n })
})

test('quadratic roots: real, double, complex and exact forms', () => {
  const out = run(quadraticSolver)
  assert.equal(out.results[0].value, 'x₁ = 2, x₂ = 1')
  assert.equal(result(out, 'Exact form'), 'x = 2 or x = 1')
  assert.equal(result(out, 'Discriminant (b² − 4ac)'), '1 (positive: two real roots)')
  assert.equal(result(out, 'Vertex'), '(1.5, -0.25)')
  assert.equal(result(out, 'Sum of roots (−b/a)'), '3')
  assert.equal(result(out, 'Product of roots (c/a)'), '2')
  const double = run(quadraticSolver, { a: 2, b: -4, c: 2 })
  assert.equal(double.results[0].value, 'x = 1')
  assert.equal(double.results[0].hint, 'One repeated (double) root')
  const complex = run(quadraticSolver, { a: 1, b: 2, c: 5 })
  assert.equal(complex.results[0].value, 'x = -1 ± 2i')
  assert.equal(result(complex, 'Exact form'), 'x = −1 ± 2i')
  assert.equal(exactRoots(1, 0, -2), 'x = ±√2')
  assert.equal(exactRoots(1, -2, -1), 'x = 1 ± √2')
  assert.equal(exactRoots(-1, 2, 1), 'x = 1 ± √2')
  assert.equal(exactRoots(2, 3, -1), 'x = (−3 ± √17)/4')
  assert.equal(exactRoots(3, 2, 1), 'x = (−1 ± i√2)/3')
  assert.equal(exactRoots(2, -3, 1), 'x = 1 or x = 1/2')
  assert.equal(exactRoots(1, 3, 2), 'x = −1 or x = −2')
  assert.equal(exactRoots(4, 0, 9), 'x = ±3i/2')
  assert.equal(exactRoots(0.5, 1, 1), null)
})

test('the stable formula keeps a tiny root accurate', () => {
  const { roots } = solveQuadratic(1, -1e8, 1)
  assert.ok(Math.abs(roots[1] - 1e-8) / 1e-8 < 1e-12, `${roots[1]}`)
  const naive = (1e8 - Math.sqrt(1e16 - 4)) / 2
  assert.ok(Math.abs(naive - 1e-8) / 1e-8 > 0.2, 'the textbook formula loses most digits here')
  assert.equal(run(quadraticSolver, { a: 1, b: -1e8, c: 1 }).results[0].value, 'x₁ = 100,000,000, x₂ = 1e-8')
})

test('degenerate equations', () => {
  const linear = run(quadraticSolver, { a: 0, b: 2, c: -4 })
  assert.equal(linear.results[0].value, 'x = 2')
  assert.match(linear.note, /linear/)
  assert.equal(run(quadraticSolver, { a: 0, b: 0, c: 0 }).results[0].value, 'Every x is a solution')
  assert.equal(run(quadraticSolver, { a: 0, b: 0, c: 1 }).results[0].value, 'No solution')
  assert.equal(run(quadraticSolver, { a: 0.5, b: -1.5, c: 1 }).results[0].value, 'x₁ = 2, x₂ = 1')
  assert.equal(result(run(quadraticSolver, { a: 0.5, b: -1.5, c: 1 }), 'Exact form'), undefined)
})
