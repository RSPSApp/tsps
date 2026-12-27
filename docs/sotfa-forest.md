# Sotfa Forest (The Blood Moon Rises, "Over the river and through the woods")

Work log and evidence for #8586. Source: public rsprox recording 4288 (rev 239), ticks
19508-21153; the Wiki's changes of 8 July 2026 win where noted in the issue. All coordinates
are the **static map** (the forest is a normal region at x 2900-3045, y 7815-7930, not a
dynamic instance), and every section is entered by a teleport, so a section is a fixed tile.

`myq6` (15464) 94 -> 96 ends the section. `in_sotfa_forest_instance` (15604) = 1 from the arrival
through the ambush, back to 0 as the hideout loads (tick 21573, with `in_sugadinti_hideout_instance` 1).
The player's "Ivan?" and "Veliaf?" play after First Blood (shown 19504, continued 19505-19506) and the camp
loads after "Veliaf?" (19508-19510); a chatbox closed before that line still loads the camp. `sotfa_forest_encounter_completed` (15605) is the section counter 0-6.

## Sections

| 15605 | Entry (door loc 61047 "Delve") | Arrival | What is there |
| --- | --- | --- | --- |
| 0 -> 1 | camp door (2951,7821) tick 19592 | (2961,7850) | vyres 16229 at (2958,7856) and 16230 at (2962,7856); two more (16231 at (2958,7856), 16232 at (2962,7856)) are added on the tick the first of the pair dies (19619); pairs swap tiles at (2961,7852) / (2962,7851) |
| 1 -> 2 | (2960,7864) tick 19709 | (2960,7885) | darkwood tree maze; stump 61961 (2960,7890) gives an axe; six odd trees (npc 16239, 2x2) at (2977,7902) (2992,7898) (2984,7913) (2964,7892) (2988,7923) (2960,7922) |
| 2 -> 3 | (2993,7924) tick 20596 | (2904,7916) | maxilla beasts 16233 at (2917,7905) (2907,7915) (2916,7893) |
| 3 -> 4 | cave entrance 61992 (2928,7892) | "You enter the cave..." | |
| 4 -> 5 | cave exit 61995 (2993,7866) | (2913,7835) "You exit the cave..." | 50 spines (item 33790, `sotfa_forest_talon`) on (2908,7837); nylocas 16234 (melee) / 16235 (ranged) arrive at (2902,7846) and (2923,7846-7847) in waves |
| 5 -> 6 | door (2912,7852) tick 20998 | (3032,7912) | blood serpents 16238 at (3040,7914) (3037,7904) (3027,7902); rope swing tree 61950/61949, tree body 61951 (3041,7895) |
| 6 -> 0 | door (3041,7885) tick 21151 | myq6 96, (2991,7828) | the ambush scene (already implemented) |

## Camp (arrival, tick 19510)

Player at (2960,7820), journal 33794 on (2961,7820), resupply shelter 61941 at (2961,7823)
(op1/op2 resupply; the camp is where jerky, restore doses and axes come from). Music "Prey"
unlocks. Search asks "Take some supplies." / "Deposit some items.", Take-supplies opens the shop at
once (19561, 19576) and Deposit opens the deposit box (ours: it was not used in the recording).

## Messages (verbatim)

- Door: "You delve deeper into the forest..." The vyres' door (1 -> 2) and the nylocas' door (5 -> 6) wait
  until every vyre or every nylocas wave is dead (the recorded player cleared each before the door; the Wiki
  has them fought off). Their refusals are ours: "The vyres block your way. You'll have to fight them off
  first." / "The nylocas swarm around you. You'll have to fight them off first."
- Stump: the axe comes back 149 ticks after it is taken (taken 19729, back 19878).
- Swing: `human_ropeswing_long` (751) at 21144, the message a tick later (21145).
- Drops: nothing in the forest drops anything (the Wiki's Vampyre dust from an Ancient feral vyre comes only
  after the quest).
