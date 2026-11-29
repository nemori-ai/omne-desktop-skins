import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const host = process.env.OMNE_GALLERY_HOST!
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

test('Dream Gallery uses the existing skin category and asset protocol', async ({ launchApp, server }) => {
  const first = await launchApp()
  const { page } = first
  page.on('pageerror', (error: Error) => console.log('desktop page error:', error.message))
  const login = await signUp(page)
  const { tenant, assets } = await assetsOf(server, login)
  const galleryHolding = await publishGallery(assets, tenant)
  await page.getByRole('link', { name: '资产' }).click()
  await page.getByRole('tab', { name: '皮肤' }).click()
  const heading = page.getByRole('heading', { name: 'Dream 皮肤商城' })
  try { await expect(heading).toBeVisible({ timeout: 30_000 }) } catch (error) {
    const published = await assets['describe-asset']({ tenant, category: 'plugin', name: 'skin-gallery' })
    console.log('gallery contributions:', JSON.stringify(published.body?.effect))
    throw error
  }
  await page.getByRole('button', { name: '浏览商城' }).click()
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
  const other = page.getByRole('button', { name: /^安装 Gothic Void Crusade$/u })
  await other.click({ timeout: 30_000 })
  await expect(page.getByRole('button', { name: /^已安装 Gothic Void Crusade$/u })).toBeDisabled({ timeout: 30_000 })
  await expect(page.locator('label.plugin-skin', { has: page.getByRole('radio', { name: '自带的样子' }) })).toContainText('在用')
  await expect(page.getByText(/社区 (\d+) \/ \1\s*$/u)).toBeVisible({ timeout: 60_000 })
  const search = page.getByRole('searchbox', { name: '搜索皮肤' })
  expect(await chosen(), 'choice after directory load').toBe('自带的样子')
  const community = 'arknights-duanwu'
  const communityName = 'dream-ver-e98ed4db01e7731eff92'
  await search.fill('does-not-exist-gallery-verification')
  await expect(page.getByText('没有匹配的皮肤。')).toBeVisible()
  await search.fill(community)
  await page.getByLabel('明暗').selectOption('dark')
  await page.getByLabel('主色').selectOption('orange')
  const communityPreview = page.getByRole('button', { name: `预览 ${community}`, exact: true })
  await communityPreview.focus()
  await communityPreview.press('Enter')
  const preview = page.getByRole('region', { name: '皮肤预览' })
  await expect(preview.getByText('会话示例')).toBeVisible({ timeout: 30_000 })
  await expect.poll(() => preview.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
  await page.getByRole('button', { name: '关闭预览' }).click()
  expect(await chosen(), 'choice after preview').toBe('自带的样子')
  const communityInstall = page.getByRole('button', { name: `安装 ${community}`, exact: true })
  await communityInstall.click({ timeout: 30_000 })
  await expect(page.getByRole('button', { name: `已安装 ${community}`, exact: true })).toBeDisabled({ timeout: 45_000 })
  console.log('selected native appearance after community install:', await chosen().catch(() => 'none'))
  const communityAsset = await assets['describe-asset']({ tenant, category: 'skin', name: communityName })
  expect(communityAsset.outcome).toBe('succeeded')
  await expect(page.locator('label.plugin-skin', { has: page.getByRole('radio', { name: '自带的样子' }) })).toContainText('在用')
  await page.getByRole('button', { name: '清除筛选' }).click()
  await expect(search).toHaveValue('')
  await wear(page, communityName)
  await page.getByRole('button', { name: '收起商城' }).click()
  await page.evaluate(() => {
    const original = window.fetch
    Reflect.set(window, 'galleryCatalogueUnavailable', true)
    window.fetch = (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.endsWith('/bridge/call') && typeof init?.body === 'string' && Reflect.get(window, 'galleryCatalogueUnavailable')) {
        const message = JSON.parse(init.body)
        if (message.protocol?.name === 'skin-gallery' && message.operation === 'catalogue') {
          return Promise.resolve(new Response('isolated e2e catalogue offline', { status: 409 }))
        }
      }
      return original.call(window, input, init)
    }
  })
  await page.getByRole('button', { name: '浏览商城' }).click()
  await expect(page.getByText(/社区目录未完整读取/u)).toBeVisible({ timeout: 60_000 })
  await expect(page.getByRole('radio', { name: communityName })).toBeEnabled()
  await page.evaluate(() => Reflect.set(window, 'galleryCatalogueUnavailable', false))
  await page.getByRole('button', { name: '重试目录' }).click()
  await expect(page.getByText(/社区 (\d+) \/ \1\s*$/u)).toBeVisible({ timeout: 60_000 })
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
  await restarted.getByRole('link', { name: '资产' }).click({ timeout: 30_000 })
  await restarted.getByRole('tab', { name: '皮肤' }).click()
  const worn = restarted.getByRole('radio', { name: communityName })
  await expect(restarted.locator('label.plugin-skin', { has: worn })).toContainText('在用', { timeout: 30_000 })
  const removedSkin = await assets['remove-asset']({ tenant, operation: 'e2e-remove-community', holding: communityAsset.body.item.holding })
  expect(removedSkin.outcome).toBe('succeeded')
  await expect(worn).toHaveCount(0)
})
