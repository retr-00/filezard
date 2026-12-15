import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  formatSql, parenDepth, sqlFormatter, tokenizeSql, needsSpace, countStatements, minifySql, significantTokens, sqlMinifier, lexDialect,
  splitValues, sqlLiteral, isPlainNumber, buildInClause, sqlInClause,
} from './dev-web-sql.js'
import { specValues } from '../util.js'

test('formatter: dialects, keyword case, indent and errors', () => {
  const out = formatSql('select a,b from t where x=1 and y=2', { dialect: 'postgresql' })
  assert.equal(out, 'SELECT\n  a,\n  b\nFROM\n  t\nWHERE\n  x = 1\n  AND y = 2')
  assert.match(formatSql('SELECT a FROM t', { keywordCase: 'lower' }), /^select\n {2}a\nfrom/)
  assert.match(formatSql('select a from t', { indent: '4' }), /\n {4}a\n/)
  assert.match(formatSql('select a from t', { indent: 'tab' }), /\n\ta\n/)
  assert.match(formatSql('select a from t where x = 1 and y = 2', { logicalNewline: 'after' }), /x = 1 AND\n/)
  assert.match(formatSql('select a from t where x = 1', { denseOperators: true }), /x=1/)
  assert.throws(() => formatSql('select "open from t'), /could not be read: Unexpected .* Choosing your database/)
  assert.throws(() => formatSql('select "open from t', { dialect: 'mysql' }), err => !/Choosing your database/.test(err.message))
  // Formatting what was formatted changes nothing.
  const once = formatSql(sqlFormatter.input.sample)
  assert.equal(formatSql(once), once)
})

test('formatter limits keep the page responsive', () => {
  assert.equal(parenDepth("select ((1)), '((('"), 2)
  assert.throws(() => formatSql(`select ${'('.repeat(200)}1${')'.repeat(200)}`), /nested more than 150 levels/)
  assert.throws(() => formatSql(`select 1;\n`.repeat(50000)), /longer than 400 KB/)
  assert.doesNotThrow(() => formatSql(`select ${'('.repeat(40)}1${')'.repeat(40)}`))
})

test('formatter spec', () => {
  const run = (input, o) => sqlFormatter.run(input, specValues(sqlFormatter, o))
  const out = run(sqlFormatter.input.sample)
  assert.equal(out.error, undefined)
  assert.equal(out.stats[0].value, '2')
  assert.match(out.output, /^SELECT\n/)
  assert.match(out.output, /;\n\nUPDATE/)
  assert.match(run(sqlFormatter.input.sample, { linesBetween: 2 }).output, /;\n\n\nUPDATE/)
  assert.ok(run('select [a] from [t]', { dialect: 'transactsql' }).output.includes('[a]'))
  assert.match(run('select ` from', { dialect: 'sql' }).error, /could not be read/)
  assert.equal(run('   ').output, '')
})

test('tokenizer keeps strings, quoted names and comments whole', () => {
  const types = (sql, d) => tokenizeSql(sql, d).filter(t => t.type !== 'space').map(t => `${t.type}:${t.text}`)
  assert.deepEqual(types("SELECT 'it''s', \"a  b\" -- note\nFROM t"), ['word:SELECT', "string:'it''s'", 'punct:,', 'string:"a  b"', 'comment:-- note', 'word:FROM', 'word:t'])
  assert.deepEqual(types("x = 'a\\' -- b'", 'mysql'), ['word:x', 'op:=', "string:'a\\' -- b'"])
  assert.deepEqual(types("x = 'a\\' -- b'", 'standard'), ['word:x', 'op:=', "string:'a\\'", 'comment:-- b\''])
  assert.deepEqual(types('a --b\n# c\nd', 'mysql'), ['word:a', 'op:--', 'word:b', 'comment:# c', 'word:d'])
  assert.deepEqual(types('SELECT $$a  b$$, $fn$ x $fn$, E\'x\\\'y\'', 'postgresql'), ['word:SELECT', 'string:$$a  b$$', 'punct:,', 'string:$fn$ x $fn$', 'punct:,', "string:E'x\\'y'"])
  assert.deepEqual(types('/* a /* b */ c */ x', 'postgresql'), ['comment:/* a /* b */ c */', 'word:x'])
  assert.deepEqual(types('/* a /* b */ c */ x', 'standard'), ['comment:/* a /* b */', 'word:c', 'op:*/', 'word:x'])
  assert.deepEqual(types('SELECT [my col] FROM [t]]x]', 'tsql'), ['word:SELECT', 'string:[my col]', 'word:FROM', 'string:[t]]x]'])
  assert.deepEqual(types("SELECT q'[it's]' FROM dual", 'oracle'), ['word:SELECT', "string:q'[it's]'", 'word:FROM', 'word:dual'])
  assert.deepEqual(types('a::int, b->>\'k\'', 'postgresql'), ['word:a', 'op:::', 'word:int', 'punct:,', 'word:b', 'op:->>', "string:'k'"])
  assert.deepEqual(types('a+--c\nb'), ['word:a', 'op:+', 'comment:--c', 'word:b'])
  assert.equal(tokenizeSql("x = 'open", 'standard').at(-1).open, true)
  assert.equal(tokenizeSql('/*+ INDEX(t) */ x')[0].keep, true)
  assert.equal(tokenizeSql('/*!40101 SET x=1 */', 'mysql')[0].keep, true)
})

