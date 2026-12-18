# Proposal: which bot scripts to keep

Status: **proposal for approval. Nothing has been deleted, renamed or changed by this document.**

## How this was counted (and what is verified)

- **Read from the code**: script ids and files (`id:` in each `*Script.plugin.js` and `minigames/*.BotScripts.js`),
  `require` edges between files, solo plans and their `category` (`plans/solo/*.json`), line counts (`wc -l`), which
  tests `require` which script file, which files use the briefing fields (`FIELDS`, `Briefing.Bots.js`).
- **Counted by a text scan, so approximate**: call sites (`.send*(`, `actions.*(`, waits) and "which `PlayerActions` method only
  removed scripts call". The scan matches names, not types; a method with a common name can be mis-attributed. Treat the
  second-round dead-code list as a list to check, not as proven dead.
- **Not done**: no script was run, no test was run for this, and the docs and skill texts were searched for ids but not
  read line by line (so "what the docs would lose" is a judgement from the grep hits and the guide's structure).

## Step 1: Inventory

**The earlier "82 files" is a file count.** `plugins/bots/bot-scripts` holds 87 files, of which:

| What | Files | Lines |
| --- | ---: | ---: |
| Registered scripts (`id:`) | **27** (22 `*Script.plugin.js` files plus 5 in `minigames/`) | |
| PvP engine modules (`pvp/*.js`) | 31 JS + 2 data JSON | ~9,000 |
| Minigame base + routes (`minigames/Minigame`, `data/*`) | 4 | ~480 |
| Skilling steps (`skilling/*.js` + `data/skilling-routines.json`) | 12 + 1 | ~1,950 + 522 |
| Other helpers (`Banking`, `BotState`, `Briefing`, `quests/`, `ge/`, `make/` + `make-methods.json` of 6,487 lines) | 8 | |

There is **no hidden flag on any script** (nothing sets `hidden` on a script; the only hidden thing is the `briefing`
parameter). So all 27 scripts are visible, and there are no "hidden helper scripts"; helpers are plain modules.
Every script has a `<script>_solo` plan (27 solo plans). Also: 13 default plans (`plans/default`), 7 shipped multi-bot plans
(`plans/*.json`: castle-wars, bounty-hunter, last-man-standing, pest-control, soul-wars, wilderness-pvp, varrock-oaks), and
the triggers they use (`castle-wars-waiting`, `bounty-hunter-crater`, `lms-waiting`, `pest-control-landers`,
`soul-wars-waiting`; all `fill-areas`). Total plan files: 47.

Not found at all (so nothing to keep or remove): scripts for **Barbarian Assault, Wintertodt, Duel Arena, Vale Totems,
Teleports and Living World**. Their bot code was removed earlier (tasks #63, #65); the `Living World` text survives only in
`Reads.PlayerSdk.js` comments and `docs/agents/bot-scripts.md`.

| id | file | lines | category (solo plan) | verdict |
| --- | --- | ---: | --- | --- |
| pvp_fighter | PvpFighterScript.plugin.js (+ `pvp/*`) | 128 | combat | **Keep (PvP)** |
| bounty_hunter | minigames/BountyHunter | 217 | minigames | **Keep (PvP/minigame)** |
| last_man_standing | minigames/LastManStanding | 148 | minigames | **Keep (minigame)** |
| castle_wars | minigames/CastleWars | 367 | minigames | **Keep (minigame)** |
| soul_wars | minigames/SoulWars | 265 | minigames | **Keep (minigame)** |
| pest_control | minigames/PestControl | 180 | minigames | **Keep (minigame)** |
| mahogany_homes | MahoganyHomesScript | 216 | minigames | **Keep (minigame category)**, borderline |
| pyramid_plunder | PyramidPlunderScript | 167 | minigames | **Keep (minigame category)**, borderline |
| stress_test | StressTestScript | 54 | tools | **Keep (infrastructure)**: the `--stressTest` server flag (`Bots.plugin.js`) deploys it |
| walk_to | WalkToScript | 32 | world | **Keep (infrastructure)**: the MCP live check "walk", `player-sdk-scripts.test` |
| gather | GatherScript | 74 | skilling | **Keep (infrastructure)**, borderline: the MCP live check "gather", `player-sdk-scripts.test` |
| roam | RoamScript | 57 | world | **Keep (infrastructure)**, borderline: the fixture of 59 uses in `bot-scripts-plans.test` |
| agility | AgilityScript | 104 | skilling | Remove |
| bank_items | BankItemsScript | 47 | skilling | Remove |
| boss | BossScript | 104 | combat | Remove |
| train_combat | CombatScript | 324 | combat | Remove, borderline |
| farming | FarmingScript | 104 | skilling | Remove |
| follow_player | FollowPlayerScript | 125 | world | Remove |
| ge_life | GeLifeScript | 116 | world | Remove |
| hunter | HunterScript | 129 | skilling | Remove |
| make | MakeScript (+ `make/`) | 140 | skilling | Remove |
| nex_teammate | NexTeammateScript | 147 | combat | Remove |
| quest | QuestScript (+ `quests/`, `ge/`) | 118 | quests | Remove |
| sailing | SailingScript | 109 | skilling | Remove, borderline |
| skilling | SkillingScript (+ `skilling/*`) | 56 | skilling | Remove |
| slayer | SlayerScript | 160 | combat | Remove |
| thieving | ThievingScript | 93 | skilling | Remove |

Two things the user's list does not match: there are only **five** minigame scripts of the kind named (Castle Wars,
Soul Wars, Pest Control, Last Man Standing, Bounty Hunter), plus two scripts in the `minigames` plan category that are skilling
minigames (Mahogany Homes, Pyramid Plunder). "Gambling" and "Auto-skill jobs" are not separate scripts any more (auto-skill
is `skilling`).

## Step 3: Dependencies of the removal set

The proposed removal set (15 scripts) is: agility, bank_items, boss, train_combat, farming, follow_player, ge_life, hunter,
make, nex_teammate, quest, sailing, skilling, slayer, thieving.

**Code.** No kept script, no PvP module and no shared module requires any of it, with two exceptions that need a decision:

- `Banking.BotScripts.js` (and through it `ge/Ge.BotScripts.js`) is required by **Mahogany Homes** (kept) and by farming
  (removed). So **Banking and Ge stay** if Mahogany Homes stays. `quests/Quests.BotScripts.js` and `ge` are otherwise only the
  quest script's.
- `Control.Bots.js` imports `listRoutines` from `skilling/Routine.BotScripts.js` (the `routines` control action that feeds
  the `::bots` window and the panel). If `skilling` goes, that action and its UI entry go with it (a small edit, not a break).
- The skilling steps (`skilling/*.js`) are used only by `Routine.BotScripts.js`, which only `SkillingScript` uses.
- **Plans**: 23 plan files reference removed scripts: 15 solo plans, 7 default plans (farming, follow_player, hunter,
  nex_teammate, sailing, skilling, train_combat) and `plans/varrock-oaks.json`. Kept scripts' plans do not reference them.

**Tests.** Whole files that would go: `bot-scripts-boss` (29 lines), `bot-scripts-combat` (131), `bot-scripts-make` (47),
`bot-scripts-quest` (62), `bot-scripts-slayer` (55): 324 lines. Files that need trimming rather than deleting:
- `bot-scripts-skills.test.cjs` (127 lines, 9 tests): keep only the Mahogany Homes test (and `bot-scripts-pyramid-plunder` is
  separate and stays); drop agility, thieving, hunter, farming, nex teammate, sailing.
- `bot-control.test.cjs`: the "skilling routine the bot lacks the level for" test goes; the rest is generic.
- `bot-scripts-plans.test.cjs` (705 lines) uses `roam` 59 times, `skilling` 21, `follow_player` 7, `nex_teammate` 3, `hunter` 2,
  `agility` 1 as fixtures. `roam` stays, so most of it survives; the `skilling`, `follow_player` and `nex_teammate` uses must be
  moved onto `roam` or `walk_to`.
- `bot-scripts-sdk-only.test.cjs` scans every script file; it keeps working and becomes cheaper. It names `skilling`, `make`,
  `hunter` in a few lines to update. **It must keep scanning `bot-scripts/` as a directory, not a list of names**, so the SDK-only
  rule stays enforced for what remains.
- `sailing.test.cjs` (5,713 lines) tests the Sailing *content* and only touches the script in a few lines; it stays.
- `shops-data.test.cjs` requires the slayer script file for one thing; check before removing.
- Goldens (`pvp-golden`) and `player-sdk-surface` fixture (`{}` for scripts) do not mention any removal candidate.

**Docs and skills (searched, not read in full).** `docs/agents/bot-scripts.md` (705 lines), `docs/player-sdk.md` (790) and
`bot-deployment.md` (279) name candidates in examples: gather and quest are the worked examples, `make`, `skilling`, `hunter`,
`slayer`, `agility` appear in tables. `docs/player-sdk.md` has a section on the skilling steps. The two skills (`tsps-bot-scripts-mcp`,
`tsps-bot-script-from-rsprox`) use gather/quest-shaped examples. The `::bots` window lists plan categories `skilling`, `combat`,
`quests`: after the removal `quests` and most of `skilling` are empty (`gather` stays under skilling). `Plans.PlayerSdk.js`
`CATEGORIES` can keep all six names (they are the plan system's, not the scripts').

**Briefing fields.** Of the five fields (`bots`, `owner`, `ownerOnline`, `ownerAt`, `instance`), `owner`, `ownerOnline` and
`ownerAt` are read only by `follow_player` and `nex_teammate` (both removed). They would be unused: remove them from `FIELDS`
and `briefingFor`, which leaves `bots` and `instance`.

**What would be lost as the only live example.**
- `quest`: the only script that plays a quest through dialogue and the quest helper (the pattern the quest testing docs teach).
- `skilling`/`make`: the only data-driven skilling routine pattern.
- `follow_player`/`nex_teammate`: the only scripts that use the `owner*` briefing fields (the "insider knowledge" recipe's example;
  `bot-scripts.md` would need a different example, e.g. the minigames' `instance` field).
- `gather`: stays, so a plain "gather" worked example remains.
- `slayer`: the only script that uses Slayer-master dialogue plus a task read.

**Second round: SDK parts that only removed scripts use.** Not to be removed in this task. From the scan, `PlayerActions`
methods called only by removal candidates (inside `bot-scripts`): `sailTo`, `useItemOnLoc`, `useItemOnItem`, `pickupItem`,
`dropItem`, `getEquipment`, `eatFood`, `castSpell`, `enchantItem`, `activatePrayer`, `deactivateAllPrayers`, `gather`,
`pickpocketNpc`, `burnLogs`, `makeFromMenu`, `fletchLogs`, `craftLeather`, `smithAtAnvil`, `craftJewelry`, `openBank`,
`closeBank`, `depositItem`, `depositAll`, `withdrawItem`, `placeGEOffer`, `collectGE`, `waitForIdle` (27). Called by no script at
all today (already unused by scripts): `openDoor`, `closeInterface`, `skipTutorial`, `unequipItem`, `findEquippedItem`,
`attackPlayer`, `castSpellOnPlayer`, `deactivatePrayer`, `chopTree`, `mineRock`, `fish`, `stringAmulet`, `openShop`, `closeShop`,
`buyFromShop`, `sellToShop`, `tradeWith`, `offerTradeItems`, `acceptTrade`, `declineTrade`, `trade`, `serveTrades`, `openGE`,
`searchGE`, `cancelGEOffer`, `collectGEOffer`, `waitForSkillLevel`, `waitForInventoryItem`, `waitForDialogClose` (29). Many of
those are used by tests, the agent MCP's `execute_code` and docs, and are the SDK's general surface for the MCP, so
"unused by scripts" is **not** a reason to delete them. Also only-removed-script users: `planSail` and `SeaRoutes`
(sailing; content tests use them too), the `salvageSites`, `boatAt`, `sailingDock`, `aboard` reads and the quest/diary
reads only if nothing else uses them (`questComplete` is used by `Travel`).

## Step 4: Non-obvious reasons to keep

- **The agent MCP live checks** (gather, walk, dialogue, drop-and-pickup) run through `execute_code` and `bot_plan op run` with
  `gather` and `walk_to`. Dialogue and drop-and-pickup are written ad hoc, not as scripts. So `gather` and `walk_to` are kept.
- **Mahogany Homes** needs `Banking` + `Ge`. Keeping it keeps ~100 lines of helpers.
- **`roam`** is the fixture of the plan engine's tests (59 uses); `stress_test` has a server flag.
- **`combo`** (in `Script.PlayerSdk.js`) is a built-in that runs other scripts by id; its docs example names `gather`,
  `bank_items`, `walk_to`. After the cleanup the example text must change (`bank_items` goes).
- **No PvP or minigame script uses a skilling or utility script** (checked through the `require` edges above: `Minigame.BotScripts`
  requires only `pvp/*`, `BotState`, `Briefing`).

## Step 5: Proposal

**Verdicts:** keep the 12 in the table above; remove the other 15. Borderline, with a recommendation:

| Script | Recommendation | Reason |
| --- | --- | --- |
| `gather` | keep | MCP live check and `player-sdk-scripts.test`; 74 lines |
| `roam` | keep | plan tests' fixture; 57 lines. Replacing it costs more than it saves |
| `mahogany_homes`, `pyramid_plunder` | keep (user to confirm) | in the minigames category; if the user means only the combat minigames, remove them and `Banking`, `Ge` as well (~600 more lines, 2 tests) |
| `train_combat` | remove | 324 lines, combat training is not PvP; `pvp_fighter` covers fighting. The user may want to keep it as the "fighter's fixture" |
| `sailing` | remove | but the Sailing *content*, `sailTo`, `SeaRoutes` stay (content tests) |
| `quest` | remove | but see "only live example" above: the quest-testing doc loses its live script |
| `follow_player` | remove | with the `owner*` briefing fields; if kept, it is the only demonstration of a companion |

**Removal order (safe first):**
1. Scripts with no dependents and no tests: `bank_items`, `ge_life`, `follow_player` (plus `owner*` fields only if `nex_teammate` also goes),
   `agility`, `thieving`, `farming`, `hunter`, `nex_teammate`, `boss` (each with its solo/default plan, and its slice of
   `bot-scripts-skills`/`boss` tests).
2. `slayer`, `make` (+ `make-methods.json`, 6,487 lines), `train_combat` (each its own test file).
3. `quest` (+ `quests/`, and `ge/` only if Mahogany goes too).
4. `skilling` (+ `skilling/*`, `skilling-routines.json`, `plans/varrock-oaks.json`, `Control.listRoutines` and its `::bots` and panel entry).
5. `sailing` last (its content tests reference the script file).
6. Then docs, skills, `FIELDS`, `API.md` regenerate, and the second-round SDK list as a separate decision.

**Effect (from the scan):** 29 JS files (3,796 lines) and 2 data files (7,009 lines, mostly `make-methods.json`) in
`bot-scripts`, 23 plan files (743 lines), 5 test files in whole (324 lines) and parts of 4 more, 3 of 5 briefing fields.
`bot-scripts` goes from 87 files to about 55 (kept: 47 JS + data, plus gather, roam). Registered scripts: 27 → 12 (and 12 solo
plans). `API.md`: unchanged by the removal itself (it documents the SDK, not scripts); it changes only if the second-round
`PlayerActions` methods are removed.

**Effect on the namespace restructure (`read`/`write`/`queries`/`actions`):** doing the cleanup first makes it smaller. By the
same scan the removal set holds about 38 `send*` calls, 122 `actions.*` calls, 52 waits and 361 other `sdk` calls, versus about
44, 32, 11 and 608 in what is kept. So the bot-script call sites to rewrite fall by roughly **a third overall, by about 80% for
`actions.*` calls and by about 75% for waits**, and the tests that exercise those scripts do not have to be rewritten at all.
The SDK-internal and docs call sites (the larger share: ~150 `send*` inside the SDK, ~312 in tests) are not affected much.
**Recommendation: do the cleanup first** (once approved), then the namespace migration.

**Risks and decisions for the user:**
1. Which minigames count: keep Mahogany Homes and Pyramid Plunder (and so `Banking`, `Ge`)?
2. `train_combat`: PvP-adjacent? Removing it leaves no script that trains combat levels before a PvP run.
3. The docs' worked examples and the two skills need new examples after `quest` and `skilling` go (the guide's text changes
   are part of the work, not a risk to behaviour).
4. `::bots` and the panel lose their skilling and quest groups; saved player plans (`plans.json`/`bot-plans.json`) that
   reference a removed script id will fail to load. Needs a decision: drop such plans with a warning, or keep a stub.
5. Tests that enforce the SDK-only rule must keep scanning the directory (they do), and `bot-scripts-surface`/`no-server-hacks`
   fixtures stay `{}`. Nothing in this proposal adds a server read.
6. Not classified with certainty: nothing is unclassifiable, but "second round" attribution is by text scan (see top).

If approved, the cleanup is one commit per removal-order step so each step runs the broad test list.
