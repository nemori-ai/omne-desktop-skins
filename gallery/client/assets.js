const CATEGORY = 'skin'
const MAX_PART = 512 * 1024
const ok = answer => answer?.outcome === 'succeeded'
const unknown = answer => ['unknown', 'unavailable', 'basis-unavailable'].includes(answer?.outcome)

function rejected(action, answer) {
  const label = { denied: '当前账号没有权限', conflict: '名称或安装任务冲突', limited: '超出宿主上传限制', 'not-found': '宿主找不到安装任务', 'protocol-rejected': '宿主不支持这次调用' }[answer?.outcome]
  return new Error(`${action}：${label ?? answer?.body?.reason ?? answer?.outcome ?? '没有收到结果'}`)
}

async function call(client, operation, body) {
  try {
    return await client[operation](body)
  } catch {
    // The transport can fail after delivering the operation. Do not mint another intent.
    return { outcome: 'unknown' }
  }
}

export async function currentTenant(identity, scope) {
  if (typeof scope !== 'string') throw new Error('尚未登录')
  const named = JSON.parse(scope)
  const answer = await call(identity, 'query-current-tenant', {})
  if (!ok(answer)) throw rejected('读取当前租户失败', answer)
  const tenant = answer.body.tenantId
  if (!tenant || tenant.organization?.text !== named.organization || tenant.account?.text !== named.account) throw new Error('宿主当前租户与页面不一致')
  return tenant
}

export async function installedSkins(client, tenant) {
  const items = new Map()
  let after = null
  const visited = new Set()
  do {
    const read = await call(client, 'list-assets', { tenant, category: CATEGORY, after, limit: 100 })
    if (!ok(read)) throw rejected('读取已安装皮肤失败', read)
    if (read.body.completeness !== 'complete') throw new Error('宿主未能完整读取已安装皮肤')
    for (const item of read.body.items) items.set(item.name, item)
    after = read.body.next
    if (after !== null && visited.has(after)) throw new Error('宿主返回了重复的资产列表游标')
    visited.add(after)
  } while (after !== null)
  return items
}

/** Resumes one upload; the caller retains its operation ID and files on retry. */
export async function installSkin({ client, tenant, name, operation, files, progress = () => {}, stillCurrent = () => true }) {
  const manifest = files.map(({ path, bytes }) => ({ path, bytes: bytes.length }))
  const creation = { category: CATEGORY, name, manifest }
  const base = { tenant, operation }
  const query = request => call(client, 'query-asset-operation', { ...base, request })
  const recall = () => query({ kind: 'commit-asset-upload' })
  // Check the receipt before checking for a name: an earlier unknown may have already installed it.
  const old = await recall()
  if (ok(old)) return old.body
  if (!['not-found', 'not-committed'].includes(old.outcome)) throw rejected('无法核对原安装任务', old)
  const check = async () => {
    if (!stillCurrent()) throw new Error('当前租户已变更，已中止安装')
    const held = await call(client, 'describe-asset', { tenant, category: CATEGORY, name })
    if (ok(held)) throw new Error('已有同名皮肤；Gallery 不会覆盖它。')
    if (held.outcome !== 'not-found') throw rejected('无法核对同名皮肤', held)
    if (!stillCurrent()) throw new Error('当前租户已变更，已中止安装')
  }
  await check()
  let begun = await call(client, 'begin-asset-upload', { ...base, ...creation })
  if (unknown(begun)) begun = await query({ kind: 'begin-asset-upload', ...creation })
  if (!ok(begun)) throw rejected('开始上传失败', begun)
  const partBytes = Math.min(MAX_PART, begun.body.partBytes)
  if (!Number.isSafeInteger(partBytes) || partBytes < 1) throw new Error('宿主返回无效的上传分片大小')
  const received = new Map(begun.body.received.map(item => [item.path, item.bytes]))
  const total = manifest.reduce((sum, file) => sum + file.bytes, 0)
  let done = 0
  for (const file of files) {
    let offset = received.get(file.path) ?? 0
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > file.bytes.length) throw new Error('宿主返回无效的上传进度')
    done += offset
    while (offset < file.bytes.length) {
      if (!stillCurrent()) throw new Error('当前租户已变更，已中止安装')
      const bytes = file.bytes.subarray(offset, offset + partBytes)
      const sent = await call(client, 'append-asset-upload', { tenant, upload: operation, path: file.path, offset, bytes })
      if (!ok(sent)) throw rejected('上传中断，请重试原任务', sent)
      if (sent.body.received !== offset + bytes.length) throw new Error('宿主未确认预期的分片进度')
      offset += bytes.length
      done += bytes.length
      progress(done, total)
    }
  }
  await check()
  const committed = await call(client, 'commit-asset-upload', { tenant, upload: operation })
  if (ok(committed)) return committed.body
  if (unknown(committed)) {
    const confirmed = await recall()
    if (ok(confirmed)) return confirmed.body
    throw rejected('安装结果尚未确认，请重试原任务', confirmed)
  }
  throw rejected('安装未完成', committed)
}
