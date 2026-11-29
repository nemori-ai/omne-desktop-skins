import { facetsOf } from './catalogue.js'

const MAX_IMAGE = 32 * 1024 * 1024
export const COLORS = { red: '红', orange: '橘', yellow: '黄', green: '绿', cyan: '青', blue: '蓝', purple: '紫', pink: '粉', neutral: '黑白灰' }

export async function ask(port, operation, body) {
  const answer = await port[operation](body)
  if (answer?.outcome !== 'succeeded') throw new Error(answer?.body?.message ?? `DreamSkin 服务暂不可用（${answer?.outcome ?? '未收到结果'}）`)
  const payload = JSON.parse(answer.body.json)
  if (payload.error) throw new Error(payload.error.message ?? payload.error.code ?? 'DreamSkin 服务失败')
  return payload
}

export const facets = item => item.preset ? facetsOf({ ...item, displayMeta: { colors: item.palette, appearance: item.appearance } }) : facetsOf(item)

export function filtered(items, word, ground, family) {
  const words = word.normalize('NFKC').toLowerCase().trim().split(/\s+/u).filter(Boolean)
  return items.filter(item => {
    const f = facets(item)
    const text = `${f.words} ${item.id} ${Array.isArray(item.tags) ? item.tags.join(' ') : ''}`.normalize('NFKC').toLowerCase()
    return (!ground || f.ground === ground) && (!family || f.family === family) && words.every(part => text.includes(part))
  })
}

export async function sourceImage(port, id, mode, progress = () => {}) {
  const preview = mode === 'preview'
  if (!preview && mode !== 'install') throw new Error('无法识别素材请求类型')
  const packageInfo = await ask(port, preview ? 'preview' : 'prepare', { id })
  const { total } = packageInfo
  if (!Number.isSafeInteger(total) || total < 1 || total > MAX_IMAGE) throw new Error('Dream 资源体积无效')
  const image = new Uint8Array(total)
  let offset = 0
  let part = packageInfo
  for (;;) {
    if (part.total !== total || typeof part.bytes !== 'string') throw new Error('Dream 资源分片无效')
    const bytes = Uint8Array.from(atob(part.bytes), char => char.charCodeAt(0))
    if (!bytes.length || offset + bytes.length > total) throw new Error('Dream 资源分片尺寸无效')
    image.set(bytes, offset)
    offset += bytes.length
    progress(offset, total)
    if (part.next === null && offset === total) return { ...packageInfo, bytes: image }
    if (part.next !== offset || offset === total) throw new Error('Dream 资源分片不连续')
    part = await ask(port, preview ? 'read-preview' : 'read', { id, offset: String(offset) })
  }
}
