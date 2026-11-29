import assert from 'node:assert/strict'
import { test } from 'node:test'
import { currentTenant, installSkin } from '../gallery/client/assets.js'

const done = body => ({ outcome: 'succeeded', body })
const tenant = { organization: { text: 'org-test' }, account: { text: 'acc-test' } }
const scope = JSON.stringify({ organization: 'org-test', account: 'acc-test' })
const missing = { outcome: 'not-found' }
const committed = { version: 'v', holding: 'h', changed: true }
const files = [{ path: 'sample', bytes: Uint8Array.of(1, 2, 3) }]

function host(overrides = {}) {
  const events = []
  const raw = {
    'query-asset-operation': async () => missing,
    'describe-asset': async () => missing,
    'begin-asset-upload': async () => done({ partBytes: 2, received: [] }),
    'append-asset-upload': async args => done({ received: args.offset + args.bytes.length }),
    'commit-asset-upload': async () => done(committed),
    ...overrides,
  }
  const client = Object.fromEntries(Object.entries(raw).map(([method, handler]) => [method, args => {
    events.push([method, args]); return handler(args)
  }]))
  const run = options => installSkin({ client, tenant, name: 'test-skin', operation: 'same-intent', files, ...options })
  return { events, run }
}

test('uses the exact tenant minted by identity and refuses mismatched UI scope', async () => {
  const identity = { 'query-current-tenant': async () => done({ tenantId: tenant }) }
  assert.equal(await currentTenant(identity, scope), tenant)
  await assert.rejects(currentTenant(identity, scope.replace('acc-test', 'acc-other')), /不一致/u)
})

test('uploads only skin files, in bounded chunks, before commit', async () => {
  const { run, events } = host()
  assert.deepEqual(await run(), committed)
  assert.deepEqual(events.filter(([name]) => name === 'append-asset-upload').map(([, body]) => [body.upload, body.offset, [...body.bytes]]), [['same-intent', 0, [1, 2]], ['same-intent', 2, [3]]])
  const [, start] = events.find(([name]) => name === 'begin-asset-upload')
  assert.equal(start.category, 'skin')
  assert.equal(start.tenant, tenant)
})

test('an existing same-name skin is not touched', async () => {
  const { run, events } = host({ 'describe-asset': async () => done({ item: { name: 'test-skin' } }) })
  await assert.rejects(run(), /不会覆盖/u)
  assert.equal(events.length, 2)
})

test('an existing skin appearing while uploading prevents commit', async () => {
  let checks = 0
  const { run, events } = host({ 'describe-asset': async () => ++checks === 1 ? missing : done({}) })
  await assert.rejects(run(), /不会覆盖/u)
  assert.ok(!events.some(([name]) => name === 'commit-asset-upload'))
})

test('unknown commit recalls the original receipt without repeating the write', async () => {
  let queries = 0
  const { run, events } = host({
    'query-asset-operation': async () => ++queries === 1 ? missing : done(committed),
    'commit-asset-upload': async () => { throw new Error('connection lost') },
  })
  assert.deepEqual(await run(), committed)
  assert.deepEqual(events.filter(([name]) => name === 'query-asset-operation').map(([, body]) => [body.operation, body.request.kind]), [['same-intent', 'commit-asset-upload'], ['same-intent', 'commit-asset-upload']])
  assert.equal(events.filter(([name]) => name === 'commit-asset-upload').length, 1)
})

test('partial uploads are resumed at the host offset and denials are not success', async () => {
  let offset = 0
  let deny = true
  const { run, events } = host({
    'begin-asset-upload': async () => done({ partBytes: 2, received: [{ path: 'sample', bytes: offset }] }),
    'append-asset-upload': async args => {
      if (args.offset === 2 && deny) { deny = false; return { outcome: 'denied' } }
      offset = args.offset + args.bytes.length
      return done({ received: offset })
    },
  })
  await assert.rejects(run(), /没有权限/u)
  assert.ok(!events.some(([name]) => name === 'commit-asset-upload'))
  assert.deepEqual(await run(), committed)
  assert.deepEqual(events.filter(([name]) => name === 'append-asset-upload').map(([, args]) => args.offset), [0, 2, 2])
})
