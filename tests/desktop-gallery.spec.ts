import { mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const host = process.env.OMNE_GALLERY_HOST!
const shots = process.env.OMNE_GALLERY_SHOTS
const { expect, quit, test } = await import(`${host}/apps/desktop/e2e/desktop.ts`)
const { signUp } = await import(`${host}/apps/desktop/e2e/desk.ts`)
const { assetsOf, wear } = await import(`${host}/apps/desktop/e2e/tenant-publish.ts`)

async function publishGallery(assets, tenant) {
  const dir = process.env.OMNE_GALLERY_PACKAGE!
  const files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter(path => statSync(join(dir, path)).isFile()).map(path => ({ path, bytes: readFileSync(join(dir, path)) }))
  const operation = 'e2e-skin-gallery'
  const category = 'plugin'
  const name = 'skin-gallery'
  const manifest = files.map(({ path, bytes }) => ({ path, bytes: bytes.length }))
  const begun = await assets['begin-asset-upload']({ tenant, operation, category, name, manifest })
  expect(begun.outcome).toBe('succeeded')
  for (const { path, bytes } of files) {
    for (let offset = 0; offset < bytes.length; offset += begun.body.partBytes) {
      const part = bytes.subarray(offset, offset + begun.body.partBytes)
      const sent = await assets['append-asset-upload']({ tenant, upload: operation, path, offset, bytes: new Uint8Array(part) })
      expect(sent.outcome).toBe('succeeded')
    }
  }
  const made = await assets['commit-asset-upload']({ tenant, upload: operation })
  expect(made.outcome, JSON.stringify(made)).toBe('succeeded')
  return made.body.holding
}

/** Wraps the page's fetch: records the Gallery's protocol calls and refuses the operations named in `refuse`. */
const watchGallery = page => page.evaluate(() => {
  const original = window.fetch
  const seen = []
  Reflect.set(window, 'galleryCalls', seen)
  Reflect.set(window, 'galleryRefuse', [])
  window.fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.endsWith('/bridge/call') && typeof init?.body === 'string') {
      const message = JSON.parse(init.body)
      if (message.protocol?.name === 'skin-gallery') {
        seen.push([message.operation, JSON.stringify(message.body)])
        if (Reflect.get(window, 'galleryRefuse').includes(message.operation)) return Promise.resolve(new Response('isolated e2e refusal', { status: 409 }))
      }
    }
    return original.call(window, input, init)
  }
})
const refuse = (page, operations) => page.evaluate(list => Reflect.set(window, 'galleryRefuse', list), operations)
const calls = page => page.evaluate(() => [...Reflect.get(window, 'galleryCalls')])
const openSkins = async page => {
  await page.getByRole('link', { name: '资产' }).click({ timeout: 30_000 })
  await page.getByRole('tab', { name: '皮肤' }).click()
}
const loadedImage = locator => expect.poll(() => locator.evaluate((image: HTMLImageElement) => image.complete ? image.naturalWidth : 0), { timeout: 45_000 }).toBeGreaterThan(0)

