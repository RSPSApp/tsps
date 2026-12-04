# Leagues II (Trailblazer League, 2020) plan

Server league type 2 exists (name, colours, screens, start levels). No task, relic or area catalog yet.
Source: offline wiki (`wiki.db`), pages `Trailblazer League (2020)`, `/Tasks/<region>`, `/Relics`, `/Areas/<region>`.
Live wiki only if offline lacks it.

## Counts (offline wiki, 2026-12-02)
- 963 tasks, 115,770 points: Easy 202, Medium 254, Hard 223, Elite 253, Master 31 (the `/Tasks` summary table).
- Ten pages: General 332, Asgarnia 66, Fremennik Provinces 73, Kandarin 81, Karamja 49, Kharidian Desert 77,
  Misthalin 79, Morytania 73, Tirannwn 59, Wilderness 74. `/Tasks/Clues` repeats General's 57 clue tasks; skip it.

## Pieces (one PR each, in order)
1. (done, #7166) Parse task rows (`server/scripts/generate-league2-tasks.mjs`, offline mirror). No server change.
2. (done) Generator: add league type 2 to `server/scripts/generate-league-tasks.ts`, taking its rows from step 1's
   `parsePages` (these rows carry no task id or region, unlike the other leagues').
   Output `league-tasks.json` entry `"2"`. Tests: catalog shape, counts per tier.
3. (done with 2) Points and tiers: wiki tier points for this league (check the tier headers) into `league-tasks.json`.
4. (done with 7) Areas: map each region page to the client area enum (3412) ids.
5. Triggers: overlay `league-task-triggers.json` league `"2"`, by existing event kinds first, rsprox per task.
6. (catalog done; effects partial) Relics: `/Relics` tiers (0/500/2000/4000/7500/15000 points), reuse leaguerelics units where Trailblazer Reloaded
   has the same relic.
7. (done, map only; per-area automatic quest completions and the Brimhaven starter house not done) Areas unlock: `league-areas.json` `"2"` = the nine areas of the Wiki's Areas page (Misthalin + Karamja free, picks at 60/140/300), on Trailblazer Reloaded's squares less Kourend. Region-page polygon refinements (Fossil Island, Zanaris, barriers) not done.
8. Interfaces: task list and relic list for type 2.
9. Verify in client (headless) per AGENTS.md worktree rules.

Rules: no rsprox for Leagues II. Use the wiki, and say so in each PR body. Don't touch main ports; use worktree slots.

Step 6 as built: `league-relics.json` entry `"2"` (six tiers, 0/500/2000/4000/7500/15000, 17 relics, Reloaded's closest icons). Endless Harvest, Production Master and Fairy's Flight reuse the later leagues' effects (their `league` lists gained 2; Production Master has its own 2020 activity list `leagueBatch["2"]` and Fairy's Flight no longer completes Tree Gnome Village for 2020, the Kandarin unlock does); the other 14 are listed with a `_note` and no effect yet. `leagues.json` type 2 gained the passives (2x/3x drops at tiers 3/5, run energy); `league-boosted-drops.json` rows now carry explicit `leagues` and `2` is on the sources of the nine Trailblazer 2020 Areas/<region>/Notable drops pages only.
Step 2 as built: `generate-league2-tasks.mjs <wiki.db> <out.json> <dir>/trailblazer-league.wikitext` writes one `{{LeagueTaskRow|..|id=|tier=|region=}}` line per task (regions renamed to the other leagues' spellings); `yarn generate:league-tasks --from <dir>` then reads it as league type 2 like the other leagues' pages (the rest of `<dir>` as before; any page the mirror has can be copied from `wiki.db`). 670 of the 963 tasks got a derived trigger, area from their region and a rule category.
Tier 3 combat relics (Quick Shot, Fluid Strikes, Double Cast) are `Trailblazer2020.LeagueRelics.js`.
