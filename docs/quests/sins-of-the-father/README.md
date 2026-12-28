---
quest: Sins of the Father
key: sins_of_the_father
status: passed-with-issues
tested: 2026-11-30
tester: agent
model: claude-sonnet-5-5
commit: 37012329a
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# Sins of the Father

The latest run played the quest from start to finish (varbit 7255, 0 to 138) with a web client
watching the cutscenes, after the quest was rebuilt against five complete captures (rsprox.net 102
and 1637, local 100913, 101499 and 1140). It completes and pays out. Two things that run found,
Damien's fires not being drawn and the cast wandering, were fixed after it; see Runs. Open: the
Vyrewatch, door and text findings below.

## Findings

- **fixed** Vyrewatch Sentinels attacked a player wearing the full vyre noble disguise. Now
  (`server/plugins/npcs/VyrewatchSentinels.plugin.js`, Wiki: Vyrewatch Sentinel, Garlic cocktail) they leave one in the
  scented top, legs and shoes alone and never grow tolerant of anyone else; after The Blood Moon Rises they attack
  nobody on sight but a player who carries a garlic cocktail. The Wiki says the cocktail works on the plain vyrewatch
  too; that part is **open**.
- **open** The Rat & Bat's south door (39507) does nothing on Open; the other entrance works. No
  capture uses it.
- **open** Generator (osrsreboxed-db) text: the woods meeting's "formally" (live "formerly"),
  Desmodus' "Clearly." and "facelift" lines, and Castle Drakan's "rememeber" (live "remember").
- **fixed** (2026-11-30) Damien's fires (37996) and the big fire (37995) could be hovered but were
  not drawn in the manor copy. A loc the server added to an upper-floor bridge tile went only onto
  the demoted tile, which `getSceneLocs` (`client/render/loc/SceneLocs.ts`) skips in favour of the
  replica built before the add. It now draws what was added. Covered by
  `client/tests/scene-bridge-locs.test.ts`.
- **fixed** (2026-11-30) The cast wandered: Veliaf and Ivan walked off during talks. The 18 cast
  spawns that never move in the recordings now have `wanderRadius` 0 in `npc-spawns.json`. The rest
  of the cast moves in them or is never seen, so it keeps its radius and is flagged at spawn
  (`NPC.HELD_WHEN_SPOKEN_TO_FLAG`): it is held from the moment a talk with it opens, the player's own
  lines included. A facing NPC already starts no new wander; the flag also stops a walk under way as
  the talk opens. Covered by
  `server/tests/sins-foundations.test.cjs` and `server/tests/npc-dialogue-hold.test.cjs`.
- **fixed** (2026-11-30) Carl was invisible in the barrel cutscene: he is 16 tiles from the held
  player, past the 15-tile NPC view. Cutscenes now see 32 tiles.
- **fixed** (2026-11-30) Carl's and Vanstrom's shouts reached the chatbox without the speaker
  (message type 116 takes "name|line").
- **fixed** (2026-11-30) Vanstrom healed by each blood blow's roll before Protect from Magic, which
  kept him at or near 750. He heals a third of the damage dealt (Wiki: "a portion"; the captures
  total 104 healed against 328 dealt).
- **fixed** (2026-11-30) Vanstrom's shadow blow drained Attack on every use without limit (99 to 35
  in one attempt). It no longer stacks (102 and 101499 lose 8 and 4 once in a fight).
- **fixed** (2026-11-30) Ivan handed out a new Tome of Experience after all six chapters were read,
  or while one was banked.
- **fixed** (2026-11-30) Every stage (all even values 0-138) is set at the captured moment, with a
  save migration (schema 3). Most writes follow a dialogue line, so a talk shut early resumes.
- **fixed** (2026-11-30) The cutscenes were camera moves on a fixed clock, with no cutscene actors.
  Barrel (Carl walks out), crypt and lab, Haunted Woods, graveyard meeting, mausoleum, laboratory,
  Damien, prison, Castle Drakan, escape and hideout ending now play in map copies with actors, each
  beat on the player's Continue.
