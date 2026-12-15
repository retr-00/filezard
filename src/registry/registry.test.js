// Whole-registry checks (maintainer-owned): every group's entries pass
// scripts/check-part.mjs, no source file holds hidden special characters, and the
// assembled registry has no duplicate ids or names.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { allGroups, checkGroups, checkRegistry } from '../../scripts/check-part.mjs'

test('every registry part passes the part checker', async () => {
  const { problems, stats } = await checkGroups(allGroups(), { includeOriginal: true, tree: true })
  assert.deepEqual(problems, [], `\n${problems.join('\n')}`)
  assert.ok(stats.entries > 0)
  assert.ok(stats.scanned > 0)
})

test('the assembled registry has unique ids and names', async () => {
  const { problems, count } = await checkRegistry()
  assert.deepEqual(problems, [], `\n${problems.join('\n')}`)
  assert.ok(count > 0)
})
