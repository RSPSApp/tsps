# Revision 243 upgrade

The gateway now targets OSRS revision 243 through rsprot 1.0.0-ALPHA-20261211.
RSProx protocol tests are pinned to ff7f31d0ab2bb50f6d17955cbf714ef71923eafa.
Manual compatibility checks used RuneLite 1.13.10 and RSProx 1.0.6.
Upgrade the gateway, cache and seasonal archives together. Existing revision-242
clients must be updated; changing the target alone cannot upgrade their protocol.

## Cache source

`server/target.txt` selects `osrs-243_2026-12-09`, OpenRS2 cache 2796:
https://archive.openrs2.org/caches/runescape/2796/disk.zip

Downloaded ZIP: 214222788 bytes, SHA-256
`3d8b8dac51720cb1d1fa6252e9aa8106acbf42823e932e22f2959d33a9187680`.
The normal cache downloader resolves this target; no cache binaries are committed.

## Reproduce the seasonal archives

Build the server first. Retain both `osrs-242_2026-11-03` and the new cache.
For each file in `server/plugins/world/seasonal/data/*-archive.json`, read its
original revision-242 version from the parent commit into a temporary input.
From `server/`, run:

```sh
node scripts/migrate-archived-definitions.cjs \
  caches/osrs-242_2026-11-03 caches/osrs-243_2026-12-09 \
  /tmp/original-archive.json /tmp/migrated-archive.json
```

Import that output unchanged. The tool validates the original registry, preserves
source bytes/provenance and replacement CRCs, reallocates appended definitions
above native counts, verifies referenced assets, and checks repeat generation.
It refuses changed native dependencies rather than guessing replacements.

## Reproduce tradeability

Use the companion osrsreboxed-db change adding `--cache-identities` to
`scripts.items.export_player_tradeability`. From `server/`:

```sh
node scripts/export-cache-item-identities.cjs \
  caches/osrs-243_2026-12-09 /tmp/cache-item-identities.json
```

From the dumper checkout, with its ordinary Python dependencies installed:

```sh
python -m scripts.items.export_player_tradeability \
  --cache-identities /tmp/cache-item-identities.json \
  --out /path/to/tsps/server/data/definitions/item-player-tradeability.json
# Repeat with --check to verify identical output.
```

The generated output contains 15370 applicable policies and 3479 diagnostics.
Forty-one stale Wiki/cache identity matches (35 bones in vinegar, 2 nets, 4 now "Null") are excluded and explicitly diagnosed;
the server uses its existing native-cache fallback for those items. This is an
identity-safe import, **not** a fresh Wiki policy scrape or a claim that the
renamed items' Wiki policies have been independently revalidated.

## Browser labels

Revision-243 scripts use integer, long, boolean and conditional text templates.
The browser resolves these before measuring or drawing labels. Regression
expectations were compared directly with the RuneLite 1.13.10 formatter,
including desktop/mobile labels, nested colour markup and numeric overflow.
No client-provided expressions are evaluated as JavaScript.

## Test account isolation

Gateway unit tests skip live integration when no server is listening on the
configured `WEBSOCKET_PORT`. Point live integration only at a disposable world.
The optional `GATEWAY_TEST_DEVELOPER_BY_CLASS=true` allocates a developer fixture
name per test class (`gwdev` plus the class-name hash). Those names must also be
listed in that disposable server's `DEV_USERNAME`. Without the flag the existing
last-configured-developer behavior remains unchanged.
