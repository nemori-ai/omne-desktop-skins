# Dream Skin Gallery for OMNE Desktop

The plugin adds **Dream 皮肤商城** to **资产 → 皮肤** without replacing the built-in skin chooser or installed asset list. It does not require Python at runtime and does not change the OMNE host source.

## 运行前置条件 / Prerequisites

- Minimum verified host: `omne-harness-lite` checkout `e6af9faa5`, OMNE Desktop `0.0.0` local test build. Newer hosts need re-running the desktop regression below.
- Client: `assets.category` keyed point open to plugin modules; client ports `assets/v1` (rev 4), `identity/v1` and plugin-declared protocols. Server: `access.protocols` and the `web` port.
- Build machine: Node 20+. Preset artwork comes from `npm run art` (Git, Python 3, Pillow). End users need none of these.

## 安装、升级与回退 / Install, upgrade, roll back

1. Use Node 20+ in this repository. If the built-in preset artwork is missing, run `npm run art` first (the existing artwork build requires Git, Python 3 and Pillow). Run `npm run check`.
2. Run `npm run --silent gallery:build`. This prints an absolute directory containing a `plugin.json` at its root. The source `gallery/` directory does not include the generated preset assets and is not the installable directory.
3. On a compatible client, use the supported plugin installation flow for that directory: in **资产 → Plugin**, use the directory-based **新建** flow, or have an administrator install the package as category `plugin`, name `skin-gallery`. To upgrade, install the new build under the same plugin name. Review the plugin's effect/status after installing. Do not install the Gallery package as a `skin`.
4. Go to **资产 → 皮肤 → 浏览商城**. Search for a title or author, combine brightness and colour filters, and preview or install a theme. A preview is a small isolated OMNE sample; it does not apply a look. Installation creates a standalone skin asset. The host can automatically wear the first loaded skin if you have no saved look choice. A saved built-in or still-valid skin choice is retained by the host.
5. To undo the Gallery, disable or remove `skin-gallery` under **资产 → Plugin**. Use the separate **皮肤** tab to manage any installed skins. Removing the Gallery does not remove them.

The plugin needs `assets.category` with module support, client ports for `assets/v1`, `identity/v1` and dynamic plugin protocols, and the server `web` port. Older host builds without these capabilities are not supported. Check the desktop verification record before treating a given host version as supported.

## Catalogue and artwork

- Repository presets come from all entries in `sources/codex-dream-skin.json`. Their pinned build, source, author and credits are carried into the plugin. The separate `deepseek-skin` and legacy skin workflows are unchanged.
- The community directory scans the live official API in pages of at most 48, including records that are preview-only. When a new scan succeeds it replaces the previous view; removed versions disappear on refresh. Duplicate IDs, incomplete pages or changes to the upstream total produce a visible retry state instead of a misleading complete count. Only metadata is scanned; images and packages are fetched on demand. `npm run gallery:audit` records total, distinct count, availability counts and a sorted version-ID fingerprint against the official source.
- The Gallery does not mirror the community's pictures or include them in its build. It uses the publisher's declared licence to distinguish individually installable, personal/non-commercial, and preview-only entries. A publisher declaration is not an independent clearance of the underlying artwork. Check and respect the applicable licence before reuse or redistribution. Unknown or incompatible licences and old formats are not offered as installable. A removed source may become unavailable between browsing and install.
- Community uploads verify the official version, package size and SHA-256, and manifest file hashes. The plugin never runs upstream CSS or code. It uses the existing OMNE palette mapping and drawing template plus Canvas WebP artwork derived on the desktop. The installation package carries credits, source version/digest and declared terms, including available licence text from the source package.

## Verification

```sh
npm run check
npm run gallery:build
npm run gallery:audit
npm run gallery:e2e -- /path/to/omne-harness-lite
```

The desktop check uses the host's existing Playwright fixtures and requires its built `test` profile (`npm run build:test` in the host's `apps/desktop`). The fixture creates a new local service, account and desktop user-data directory, then disposes them. Do not run the desktop installation tests against a live user tenant. `npm run gallery:audit` contacts the public catalogue and intentionally does not download all the art.

The current host upload does not accept an atomic “create only if absent” flag. Gallery checks for the name before starting and before committing, and serializes the Gallery workflow for the same name in one desktop context. A separate client publishing the same name at the same instant can still race the protocol; do not treat this as a cross-device compare-and-set guarantee.

### Verified baseline

- Host checkout `e6af9faa5` (OMNE Desktop `0.0.0` local test build): an isolated desktop test passed with the two repository presets and `arknights-duanwu` from the live community directory. It checked catalogue completion, combined filters, keyboard preview and decoded art, real skin holdings, first-install auto-wear, retention of an explicit built-in choice, an injected catalogue outage and retry, plugin disable/re-enable/uninstall, device restart with the chosen skin retained, and native skin removal. No live tenant was used. An earlier run intermittently failed the built-in appearance label assertion; the later run checked the actual selected radio before preview, after preview and after the community install and passed.
- `npm run check`: 53 tests passed; all three existing skins validated. JavaScript syntax and `git diff --check` passed. Two Gallery builds matched file-for-file (24 files).
- `gallery:audit`, 2026-11-29 UTC: both repository presets; 1,001 unique official community versions over 21 pages, zero missing. Installation policy: 562 open, 44 non-commercial, 76 explicitly personal, 307 licence not accepted for installation and 12 legacy-format preview-only. This is an observation, not a pinned count. Sorted-ID SHA-256: `e30e23d23d659f5190c5dcfb29dae45e1ab7eefb2bcc78029d1ccf07cb55cc8c`.
