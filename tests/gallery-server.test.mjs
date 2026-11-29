import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHash } from 'node:crypto'
import { deflateRawSync } from 'node:zlib'
import { API, createGalleryServer, protocol, unpackZip } from '../gallery/server/protocol.js'

const id = 'ver_0123456789abcdef'
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
function zipOf(entries) {
  const locals = [], directory = []
  let offset = 0
  for (const [name, content] of entries) {
    const file = Buffer.from(content), nameBytes = Buffer.from(name), compressed = deflateRawSync(file)
    const local = Buffer.alloc(30), central = Buffer.alloc(46)
    local.writeUInt32LE(0x04034b50); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8)
    local.writeUInt32LE(compressed.length, 18); local.writeUInt32LE(file.length, 22); local.writeUInt16LE(nameBytes.length, 26)
    central.writeUInt32LE(0x02014b50); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(8, 10)
    central.writeUInt32LE(compressed.length, 20); central.writeUInt32LE(file.length, 24); central.writeUInt16LE(nameBytes.length, 28); central.writeUInt32LE(offset, 42)
    const packed = Buffer.concat([local, nameBytes, compressed]); locals.push(packed); directory.push(central, nameBytes); offset += packed.length
  }
  const central = Buffer.concat(directory), end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(central.length, 12); end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, central, end])
}
function fixture({ image = Buffer.from([255, 216, 255, 0, 0]), manifestChange, metaChange } = {}) {
  const theme = { name: 'Night', image: 'background.jpg', appearance: 'dark', colors: { accent: '#1234ff' } }
  const themeBytes = Buffer.from(JSON.stringify(theme))
  const manifest = { files: [{ path: 'theme.json', sha256: digest(themeBytes) }, { path: theme.image, sha256: digest(image) }], provenance: { aiGenerated: true } }
  manifestChange?.(manifest)
  const zip = zipOf([['manifest.json', JSON.stringify(manifest)], ['theme.json', themeBytes], [theme.image, image]])
  const meta = { id, name: 'Night', authorDisplayName: 'Tester', version: '1.0', license: 'MIT', applyCompatible: true, packageBytes: zip.length, packageSha256: digest(zip) }
  metaChange?.(meta)
  const calls = []
  const web = {
    async fetch({ url }) {
      calls.push(url)
      const value = url.endsWith('/preview') ? { theme, background: { url: `${API}/${id}/preview/background` } } : url.includes('?') ? { items: [meta, { ...meta, id: 'ver_preview00', applyCompatible: false }], total: 1001 } : meta
      return { outcome: 'done', value: { finalUrl: url, text: JSON.stringify(value), truncated: false } }
    },
    async 'fetch-bytes'({ url }) { calls.push(url); const bytes = url.endsWith('/preview/background') ? image : zip; return { outcome: 'done', value: { finalUrl: url, data: bytes.toString('base64'), bytes: bytes.length } } },
  }
  return { server: createGalleryServer(web), web, theme, image, zip, calls }
}

