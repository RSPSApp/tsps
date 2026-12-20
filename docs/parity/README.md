# 1:1 OSRS Parity Ledger (Proposal and Phase 1 Pilot)

> **Scope note for reviewers and maintainer:** This directory proposes a durable, evidence-graded
> 1:1 OSRS parity ledger alongside [`docs/progress/osrs-progress.json`](https://github.com/RSPSApp/tsps/blob/main/docs/progress/osrs-progress.json).
> Phase 1 ships the architecture plan, JSON schema, dependency-free validator (`scripts/check-parity-ledger.mjs`),
> tests (`scripts/check-parity-ledger.test.cjs`), and two doc-seeded pilot shards (`raids.json` as a complete
> 4-item category, and `bosses.json` as a 6-item pilot). It makes **no changes** to `osrs-progress.json`,
> `AGENTS.md`, or runtime server/client code. Because Phase 1 adds no workflow rule yet, the pilot shards
> are a dated snapshot (2026-12-20) that will drift as `main` advances until Phase 2/3 upkeep is adopted.

## Why a second layer is needed

`docs/progress/osrs-progress.json` (backing [rsps.app/progress](https://rsps.app/progress)) succeeded at
bringing surface feature tracking into the repository: across 20 categories and 526 items (2,104 tasks),
421 items are already 4/4 `done` (95.6% unweighted across all tasks as of 2026-12-19). At that saturation
level, a coarse feature-existence score no longer tells contributors or agents what still falls short of
true 1:1 OSRS:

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

Keeping `docs/progress/osrs-progress.json` intact preserves the website and existing progress habit,
while `docs/parity/` adds a sharded, machine-checked layer that measures **verification depth and
freshness** directly.

## Four-layer architecture

1. **Feature parity shards (`docs/parity/features/<category>.json`)**
   - Sharded one file per `osrs-progress.json` category (slugged filename matching `category`) to avoid
     merge conflicts at high PR velocity.
   - Each item links by exact `(category, name)` to `osrs-progress.json` and decomposes into explicit
     verifiable **aspects**—separating unbuilt branches (`unimplemented`), unsourced/estimated work
     (`unverified`), Wiki-backed mechanics (`wiki-verified`), partial live-capture slices (`rsprox-partial`),
     engine/gateway limits (`known-divergence`), and audited full parity (`rsprox-full`).
2. **Regenerable entity and data censuses (Phase 2 — `docs/parity/censuses/`)**
   - Coarse feature buckets cannot represent individual NPCs, items, locs, interfaces, or CS2 scripts
     (pinned rev 243 `Joshua-F/osrs-dumps` `3744a6e25912`, checked 2026-12-20: 17,005 NPCs, 35,077 items,
     63,934 locs, 982 interfaces, 10,330 CS2 scripts).
   - Extends the existing `docs/audits/` pattern ([weapons](../audits/weapons.md),
     [boss fights](../audits/boss-fights.md), [NPC wander and aggression](../audits/npc-wander-and-aggression.md))
     by committing repeatable census scripts in-repo so coverage against `server/data/definitions/`,
     `server/plugins/`, and the pinned cache can be recomputed cleanly instead of rotting as one-off CSVs.
3. **Protocol and engine parity (Phase 2 — `docs/parity/protocol-and-engine.json`)**
   - Tracks OSRS packet coverage (formalizing [#590](https://github.com/RSPSApp/tsps/issues/590)) and
     cross-cutting engine/client invariants (tick order, pathing, NPC transformation blocks, death storage,
     multi-player instancing, save persistence) that affect dozens of features at once.
4. **Derived community queues and scorecards (`node scripts/check-parity-ledger.mjs --report`)**
   - **Four-bar scorecard:** Reports `Implemented`, `Wiki/Cache Verified+`, `RSProx Partial+`, and
     `RSProx Full (Audited)` separately so unbuilt, unsourced, and uncaptured work stays visible.
   - **Capture Needed queue (Player Queue):** Lists items needing qualifying live RSProx captures,
     printing target game mode, search hints, and the exact in-game steps to record—making it easy for
     non-coding OSRS players to contribute captures to `rsprox.net` or sanitized excerpts via
     `scripts/rsprox-excerpt.mjs`.
   - **Capture Ready queue (Dev/Agent Queue):** Lists non-full items where `publicArchiveCheck.qualifyingHits > 0`
     so contributors know which items already have qualifying public captures on `rsprox.net` (annotating hits
     whose date predates `wiki.latestChangeDate`). Public archive counts and dates in Phase 1 shards come from
     `rsprox.net/api/search` queries run on `2026-12-20`.
   - **Stale / Unchecked-Date / Drift section:** Reports aspects in state `stale`, items where
     `wiki.latestChangeDate` post-dates the newest qualifying capture, items whose qualifying captures lack
     a recorded date (stale-suspect), and—when run with `--check-drift`—cache-target mismatches, git file
     changes (across `code.files`, `code.tests`, and `code.docs`), and any items where drift could not be
     checked (for example, shallow clones or unavailable `git`).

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
   requires an `audit` object (`ref` and `date`), and only `audited` aspects may hold `rsprox-full`.
2. **Allowlist world-mode qualification and targetMode binding.** `qualifiesForTargetMode: true` is validated
   against a strict allowlist per `targetMode` (`normal`, `leagues`, `deadman`, `pvp`, `f2p`; `other` never
   qualifies for `rsprox-partial`/`rsprox-full`). An aspect's `targetMode` must match `item.targetMode` unless
   it is a documented `leagues` variant (such as an Echo boss), and cross-mode variant aspects are reported
   separately from the main-mode scorecard so temporary-world captures never inflate main-game RSProx parity.
3. **Both RSProx capture date and OSRS Wiki `Changes` date are tracked.** Page-level
   `wiki.latestChangeDate` is a conservative heuristic for `sources.md`'s rule ("no later update listed
   on the Wiki changed that behaviour"): `rsprox-full` requires either a qualifying `captureDate >=
   wiki.latestChangeDate` or an explicit aspect-level `wikiChangeReviewed` record (`reviewedDate >=
   latestChangeDate`, `reason`) confirming the update did not change that aspect. Captures with
   `captureDate: null` are flagged as stale-suspect in `--report`.
4. **No raw transcripts, local paths, or private chat links.** The validator rejects raw transcript lines,
   `rsprox_transcripts/` paths, Windows drive paths (`C:\` or `C:/`), `/Users/`, `/home/`, `file:///`,
   `~/`, UNC paths, and private Discord links (`discord.com/channels/`, `discordapp.com`, `cdn.discordapp.com`,
   `media.discordapp.net`). Reference public `rsprox.net` ids, repo local capture ids
   (`243/930108`, `local 20261210T011657`, or `unnumbered-local:<slug>` when a doc cites a live capture without
   an id), or sanitized repo docs/excerpts.
5. **Every referenced file must exist as a regular file with exact case.** All paths in `code.files`,
   `code.tests`, `code.docs`, and repo-relative `excerptRef` values are checked against disk.

## Commands

```bash
# Validate all parity shards, cross-links to osrs-progress.json, and anti-false-green rules
node scripts/check-parity-ledger.mjs

# Print the four-bar scorecard and Capture Needed / Capture Ready / Stale queues
node scripts/check-parity-ledger.mjs --report

# Check cache-target and git drift across code.files, code.tests, and code.docs
node scripts/check-parity-ledger.mjs --check-drift

# Combined report + drift check
node scripts/check-parity-ledger.mjs --report --check-drift

# Run the validator test suite
node --test scripts/check-parity-ledger.test.cjs
```

## Rollout plan (if the maintainer approves)

- **Phase 1 (this PR):** Schema (`docs/parity/schema.json`), plan (`docs/parity/README.md`),
  dependency-free validator and tests (`scripts/check-parity-ledger.mjs`,
  `scripts/check-parity-ledger.test.cjs`), one complete category shard
  ([`features/raids.json`](https://github.com/RSPSApp/tsps/blob/main/docs/parity/features/raids.json) —
  all 4 raids), and one 6-item pilot shard
  ([`features/bosses.json`](https://github.com/RSPSApp/tsps/blob/main/docs/parity/features/bosses.json)).
  Together the two pilot shards demonstrate `unimplemented`, `unverified`, `wiki-verified`, `rsprox-partial`,
  and `known-divergence` states, Leagues-only filtering, Wiki-update staleness, and player capture requests.
- **Phase 2 (seeding & censuses, separate PRs):**
  - Commit a repeatable seeding/enrichment script that harvests citations from
    `docs/progress/osrs-progress.json`, `docs/*.md`, `docs/audits/`,
    `server/data/definitions/npc-captured-*.json`, and merged PRs as `seeded-from-pr` / `seeded-from-docs`,
    then enriches public availability via `rsprox.net/api/search` and `latestChangeDate` via the OSRS Wiki API.
  - Add the 18 remaining category shards and complete `bosses.json` (`coverageMode: "complete"`), commit
    repeatable entity census scripts (NPCs, items/weapons, locs/examines, interfaces), and formalize
    protocol/engine parity.
- **Phase 3 (workflow integration, maintainer decision):**
  - Optionally add a short pointer in `AGENTS.md` / `server/docs/agents/self-review.md` so content PRs
    update their parity shard alongside `docs/progress/osrs-progress.json`, and wire the generated
    summary JSON into `rsps.app/progress` if desired.
