# Object and NPC examines

OSRS sends an object's or NPC's examine text from the server, so the cache carries none of it. `ObjectDefinition.getExamine()` and `NpcDefinition.getExamine()` answer from files in `server/data/definitions/`, read the first time anything is examined. A definition none of the sources covers gets the generic `It's a/an <name>.` (`It's nothing special.` when its name is `null`).

## Sources and precedence

Objects:

1. **`object-examines.json`** (generated): object id → text, from the OSRS Wiki through osrsreboxed-db.
2. **`object-examine-overrides.json`** (kept by hand): examines captured live, applied over the dump.
3. **`object-examine-gaps.json`** (generated): named cache ids the first two miss, from the
   [Joshua-F/osrs-examines](https://github.com/Joshua-F/osrs-examines) capture (`locs.csv`).

NPCs:

1. `monsters-complete.json` through `NpcDefinitionLoader` (attackable NPCs).
2. **`npc-examines.json`** (generated): every Wiki `{{Infobox NPC}}` page.
3. **`npc-examine-gaps.json`** (generated): named cache ids the first two miss, from the same
   dataset's `npcs.csv`.

The gap files are loaded first, so they only ever fill a hole: a Wiki dump or captured override
always wins if it later gains the same id. All five files are minified: hosted worlds load them
into browser memory.

## Regenerating the Wiki dumps

```sh
cd ../osrsreboxed-db
python -m scripts.examines.update      # writes docs/object-examines.json
cp docs/object-examines.json ../tsps/server/data/definitions/object-examines.json
```

- **Never edit the generated file by hand:** the next dump overwrites it. Put a fix in the overrides instead.
- **The dumper** lists every page with an `{{Infobox Scenery}}` from the Wiki's `infobox_scenery` bucket (6,102 pages) and pairs each version's ids with its examine (`|id1 = 1276` / `|examine1 = One of the most common trees in Gielinor.`). 15,217 objects at the last run.
- **How it cleans the text:**
  - links, formatting and refs are stripped, and `N/A` means no examine;
  - a page listing several examines for one object, as bullets or labelled by situation ("Throne Room: …"), gives the first;
  - the Fireplace page's "(Unlit) … (Lit) …" gives the lit text.
- **Conflicts:** when two pages give one id different texts, the first is kept and the rest are logged.

NPCs use the same dumper:

```sh
cd ../osrsreboxed-db
python -m scripts.examines.update --kind npc   # writes docs/npc-examines.json
cp docs/npc-examines.json ../tsps/server/data/definitions/npc-examines.json
```

## The gap fill

TSPS identifies missing IDs using its target cache and existing sources. The
[RSPSApp/osrsreboxed-db](https://github.com/RSPSApp/osrsreboxed-db) generator verifies
the capture hashes and writes both gap files. An ordinary audit already counts the gap
files as coverage, so the generator requires an audit made with `--without-gaps`.

Start in the TSPS root with the server built, its target cache available and both
repositories below checked out beside TSPS. Use the capture revision listed below.

```sh
node server/scripts/audit-examines.mjs --without-gaps --out /tmp/examine-baseline.json
(
  cd ../osrsreboxed-db || exit 1
  python3 -m scripts.examines.gaps --source ../osrs-examines --audit /tmp/examine-baseline.json &&
  python3 -m scripts.examines.gaps --source ../osrs-examines --audit /tmp/examine-baseline.json --check
) && cp ../osrsreboxed-db/docs/{object,npc}-examine-gaps.json server/data/definitions/
```

Keep the generated files local until maintainers confirm permission to redistribute the capture.
Never edit generated JSON by hand.

- **Only gaps are written.** An id that already has a Wiki examine, captured override,
  `monsters-complete.json` examine or cache `desc` is skipped, so disagreements in the sources
  never change an existing examine.
- **Named ids only.** Cache entries named `null` are not imported, and HTML line breaks in the
  capture (`<br>`) become spaces.
- **The dataset:** `Joshua-F/osrs-examines@771afcf0e0661d6f3ea72a5b5090e58099e73afd` (2026-11-25), `locs.csv` +
  `npcs.csv`. Update `REVISION` and `HASHES` in the fork’s `scripts/examines/gaps.py` after auditing a newer export.
- **Five objects** in revision 243 are absent from the capture and use the generic fallback.
  They are Debris (63484, 63485), Shipwreck (63929), Gap (63935) and Cooking pot (63941).
- **Four NPCs** have empty examine text in the capture and still fall back.
  They are the Hallowed Sepulchre coffins (12110, 12111) and Hunter guild members (13423, 13424).
- **Pruning:** `tests/osrs-examines-import.test.cjs` fails if a gap id gains text from another
  source; regenerate the gaps when the Wiki dump catches up.

## The overrides

`object-examine-overrides.json` holds 94 examines recorded in rsprox captures (https://rsprox.net/database) on normal worlds, each paired with the object examined.

- **What they cover:** the captures recorded 163. The other 69 match the dump, so they aren't kept. The 94 are ids the Wiki pages don't list (mostly Construction furniture and Sailing parts) or that it words differently.
- **Which worlds:** alpha, beta, Leagues and other event worlds are left out, because a Sailing Alpha world's ids didn't match its revision's names.
- **Pruning:** `tests/object-examines.test.cjs` fails when an override matches the dump, so ones the Wiki has caught up with can be removed.

## Item notes and placeholders

The item cache has no examine for either, so `ItemDefinition.getExamine()` supplies it:

- **Noted items** all use `Swap this note at any bank for the equivalent item` — one shared
  line, not per-item text.
- **Bank placeholders** (the faded bank slot entries, `placeholderTemplate` set in the cache)
  examine as the real item they stand in for, through the cache's `placeholder` id.
- **A real item's** own cache examine still wins when the cache has one.

Inventory and bank item examines are answered locally by the client (`OsrsClient.examineWidgetItem`)
from `client/game/itemExamine.ts`, which follows the same rules; the server path covers ground items
and any examine that arrives as a packet.

## Auditing coverage

```sh
node server/scripts/audit-examines.mjs
node server/scripts/audit-examines.mjs --json --out /tmp/examines.json
node server/scripts/audit-examines.mjs --csv /tmp/examines
```

The audit walks the full cache id range and reports named definitions whose examine would be the
generic fallback. Noted items and bank placeholders are filtered out by default because they are
not content gaps: their text comes from the shared note line and the base item respectively. Pass
`--include-noted` or `--include-placeholders` to list them anyway.

## The examine packet

A multi-loc's text can be recorded under the variant the player sees (a farming patch's growing state, as the captures show). So when the id the client sent has no text, the examine answers from the player's variant.

## Not modelled

- **The message type:** OSRS sends examines as their own chat type (`loc_examine`); here they're sent as game messages.
