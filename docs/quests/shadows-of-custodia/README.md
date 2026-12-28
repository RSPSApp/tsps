---
quest: Shadows of Custodia
key: shadows_of_custodia
status: passed-with-issues
tested: 2026-12-01
tester: agent
model: claude-sonnet-5-5
commit: 422e53aa7
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# Shadows of Custodia

A headless playthrough on 2026-12-01 ran the quest from the notice board to the completion
message, the rewards, repeat talks and a relog, with the fixes below. Nothing was checked on
screen (fades, the den's rockfalls, item boxes, the boys upstairs).

## Findings

Newest first.

- **fixed** A bank, modal, creation menu or input prompt ends the talk or held scene and stays open.
  Den entry sets busy from the crawl until fade-in. The minimap stays dark through the return trip.
  The two-tick den fade delay during the quest matches 55eb9510 (7337-7343, 7740-7746).
  Other recordings show one or three ticks. All nine den entries close the overlay two ticks after
  fade-in. We also close it on the walks home, where live leaves it mounted.
- **fixed** Destroy uses the chosen slot. A banked scrap or one in a grave still belongs to the player.
  The five scrap heads and Destroy timing have only Leagues evidence (4190, ticks 706-724).
  With no public recording of these interruptions, a lost longbow ends the hand-in silently,
  a full pack gets "You need more inventory space." and mutual death gives no ambush credit.

- **fixed** Every line had the default chat head. The recorded ones now have live's
  (`server/plugins/quests/data/shadows-of-custodia-chatheads.json`); lines no public recording shows
  keep the default.
- **fixed** A talk left by a death, a teleport or a move still advanced the quest at its next
  continue, and another chat over it was replaced. Talks now have an owner and end there.
- **fixed** A click broke into both walks home, the cast and the hammering; the walks and the den entry
  carried on a player who had died or been moved. All of them hold and let go now.
- **fixed** The song of the den and of the town started with the move behind the dark. It starts as
  the screen fades back in now.
- **fixed** A strange creature that died with nobody credited left the fight without an end.
- **fixed** The completion scroll's antler guard has live's zoom and position.
- **open** The generated dialogue still has the Wiki's typos, a hand-in ending missing for a wall
  not yet reinforced, and two jumps that resolve to nothing. The dumper has the fix; the plugin
  answers both the old and the fixed dump until it is imported.
- **open** With the wall not reinforced and the longbows asked for, the parents only ask how it is
  going: the Wiki has no line for that case.
- **fixed** The strange creatures' (`soc_quest_juvenile`, 14706) spore stomp and bleed are now
  played by `server/plugins/npcs/CustodianStalkers.plugin.js` (live rev-242 recording
  `55eb951085de40f1bdfe8a34ded7649e@7854-7856`, capture 4190, and Wiki).
- **fixed** A player already carrying four willow longbows skipped Captain Ariadna's first
  conversation and opened on "I have those bows you asked for!". Her first conversation now plays,
  and its hand-in carries on past the dump's unresolved "below" jump.
- **fixed** The wet fabric scrap's Destroy skipped the quest's lines: the shared destroy prompt
  claimed the click first. It now plays them and asks "You will not be able to reobtain it."
- **fixed** Progress was recorded when a conversation was built rather than when its line showed,
  so walking away from the first line still counted.
- **fixed** Varbit 16654 means the first talk with Captain Ariadna, not the longbow request; the
  parents' "yes, be patient" talk sets 16652, not the talk with the boys; 16650 and 16651 were
  never set.
- **fixed** The return from the den did not set stage 15; only talking to the parents again did.
- **fixed** The Stalker Den is an instance copy on both quest visits, with the captured rockfalls,
  both boys and the captured music, and the real dungeon after completion. Before, anyone could
  enter the real dungeon at any stage.
- **fixed** The quest completed before Captain Ariadna's debrief was read. It now completes after
  her last line, and an interrupted debrief resumes when she is spoken to.
- **fixed** The boys upstairs and the town Antos were visible to everyone before their rescue.
- **fixed** The plank's Inspect with a fishing rod carried now casts, as captured, with the
  five-tick cast; the item boxes and the wall's hammering follow the captures.
- **fixed** The parents' refusal before Ictus now has its repeat talk; the shopkeeper keeps the
  quest's repeat talk; the ladder is blocked by the parents until the boys can be spoken to.

## Capture evidence

Four public recordings show the quest; no other was found on either site by the quest, its people
or its unrecorded lines. They agree on the stage ladder (varbit 16632: 2, 4, 5, 6, 8, 9, 10, 12, 14,
15, 16, 18, 20, 22, 24), and on the chat head, rows and speaker of every
line they share.

- rsprox.com **`55eb951085de40f1bdfe8a34ded7649e`** (revision 242, 2026-11-10), ticks 6744-8089, the
  main reference; older notes call it 106074. It skips the puddle and fishes the plank by Inspect.
- rsprox.com **`ec0ac4a8dcc448f7881f9295ec3c5f49`** (revision 243, 2026-12-21), ticks 12932-14330: the
  same route.
- rsprox.net **3127** (revision 232, 2025-08-13), ticks 294-1026: the puddle, the rod used on the
  plank, the bartender's "No thanks." and the longbows handed in with the wall already done.
- rsprox.net **4190** (revision 238, Leagues VI), from tick 517: corroboration, and the only source for
  the scrap's Inspect and Destroy (ticks 706-724). Also the ladder at stage 16 and the post-quest den
  entry.

## Runs

### 2026-12-01 · agent · claude-sonnet-5-5 (bounded recheck)

- **Scope:** only the bartender's repeat, after the change to how an unresolved dialogue jump is
  told from a resolved one. The full playthrough below ran on b86797b6a and was not repeated.
- **Result:** on the committed dialogue the repeat still gives the pub's own page; on a temporary
  copy of the corrected dump it offers the drink menu and "No thanks." is answered "As you wish.".
  Stage set with `::quest`, placed with `::tele`.

### 2026-12-01 · agent · claude-sonnet-5-5

- **Start:** fresh account, placed in Auburnvale with `::tele`. Setup: `::master`,
  `::quest children_of_the_sun 99`, a fishing rod, 4 maple logs, 4 willow longbows, runes and a
  rune scimitar; the hammer was picked up from its spawn.
- **Route:** `travel_to` between steps, `walk_to` inside the second den instance. Notice board,
  Marcus, bartender, shopkeeper, the parents' refusal, Ictus, Ariadna, parents, wall, puddle,
  plank, parents, den, wall (without and with a hammer), Ariadna, ladder, boys, den, Antos, the
  three creatures, home.
- **Aids:** `::infhp` for the fight and `set_npc_hitpoints` to finish each creature after it was
  fighting. The server was restarted at stage 15 to load a fix; the save carried on from there.
- **Result:** stage 24, quest points +2, Slayer +10,000, Hunter +4,000, Fishing +3,000,
  Construction +3,000. Post-quest Ariadna and Antos, the real den's entry and exit, and a relog
  held.
- **Side checks (checkpoint, second account, `::quest` and `::tele`):** the den refused at stage
  0, entry and exit at stage 10, logout inside returns to the cave mouth, the resumed talk at
  stage 14, the wall without logs, the longbow reminder, the plank without a rod, the rod's world
  spawn, and finishing from stage 22.
- **Not checked:** anything on screen, death in the den, a full inventory at the plank, the
  creatures re-fought after leaving mid-fight.