test('catalogue preserves preview-only entries and total; it does not use the 605-item index', async () => {
  const f = fixture(), page = await f.server.catalogue({ offset: '48', limit: '48' })
  assert.equal(page.total, 1001); assert.equal(page.items.length, 2); assert.equal(page.items[1].applyCompatible, false)
  assert.deepEqual(f.calls, [`${API}?limit=48&offset=48`])
})
test('catalogue validates page arguments before any request', async () => {
  const f = fixture()
  for (const page of [{offset:-1}, {limit:49}, {offset:1.1}, {limit:0}]) await assert.rejects(f.server.catalogue(page), {code:'invalid-page'})
  assert.equal(f.calls.length, 0)
})
test('all operations reject arbitrary URLs and traversal IDs without fetching', async () => {
  const f = fixture()
  for (const bad of ['https://evil.test', '../ver_0123456789', 'ver_xx', 'ver_01234567?next=evil']) {
    await assert.rejects(f.server.preview({id:bad}), {code:'invalid-id'})
    await assert.rejects(f.server.prepare({id:bad}), {code:'invalid-id'})
  }
  assert.equal(f.calls.length, 0)
})
test('preview uses only the fixed official image and returns the actual theme', async () => {
  const f = fixture(), preview = await f.server.preview({id})
  assert.deepEqual(preview.theme, f.theme); assert.deepEqual(Buffer.from(preview.bytes, 'base64'), f.image); assert.equal(preview.mime, 'image/jpeg'); assert.deepEqual(f.calls, [`${API}/${id}/preview`, `${API}/${id}/preview/background`])
})
test('preview rejects an unexpected upstream image URL', async () => {
  const server = createGalleryServer({ async fetch({url}) { return {outcome:'done',value:{finalUrl:url,text:JSON.stringify({theme:{},background:{url:'https://evil.test/image'}})}} } })
  await assert.rejects(server.preview({id}), {code:'unexpected-image'})
})
test('prepare verifies both hashes, returns raster bytes and preserves authorship/provenance', async () => {
  const f = fixture(), value = await f.server.prepare({id})
  assert.deepEqual(value.theme, f.theme); assert.deepEqual(Buffer.from(value.bytes,'base64'), f.image)
  assert.equal(value.next, null); assert.equal(value.total, f.image.length); assert.equal(value.mime,'image/jpeg')
  assert.equal(value.credits.artwork.by,'Tester'); assert.equal(value.credits.artwork.provenance.aiGenerated,true)
  assert.equal(value.credits.artwork.derivedFrom.sha256,digest(f.zip))
})
test('prepare uses chunks under transport string limits and reads exact original image', async () => {
  const image = Buffer.alloc(800_000, 100); image.set([255,216,255])
  const f = fixture({image}), first = await f.server.prepare({id}), chunks = [Buffer.from(first.bytes,'base64')]
  let next = first.next
  while (next !== null) { const part = await f.server.read({id,offset:String(next)}); assert.ok(part.bytes.length < 300_000); chunks.push(Buffer.from(part.bytes,'base64')); next = part.next }
  assert.deepEqual(Buffer.concat(chunks), image)
  await assert.rejects(f.server.read({id,offset:'800000'}),{code:'invalid-offset'})
  await assert.rejects(f.server.read({id:'ver_unknown000',offset:'0'}),{code:'cache-miss'})
})
test('prepare rejects changed package bytes, file digest, missing coverage and old format', async () => {
  await assert.rejects(fixture({metaChange:m=>{m.packageSha256='a'.repeat(64)}}).server.prepare({id}),{code:'integrity'})
  await assert.rejects(fixture({manifestChange:m=>{m.files[1].sha256='0'.repeat(64)}}).server.prepare({id}),{code:'integrity'})
  await assert.rejects(fixture({manifestChange:m=>{m.files.pop()}}).server.prepare({id}),{code:'invalid-package'})
  const f = fixture({metaChange:m=>{m.applyCompatible=false}})
  await assert.rejects(f.server.prepare({id}),{code:'preview-only'}); assert.equal(f.calls.length,1)
})
test('ZIP rejects traversal, duplicate files, truncation and oversized expansion', () => {
  assert.throws(()=>unpackZip(zipOf([['../outside','x']])),{code:'unsafe-package'})
  assert.throws(()=>unpackZip(zipOf([['a','x'],['a','y']])),{code:'unsafe-package'})
  assert.throws(()=>unpackZip(Buffer.from('bad')),{code:'invalid-package'})
  const zip = zipOf([['a','x']]), directory = zip.readUInt32LE(zip.length-6)
  zip.writeUInt32LE(65*1024*1024,directory+24)
  assert.throws(()=>unpackZip(zip),{code:'too-large'})
})
test('web failure, truncation and redirects are explicit errors', async () => {
  for (const [value,code] of [[{outcome:'unavailable'},'source-unavailable'],[{outcome:'done',value:{finalUrl:'https://evil.test'}},'unexpected-redirect'],[{outcome:'done',value:{finalUrl:`${API}?limit=48&offset=0`,truncated:true,text:'{}'}},'truncated-source']]) {
    await assert.rejects(createGalleryServer({fetch:async()=>value}).catalogue(),{code})
  }
})
test('protocol has explicit error envelope, plain JSON wire and read-only operations', async () => {
  const p = protocol(), f = fixture()
  assert.equal(p.contract.name,'skin-gallery')
  for (const op of Object.values(p.contract.operations)) assert.equal(op.effect,'read')
  const answer = await p.handlers.catalogue({offset:'0',limit:'48'},{ports:{web:f.web}})
  assert.equal(answer.outcome,'succeeded'); assert.equal(JSON.parse(answer.body.json).total,1001)
  const error = await p.handlers.prepare({id:'../bad'},{ports:{web:f.web}})
  assert.equal(JSON.parse(error.body.json).error.code,'invalid-id')
  assert.ok(error.body.json.length<1024)
})


test('prepare permits explicit personal use but stops unknown and reserved rights before download', async () => {
  for (const license of ['All Rights Reserved', '', 'CC BY-NC-ND 4.0']) {
    const f = fixture({ metaChange: item => { item.license = license } })
    await assert.rejects(f.server.prepare({ id }), { code: 'licence-unavailable' })
    assert.equal(f.calls.length, 1)
  }
  const personal = fixture({ metaChange: item => { item.license = 'LicenseRef-Personal-Use-Only' } })
  assert.equal((await personal.server.prepare({ id })).credits.useCategory, 'personal')
})
