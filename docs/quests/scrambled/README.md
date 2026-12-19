---
quest: Scrambled!
key: scrambled
status: passed-with-issues
tested: 2026-12-01
tester: agent
model: claude-sonnet-5-5
commit: bc324e9c6
cache: osrs-241_2026-10-20
start: fresh
travel: travel_to
---

# Scrambled!

A fresh account played the quest from Alan to the completion scroll, the post-quest talks, the
pet egg and a relog. All three cutscenes and the egg jigsaw were recorded through the headless
client. Four notes below are open.

## Findings

Newest first.

- **fixed** (#8550) The hammer, saw and second plank were laid owner-only for 300 ticks, only when the
  stage changed between 8 and 17, so a player who walked to the blacksmith later found no saw at
  1212,3093. Captures 3072 (tick 452, before the quest starts) and 1106 (ticks 4485-4935) send the
  saw, the hammer (1207,3108) and both planks (1235,3074 and 1238,3076) on every zone load, to
  everyone: the importer (`server/scripts/import-osrs-ground-spawns.mjs`) no longer lists them as the
  plugin's, so the Wiki rows are imported like their neighbours, with the 100-tick infobox respawn. The
  damaged axe's Inspect had no handler; it now shows the Wiki transcript's "The axe is damaged and
  needs repairing on a whetstone." as an item box like the repaired axe's Wield refusal (no capture
  inspects the axe, so the box form is inferred). Covered by tests only, not replayed in game.
- **fixed** (#8253) "Take the nails." on the workbench gave nothing: the cart's nail helper had the
  same function name and replaced the workbench's. It gives the 20 iron nails again.
- **fixed** (#8253) The egg jigsaw locked a piece on any trigger, and the client sends one for a
  click on Rotate as well as a drop, so clicking a piece placed it. A piece now locks only upright
  and within 10 px of its spot on each axis: recordings 3072 and 1106 lock all 52 of their pieces at
  angle 0 and at most 10 px off, and leave drops 11 px off, and turned pieces, where they lie.
- **fixed** (#8253) In the ending a running player overtook Alan on the way back to the steps and
  blocked him a tile short; he posed and fell from there, with the player below him facing back up.
  He now leads, and the player follows a tick behind at walking pace, as in recording 3072 (ticks
  3146-3149). He poses a tick after his last step, faced down the steps, because his new type
  re-adds him.
- **open** Asked directly (no citizen first), King lacks the recorded greeting, the "Nothing,
  thanks." reply and her recorded wording. The words are generated data: the correction is in
  the dialogue dumper and still has to be imported.
- The jaguar warning follows the recording ("one of the eggs", rsprox 3072 tick 1548), not the Wiki
  transcript's "its eggs".
- **open** Not backed by a capture or the Wiki: what the pre-quest egg on the wall says, the
  workbench after its nails are taken, a second search of an egg pile, how far a guardian
  follows, and the "Empty" messages for damiana water and tea.
- **open** The jigsaw was solved with the client's piece-placed trigger sent directly, not by
  dragging pieces.
- **fixed** The world spawned Alan and the three helpers as their silent cutscene forms, and the
  plugin added owner-only copies on top. They are now the cache's varbit NPCs (14474, 14478-14486,
  14497-14502).
- **fixed** The egg-fall started late and ran on timers, and the judging and the ending played
  on the open map with no cast or camera. All three now follow the transcript in a copy of the
  temple, with the recorded cameras and actors.
- **fixed** Stage 19 is the first egg set up, not the second; the helpers' varbits now pass through
  their asked, agreed and done values, so the whetstone and cart offer "Repair" when live does.
- **fixed** Repairs, damiana, hand-overs and egg guardians were instant or silent. They now take
  the recorded ticks, animations, sounds, boxes and fades; guardians point themselves out.
- **fixed** A hand-over (axe, tea, egg, cart planks) saved its state a few ticks after taking the item,
  so a logout or death in the blink lost the item. It is now saved with the item, shown when the
  screen is back (or at once on a death), and followed at login; the cart's nails go with its planks; Alan's bones are laid again at a relog after the ending.
  Covered by tests only, not replayed in game, so the run below predates it.
- **fixed** The egg now changes name, as live: per line (varbit 16771) and over its head.
- **fixed** Alan's bones fall at 1247,3156, the pet egg is taken through its own talk, wields,
  chats, and waits on the wall again when dropped.
- **fixed** The quest's red dragon breathed a grown dragon's 50 damage; the Wiki's max hit is 10.
- **fixed** Completion played the default jingle 238 and drew the real pet egg 30970 instead of
  the scroll's display item. Capture 3072 plays jingle 154 and draws 30972.
- **fixed** The completion chat line colour is now `<col=0ab0ff>` on a transparent chatbox.

## Capture evidence

- RSProx database recording **3072**, revision 231: ticks 536-3203, the whole quest with King
  reached through a farmer.
- Recording **1106**, revision 237: ticks 4587-5757, King asked directly; also the workbench
  nails, bones burial and taking the pet egg.
- Stage ladder (varbit 16758): 2, 4, 6, 8, 10, 12, 14, 16, 18, 19, 20, 22, 24, 26, 28, 30.
- Cache contract: quest DB row 5191, endstate 30.

## Runs

### 2026-12-18 · agent

- **Start:** local server on fix/scrambled-8253, one account set up by account setup at each stage.
- **Route:** at stage 14, Search on the workbench (1210,3112), then "Take the nails."; at stage 24,
  Fix on the egg and the jigsaw's own trigger sent for drops and Rotate clicks; at stage 26, the
  ending with run switched on, with the server's sync views logged each tick.
- **Result:** 20 iron nails. Pieces locked only for the upright drops on their spots. Alan walked
  (1247,3166) to (1247,3162) over four ticks and the player (1246,3167) to (1247,3164) over three,
  starting a tick later. Alan posed on the top step, facing south, and the player ended facing
  south. Run was back on after the scene.
- **Not checked:** the jigsaw by dragging pieces in a client, and the ending in a client.

### 2026-12-01 · agent · claude-sonnet-5-5

- **Start:** fresh account placed at the temple with `::tele`, Children of the Sun completed and
  stats raised with test commands, invulnerable.
- **Route:** every quest step through its normal interaction. Test commands supplied the bowl of
  water, saw, planks and anti-dragon shield. The dragon and jaguar had their hitpoints lowered
  once their fights had started. A server restart and several relogs happened along the way.
  Two cutscene recordings were cut short and replayed by talking to a helper again.
- **Result:** varbit 16758 reached 30; 2 quest points with Children of the Sun's; 5,000
  Construction, Cooking and Smithing XP; Alan's bones buried; the pet egg taken, dropped and back
  on the wall; post-quest talks with Acatzin, Kauayotl, King and the blacksmith; state kept over
  a relog.
- **Code run:** on main e6966ec8a, before the branch moved onto aa6b30332 (another quest). The egg's
  chathead was limited to Alan's talk and an unused helper removed afterwards; both are covered by
  tests only.
- **Not checked:** the "I've got something else to do first" and refusal branches in game, a full
  bag at the egg piles, dying to a guardian, and the cart without its tools.
