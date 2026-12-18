# HDPS

By [t-Ghost-t](https://github.com/t-Ghost-t), originally contributed in [TSPS #7266](https://github.com/RSPSApp/tsps/pull/7266).

The `hdps` branch includes HDPS in the client. The signed v1 hub remains available for other plugins except 117 HD, whose shaders require the standard renderer. The HDPS workflow builds an artifact for `/play-hdps/` and leaves the live client and game server untouched.

HDPS is an independent TypeScript implementation of HDOS-style rendering and
animation in the TSPS browser client. It uses its own WebGL and WebGPU shaders.
The client plugin and geometry worker read RuneScape game assets from a
separately imported cache.

The settings control NPCs, players and equipped gear, world scenery, interface
appearance, item visuals, and the login screen. The 2010 appearance changes
the gameframe, status orbs, chat, menus, combat health bars, and click indicators.
The optional login screen has its own native sign-in controls, music, and live
camera scenes. Animation smoothing works with either model set. HDPS can set a
25–160 tile render distance when it controls scenery distance.

## Install the cache

[Download **HDPS Cache.zip** from Google Drive](https://drive.google.com/file/d/1RPs-_QZXWq9lBfipfDpfolY-iBQmdBEn/view) and leave it zipped.
In the `hdps` client, open **Configuration**, click the gear next to **HDPS**, then choose **Import cache** and select the ZIP.
For local setup, see [Set up HDPS](../../../../README.md#set-up-hdps).

Import verifies the manifest's pinned SHA-256 and every 4 MiB chunk before
activating the cache. Canceling before activation or encountering an import error
preserves the previous installation. After the first successful import, reload the client to initialise the renderer. The defaults include
the 2010 interface, live login screen, model replacements, animation smoothing,
and a 64-tile render distance.

Settings unlock when a verified cache is available. **Uninstall Cache** removes
the optional cache from browser storage and disables HDPS.

## Prepare a cache ZIP

The TypeScript importer maps game data in a local DAT2 cache to an extracted copy
of the target OSRS cache. The example uses the game cache staged by an HDOS
installation. Set `--hdos` to the DAT2 directory if you already have the cache
files. Run these commands from the repository root with the TSPS client
dependencies installed. Create the output directory outside the checkout.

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
- Set `REACT_APP_HDPS_CACHE_ZIP_URL` to an HTTPS URL to enable **Download cache**.
  Players can also use **Import cache** with a ZIP they already have.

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

HDPS reads 13 login camera tracks from the cache by default. An optional
`login-scenes.json` adds camera tracks and per-scene NPC placements. The pinned
cache includes 34 tracks. To reuse login scene data from a prepared cache, pass
its `login-scenes.json` to `import-hdos.ts` with `--login-scenes` to include the
referenced NPC models and animations. Pass the same file as the fourth argument
to `prepare-cache.mjs` to add it to your ZIP. HDPS also accepts user-authored
scene data in the same JSON format.

## Checks

From `client/`, run the focused tests and the cache preparation check.

```sh
node scripts/run-tests.mjs hdps plugin-assets
node --test game/plugins/hdps/tools/prepare-cache.test.mjs
```

Supported behavior and known visual differences are listed in the
[porting notes](PORTING.md).