test('Dream Gallery uses the existing skin category and asset protocol', async ({ launchApp, server }) => {
  const first = await launchApp()
  const { page } = first
  page.on('pageerror', (error: Error) => console.log('desktop page error:', error.message))
  const login = await signUp(page)
  const { tenant, assets } = await assetsOf(server, login)
  const galleryHolding = await publishGallery(assets, tenant)
  const gallery = page.getByRole('region', { name: 'Dream 皮肤商城' })
  const heading = page.getByRole('heading', { name: 'Dream 皮肤商城' })
  const complete = page.getByText(/社区目录已同步/u)

  // README pictures: repository presets show their own (MIT) art; community art is kept out of the repository,
  // so community thumbnails are refused here and their cards show the palette sketch they fall back to.
  if (shots) {
    mkdirSync(shots, { recursive: true })
    await first.app.evaluate(({ BrowserWindow }) => { const [window] = BrowserWindow.getAllWindows().filter(each => !/\/(desk|shot)\.html/.test(each.webContents.getURL())); window?.setContentSize(1440, 960) })
    await page.waitForTimeout(500)
    await watchGallery(page)
    await refuse(page, ['thumbs', 'preview', 'read-preview'])
    await openSkins(page)
    await expect(complete).toBeVisible({ timeout: 60_000 })
    await loadedImage(gallery.getByRole('button', { name: '预览 Gothic Void Crusade', exact: true }).locator('img'))
    await page.waitForTimeout(800)
    await page.screenshot({ path: join(shots, 'gallery-grid.png') })
    await gallery.getByRole('button', { name: '预览 Gothic Void Crusade', exact: true }).click()
    await loadedImage(page.getByRole('dialog').locator('img'))
    await page.waitForTimeout(600)
    await page.screenshot({ path: join(shots, 'gallery-preview.png') })
    await page.getByRole('button', { name: '关闭预览' }).click()
    await page.reload()
  }

  await openSkins(page)
  try { await expect(heading).toBeVisible({ timeout: 30_000 }) } catch (error) {
    const published = await assets['describe-asset']({ tenant, category: 'plugin', name: 'skin-gallery' })
    console.log('gallery contributions:', JSON.stringify(published.body?.effect))
    throw error
  }
  // Open by default: the cards and their pictures show without pressing anything.
  await expect(page.getByRole('button', { name: '浏览商城' })).toHaveCount(0)
  await page.getByRole('button', { name: '预览 Dream Skin', exact: true }).click()
  await expect(page.getByText('OMNE 会话示意，不会切换当前皮肤。')).toBeVisible()
  const before = await assets['list-assets']({ tenant, category: 'skin', after: null, limit: 100 })
  expect(before.body.items).toHaveLength(0)
  await page.getByRole('button', { name: '关闭预览' }).click()
  await page.getByRole('button', { name: '安装 Dream Skin', exact: true }).click({ timeout: 30_000 })
  await expect(page.getByRole('button', { name: '已安装 Dream Skin', exact: true })).toBeDisabled({ timeout: 30_000 })
  await expect(page.locator('label.plugin-skin', { has: page.getByRole('radio', { name: 'dream-red-white' }) })).toContainText('在用', { timeout: 30_000 })
  const installed = await assets['describe-asset']({ tenant, category: 'skin', name: 'dream-red-white' })
  expect(installed.outcome).toBe('succeeded')
  await wear(page, '自带的样子')
  const chosen = () => page.locator('.plugin-skins [role=radio][aria-checked=true]').getAttribute('aria-label', { timeout: 4_000 })
  await page.getByRole('button', { name: /^安装 Gothic Void Crusade$/u }).click({ timeout: 30_000 })
  await expect(page.getByRole('button', { name: /^已安装 Gothic Void Crusade$/u })).toBeDisabled({ timeout: 30_000 })
  await expect(page.locator('label.plugin-skin', { has: page.getByRole('radio', { name: '自带的样子' }) })).toContainText('在用')
  await expect(complete).toBeVisible({ timeout: 60_000 })
  const search = page.getByRole('searchbox', { name: '搜索皮肤' })
  expect(await chosen(), 'choice after directory load').toBe('自带的样子')
  const community = 'arknights-duanwu'
  const communityName = 'dream-ver-e98ed4db01e7731eff92'
  await search.fill('does-not-exist-gallery-verification')
  await expect(page.getByText('没有匹配的皮肤。')).toBeVisible()
  await search.fill(community)
  await gallery.getByRole('group', { name: '明暗' }).getByRole('button', { name: '暗' }).click()
  await gallery.getByRole('group', { name: '主色' }).getByRole('button', { name: '橘' }).click()
  const communityPreview = page.getByRole('button', { name: `预览 ${community}`, exact: true })
  // The card shows the theme's own picture without opening a preview.
  await loadedImage(communityPreview.locator('img'))
  await communityPreview.focus()
  await communityPreview.press('Enter')
  const preview = page.getByRole('dialog')
  await expect(preview.getByText('会话示例')).toBeVisible({ timeout: 30_000 })
  await loadedImage(preview.locator('img'))
  await page.getByRole('button', { name: '关闭预览' }).click()
  expect(await chosen(), 'choice after preview').toBe('自带的样子')
  await page.getByRole('button', { name: `安装 ${community}`, exact: true }).click({ timeout: 30_000 })
  await expect(page.getByRole('button', { name: `已安装 ${community}`, exact: true })).toBeDisabled({ timeout: 45_000 })
  console.log('selected native appearance after community install:', await chosen().catch(() => 'none'))
  const communityAsset = await assets['describe-asset']({ tenant, category: 'skin', name: communityName })
  expect(communityAsset.outcome).toBe('succeeded')
  await expect(page.locator('label.plugin-skin', { has: page.getByRole('radio', { name: '自带的样子' }) })).toContainText('在用')
  await page.getByRole('button', { name: '清除筛选' }).click()
  await expect(search).toHaveValue('')
  await wear(page, communityName)

  // The thumbnail made above was kept in the plugin's storage: after a reload it is read back, not made again.
  await page.reload()
  await watchGallery(page)
  await openSkins(page)
  await expect(complete).toBeVisible({ timeout: 60_000 })
  await search.fill(community)
  await loadedImage(page.getByRole('button', { name: `预览 ${community}`, exact: true }).locator('img'))
  const made = await calls(page)
  expect(made.map(([operation]) => operation), 'catalogue read from the kept snapshot after a reload').toContain('snapshot')
  expect(made.map(([operation]) => operation), 'no page-by-page catalogue scan from the client').not.toContain('catalogue')
  const about = made.filter(([, body]) => body.includes('ver_e98ed4db01e7731eff92')).map(([operation]) => operation)
  expect(about, 'thumbnail read from storage').toContain('thumbs')
  expect(about, 'no picture fetched again for a kept thumbnail').not.toContain('preview')
  expect(about, 'no picture read again for a kept thumbnail').not.toContain('read-preview')

  // Leaving the category and coming back: the gallery is drawn again at once, as it was left, without asking for the catalogue.
  await page.evaluate(() => { Reflect.get(window, 'galleryCalls').length = 0 })
  await page.getByRole('tab', { name: '技能' }).click()
  await expect(heading).toHaveCount(0)
  await page.getByRole('tab', { name: '皮肤' }).click()
  await expect(search).toHaveValue(community, { timeout: 3_000 })
  await expect(page.getByRole('button', { name: `预览 ${community}`, exact: true })).toBeVisible({ timeout: 3_000 })
  const back = (await calls(page)).map(([operation]) => operation)
  expect(back, 'no catalogue request when coming back').not.toContain('refresh')
  expect(back, 'no snapshot request when coming back').not.toContain('snapshot')
  await search.fill('')

  // A failed refresh keeps the catalogue on show and offers a retry.
  await refuse(page, ['refresh'])
  await page.getByRole('button', { name: '刷新目录' }).click()
  await expect(page.getByText(/社区目录未完整读取/u)).toBeVisible({ timeout: 60_000 })
  await expect(page.getByRole('button', { name: '预览 Gothic Void Crusade', exact: true })).toBeVisible()
  await expect(gallery.locator('li').nth(20)).toBeAttached()
  await expect(page.getByRole('radio', { name: communityName })).toBeEnabled()
  await refuse(page, [])
  await page.getByRole('button', { name: '重试目录' }).click()
  await expect(complete).toBeVisible({ timeout: 90_000 })
  const disabled = await assets['set-asset-enabled']({ tenant, operation: 'e2e-disable-gallery', holding: galleryHolding, enabled: false })
  expect(disabled.outcome).toBe('succeeded')
  await expect(heading).toHaveCount(0)
  await expect(page.getByRole('radio', { name: 'dream-red-white' })).toBeVisible()
  const enabled = await assets['set-asset-enabled']({ tenant, operation: 'e2e-enable-gallery', holding: galleryHolding, enabled: true })
  expect(enabled.outcome).toBe('succeeded')
  await expect(heading).toBeVisible()
  const removed = await assets['remove-asset']({ tenant, operation: 'e2e-remove-gallery', holding: galleryHolding })
  expect(removed.outcome).toBe('succeeded')
  await expect(heading).toHaveCount(0)
  await expect(page.getByRole('radio', { name: 'dream-red-white' })).toBeVisible()
  await quit(first)
  const { page: restarted } = await launchApp()
  await openSkins(restarted)
  const worn = restarted.getByRole('radio', { name: communityName })
  await expect(restarted.locator('label.plugin-skin', { has: worn })).toContainText('在用', { timeout: 30_000 })
  const removedSkin = await assets['remove-asset']({ tenant, operation: 'e2e-remove-community', holding: communityAsset.body.item.holding })
  expect(removedSkin.outcome).toBe('succeeded')
  await expect(worn).toHaveCount(0)
})
