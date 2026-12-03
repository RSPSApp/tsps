# HDPS

HDPS adds HDOS graphics and animations to the TSPS client on WebGL and WebGPU.
The built-in client plugin and geometry worker use a separately imported cache.
HDPS has its own shaders and can run without 117 HD.

The settings control NPCs, players and equipped gear, world scenery, interface
appearance, item visuals, and the login screen. The 2010 appearance changes
the gameframe, status orbs, chat, menus, combat health bars, and click indicators.
The optional login screen has its own native sign-in controls, music, and live
camera scenes. Animation smoothing works with either model set. HDPS can set a
25–160 tile render distance when it controls scenery distance.

## Install the cache

Open **HDPS** in client plugin settings and choose **Import cache**. If your
deployment provides a compatible ZIP, **Download cache** opens its download
page. You can import a compatible ZIP from disk either way.

Import verifies the manifest's pinned SHA-256 and every 4 MiB chunk before
activating the cache. Canceling before activation or encountering an import error
preserves the previous installation. A successful import enables HDPS and
applies the cache and defaults without reloading the page. The defaults include
the 2010 interface, live login screen, model replacements, animation smoothing,
and a 64-tile render distance.

Settings unlock when a verified cache is available. **Uninstall Cache** removes
the optional cache from browser storage and disables HDPS.

## Prepare a cache ZIP

Use a local HDOS install with a complete staged DAT2 cache, an extracted copy of
the target OSRS cache, and the TSPS client dependencies. Run these commands from
the repository root. Create the output directory outside the checkout.

```sh
mkdir -p /absolute/hdps-assets
node client/node_modules/tsx/dist/cli.mjs \
  --tsconfig client/tsconfig.json client/game/plugins/hdps/tools/import/import-hdos.ts \
  --hdos /absolute/HDOS/hdos --target /absolute/OSRS-cache \
  --out /absolute/hdps-assets/translations.json.gz
node client/game/plugins/hdps/tools/prepare-cache.mjs \
  /absolute/HDOS/hdos/bin/cache/staged/runescape /absolute/hdps-assets \
  /absolute/hdps-assets/translations.json.gz
```

The preparation script snapshots the DAT2 file and indices under
`hdps/<version>/` in the output directory. It prints that directory and the
`manifestSha256` value. Run the next command inside the reported directory to
archive the required files with `manifest.json` at the root.

```sh
7z a -tzip -mm=Deflate '/absolute/HDPS Cache.zip' ./*
```

To build the TSPS client for your prepared ZIP, set these build-time options in
the project or client `.env`, or in your deployment environment.

- `REACT_APP_HDPS_CACHE_SHA256` pins the SHA-256 of the ZIP's `manifest.json`.
  The source contains a default pin for the existing compatible cache. Set this
  to the script's `manifestSha256` value for a new cache.
- `REACT_APP_HDPS_CACHE_ZIP_URL` optionally enables **Download cache**. Use an
  HTTPS URL for a ZIP you have permission to distribute. Players can still use
  **Import cache** when this option is empty.

## Optional assets

Pass `--ui-2009 /absolute/2009-cache` or `--ui-2010 /absolute/2010-cache` to the
importer to include historical appearance assets. The port was developed with
OpenRS2 revisions 530 and 614. Widget layouts and actions come from the live
OSRS cache.

Pass `--ui-runelite /absolute/interfacestyles` to import the 2010 HUD artwork,
health bars, and click indicators from RuneLite. The input directory must
contain its `2010` and `rs3` resource folders. To update artwork in an existing
translation bundle, use `--base-translations /absolute/translations.json.gz`
with `--target`, `--ui-runelite`, and a separate `--out` path.
[RuneLite Interface Styles](https://github.com/runelite/runelite/tree/f42b0dab6507c79b482e1c8f794c7cb0ec6454c4/runelite-client/src/main/resources/net/runelite/client/plugins/interfacestyles) · [RuneLite license](LICENSE.runelite)

The cache provides 13 login camera tracks. To add the desktop camera data, run
the extractor with a JDK and pass the resulting file as the fourth argument to
`prepare-cache.mjs`.

```sh
node client/game/plugins/hdps/tools/import/extract-login-scenes.mjs \
  /absolute/HDOS/hdos/code/client-main.jar /absolute/hdps-assets/login-scenes.json
```

## Checks

From `client/`, run the focused tests and the cache preparation check.

```sh
node scripts/run-tests.mjs hdps plugin-assets
node --test game/plugins/hdps/tools/prepare-cache.test.mjs
```

Supported behavior and known visual differences are listed in the
[porting notes](PORTING.md).

## Default world-geometry cost (review measurement, 3 December 2026)

This branch changes the world vertex layout even when the graphics plugin is off.
This cost needs maintainer acceptance before merge; the measurements below do not
establish that it is acceptable on handhelds or fix the default-path regression.

Measured with the same local latest cache, against main `b2270159d1`, using
`SceneBuilder.buildScene(x - 6, y - 6, 76, 76, true, LocLoadType.MODELS)`,
`getSceneLocs(..., 6, 3)` and `addSceneModels(..., minimizeDrawCalls=true)`.
No graphics plugin was instantiated: these are the default/off scenery builds,
excluding terrain, actors, texture storage and GPU driver overhead. The used
vertex bytes are `vertexBuf.offset * vertexBuf.stride`; draw commands include
opaque, alpha and both LOD lists. MB below means decimal bytes / 1,000,000.

| Scene origin | Main vertex MB | Branch vertex MB | Increase | Main / branch draw commands |
| --- | ---: | ---: | ---: | ---: |
| Lumbridge | 4.87 | 8.22 | 68.6% | 689 / 689 |
| Varrock | 14.69 | 25.17 | 71.3% | 1031 / 1031 |
| Falador | 15.63 | 27.36 | 75.0% | 783 / 783 |

The same fixed world layout is used when the plugin is enabled; enabling it does
not remove this allocation. An enabled full-scene rendering comparison was not
measured. The default/off figures above include any changed vertex sharing and
batching, rather than assuming that the stride ratio alone predicts scene cost.
Transferred/cache vertex payloads and uploaded GPU vertex data carry these bytes;
this is not a measurement of total browser RAM or total GPU memory.

The isolated packing runs took Lumbridge: 533 / 808 ms, Varrock: 1021 / 1582 ms, Falador: 912 / 1271 ms (main / branch). These were single runs in
concurrent processes, including scene construction, so their timing is noisy and
cannot establish a frame-rate or latency regression. No browser frame time was
measured. A production acceptance decision still needs target-device profiling,
or a separate change that keeps the 12-byte layout while this plugin is off.
