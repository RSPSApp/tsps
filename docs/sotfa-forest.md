# Sotfa Forest (The Blood Moon Rises, "Over the river and through the woods")

Work log and evidence for #8586. Source: public rsprox recording 4288 (rev 239), ticks
19508-21153; the Wiki's changes of 8 July 2026 win where noted in the issue. All coordinates
are the **static map** (the forest is a normal region at x 2900-3045, y 7815-7930, not a
dynamic instance), and every section is entered by a teleport, so a section is a fixed tile.

`myq6` (15464) 94 -> 96 ends the section. `in_sotfa_forest_instance` (15604) = 1 from the arrival
until the section ends. `sotfa_forest_encounter_completed` (15605) is the section counter 0-6.

## Sections

| 15605 | Entry (door loc 61047 "Delve") | Arrival | What is there |
| --- | --- | --- | --- |
| 0 -> 1 | camp door (2951,7821) tick 19592 | (2961,7850) | vyres 16229 at (2958,7856) and 16230 at (2962,7856); two more (16231, 16232) join at +25 ticks; pairs swap tiles at (2961,7852) / (2962,7851) |
| 1 -> 2 | (2960,7864) tick 19709 | (2960,7885) | darkwood tree maze; stump 61961 (2960,7890) gives an axe; six spiked trees (npc 16239) at (2977,7902) (2992,7898) (2984,7913) (2964,7892) (2988,7923) (2960,7922) |
| 2 -> 3 | (2993,7924) tick 20596 | (2904,7916) | maxilla beasts 16233 at (2917,7905) (2907,7915) (2916,7893) |
| 3 -> 4 | cave entrance 61992 (2928,7892) | "You enter the cave..." | |
| 4 -> 5 | cave exit 61995 (2993,7866) | (2913,7835) "You exit the cave..." | 50 spines (item 33790, `sotfa_forest_talon`) on (2908,7837); nylocas 16234 (melee) / 16235 (ranged) arrive at (2902,7846) and (2923,7846-7847) in waves |
| 5 -> 6 | door (2912,7852) tick 20998 | (3032,7912) | blood serpents 16238 at (3040,7914) (3037,7904) (3027,7902); rope swing tree 61950/61949, tree body 61951 (3041,7895) |
| 6 -> 0 | door (3041,7885) tick 21151 | myq6 96, (2991,7828) | the ambush scene (already implemented) |

## Camp (arrival, tick 19510)

Player at (2960,7820), journal 33794 on (2961,7820), resupply shelter 61941 at (2961,7823)
(op1/op2 resupply; the camp is where jerky, restore doses and axes come from). Music "Prey"
unlocks.

## Messages (verbatim)

- Door: "You delve deeper into the forest..."
- Stump: "You take an axe from the stump." / "You don't have enough room for the axe."
- Trees: "You cut a deep wedge into the tree, but it doesn't fall. It will need cutting from a different angle." / "The tree has already been chopped from this direction. It now needs cutting from a different angle." / "You manage to cut down the tree." / "You can't climb over this part of the tree as there's something in the way on the other side of it." (a felled tree's stump is climbed: the player is moved three tiles across)
- Tick: "<col=ff3045>You feel something crawl into your inventory..." (full inventory: "You don't have enough inventory space."); drop/op7 "You pluck the tick from your flesh."
- Serpents: "<col=ff3045>The serpent sees you coming and lashes out!</col>" / "You grab the serpent!"; three dead serpents (33791) -> "You fashion a length of rope from the dead serpents." (rope 33792); rope on 61951 "You tie the rope to the tree..." then 61949 "You swing across the gap..." (moves 3040,7898 -> 3040,7890).
- Cave: "You enter the cave..." / "You exit the cave...".
- Rotten diary: "You find a disgusting, mouldy diary buried within the tree as you cut it." (varbit 15606).

## Tree locs

Dense tree ids come in pairs by facing: 61952/61953 (chopped once) ... 61955/61956/61957 and
61958/61959 (chopped), stump 61957 / 61960; a fresh tree shows a "Chop" op, a wedge swaps it
to its `_chopped` loc with a new rotation, and the second chop from the other side fells it
(`_stump`). The map places them in 2x2 footprints between x 2958-2992, y 7891-7920.

## Still unsettled (not in the recording)

Tree layout after 8 July 2026 (fewer misleading trees), maxilla detection range and knock-down
damage (30-50 on the Wiki), the tick's bite interval and damage, the spiked trees' damage,
nylocas wave timing past one run, and where a venator's extra spines come from.

## Plan

One branch, one PR with `Fixes #8586` only when every section plays; a half-built forest would
strand players at the camp. Order: 1 camp and doors (the 15605 counter), 2 vyres, 3 tree maze
and ticks, 4 maxilla cave, 5 spines and nylocas, 6 serpents, rope and swing, 7 hand back to
the ambush. Build each as its own commit with a real-path test.