test('needsSpace only keeps spaces that matter', () => {
  const tok = text => ({ text })
  assert.equal(needsSpace(tok('SELECT'), tok('a')), true)
  assert.equal(needsSpace(tok('a'), tok(',')), false)
  assert.equal(needsSpace(tok('-'), tok('-')), true)
  assert.equal(needsSpace(tok('/'), tok('*')), true)
  assert.equal(needsSpace(tok('count'), tok('(')), true)
  assert.equal(needsSpace(tok(')'), tok('AS')), false)
  assert.equal(needsSpace(tok('1'), tok('.5')), true)
  assert.equal(needsSpace(tok("'a'"), tok("'b'")), true)
  assert.equal(needsSpace(tok('='), tok('1')), false)
  assert.equal(lexDialect('mariadb'), 'mysql')
  assert.equal(lexDialect('transactsql'), 'tsql')
})

test('minifier output', () => {
  assert.equal(minifySql('SELECT  a ,  b\nFROM   t -- all rows\nWHERE x = 1 ;'), 'SELECT a,b FROM t WHERE x=1;')
  assert.equal(minifySql("SELECT 'keep   this' , \"and  this\" /* gone */ FROM t"), "SELECT 'keep   this',\"and  this\" FROM t")
  assert.equal(minifySql('SELECT a - -1, b / *c FROM t'), 'SELECT a- -1,b/ *c FROM t')
  assert.equal(minifySql('SELECT a/**/FROM t'), 'SELECT a FROM t')
  assert.equal(minifySql('CREATE TABLE count (i INT)', { dialect: 'mysql' }), 'CREATE TABLE count (i INT)')
  assert.equal(minifySql('SELECT 1 .5'), 'SELECT 1 .5')
  assert.equal(minifySql("SELECT 'a'\n  'b'"), "SELECT 'a'\n'b'")
  assert.equal(minifySql("SELECT /*+ INDEX(t i) */ a FROM t"), 'SELECT /*+ INDEX(t i) */ a FROM t')
  assert.equal(minifySql('SELECT a -- note\nFROM t', { keepComments: true }), 'SELECT a -- note\nFROM t')
  assert.equal(minifySql('SELECT 1;\n\nSELECT 2;', { statementPerLine: true }), 'SELECT 1;\nSELECT 2;')
  assert.equal(minifySql('SELECT $x$ a  b $x$', { dialect: 'postgresql' }), 'SELECT $x$ a  b $x$')
  assert.equal(minifySql('x =  ?  AND  y = :name'), 'x= ? AND y= :name')
  assert.equal(minifySql(''), '')
  assert.equal(minifySql('   \n  '), '')
})

test('minifying keeps every meaningful token (and minifying twice changes nothing)', () => {
  const corpus = [
    ['standard', sqlMinifier.input.sample],
    ['standard', 'SELECT a.b , c.* , COUNT ( * ) AS n FROM s . t AS a JOIN u ON a . id = u . id WHERE x <> 1 AND y >= - 2 OR z BETWEEN 1 AND 2 ORDER BY 1 DESC'],
    ['standard', "INSERT INTO t (a , b) VALUES (1 , 'x''y'), (2 , 'line\n  break') ; DELETE FROM t WHERE a IN ( 1 , 2 )"],
    ['postgresql', "SELECT data -> 'a' ->> 'b' , x :: int , arr [ 1 ] , $$ body  $$ , E'a\\'b' FROM t WHERE j @> '{}' AND j <@ '{}' /* a /* nested */ */"],
    ['mysql', "SELECT `select` , 'a\\'b' , \"c  d\" FROM t # comment\nWHERE a = 1 -- x\n AND b --1 = 0 /*! STRAIGHT_JOIN */"],
    ['tsql', "SELECT TOP 10 [first name] , N'Ünïcödé' , @var , #temp.id FROM [dbo] . [t] WHERE x = 1"],
    ['oracle', "SELECT q'{it's  here}' , :bind , t.c FROM dual WHERE ROWNUM <= 5"],
  ]
  for (const [dialect, sql] of corpus) {
    const once = minifySql(sql, { dialect })
    assert.deepEqual(significantTokens(once, dialect), significantTokens(sql, dialect), `${dialect}: ${sql.slice(0, 40)}`)
    assert.equal(minifySql(once, { dialect }), once, `${dialect} idempotent`)
    assert.ok(once.length <= sql.length)
  }
})

