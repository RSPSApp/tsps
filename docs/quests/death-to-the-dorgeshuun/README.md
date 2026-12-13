---
quest: Death to the Dorgeshuun
key: death_to_the_dorgeshuun
status: untested
tested:
tester:
model:
commit:
cache:
start:
travel:
---

# Death to the Dorgeshuun

No native playthrough recorded; natural completion pending.

## Findings

- **fixed (source and test level, not played in game)** Optional Lumbridge tour stops. Fred the Farmer, the
  candle seller and the Al Kharid border guards (npcs 4287, 4288) now play their Wiki transcript pages once
  Zanik follows the player, like Millie, Father Urhney and Gee/Donie; they give no tour progress. Source: the
  Wiki "Death to the Dorgeshuun" transcript (no rsprox capture of the tour was found; a text search for
  "Zanik of the Dorgeshuun" hit only a Land of the Goblins capture). Test:
  `server/tests/dorgeshuun-optional-tour.test.cjs`. The border guard stop is reached by Talk-to on the guard only: its page opens on the player's line ("Can we come through this gate?"), so the live trigger is probably the toll gate, whose click still plays the ordinary toll dialogue here (AlKharidGate.plugin.js); that trigger is inference.
- **open** The Wiki's skill and combat tutor stops (npc ids 3216-3227: crafting, banking, cooking, woodsman,
  smithing apprentice, ranged/magic/melee combat, prayer, mining, fishing) have transcripts but no spawn in this
  world, so they cannot be reached.
