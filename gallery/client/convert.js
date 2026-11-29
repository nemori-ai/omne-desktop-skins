import { membersOf, sceneOf, skinName } from './dream-palette.js'
import { dataFault, drawingKeyFault, fileRefs, imageFault, isImage, manifestFaults } from './rules.js'
import { contract, template } from './generated.js'

const encoder = new TextEncoder()
const json = item => encoder.encode(JSON.stringify(item, null, 2) + '\n')
export const nameOf = item => item.preset ? item.skin : skinName(item.id, item.id)
const clamp = (x, max) => Math.min(Math.max(x, 0), max)

function surface(width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建皮肤画布')
  return [canvas, ctx]
}

const webp = (canvas, quality) => new Promise((resolve, reject) => {
  canvas.toBlob(blob => {
    if (blob?.type !== 'image/webp') reject(new Error('宿主不能生成 WebP 皮肤图片'))
    else blob.arrayBuffer().then(buffer => resolve(new Uint8Array(buffer)), reject)
  }, 'image/webp', quality)
})

function vivid(image) {
  const [, ctx] = surface(64, 36)
  ctx.drawImage(image, 0, 0, 64, 36)
  const { data } = ctx.getImageData(0, 0, 64, 36)
  const pixels = []
  for (let i = 0; i < data.length; i += 4) {
    const rgb = [data[i], data[i + 1], data[i + 2]]
    pixels.push([Math.max(...rgb) - Math.min(...rgb), rgb])
  }
  const top = pixels.sort((a, b) => b[0] - a[0]).slice(0, Math.floor(pixels.length / 10))
  return '#' + [0, 1, 2].map(c => Math.round(top.reduce((sum, p) => sum + p[1][c], 0) / top.length).toString(16).padStart(2, '0')).join('')
}

async function deriveArt(image, scene) {
  const { width: w, height: h } = image
  const { focusX: x, focusY: y } = scene
  const scale = Math.min(1, 1600 / w, 1600 / h)
  const [background, bg] = surface(w * scale, h * scale)
  bg.drawImage(image, 0, 0, background.width, background.height)
  const [figure, fg] = surface(192, 192)
  const side = Math.max(1, Math.round(Math.min(w, h) * 0.5))
  fg.beginPath()
  fg.arc(96, 96, 96, 0, Math.PI * 2)
  fg.clip()
  fg.drawImage(image, clamp(x * w - side / 2, w - side), clamp(y * h - side / 2, h - side), side, side, 0, 0, 192, 192)
  const sw = Math.max(1, Math.min(w, Math.round(h * 0.6)))
  const [sidebar, sb] = surface(360, Math.min(1200, 360 * h / sw))
  sb.drawImage(image, clamp(x * w - sw / 2, w - sw), 0, sw, h, 0, 0, sidebar.width, sidebar.height)
  sb.globalCompositeOperation = 'destination-in'
  const fade = sb.createLinearGradient(0, 0, 0, sidebar.height)
  fade.addColorStop(0.35, 'transparent')
  fade.addColorStop(1, 'rgba(0, 0, 0, 0.55)')
  sb.fillStyle = fade
  sb.fillRect(0, 0, sidebar.width, sidebar.height)
  return Promise.all([webp(background, 0.8), webp(figure, 0.82), webp(sidebar, 0.78)])
}

function validate(files, expectedName) {
  const byPath = new Map(files.map(file => [file.path, file.bytes]))
  const manifest = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(byPath.get('plugin.json')))
  const checked = manifestFaults(manifest)
  if (manifest.name !== expectedName || checked.faults.length > 0) throw new Error(`无效皮肤清单：${checked.faults.join('; ') || manifest.name}`)
  for (const member of manifest.client.members) {
    const fault = member.module ? drawingKeyFault(member.point, member.key, contract) : dataFault(member.point, member.key, member.data, contract)
    if (fault) throw new Error(fault)
    for (const path of member.module ? [member.module] : fileRefs(member.data)) {
      if (!byPath.has(path)) throw new Error(`皮肤包缺少 ${path}`)
    }
  }
  for (const { path, bytes } of files) if (isImage(path) && imageFault(path, bytes.subarray(0, 1024))) throw new Error(`无效图片：${path}`)
  return files
}

export async function presetFiles(item, files) {
  const contents = await Promise.all(item.paths.map(async ([path, source]) => {
    const response = await fetch(files.url(source))
    if (!response.ok) throw new Error(`内置皮肤文件不可用：${path}`)
    return { path, bytes: new Uint8Array(await response.arrayBuffer()) }
  }))
  return validate(contents, nameOf(item))
}

export async function communityFiles(item, prepared) {
  const { theme, mime, bytes, credits } = prepared
  if (!theme || !(bytes instanceof Uint8Array) || !['image/png', 'image/jpeg', 'image/webp', 'image/avif'].includes(mime)) throw new Error('无效的 Dream 主题或图片')
  const image = await createImageBitmap(new Blob([bytes], { type: mime }))
  try {
    if (image.width * image.height > 32_000_000) throw new Error('Dream 图片尺寸超出限额')
    const accent = vivid(image)
    const scene = sceneOf(theme, 'art/background.webp', accent)
    const [background, figure, sidebar] = await deriveArt(image, scene)
    const name = nameOf(item)
    const manifest = { schema: 1, name, summary: `${item.name}（DreamSkin，${item.authorDisplayName ?? '未知作者'}）`.slice(0, 200).toWellFormed(), kind: 'skin', client: { members: membersOf(theme, { fallbackAccent: accent }) } }
    return validate([
      { path: 'plugin.json', bytes: json(manifest) },
      { path: 'credits.json', bytes: json({ skin: name, code: { licence: 'MIT', by: 'nemori-ai' }, ...credits }) },
      { path: 'draw/dream.js', bytes: encoder.encode(template.replace('/*SCENE*/ {}', () => JSON.stringify(scene, null, 2))) },
      { path: 'art/background.webp', bytes: background },
      { path: 'art/figure.webp', bytes: figure },
      { path: 'art/sidebar.webp', bytes: sidebar },
    ], name)
  } finally {
    image.close()
  }
}