test('statement count', () => {
  assert.equal(countStatements('SELECT 1; SELECT 2'), 2)
  assert.equal(countStatements("SELECT ';'; -- ;\n;"), 1)
  assert.equal(countStatements(''), 0)
})

test('minifier spec', () => {
  const run = (input, o) => sqlMinifier.run(input, specValues(sqlMinifier, o))
  const out = run(sqlMinifier.input.sample)
  assert.equal(out.output, "SELECT c.name,SUM(o.total)AS revenue FROM customers AS c JOIN orders AS o ON o.customer_id=c.id WHERE o.note<>'keep   these   spaces' AND o.created_at>=DATE '2025-01-01' GROUP BY c.name ORDER BY revenue DESC;")
  assert.equal(out.stats[1].value, '2')
  assert.match(run("SELECT 'open").note, /never closed/)
  assert.equal(run('Hello world 123').output, 'Hello world 123')
})

test('IN clause: splitting, quoting, escaping', () => {
  assert.deepEqual(splitValues('a\nb\n\nc'), ['a', 'b', '', 'c'])
  assert.deepEqual(splitValues('a, b;c'), ['a', ' b', 'c'])
  assert.deepEqual(splitValues('a\tb\tc'), ['a', 'b', 'c'])
  assert.deepEqual(splitValues('a,b\nc,d', 'lines'), ['a,b', 'c,d'])
  assert.equal(isPlainNumber('42'), true)
  assert.equal(isPlainNumber('-3.5'), true)
  assert.equal(isPlainNumber('007'), false)
  assert.equal(isPlainNumber('1e3'), false)
  assert.equal(sqlLiteral("O'Brien"), "'O''Brien'")
  assert.equal(sqlLiteral('a\\b', { backslashes: true }), "'a\\\\b'")
  assert.equal(sqlLiteral('Zoë', { unicode: true }), "N'Zoë'")
  assert.equal(sqlLiteral('5', { quoted: false }), '5')

  assert.equal(buildInClause('1\n2\n3', { column: 'id' }).sql, 'id IN (1, 2, 3)')
  assert.equal(buildInClause('1\n2\nx', { column: 'id' }).sql, "id IN ('1', '2', 'x')")
  assert.equal(buildInClause("'a'\n'b'", {}).sql, "('a', 'b')", 'quoted input is not quoted twice')
  assert.equal(buildInClause('a\nb', { quote: 'never' }).sql, '(a, b)')
  assert.equal(buildInClause('a\n a \nb', {}).sql, "('a', 'b')")
  assert.equal(buildInClause('a\n a \nb', { trim: false }).sql, "('a', ' a ', 'b')")
  assert.equal(buildInClause('a\na', { dedupe: false }).sql, "('a', 'a')")
  assert.equal(buildInClause('1,2,3,4,5', { column: 'id', chunk: 2 }).sql, '(id IN (1, 2)\n   OR id IN (3, 4)\n   OR id IN (5))')
  assert.equal(buildInClause('1,2,3', { column: 'id', chunk: 2, not: true }).sql, '(id NOT IN (1, 2)\n  AND id NOT IN (3))')
  assert.equal(buildInClause('1,2', { column: 'id', layout: 'lines' }).sql, 'id IN (\n  1,\n  2\n)')
  const counts = buildInClause('a\n\nb\na')
  assert.deepEqual([counts.values.length, counts.duplicates, counts.empty], [2, 1, 1])
})

test('IN clause spec', () => {
  const run = (input, o) => sqlInClause.run(input, specValues(sqlInClause, o))
  const out = run(sqlInClause.input.sample)
  assert.equal(out.output, "customer_id IN ('1042', '1043', 'O''Brien', '007', 'ACME Ltd.')")
  assert.match(out.note, /1 duplicate removed\. 1 empty value skipped\./)
  assert.equal(run('5\n6\n7').output, 'customer_id IN (5, 6, 7)')
  assert.equal(run('5,6', { column: '' }).output, '(5, 6)')
  assert.match(run(Array.from({ length: 1001 }, (_, k) => k).join('\n')).note, /at most 1,000/)
  assert.match(run('\n\n').error, /no values/)
  assert.match(run('NULL\n1', { quote: 'never', not: true }).note, /never returns any rows/)
})
