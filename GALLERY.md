# Dream Skin Gallery for OMNE Desktop

The plugin adds **Dream 皮肤商城** to **资产 → 皮肤** without replacing the built-in skin chooser or installed asset list. It does not require Python at runtime and does not change the OMNE host source.

## 运行前置条件 / Prerequisites

- Minimum verified host: `omne-harness-lite` checkout `d6fa27c727`, OMNE Desktop `0.0.0` local test build. It has the `assets.category` slot on the skin page (#1900) and the skin page as a table (#1878), which the desktop test reads. Newer hosts need re-running the desktop regression below.
- Client: `assets.category` keyed point open to plugin modules; client ports `assets/v1` (rev 4), `identity/v1` and plugin-declared protocols. Server: `access.protocols`, the `web` port and the `storage` port (thumbnail cache).
- Build machine: Node 20+. Preset artwork comes from `npm run art` (Git, Python 3, Pillow). End users need none of these.

## 安装、升级与回退 / Install, upgrade, roll back

1. Use Node 20+ in this repository. If the built-in preset artwork is missing, run `npm run art` first (the existing artwork build requires Git, Python 3 and Pillow). Run `npm run check`.
2. Run `npm run --silent gallery:build`. This prints an absolute directory containing a `plugin.json` at its root. The source `gallery/` directory does not include the generated preset assets and is not the installable directory.
3. On a compatible client, use the supported plugin installation flow for that directory: in **资产 → Plugin**, use the directory-based **新建** flow, or have an administrator install the package as category `plugin`, name `skin-gallery`. To upgrade, install the new build under the same plugin name. Review the plugin's effect/status after installing. Do not install the Gallery package as a `skin`.
4. Go to **资产 → 皮肤**; the gallery is open by default and every card shows the theme's picture with an OMNE sketch in its palette. Search for a title or author, combine brightness and colour filters, and preview or install a theme. A preview is a small isolated OMNE sample; it does not apply a look. Installation creates a standalone skin asset. The host can automatically wear the first loaded skin if you have no saved look choice. A saved built-in or still-valid skin choice is retained by the host.
5. To undo the Gallery, disable or remove `skin-gallery` under **资产 → Plugin**. Use the separate **皮肤** tab to manage any installed skins. Removing the Gallery does not remove them.

The plugin needs `assets.category` with module support, client ports for `assets/v1`, `identity/v1` and dynamic plugin protocols, and the server `web` and `storage` ports. Older host builds without these capabilities are not supported. Check the desktop verification record before treating a given host version as supported.

The host runs the plugin's server code in its guest sandbox (omne-harness-lite since `be853e766`, 2026-11-29). The sandbox is QuickJS, not Node: a module can import only files of the package, by a relative path, and it has no Node modules and no `Buffer` or `process`. So the server code uses web-platform APIs only: `Uint8Array`, `TextEncoder` and `TextDecoder`, `crypto.subtle` for SHA-256, and `DecompressionStream('deflate-raw')` for ZIP entries. `tests/gallery-server.test.mjs` fails when server code imports anything else or uses a Node global. Version 0.3.0 imported `node:crypto` and `node:zlib`, so hosts from that commit on refuse its server member: the gallery shows, but the `skin-gallery/v1` protocol is not in effect.

One call into the sandbox has a time limit (30 seconds by default). On a host at `4e254a89d`, `prepare` for a 5.5 MB official package took about 15 seconds end to end, download included. A package much larger than that can pass the limit; the call then ends without a result, and the gallery shows an error.

## Catalogue and artwork

- Repository presets come from all entries in `sources/codex-dream-skin.json`. Their pinned build, source, author and credits are carried into the plugin. The separate `deepseek-skin` and legacy skin workflows are unchanged.
- The plugin's server scans the live official API in pages of at most 48, including preview-only records, and keeps a trimmed snapshot in memory and in the caller's plugin storage. The client shows the kept snapshot at once (no request when the gallery is drawn again), refreshes in the background when it is older than 10 minutes or on 「刷新目录」, and swaps in a new snapshot only after a complete scan, so cards never reorder mid-load. Removed versions disappear with the next snapshot. Duplicate IDs, incomplete pages or a total that changes during a scan fail the refresh, keep the previous snapshot and show a retry. Only metadata is scanned; images and packages are fetched on demand. `npm run gallery:audit` records total, distinct count, availability counts and a sorted version-ID fingerprint against the official source.
- The Gallery does not mirror the community's pictures or include them in its build. It uses the publisher's declared licence to distinguish individually installable, personal/non-commercial, and preview-only entries. A publisher declaration is not an independent clearance of the underlying artwork. Check and respect the applicable licence before reuse or redistribution. Unknown or incompatible licences and old formats are not offered as installable. A removed source may become unavailable between browsing and install.
- Community uploads verify the official version, package size and SHA-256, and manifest file hashes. The plugin never runs upstream CSS or code. It uses the existing OMNE palette mapping and drawing template plus Canvas WebP artwork derived on the desktop. The installation package carries credits, source version/digest and declared terms, including available licence text from the source package.

## Thumbnails and cache

- Only cards on screen ask for a picture. Kept thumbnails are read from the plugin's own tenant storage, 8 per call.
- A missing thumbnail is made once: the server fetches the official preview picture (at most two at a time), the client scales it to about 400 px WebP (at most 64 KB), shows it and writes it back. The server accepts only canonical base64 WebP of that size under a valid version id.
- A version id names one immutable picture, so kept thumbnails never go stale. Memory keeps the newest 200. The whole catalogue cached is under about 50 MB, kept only in the viewer's own tenant and never redistributed.
- If storage is unavailable, thumbnails are made each session; the palette sketch shows until a picture arrives or when it fails.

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

- Host checkout `d6fa27c727` (OMNE Desktop `0.0.0` local test build), isolated desktop test passed on 2026-12-01. It used both repository presets and `arknights-duanwu` from the live community directory (1,005 community versions in the snapshot). Checked:
  - the gallery mounts before its own protocol reaches the client; its first calls answer `unavailable` without sending, and the gallery asks again until the protocol is there, so the directory syncs without pressing retry;
  - the skin page as the host draws it: the `在用的皮肤` radio group, each look named by its title, the worn one checked;
  - the gallery is open by default and cards show real pictures without opening a preview;
  - a thumbnail is read back from plugin storage after a reload and not fetched again, and the catalogue comes from the kept snapshot;
  - leaving the category and coming back redraws the gallery at once, with the search kept and no catalogue request;
  - combined filters, keyboard preview and decoded art, real skin holdings;
  - first-install auto-wear and retention of an explicit built-in choice;
  - a refused refresh keeps the catalogue on show, then retry succeeds;
  - plugin disable, re-enable and uninstall; device restart with the chosen skin kept; native skin removal.
  No live tenant was used.
- `npm run check`, 2026-12-01: 79 tests passed; all three existing skins validated.
- `gallery:audit`, 2026-11-29 UTC: both repository presets; 1,001 unique official community versions over 21 pages, 0 missing. Installation policy: 562 open, 44 non-commercial, 76 explicitly personal, 307 licence not accepted for installation and 12 legacy-format preview-only. This is an observation, not a pinned count. Sorted-ID SHA-256: `e30e23d23d659f5190c5dcfb29dae45e1ab7eefb2bcc78029d1ccf07cb55cc8c`.
