# 1:1 OSRS Parity Ledger

> **Scope note for reviewers and maintainer:** This directory provides a durable, evidence-graded
> 1:1 OSRS parity layer built directly on [`docs/progress/osrs-progress.json`](https://github.com/RSPSApp/tsps/blob/main/docs/progress/osrs-progress.json)
> rather than creating a second hand-maintained inventory. Phase 1 established the schema, 10 pilot items
> (all 4 Raids + 6 Bosses), live refresh script (`scripts/refresh-parity-ledger.mjs`), validator/reporter
> (`scripts/check-parity-ledger.mjs`), and test suite. Phase 2 seeds the remaining 516 items (526/526 total)
> via `scripts/seed-parity-ledger.mjs`, refreshes `docs/parity/generated-index.json` repo-wide, adds a
> live offline entity/data census script (`scripts/run-parity-censuses.mjs`, computed on demand and in
> `--report` so counts never drift on unrelated data PRs), and formalizes open protocol/engine parity
> in `docs/parity/protocol-and-engine.json`.
> It makes **no changes** to existing `osrs-progress.json` tasks/scores, `AGENTS.md`, or runtime
> server/client code.

## Why this layer is needed

`docs/progress/osrs-progress.json` (backing [rsps.app/progress](https://rsps.app/progress)) succeeded at
bringing surface feature tracking into the repository: across 20 categories and 526 items (2,104 tasks),
421 items are already 4/4 `done` (95.6% unweighted as of 2026-12-19). At that saturation level, a coarse
feature-existence score no longer tells contributors or agents what still falls short of true 1:1 OSRS:

- **Coarse "done" masks capture gaps.** Across the 526 items on `main` (checked 2026-12-20), 260 items
  mention `rsprox` or `recording` anywhere in `devNotes` (179 cite id-like recording patterns), and most
  citations cover a narrow bugfix rather than whole-feature parity. Items marked 100% done still receive
  full live-capture rebuilds (for example, Legends' Quest in
  [#8751](https://github.com/RSPSApp/tsps/pull/8751) and Vorkath live-kill parity in
  [#7542](https://github.com/RSPSApp/tsps/pull/7542)).
- **1:1 evidence is split across five places.** Feature docs (`docs/*.md`), one-off audits
  (`docs/audits/`), capture-backed data definitions (`server/data/definitions/npc-captured-*.json`),
  protocol tracking ([#590](https://github.com/RSPSApp/tsps/issues/590)), and merged PRs hold the real
  gaps, estimates, and capture requests—buried in prose where neither players nor automation can query them.
- **Public captures have two real-world constraints.** The public [rsprox.net database](https://rsprox.net/database)
  (checked 2026-12-20: 4,302 submissions, newest recorded 2026-07-14 at rev 239) trails `server/target.txt`
  (`osrs-243_2026-12-09`), and many public hits come from Leagues or Grid Master worlds rather than normal
  main-game worlds. Under `server/docs/agents/sources.md`, a recording qualifies for main-game parity only
  when it matches the target game mode and no later update listed on the OSRS Wiki (`Changes` / `Update history`)
  changed that behaviour.
- **Newer recordings are on [rsprox.com](https://rsprox.com/)** (revisions 241-243). Evidence may cite them as
  `rsprox.com:<32-hex id>`. `generated-index.json` and the report's queues still search rsprox.net only.

## Architecture: one human-edited inventory + generated columns

Following review feedback on avoiding a second hand-maintained inventory:

1. **Single human-edited touchpoint (`docs/progress/osrs-progress.json`, optional `item.parity`)**
   - Content PRs already update `docs/progress/osrs-progress.json`. Adding an optional `parity` block
     to an item keeps **one place** for contributors to update and reuses each item's existing `wiki` URL,
     `implementedIn[]` file list, and `devNotes[]` with zero duplication.
   - Both `scripts/check-content-progress.mjs` and the `rsps.app/progress` frontend parser ignore
     optional extra fields on items, so existing scoring and website rendering stay unchanged.
   - Human-maintained fields inside `item.parity` are limited to what genuinely requires judgment:
     `searchHints` (typed hints: integer NPC/LOC/varbit/interface ids or single-line non-empty `message:`/`text:` queries; >8 hints are chunked in batches of 8 during refresh), `aspects[]` (`unimplemented`,
     `unverified`, `wiki-verified`, `rsprox-partial`, `rsprox-full` with `audit`, `known-divergence`,
     `stale`, observed captures, and explicit `uncovered` gaps), `wikiConflicts`, and player
     `captureRequest.steps`.
2. **Generated capture and Wiki index (`docs/parity/generated-index.json`, built by `scripts/refresh-parity-ledger.mjs`)**
   - Never hand-edited. Given each parity-tracked item's `wiki` URL and `parity.searchHints`,
     `node scripts/refresh-parity-ledger.mjs` queries `https://rsprox.net/api/search` (filtering hits
     through the strict world-mode allowlist) and `https://oldschool.runescape.wiki/api.php` (extracting
     `revid` and the latest `{{Subject changes |date = ...}}` date), reads `server/target.txt`, and writes
     `docs/parity/generated-index.json`.
   - Because archive hit counts, newest qualifying dates, and Wiki `Changes` dates are regenerated by
     script, those columns cannot silently rot when refreshed. Offline validation checks `query` parity
     against `searchHints`, `cacheTarget` parity against `server/target.txt`, and warns when `generatedDate`
     is older than 14 days; live freshness against `rsprox.net` and the OSRS Wiki is only enforced when
     `scripts/refresh-parity-ledger.mjs` is run.
3. **Regenerable entity censuses and protocol/engine parity (Phase 2)**
   - Coarse feature items cannot represent individual NPCs, items, locs, interfaces, or CS2 scripts
     (pinned rev 243 `Joshua-F/osrs-dumps` `3744a6e25912`, checked 2026-12-20: 17,005 NPCs, 35,077 items,
     63,934 locs, 982 interfaces, 10,330 CS2 scripts).
   - `scripts/run-parity-censuses.mjs` computes an offline, deterministic entity/data census directly from
     `server/data/definitions/`, `docs/audits/` ([weapons](../audits/weapons.md),
     [boss fights](../audits/boss-fights.md),
     [NPC wander and aggression](../audits/npc-wander-and-aggression.md)), and
     `docs/progress/osrs-progress.json`. Counts are computed live at `--report` time (or printed on demand)
     rather than committed as a static snapshot, so unrelated data PRs cannot make them stale.
   - `docs/parity/protocol-and-engine.json` formalizes open OSRS protocol coverage
     ([#590](https://github.com/RSPSApp/tsps/issues/590)) and documented engine/client invariants
     ([NPC death timing](../npc-death-timing.md), [projectile audit](../projectile-audit.md),
     [F2P camera parity](../f2p-camera-parity.md), [legacy `loc_merge`](../protocol-loc-merge.md),
     [Arceuus Corruption lifetime](../arceuus-corruption.md)).
4. **Derived community queues and scorecard (`node scripts/check-parity-ledger.mjs --report`)**
   - **Three headline bars (main-mode aspects):** `Implemented`, `Wiki/Cache Verified+`, and
     `RSProx Capture-Backed` (`rsprox-partial` + `rsprox-full`), plus a **separate `Audited 1:1 (RSProx Full)`
     count** so unbuilt/uncaptured gaps stay visible without keeping a permanently-zero headline bar until
     manual audits land. Newly seeded `done` tasks start at `unverified` (never `wiki-verified`) so coarse
     surface completion never inflates the verified bar.
   - **Capture Ready queue (Dev/Agent Queue):** Lists non-full items with **typed ID hints** (`npc:`, `obj:`,
     `loc:`, `varbit:`, `interface:`, etc.) where `generated-index.json` shows qualifying public captures on
     `rsprox.net` (annotating hits that predate `wiki.latestChangeDate`). Items whose hints are only coarse
     `text:` name queries are reported separately under **Unverified Text-Mention Leads** so free-text noise
     never inflates Capture Ready.
   - **Capture Needed queue (Player Queue):** Lists live-capturable items needing qualifying RSProx captures
     (curated items carry concrete in-game steps; seeded items carry starter templates awaiting refinement;
     ended Leagues I–V, `Spawn mode`, and server-internal engine items are marked `needed: false`).
   - **Stale / Wiki-Update / Drift status:** Flags `stale` aspects, unresolved Wiki URLs, qualifying captures
     predating `wiki.latestChangeDate`, qualifying captures lacking a recorded date (stale-suspect), pre-existing
     stale `implementedIn` paths on seeded items, and—with `--check-drift`—cache-target mismatches, git changes
     (including deletions) across `implementedIn` + `parity.docs`, and any items whose git drift could not be
     checked (such as shallow clones or missing `git`).

## Evidence and source-of-truth rules

The ledger tracks the source-of-truth order in `server/docs/agents/sources.md`:

| State | Meaning |
| --- | --- |
| `unimplemented` | Feature or aspect is not yet built on `main`. Must carry no qualifying RSProx captures. |
| `unverified` | Implemented on `main`, but relies on unsourced estimates or has not been verified against Wiki, cache, or RSProx. |
| `cache-verified` | Verified against `server/caches` / pinned cache dumps (ids, layouts, CS2, enums). |
| `wiki-verified` | Verified against the OSRS Wiki (and/or temporary-mode captures used as corroboration only). |
| `rsprox-partial` | Backed by qualifying live RSProx capture(s) for some paths, with named `uncovered` gaps or estimates remaining. |
| `rsprox-full` | **Audited** against qualifying live RSProx capture(s) covering all reachable paths (including fail/cancel/logout recovery), with zero open `uncovered` gaps and no unreviewed newer Wiki `Changes` update. |
| `known-divergence` | Intentional TSPS difference or engine/gateway limit explicitly documented in `notes`. |
| `stale` | Previously verified, but superseded by a newer OSRS update, cache revision bump, or code change awaiting re-check (reason in `notes`). |

### Anti-false-green rules enforced when the checker runs

1. **Doc/PR seeding cannot claim `rsprox-full`, and `audited` requires evidence.** Every aspect carries
   `provenance`: `seeded-from-pr`, `seeded-from-docs`, or `audited`. Setting `provenance: "audited"`
   requires `audit: { ref, date }`, and only `audited` aspects may hold `rsprox-full`.
2. **Allowlist world-mode qualification and targetMode binding.** `qualifiesForTargetMode: true` is validated
   against a strict allowlist per `targetMode` (`normal`, `leagues`, `deadman`, `pvp`, `f2p`; `other` never
   qualifies for `rsprox-partial`/`rsprox-full`). An aspect's `targetMode` must match `parity.targetMode`
   unless it is a documented `leagues` variant (such as an Echo boss), and cross-mode variant aspects are
   reported separately from the main-mode scorecard.
3. **Computed Wiki `Changes` freshness.** `docs/parity/generated-index.json` supplies each item's
   `wiki.latestChangeDate` (a conservative heuristic for `sources.md`'s rule "no later update listed on the
   Wiki changed that behaviour"). `rsprox-full` requires either a qualifying `captureDate >= latestChangeDate`
   or an explicit aspect-level `wikiChangeReviewed` record (`reviewedDate >= latestChangeDate`, `reason`).
4. **No raw transcripts, local paths, or private chat links.** Rejects raw transcript lines,
   `rsprox_transcripts/` paths, Windows drive paths (`C:\` or `C:/`), `/Users/`, `/home/`, `file:///`,
   `~/`, UNC paths, and private Discord links (`discord.com/channels/`, `discordapp.com`, `cdn.discordapp.com`,
   `media.discordapp.net`).
5. **Referenced files are checked with exact case.** `parity.docs`, `protocol-and-engine.json` `docs`,
   repo-relative `excerptRef` values, and `item.implementedIn` on curated items must exist with exact case
   (hard error on miss). Pre-existing missing paths in `item.implementedIn` on purely `seeded-from-docs`
   items are surfaced as explicit `Stale implementedIn paths` warnings in `--report` so broken legacy paths
   in `osrs-progress.json` stay visible without blocking repo-wide validation.

## Commands

```bash
# Seed optional parity blocks for any unseeded items in docs/progress/osrs-progress.json (idempotent)
node scripts/seed-parity-ledger.mjs --dry-run
node scripts/seed-parity-ledger.mjs --commit <40-hex-sha>

# Regenerate docs/parity/generated-index.json from rsprox.net and the OSRS Wiki API (full or single item)
node scripts/refresh-parity-ledger.mjs
node scripts/refresh-parity-ledger.mjs --item "Bosses/The Nightmare"

# Print the deterministic offline entity/data census JSON (or write a local snapshot with --out)
node scripts/run-parity-censuses.mjs

# Validate all 526 item.parity blocks, generated-index.json, live census, and protocol-and-engine.json
node scripts/check-parity-ledger.mjs

# Print headline bars, Audited 1:1 count, census highlights, protocol summary, and top queues
node scripts/check-parity-ledger.mjs --report

# Print full queues and check cache-target + git drift across item.implementedIn and parity.docs
node scripts/check-parity-ledger.mjs --report --check-drift --full-queues

# Run the validator, seeder, census, and refresh-script test suite
node --test scripts/check-parity-ledger.test.cjs
```

## Rollout plan

- **Phase 1 ([#8834](https://github.com/RSPSApp/tsps/pull/8834)):** Schema (`docs/parity/schema.json`),
  plan (`docs/parity/README.md`), live refresh generator (`scripts/refresh-parity-ledger.mjs`) and generated
  snapshot (`docs/parity/generated-index.json`), validator and tests (`scripts/check-parity-ledger.mjs`,
  `scripts/check-parity-ledger.test.cjs`), and optional `parity` blocks on 10 pilot items in
  `docs/progress/osrs-progress.json` (all 4 Raids + 6 Bosses: Amoxliatl, Phantom Muspah, Scurrius,
  TzTok-Jad, Vorkath, Zulrah).
- **Phase 2 (stacked PR [#8841](https://github.com/RSPSApp/tsps/pull/8841)):** Idempotent seeder
  (`scripts/seed-parity-ledger.mjs`) populating `seeded-from-docs` `parity` blocks across the remaining 516
  items (526/526 total), full repo-wide `generated-index.json` refresh, live offline entity/data census
  (`scripts/run-parity-censuses.mjs`, computed on demand and inside `--report`), and formalized
  protocol/engine ledger (`docs/parity/protocol-and-engine.json`).
- **Phase 3 (workflow integration, maintainer decision):** Optionally add a short pointer in `AGENTS.md` /
  `server/docs/agents/self-review.md` so content PRs update `item.parity` alongside `devNotes` in the same
  file, schedule periodic `refresh-parity-ledger.mjs` refreshes, and expose the parity bars on `rsps.app/progress`.