- **fixed** The cellar trapdoor landed in the wall beside the ladder; it now lands on the walkable store-room tile (2568, 5185). A second Zanik stood in the cellar once the follower took over (NPC 4507 resolves through varbit 2264, now cleared after the start stage). Both wall cracks (15731 at 2569, 5190/5194) and the four lock-pick doors (15759, 23 Thieving; Open says "The door is locked.") cross to the far side of their wall edge. [Quick guide](https://oldschool.runescape.wiki/w/Death_to_the_Dorgeshuun/Quick_guide). Fixed in #3796.
- **fixed (source and test level, not played in game in this pass)** The goblin tour stop now fires by walking into the
  goblin field east of Lumbridge, as the Quick guide says ("Walk near a goblin. Zanik will talk to one"); the
  owner-only talkable goblin (11338) placed beside the player is gone. Source: Wiki Quick guide and the
  `a-tour-of-lumbridge-walking-near-the-goblins-in-the-forest` transcript. Test: `qh728-q018`.
- **fixed (source and test level, not played in game in this pass)** Zanik is brought back when the engine drops her
  follow on a plane change or a long teleport; the per-tick leash leaves another follower in varp 447 alone and does
  not drag her into an instance. Test: `qh728-q018`.
- **fixed (source and test level, not played in game)** The H.A.M. storerooms after the snipe. From the quest's
  internal stage 6 (Ours: the stage after the snipe, as the Wiki's "progressed at least halfway" names no step and the
  transcript puts the storeroom guards' dialogue after the capture) Pick-lock on the hidden trapdoor opens it for a
  player with 23 Thieving every time, with only "You pick the lock on the trapdoor." and a crouch, and a separate
  Climb-down takes them down, as a 2023 video shows (https://www.youtube.com/watch?v=m8FpSbzquxo at 1:20-1:23).
  Bandit-HaxUnit's local rsprox recording 1000109 (revision 225) times it: the crouch (`human_openchest`) on the
  click, then a tick later the line as a game message, sound 2402 and the open trapdoor, with no XP (ticks 81-82);
  Climb-down moves the player with no line (tick 86). Ours: the sure pick, as the one recorded pick succeeds and no
  source gives this trapdoor's chance. Open sends one game message, "You try to open the trap door.<br>This trapdoor
  seems totally locked.", with sound 2402, on the tick after the player arrives (1000109, tick 76). The trapdoor is
  the cache multiloc shown per player through varbit 2270: 1 once found (captured at 1 for completed players), 2 open
  for the player who picked it until they climb down (Ours: a login shows it shut).
  The ladder (15747) climbs back up beside it with the hideout
  ladder's captured line, and the cracks work after the snipe too: "You squeeze through." on the click and across a
  tick later with the cache's `dttd_player_through_crack` (2023 video at 2:46). The five guards (4522-4526) are
  pickpocketed at 20 Thieving for the Wiki's table with its four keys, with the videos' lines ("You pick the HAM
  guard's pocket.", "You steal a bronze key!"). Each patrols its own corridor from its spawn tile, a tile a tick and
  five ticks on each end tile (2021 video at 1:48-10:36). A patrolling guard warns ("Hey! Get away from that door!")
  and attacks a player who tries a door in its line of sight (2021 video at 1:54); the engine's leash holds (a guard
  lets go of a player more than eight tiles from its spawn), so a guard that sees a try that far from its spawn warns,
  targets the player a tick, then walks home and the pick goes through, and no guard can hold the south-east room's
  door (the 2021 video's warnings without an attack at 3:39.7 and 5:35.0 may be this: a frame reading puts them at
  that door); a guard attacks a player who talks
  to it without the full H.A.M. robes (with them it sends the player away with the transcript's lines and attacks on
  "Make me!", as older Wiki revisions say; a calm guard, or one already fighting someone else, plays those lines and
  does not attack the talker, one already fighting the talker says nothing and one in its death answers no Talk-to:
  Ours). A guard a player failed to pickpocket finishes its round to its spawn tile and stands there calm, as the Wiki
  says and a 2026 video shows (https://www.youtube.com/watch?v=DV69LjVXl60 at 27:45-27:51), until it respawns or a
  Talk-to's dialogue ends (RuneNation, 2016:
  https://runenation.org/runescapeguides/osrs/osrs-merchanting/683-ironman-deadman-mode-osrs-old-school-money-making-guide-death-to-dorgeshuun). A guard that fights stops patrolling and walks back onto its round afterwards (Ours: no source
  shows it). The doors are picked with the Wiki's level, XP and chart and the videos' lines and five-tick pick
  (`LockedDoors.Thieving.js`) and the keys open the small chests (`docs/key-chests.md`). During the snipe each player
  has their own copy of the storerooms with the quest's guards (4516-4520), which stand still, and Zanik, so the
  shared guards are no longer shot or counted. Sources: as cited above. Test:
  `server/tests/ham-storeroom.test.cjs`, `qh728-q018`.
- **fixed (source and test level, not played in game)** A logout during the listen-at chat left the quest at internal
  stage 6 with no way on: the chat's end, which moves the player to the jail, does nothing for a logged-out player. A
  login at internal stage 6 now does that move and the step to stage 7. Test: `qh728-q018`.
- **fixed (source and test level, not played in game)** The storeroom guards' patrols: the guards wandered about their
  spawn tiles. A guard turns one tile short of an end tile another guard or a player stands on (Ours: two corners are
  end tiles of two rounds), and turns back at once from a tile mid-round another NPC holds (Ours: a fight there would
  otherwise hold it); a guard walking back onto its round or home walks through other guards (Ours: in the one-tile
  corridors no route leads around another guard), and a guard that steps off a tile another guard still stands on
  raises that guard's NPC flag again (Ours: a guard keeps its tile shut while it stands there, so a stack with another
  guard does not leave it open to others; a player crossing that guard lowers its flag as the engine does everywhere),
  but not for a guard fighting beside its target, which stays open as the engine's captured rule leaves any NPC idle
  beside its target (`docs/entity-collision.md`, "Stacking"). Bandit-HaxUnit's local rsprox recording 1000109
  (revision 225, ticks 86-132) shows 4522 and 4524 standing on their spawn tiles for 46 ticks beside a player; any
  player's failed pickpocket stops a guard and sends it back to its start position (Wiki: H.A.M. Storerooms, revision
  15302533), as the 2026 video's commentary also says (at 26:58), so the recording fits stopped guards, and no source
  names another condition for a patrol. Not covered: the 2026 video's shorter stands
  (three or four ticks) and a guard that waits outside a crack after the player escapes through it (2021 video at 2:05). Test: `server/tests/ham-storeroom.test.cjs`.
- **verified** Mistag's "Can you show me the way out of the mines?" already lands at the recorded tunnel tile
  3235,9610, with no object on it. The pre-guide-routing handler sent the same dialogue to the Lumbridge Castle
  surface at 3209,3214, the old wrong jump; the guide routing (`DorgeshuunGuides.plugin.js`) replaced it.

## Runs

No run yet. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q018); PRs: [#1108](https://github.com/RSPSApp/tsps/pull/1108).