- **fixed** (2026-11-30) Owner-only copies of the cast stood beside the world multinpcs. The
  multinpcs are now driven by the quest varbits.
- **fixed** (2026-11-30) Quest-only boat teleports are replaced by the Morytania ferries (from 42;
  Slepe from 80). The Kroy, bloodveld, Damien and Vanstrom fights, Veliaf's item retrieval, the
  Arboretum, weapon crafting, completion scroll and the hideout ending follow the captures. The
  valve menu had never opened (a boolean script argument the packet encoder rejects).
- **fixed** (2026-11-29, [tsps#6068](https://github.com/RSPSApp/tsps/issues/6068)) Ivan's escort was
  one corridor of personal objects in the real Mort Myre: no instance, a vine branch that only
  appeared in some inventory states, and no visible broken bridge. It is now the captured trek
  (`server/plugins/quests/quests/Trek.SinsOfTheFather.js`, below). Covered by
  `server/tests/sins-ivan-trek.test.cjs`.
- **fixed** (2026-11-29, tsps#6068) The barrel and crypt cutscenes moved the camera on a clock, so
  a slow reader watched it move on without the dialogue. Each shot now follows the Continue before
  it.
- **fixed** (2026-11-05) The Tome of Experience published only its saved chapter count in quest
  attributes. Capture 1637 raises `myq5_xp_reward` (varbit 10346) 1-3 for the first three chapters
  and `myq5_bonus_xp_reward` (varbit 14611) 1-3 for the last three (ticks 7398-7424, lines
  135530-135870), with both at 0 after completion. The plugin now sends and restores both varbits.
  Covered by `server/tests/remaining-morytania-parity.test.cjs`.
- **fixed** `myq5_lab_sc_unlocked` (varbit 13719) was published as 1 from stage 58, but capture
  1637 leaves it **0 for the entire run**, including inside and after the laboratory. The send was
  removed from `syncVisuals`; login now leaves the cache default in place. Covered by
  `server/tests/sins-qh-actions.test.cjs`.
- **fixed** (2026-11-19) Damien Leucurte's magical fires were missing: the fight had no fires
  and nothing handled `myq5_damien_fire_small` (loc 37996, "Magical Fire", Stamp-out). Now
  `server/plugins/quests/quests/Fires.SinsOfTheFather.js`. Covered by
  `server/tests/sins-damien-fires.test.cjs` and `server/tests/sins-qh-actions.test.cjs`.

## Ours (not determinable from the captures)

Choices in the code that no capture or source settles. Sections below add more per area.

- An interrupted scene (talk shut for about two ticks, logout, death) returns the player to its
  start, and the usual NPC replays it. A meeting restarts from its greeting, a follow from the
  barrel. Teleports are allowed once a fight starts.
- A failed Carl follow stays at 12; the failure distance is 14 tiles. The church stairs are only a
  way back in once he has been followed.
- Kroy's vial leaves no puddle and weakens damage to him by a quarter.
- The cracked wall refuses before 90 and, during the quest, without the scented disguise worn (the
  requirement is from the Wiki quick guide).
- Scenting changes only the unscented pieces in the pack; spares come from Polmafi's chest.
- Refusals no capture shows: a wrong valve total, the knife for the sickle, a full pack at item
  hand-outs.
- Repeat and side talks no capture shows use the nearest transcript variant; Veliaf at 22-23
  repeats "Meet me at Paterdomus".
- Varbits 10356/10357 are not sent: A Taste of Hope already keeps those two NPCs there.

## Ivan's escort

rsprox captures: 102 and 1637 (rsprox.net) and the user's local 101499 (rev 227, ticks 5486-5806).
All three play the same four events in the same order from the same templates.

- **Follower:** with a pet following, Ivan answers "I'm ready." with "Hmmm, it seems that you have
  a follower. I think it may get lost on this journey..." and stays (102 ticks 1936-1971; Wiki).
- **Setting off** (also "Yes." to a path's "Are you sure you want to continue?"): message box
  "You escort Ivan through the swamp...", fade out; +3 ticks a one-chunk copy of 2048,5040 with
  interface 329 (components 3, 12-14, 18, 19, 21, 25, 29 hidden, component 32 animated); 10-12
  ticks later the event's copy, fade in and its opening line a tick after (the fade in at Burgh de
  Rott is also a tick after the move). The trek's fades run to and from colour 3487788 (script
  948). Varbit 4605 (multiway) is 1 for the trek.
- **Copies** (source tiles, unturned): bog 2080-2103 x 5000-5031; nail beasts 2320-2343 x
  5000-5023; bridge 2080-2103 x 5032-5047; juvinates 2384-2407 x 5000-5023.
- **Bog:** backpack 13872; Cut-vine on 13847 steps the tree to 13850 (seq 3747, synth 2503); two
  short vines say "You need at least three short vines..."; the long vine (seq 3740) used on 38004
  (seq 3739) leaves 38005; Swing-from moves 2093,5013 to 2093,5017 (seq 751, loc anim 497).
- **Nail beasts:** two 9612 and one 9613, attacking on arrival.
- **Bridge:** dead trees 1365 give logs (stump 1352 for 16 ticks); 13834 to 13837, each Inspect
  asking "Attempt to fix the bridge?"; needs an axe wielded or a hammer (seq 3741, synth 1800),
  and says so in the two-item box with a hammer and a bronze axe (102 tick 2187);
  Cross on 13837.
- **Juvinates:** 9614 and 9615. A tick after a hit leaves one at 25% of its hitpoints or less, 0
  included (1637 t2934 to t2935, t2979 to t2980): "The vampyre transforms into a vaporous cloud and
  escapes.", its "Ha, ha, ha, time to disappear and rejuvenate!" in its own chat head (chathap1),
  and mist 4435 (two tiles south and west of it in both recordings), which faces the player, walks a
  step a tick to 2388,5000 from the next tick on over what blocks walkers (t2936 to t2944, t2981 to
  t2989), plays mist_disappear (1262) 9 ticks after it came and leaves a tick after that. Each
  escape counts as one of the event's foes and as a Slayer kill. The Retainer special attack holds
  them as 9616 and 9617, and Guthix balance used on a held one always kills it; that too counts as
  one of the event's foes (docs/vampyre-juveniles.md).
- **Arrival:** 3485,3241 in Burgh de Rott with Ivan at 3486,3241; varbit 7255 goes 36 to 38 on
  arrival and 38 to 40 after "Ivan departs towards the boathouse."
- **Ours:** leaving the trek (a path's Escape and its wording, a teleport, a logout, a death)
  abandons it and Ivan starts it again from Paterdomus; a path refuses while nail beasts or
  juvinates stand; the zombie hands over a bronze axe; no pet can be dropped on the trek; the
  logs-missing message and the "hammer" variant of the repair message; the juvinates' mist lands one
  or two tiles south and west at random, the offsets the roaming vampyres' mist was recorded at, as
  two escapes are too few to rule the others out; the mist's walk keeps its south-west tile out of
  x < 2392 while y > 5001, the smallest rule that gives both recorded walks; Guthix balance always
  kills a held one, as they have no feral or human form. Not added: Ivan taking part in the fights
  or needing food, and Temple Trekking's random events.

## Carl's cutscenes

Ticks are counted from the Continue that starts each beat (captures 102, 1637, local 100913 and
101499, and 1140).

- **Barrel:** after the player's "...He'll need to collect more from his supplier soon.": fade
  out, shot 1 at +4, fade in at +5, Carl's line at +15. After "...all out of Bloody Bracer
  again.": shot 2 at +9, shot 3 at +25, the player's line at +26. After "...see what you're
  hiding...": camera reset at +2, the chase at +3.
- **Crypt:** a church shot before "The dungeon Carl?..."; then the lab (shots at +4 and +5, Kroy
  at +19), +5 and +14 after "Fine." (Vanstrom at +24), +15 after "...require my attention."
  (Kroy at +24), and the camera back +3 after "Yes... We shall...".
- **Ours:** shutting the talk early gives the camera and movement back. The scenes and the follow
  play in copies of the town and the lab (`server/plugins/quests/quests/Slepe.SinsOfTheFather.js`,
  covered by `server/tests/sins-slepe.test.cjs`).

## Damien's magical fires

rsprox captures: the user's local 1000270 (rev 227, ticks 6281-6344), rsprox.net 102 (ticks
3534-3629) and 1637 (ticks 4940-5064).

- **Cast:** Damien (`myq5_damien_combat`, 9564) faces the fire's tile and plays
  `human_castenfeeble` (728); two ticks later `myq5_damien_fire_small` appears there (shape 10,
  any rotation) with `sound_area 2596`. The cast takes one of his 5-tick attack turns.
- **Cadence:** fires at +15/+45 (1000270), +30/+60 (102) and +30/+70/+110 (1637) ticks after he
  turns hostile: 30 or 40 ticks apart. Tiles used: (3717-3722, 3355-3360, 1).
- **Effect:** `Your attacks seem to have reduced effect on Damien.` once per fire, as the
  player's next attack lands; 102 has no message because the player stamped the fire before
  attacking again. Wiki: the fires reduce the damage dealt to him and he becomes "increasingly
  resistant"; he can still be killed with one burning.
- **Stamp-out:** `human_stamp` (794) on arrival, a tick later `sound_area 1446` at the fire and the
  loc is gone (`invisible_type8_nonblocking`). Recorded difference: we remove the loc instead of sending
  `invisible_type8_nonblocking` (1637 ticks 4977, 5013); the tile looks the same.
- **Death:** Damien's removal clears the fires still burning (1000270 tick 6344).
- **Ours:** every sixth attack turn is a cast (30 ticks apart), the first on the sixth (+26 after he
  turns hostile; captures range from +11 to +26); leaving the fight (more than 15 tiles from Damien,
  or off his floor) puts the fires out and the count starts over on return; a free tile of
  (3716-3722, 3355-3360, 1); 20% less player damage per burning fire (no source gives a figure; hits
  with one fire burning averaged about 80% of those without in 1000270).
- **The fight** (`server/plugins/quests/quests/Manor.SinsOfTheFather.js`, covered by
  `server/tests/sins-darkmeyer.test.cjs`) plays in a copy of the manor: magic or ranged every five
  ticks (evenly), one spell in six at Veliaf, poison from 4, and the big fire at (3722, 3357, 1)
  (`myq5_damien_fire_noop` 37994 before the fight, `myq5_damien_fire` 37995 during it; its
  Escape/Quick-escape options were never recorded and do nothing).

## The laboratories' double door

The door from the laboratories to the tunnels south of them (`myq3_lab_door_locked_l`/`_r`, 17911/17912 at
3629-3630,9680), covered by `server/tests/sins-lab-door.test.cjs`. The opening is an entry of
`server/plugins/objects/Doors.plugin.js`; who may open it is `server/plugins/quests/quests/Access.SinsOfTheFather.js`.

- **Open:** the tick after the player reaches it, `inviswall` (38848) stands in both doorway tiles and the open leaves
  (38098/38099) on the tiles north of them, with `door_open` (62), and the player steps across that same tick. Two
  ticks later the door is back, without a sound. The clicked side always gets the `_l_open` leaf and the other one
  `_r_open`. Across to the north the player turns back to face the door on the next tick; to the south they don't turn
  (one northward crossing is recorded, 395 tick 23403). Recordings, all normal worlds with quest varbit 138: rsprox 241/900105 (revision 241) ticks 4008-4016 and
  14947-14950; rsprox.net 395 (231) ticks 23338-23346, 23400-23404 (from the south) and 23423-23426; 1636 (226) ticks
  4990-4996.
- **Damaged:** "The door is damaged and can't be opened." in a messagebox, the tick after the player reaches it:
  rsprox.net 101 (revision 227, Leagues V) ticks 23394-23402, at quest varbit 0. The Wiki (Meiyerditch Laboratories)
  gives the turning point: "Access to the complete laboratory is granted after the player kills the mutated bloodveld",
  which is varbit 64.
- **Ours:** from the south it opens at every stage, so nobody is shut in. No recording is south of it before the quest.
- **Ours:** the damaged text between the quest's start and the bloodveld's death. At stages 60-62 it follows Safalaan
  saying he has fixed the doors; that it stays shut there is the Wiki's, the words are not recorded. The one recorded
  click in that stretch, rsprox.net 102 (revision 227, Leagues V) tick 3093 at stage 60, settles nothing: his
  "Indeed. Let's head in." had already started the scene's fade, and the click got no answer of its own.

## The laboratory's bookshelves

`server/plugins/quests/quests/Lab.SinsOfTheFather.js`, covered by
`server/tests/sins-graveyard-lab.test.cjs`. The laboratory has one shelf with Haemalchemy volume 2
(`myq5_lab_shelf`, 38017) and decoys (`myq5_lab_shelf_fake`, 38018, and `myq5_lab_shelf_fake_2`, 38019).

- **Nothing there:** "You search the bookshelf but find nothing of interest.", with no animation. rsprox 395
  (revision 231, a normal world, quest varbit 138) ticks 23498, 23687 and 23727: one search of each kind.
- **Ours:** the decoys answer the same at every stage, and so does the real shelf outside stages 66-68 and
  while the book is carried. Only searches after the quest are recorded without the book.

## The prison's cell doors

`server/plugins/quests/quests/Darkmeyer.SinsOfTheFather.js`, covered by
`server/tests/sins-darkmeyer.test.cjs`. Lord Jovkai's two cell doors never open. Open walks to the
bars and talks to whoever is behind them, as their own Talk-to does.

- **`myq5_prisoner_door`** (38012 at 3620,3379): the prisoner's six lines (`Prisoner (Darkmeyer)`), with
  chat heads 567, 554, 567, 554, 576 and 588; he turns to the player. rsprox 3052 (revision 231, a normal
  world, quest varbit 138) ticks 7087-7095.
- **`myq5_prisoner_door_2`** (38013 at 3618,3378): Maria's talk while she is held, from "Hello. Is your name
  Gadderanks?". rsprox 1140 (revision 237, Leagues) ticks 21325-21327: the line is on screen before the
  player's own click on Maria takes effect.
- **Ours:** with nobody the player can see behind it (Maria outside stages 96-100, the prisoner after The
  Blood Moon Rises) a door stays shut with "Nothing interesting happens."; the prisoner answers the same
  during the quest as after it. Live turns him a tick after his first line, ours with it.
- **Recorded difference:** at Maria's door live talks from (3619,3378), the tile at the end of the door's wall
  (1140 ticks 21326-21327). The shared wall-door route (`routeWallDoor`, `Doors.plugin.js`) only uses the
  tiles across a door's face, so ours walks on to (3618,3378) first. Not changed here: it covers every wall door.

## The finale

rsprox captures: the user's local 1140 and 101499 (a death in the fight), 102, 1637 and local
100913. `server/plugins/quests/quests/` `Blisterwood`, `Castle`, `Vanstrom`, `Retrieval` and
`Hideout.SinsOfTheFather.js`; covered by `server/tests/sins-finale.test.cjs`.

- **Arboretum:** note on the shelves in an item box (106, 108), the note as a long scroll, valves
  with a message box, the right total weakens the tree (112) and Woodcutting does the chopping.
- **Weapons:** the crate, Lvl-3 Enchant on the ruby sickle, "Craft a blisterwood sickle?" and
  "Create a blisterwood flail?".
- **Castle Drakan:** the walk back with Safalaan (124), the arrival in a copy (128), the fight
  (130), the escape (132, 134) and the Meiyerditch hideout ending (136, 138), each beat on the
  player's Continue.
- **Fight:** only the Blisterwood flail hurts Vanstrom; darkness, blood orb and bloodveld in phase
  one; 200 hitpoints, lightning and attacks that ignore prayer in phase two. A blood blow heals him
  (hitsplat type 6). A death leaves the items with Veliaf for 50,000.
- **Other fights:** deaths to Kroy, the bloodveld and Damien are ordinary deaths with the grave
  outside the instance (Wiki quick guide: "all unprotected items will be moved to a grave outside
  the instance").
- **Ours:** an interrupted part of the finale is replayed by Veliaf at the graveyard ("Let's
  go.": the arrival at 128, the fight at 130, the escape at 132) or, from 134, by whoever is in the
  hideout; the barrier's Escape asks first and leads to the graveyard. Specials come in random order,
  the first after 4-6 attacks and then every 8-11; the heal is a third of the damage dealt; one
  attack in five is a shadow blow draining 1 + 5% Attack, without stacking; the blood orb adds half
  again until he walks into one or phase one ends; the acid pool does 3-6 a tick; each lightning
  wave is 19 random tiles for 20-40; darkness hits whoever is beside him a tick after the shout.
- **Not done:** the bloodveld's acid has no effect beyond its message.

## Runs

### 2026-12-01 · agent · claude-sonnet-5-5 (review changes)

- **Setup:** commit 37012329a, seeded test players, server and agent MCP only (no web client).
- **Seen:** the server boots without errors; Maria and Ron (stage 96) and the hideout Polmafi (60)
  stayed put during their talks; Examine on Veliaf's retrieval screen answers with the examine and
  price lines; the Arboretum door stays shut at 92 while Desmodus speaks and opens at 102 (stage 104).
- **Not isolated in game:** stopping a walk already under way (covered by tests).

### 2026-11-30 · agent · claude-sonnet-5-5 (cast wandering recheck)

- **Setup:** commit dc990f914, fresh test player, stages seeded with commands, server and agent MCP
  only (no web client).
- **Seen:** Slepe's Veliaf (stages 0 and 20) and Ivan (28 and 34) stayed on their spawn tiles for
  about 60 ticks. Maria and Ron (96) did not move for 24 ticks with the player's opening line up, and
  Kael (54) stayed put through a 16-line talk; all three had been wandering before.
- **Existing behaviour:** closing the talk does not set them walking while the player stays beside
  them; they wander again once the player moves away.
- **Not isolated in game:** stopping a walk already under way (covered by
  `server/tests/sins-foundations.test.cjs`).

### 2026-11-30 · agent · claude-sonnet-5-5 (fires recheck)

- **Setup:** second test account seeded to stage 84, after the `SceneLocs.ts` fix.
- **Seen:** the small fires and the big fire are drawn in the manor copy, each with one menu entry per
  option; a Stamp-out by mouse removed its fire. The real manor upper floor and the Lumbridge bridge
  look unchanged.
- **Not checked:** the big fire's Escape and Quick-escape.

### 2026-11-30 · agent · claude-sonnet-5-5

- **Start:** fresh account, placed at Slepe with `::tele` (the only teleport command). Seeded:
  prerequisite quests with `::quest` (Priest in Peril, Nature Spirit, the three Myreque quests, A
  Taste of Hope, Vampyre Slayer), `::master`, rune axe, hammer, knife, abyssal whip, coins, sharks,
  Ivandis flail and Drakan's medallion; later rune armour, more food, chisel, ruby, enchant runes,
  super combat and super restore potions and 50,000 coins for the retrieval fee. Baseline: varbit
  7255 = 0, 13 quest points, all skills 99 (13,034,431 XP).
- **Route:** agent MCP with a headless web client for screenshots; `travel_to`, `walk_to`, ferries,
  Drakan's medallion and one Varrock teleport. `travel_to` stopped at some doors and a canoe station
  and was re-run or walked round.
- **Result:** 0 to 138, stage checked after each step. 2 quest points (15), completion scroll, Tome
  of Experience (dropped at the player's feet as the pack was full), six chapters of Thieving XP
  (13,124,431) with varbits 10346 and 14611 counting 1-3, the medallion's Darkmeyer teleport.
- **Seen on screen:** barrel, crypt and lab, Haunted Woods, Ivan's departure, boat arrival,
  graveyard meeting, tomb lock, mausoleum, laboratory, Damien, prison, Safalaan's return, Castle
  Drakan arrival, fight re-entry, escape and hideout ending. HUD and tabs came back; no leftover
  actors or black screen.
- **Repeat and relog:** Ivan in the hideout gives the post-quest menu; after a relog the stage,
  quest points, XP and tome varbits are unchanged.
- **Recovery:** relog at 12; Carl follow failed on distance and retried; a death on the trek and one
  to Damien (grave outside, retrieved); Damien's confrontation shut early; one death to Vanstrom
  with Veliaf's retrieval (refused without the fee, then paid); a logout during the Vanstrom fight.
  On a second account with seeded stages: an ordinary death to Kroy and the Castle Drakan arrival
  shut early.
- **Combat aids:** developer damage immunity was on for Kroy, the later part of the successful
  Damien fight and the successful Vanstrom fight. The deaths and the earlier attempts took real
  damage.
- **Not checked:** audio; whether Vanstrom is balanced for an unaided kill; Quest Helper (bridge not
  built); the barrier's Escape/Quick-escape, acid-pool damage, an orb bursting on the player, an
  interrupted escape or ending, the pet refusal on the trek, the zombie's axe, full-pack hand-overs
  other than the tome, buying a replacement flail and most repeat side talks.

### 2026-11-29 — Ivan's escort and Carl's cutscenes (tsps#6068)

- **Setup:** developer `::quest` for the prerequisites and the stage (34 at Paterdomus, then 6 at
  the barrel), `::tele` to each start; hammer, rune axe and Blisterwood flail given; stats maxed.
- **Played** through the web client with the agent MCP: Ivan's departure, the travel map, all four
  events with their real clicks and fights, arrival (varbit 7255 = 38) and `travel_to` from there
  to the boathouse; the barrel cutscene with 30 seconds' wait on Carl's line; the chase; the crypt
  cutscene through to Kroy (varbit 7255 = 16).
- **Seeded:** the chase was kept at a safe distance with `::tele`, not walked.
- **Not checked:** the full quest, a relog inside the trek, the zombie's axe in game, audio.

### 2026-11-03 — capture/source audit

- **Capture:** [RSProx 1637](https://rsprox.net/download/1637), revision 226.1, world 367,
  `rsprox-1637.bin` size 1,878,582, SHA-256
  `D8BB6476C210CF18A2592C74F523175B29928D373109C102D3C46EB3E5570181`.
  Start `RunClientScript` at tick 1021, line 14058; stage varbit first set at tick 1023,
  line 14072. Completion message at tick 7330, line 134897. Relied on lines ~14050-134940.
- **Wire:** varbit 7255 `myq5` in varp 2712 bits 0-8. Captured stage sequence:
  `0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 40, 42, 44, 46,
  48, 50, 52, 54, 56, 58, 60, 62, 64, 66, 68, 70, 72, 74, 76, 78, 80, 82, 84, 86, 88, 90, 92,
  94, 96, 98, 100, 102, 104, 106, 108, 110, 112, 114, 116, 118, 120, 122, 124, 126, 128, 130,
  132, 134, 136, 138`.
  The plugin's saved stages are a subset of these milestones; the wire value it sends for each
  named stage matches the capture.
- **Auxiliary bits at completion (capture):** `myq5_xp_reward=3`, all five convinced bits `1`
  (Polmafi `2`), Kroy tables `2/2`, `myq5_trader_sven_met=1`, `myq5_puzzle_completed=1`,
  `myq5_lab_sc_unlocked=0`. Login mirrors the convinced bits, both tables, Trader Sven and the
  puzzle bit; `13719` is deliberately left at 0.
- **Not checked:** a full native playthrough, full-bag tome reclaim, the Carl follow and Ivan
  trek, the Kakurasu door, the Vanstrom fight, cutscene visuals, audio/jingle parity, and the
  secondary `myq5_veliaf_location` / hideout / `myq5_xp_reward` bits (the capture toggles them
  non-monotonically, so no login derivation was added).
- **Quest Helper:** the bridge token/bridge install were not available in this worktree, so the
  helper was not re-run headless. The pinned source (`06da90f982518a093f2fe1c9cfac5547fa7053d3`)
  was checked for the convinced/table varbits only.