- Stump: "You take an axe from the stump." / "You don't have enough room for the axe."
- Trees: "You cut a deep wedge into the tree, but it doesn't fall. It will need cutting from a different angle." / "The tree has already been chopped from this direction. It now needs cutting from a different angle." / "You manage to cut down the tree." / "You can't climb over this part of the tree as there's something in the way on the other side of it." (a felled tree's stump is climbed: the player is moved three tiles across)
- Tick: "<col=ff3045>You feel something crawl into your inventory..." (full inventory: "You don't have enough inventory space."); drop/op7 "You pluck the tick from your flesh."
- Serpents: "<col=ff3045>The serpent sees you coming and lashes out!</col>" / "You grab the serpent!"; three dead serpents (33791) -> "You fashion a length of rope from the dead serpents." (rope 33792); rope on 61951 "You tie the rope to the tree..." then 61949 "You swing across the gap..." (moves 3040,7898 -> 3040,7890).
- Cave: "You enter the cave..." / "You exit the cave...".
- Rotten diary: "You find a disgusting, mouldy diary buried within the<br>tree as you cut it." (varbit 15606).

## Recorded mechanics (rsprox 4288)

- **Odd trees**: a hit of 6 (tree anim 14277, player parry 4177, all on one tick) the tick after the player ends a tick within a tile of the 2x2 footprint, even if they have moved on by then (20212, 20435), then every 5 ticks while they stay: 19843/48/53, 20121, 20212, 20219, 20435, all from the tree at (2977,7902). Two tiles away is never hit.
- **Ticks**: none in the ~20 cuts before the diary (19982), 14 in the 29 cuts after it (on the cut's own tick), 2 from 3 grabbed serpents (each with the crawl message): modelled as 0.5 a cut or grab after the diary. One more appeared in the bag on the lash at 21061 with no message (plucked 21066) and is not modelled. Bites of 1 every 18 ticks (20750, 20768; 21041, 21059). Unexplained: a tick at 19566 (camp shop) and at 21147 (last door).
- **Serpents**: a Wrangle shows pick-up 827 and settles the next tick; 3 grabs in 5 tries; a lash is the message plus bite anim 14159, then 5 damage the next tick (21034/35, 21061/62).
- **Nylocas waves** (arrival 20845): +12 m W, +16 m E, +20 r E r W, +32 m E r W, +36 r E m W, +56 four m, +68 m r m r, +76 r E, +80 m W, +84 r E, +96 m W (W = x 2902, E = x 2923; y 7846/7847). Each turns from incoming to fighting the next tick. The door was used at 20998, after the last died at 20974.
- **Maxilla beasts**: patrols as recorded; the player was never caught in 4288. `other-submissions/Blood_moon_rises_p2.txt` is caught three times: a running player gets "A nearby maxilla beast hears your quick movements..." (7985, 8134), one walking up to a beast "...hears you moving..." (8961), each in red as the beast charges, then a hit of 39-45 with the beast's attack (14180) and stunned_3cycle (3994) over the player. A runner is thrown three tiles back with knockback_50 (14396; 2907,7916 to 2904,7916 at line 8013); a walker stays put with knockback_30 (14395; line 8975).
- **Dead venator**: each harvest gives 50 spines, the line "You harvest some spines from the dead venator. ..." and synth 2582 (p2 9858-10022).

- **Boxes**: "You don't have enough room for the axe." is a messagebox (19723); the take-axe line (axe 1351, 19729), the diary (33795, text broken after "within the", 19982) and the rope (33792, 21111) are objectboxes with their item.
- **Death** is not in the recording; the Wiki's Vampyrium rule (back at a checkpoint, items kept) is used: the section starts again. It still ends Hardcore status (Wiki, The Blood Moon Rises: "if they die at any point during the quest").

## Tree locs

Dense tree ids come in pairs by facing: 61952/61953 (chopped once) ... 61955/61956/61957 and
61958/61959 (chopped), stump 61957 / 61960; a fresh tree shows a "Chop" op, a wedge swaps it
to its `_chopped` loc with a new rotation, and the second chop from the other side fells it
(`_stump`). The map places them in 2x2 footprints between x 2958-2992, y 7891-7920.

## Still unsettled (not in the recording)

Tree layout after 8 July 2026 (fewer misleading trees); the maxilla hearing range of 6 (3 for a walking player), reach
and 10-tick cooldown are guesses; whether
the other five odd trees swing as the recorded one does; the tick and grab chances (one run);
whether the vyre pair calls the others on death or on a timer that happened to match; the
two unexplained ticks; nylocas waves past one run.

## Plan

One branch, one PR with `Fixes #8586` only when every section plays; a half-built forest would
strand players at the camp. Order: 1 camp and doors (the 15605 counter), 2 vyres, 3 tree maze
and ticks, 4 maxilla cave, 5 spines and nylocas, 6 serpents, rope and swing, 7 hand back to
the ambush. Build each as its own commit with a real-path test.
