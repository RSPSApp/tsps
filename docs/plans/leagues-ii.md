# Leagues II (Trailblazer League, 2020) plan

Server league type 2 exists (name, colours, screens, start levels). No task, relic or area catalog yet.
Source: offline wiki (`wiki.db`), pages `Trailblazer League (2020)`, `/Tasks/<region>`, `/Relics`, `/Areas/<region>`.
Live wiki only if offline lacks it.

## Counts (offline wiki, parsed 2026-12-02)
- Task rows: 1020 across 11 pages (General 332, Clues 57, Asgarnia 66, Fremennik Provinces 73, Kandarin 81,
  Karamja 49, Kharidian Desert 77, Misthalin 79, Morytania 73, Tirannwn 59, Wilderness 74).
  Earlier 963 came from a line-only parse; the whole-page parse (multi-line rows) gives 1020. Clues rows use the "Global" area.
- Tiers (whole-page parse, multi-line rows included): Easy 208, Medium 268, Hard 246, Elite 267, Master 31 = 1020.

## Pieces (one PR each, in order)
1. Parse task rows into a catalog file (`docs/plans/league2-wiki-tasks.raw.json` is the raw parse). Check Clues and
   the 1017 vs 963 gap. No server change.
2. Generator: add league type 2 to `server/scripts/generate-league-tasks.ts` (offline source, not the live page).
   Output `league-tasks.json` entry `"2"`. Tests: catalog shape, counts per tier.
3. Points and tiers: wiki tier points for this league (check the tier headers) into `league-tasks.json`.
4. Areas: map each region page to the client area enum (3412) ids.
5. Triggers: overlay `league-task-triggers.json` league `"2"`, by existing event kinds first, rsprox per task.
6. Relics: `/Relics` tiers (0/500/2000/4000/7500/15000 points), reuse leaguerelics units where Trailblazer Reloaded
   has the same relic.
7. Areas unlock (`/Areas/<region>`), like Leagues I area map.
8. Interfaces: task list and relic list for type 2.
9. Verify in client (headless) per AGENTS.md worktree rules.

Rules: no rsprox for Leagues II. Use the wiki, and say so in each PR body. Don't touch main ports; use worktree slots.
