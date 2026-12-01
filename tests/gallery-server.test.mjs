import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHash } from 'node:crypto'
import { deflateRawSync } from 'node:zlib'
import { readdir, readFile } from 'node:fs/promises'
import { API, createGalleryServer, forgetSnapshot, protocol, unpackZip } from '../gallery/server/protocol.js'
import { fromBase64, inflateRaw, sha256Hex, toBase64 } from '../gallery/server/bytes.js'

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
test('ZIP rejects traversal, duplicate files, truncation and oversized expansion', async () => {
  await assert.rejects(unpackZip(zipOf([['../outside','x']])),{code:'unsafe-package'})
  await assert.rejects(unpackZip(zipOf([['a','x'],['a','y']])),{code:'unsafe-package'})
  await assert.rejects(unpackZip(Buffer.from('bad')),{code:'invalid-package'})
  const zip = zipOf([['a','x']]), directory = zip.readUInt32LE(zip.length-6)
  zip.writeUInt32LE(65*1024*1024,directory+24)
  await assert.rejects(unpackZip(zip),{code:'too-large'})
})
test('ZIP reads a deflated entry back byte for byte', async () => {
  const content = 'a theme '.repeat(4096)
  const files = await unpackZip(zipOf([['theme.css', content]]))
  assert.equal(new TextDecoder().decode(files.get('theme.css')), content)
})
test('web failure, truncation and redirects are explicit errors', async () => {
  for (const [value,code] of [[{outcome:'unavailable'},'source-unavailable'],[{outcome:'done',value:{finalUrl:'https://evil.test'}},'unexpected-redirect'],[{outcome:'done',value:{finalUrl:`${API}?limit=48&offset=0`,truncated:true,text:'{}'}},'truncated-source']]) {
    await assert.rejects(createGalleryServer({fetch:async()=>value}).catalogue(),{code})
  }
})
test('protocol has explicit error envelope, plain JSON wire and read-only operations', async () => {
  const p = protocol(), f = fixture()
  assert.equal(p.contract.name,'skin-gallery')
  for (const [name, op] of Object.entries(p.contract.operations)) assert.equal(op.effect, name === 'store-thumb' ? 'commit' : 'read', name)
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

function memoryStorage() {
  const kept = new Map()
  const calls = []
  return {
    kept, calls,
    async read({ key }) { calls.push(['read', key]); const data = kept.get(key); return { outcome: 'done', value: data === undefined ? { found: false } : { found: true, data, next: null, bytes: Buffer.from(data, 'base64').length } } },
    async write({ key, data }) { calls.push(['write', key]); kept.set(key, data); return { outcome: 'done', value: { bytes: Buffer.from(data, 'base64').length } } },
  }
}
const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 '), Buffer.alloc(16)])

test('thumbnails are kept in tenant storage by version and read back in batches', async () => {
  const storage = memoryStorage()
  const server = createGalleryServer(undefined, storage)
  const other = 'ver_aaaabbbbccccdddd'
  assert.deepEqual(await server.thumbs({ ids: `${id},${other}` }), { found: {}, missing: [id, other] })
  assert.deepEqual(await server['store-thumb']({ id, bytes: webp.toString('base64') }), { stored: true })
  assert.deepEqual([...storage.kept.keys()], [`thumbs/${id}.webp`])
  assert.deepEqual(await server.thumbs({ ids: `${id},${other}` }), { found: { [id]: webp.toString('base64') }, missing: [other] })
})

test('thumbnail writes take only canonical small WebP under a valid version id', async () => {
  const storage = memoryStorage()
  const server = createGalleryServer(undefined, storage)
  await assert.rejects(server['store-thumb']({ id: '../evil', bytes: webp.toString('base64') }), { code: 'invalid-id' })
  await assert.rejects(server['store-thumb']({ id, bytes: Buffer.from([255, 216, 255, 0]).toString('base64') }), { code: 'invalid-thumb' })
  await assert.rejects(server['store-thumb']({ id, bytes: Buffer.alloc(70 * 1024).toString('base64') }), { code: 'invalid-thumb' })
  await assert.rejects(server['store-thumb']({ id, bytes: `${webp.toString('base64')}\n` }), { code: 'invalid-thumb' })
  await assert.rejects(server.thumbs({ ids: Array.from({ length: 9 }, (_, n) => `ver_0000000${n}`).join(',') }), { code: 'invalid-ids' })
  assert.equal(storage.calls.filter(([kind]) => kind === 'write').length, 0)
})

test('without storage, every thumbnail is reported missing rather than failing', async () => {
  assert.deepEqual(await createGalleryServer(undefined, undefined).thumbs({ ids: id }), { found: {}, missing: [id] })
})

function catalogueWeb(count, { changeAt } = {}) {
  let total = count
  const calls = []
  const item = n => ({ id: `ver_${String(n).padStart(8, '0')}`, name: `Theme ${n}`, authorDisplayName: 'A', license: 'MIT', version: '1', applyCompatible: true, downloadCount: n, displayMeta: { appearance: 'dark', colors: { accent: '#ff0000', background: '#000000', extra: 'dropped' } }, packageSha256: 'x'.repeat(64) })
  return {
    calls,
    async fetch({ url }) {
      calls.push(url)
      const offset = Number(new URL(url).searchParams.get('offset'))
      if (changeAt !== undefined && offset >= changeAt) total = count + 1
      const items = Array.from({ length: Math.max(0, Math.min(48, count - offset)) }, (_, i) => item(offset + i))
      return { outcome: 'done', value: { finalUrl: url, text: JSON.stringify({ items, total }), truncated: false } }
    },
  }
}
const storageWithData = () => {
  const kept = new Map()
  return { kept, async get({ key }) { return { outcome: 'done', value: kept.has(key) ? { found: true, value: kept.get(key) } : { found: false } } }, async put({ key, value }) { kept.set(key, value); return { outcome: 'done', value: {} } }, async read() { return { outcome: 'done', value: { found: false } } } }
}

test('refresh scans the whole catalogue once, keeps a trimmed snapshot and serves it in versioned parts', async () => {
  forgetSnapshot()
  const web = catalogueWeb(1100)
  const storage = storageWithData()
  const server = createGalleryServer(web, storage)
  assert.deepEqual(await server.snapshot({ part: '0' }), { empty: true })
  const first = await server.refresh({ force: 'false' })
  assert.equal(web.calls.length, Math.ceil(1100 / 48))
  assert.equal(first.total, 1100); assert.equal(first.parts, 3); assert.equal(first.items.length, 500)
  assert.equal(first.items[0].displayMeta.colors.extra, undefined)
  assert.equal(first.items[0].packageSha256, undefined)
  const third = await server.snapshot({ part: '2' })
  assert.equal(third.version, first.version); assert.equal(third.items.length, 100)
  assert.deepEqual(storage.kept.get('catalogue/snapshot.json').items.length, 1100)
  // Fresh: a second refresh answers from memory without asking DreamSkin.
  await server.refresh({ force: 'false' })
  assert.equal(web.calls.length, Math.ceil(1100 / 48))
  // A restart keeps the snapshot in storage.
  forgetSnapshot()
  const again = await createGalleryServer(web, storage).snapshot({ part: '0' })
  assert.equal(again.version, first.version); assert.equal(again.stale, false)
})

test('a catalogue that changes during a scan, or a bad part, is an error and the kept snapshot stays', async () => {
  forgetSnapshot()
  const storage = storageWithData()
  const good = await createGalleryServer(catalogueWeb(100), storage).refresh({ force: 'true' })
  await assert.rejects(createGalleryServer(catalogueWeb(100, { changeAt: 48 }), storage).refresh({ force: 'true' }), { code: 'catalogue-changed' })
  const kept = await createGalleryServer(undefined, storage).snapshot({ part: '0' })
  assert.equal(kept.version, good.version)
  await assert.rejects(createGalleryServer(undefined, storage).snapshot({ part: '9' }), { code: 'invalid-part' })
  forgetSnapshot()
})

// The host runs a plugin's server code in its guest sandbox (QuickJS, not Node): it imports only files of the plugin,
// by a relative path, and it has no Node modules or globals. Mirrors resolveIn in omne-harness-lite
// packages/execution/execution-environment-program/src/guest-worker.ts.
test('the server code runs in the host sandbox: relative imports of the package only, no Node modules or globals', async () => {
  const dir = new URL('../gallery/server/', import.meta.url)
  // scripts/build-gallery.mjs copies this one file into the package and points the import at the copy.
  const mapped = new Set(['../../scripts/lib/licences.mjs'])
  // The server loads these too, so they keep the same rules; the build copies them beside one another.
  const files = [...(await readdir(dir)).map(name => new URL(name, dir)), ...[...mapped].map(path => new URL(path, dir))]
  for (const file of files) {
    const name = file.pathname.split('/').at(-1)
    const source = await readFile(file, 'utf8')
    for (const [, from, dynamic] of source.matchAll(/\bfrom\s+['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]/gu)) {
      const specifier = from ?? dynamic
      assert.ok(/^\.\.?\//u.test(specifier), `${name} imports ${specifier}: only a relative path of the package loads`)
      if (!mapped.has(specifier)) {
        const target = new URL(specifier, file).pathname
        assert.ok(target.startsWith(new URL('../gallery/', import.meta.url).pathname), `${name} imports ${specifier}: outside the package`)
      }
    }
    const code = source.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/\/\/.*$/gmu, '')
    for (const node of ['Buffer', 'process', 'require', '__dirname', '__filename', 'setImmediate'])
      assert.ok(!new RegExp(`\\b${node}\\b`, 'u').test(code), `${name} uses ${node}, which the sandbox does not have`)
  }
})

test('base64 reads and writes what Buffer does, and refuses what is not base64 of whole bytes', () => {
  for (let length = 0; length < 300; length++) {
    const bytes = Buffer.from(Array.from({ length }, (_, i) => (i * 37 + length) & 255))
    const text = bytes.toString('base64')
    assert.equal(toBase64(bytes), text)
    assert.deepEqual(Buffer.from(fromBase64(text)), bytes)
  }
  for (const bad of ['a', 'ab=c', '!!!!', 'é===', 'abc', 42]) assert.equal(fromBase64(bad), undefined)
})
test('sha256Hex is the SHA-256 Node computes', async () => {
  const bytes = Buffer.from('omne desktop skins')
  assert.equal(await sha256Hex(bytes), digest(bytes))
})
test('inflateRaw stops at its limit instead of growing without bound', async () => {
  const packed = deflateRawSync(Buffer.alloc(100_000, 7))
  assert.equal((await inflateRaw(packed, 100_000)).length, 100_000)
  await assert.rejects(inflateRaw(packed, 99_999), RangeError)
})
