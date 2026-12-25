---
quest: Rag and Bone Man I
key: rag_and_bone_man_i
status: untested
tested:
tester:
model:
commit:
cache:
start:
travel:
---

# Rag and Bone Man I

Built from two local revision 243 recordings (world 337), one of the whole of each quest, made after the update of
18 November 2026 that replaced the pot-boiler with a fire and rewrote the conversations. "I t…" and "II t…" are their
ticks. This page also covers what [Rag and Bone Man II](../rag-and-bone-man-ii/README.md) shares with it: the polishing,
the hand-ins, the Wish-list and Fortunato. The plugin is `server/plugins/quests/quests/RagAndBoneManI.Quest.js`, with the
units of both quests in `server/plugins/quests/ragandboneman/`. The words are quest-owned steps in
`Talk.RagAndBoneMan.js`: the Wiki's transcripts (`npc-dialogues.json`) are still those from before the update.

## Variables

| Variable | Value | Set by |
| --- | --- | --- |
| varp 714 rag_quest | 1 | Yes. to "Start the Rag and Bone Man I quest?" (I t314) |
| | 2 | "Bye!" shown (I t329) |
| | 3 | the last bones handed in (I t1441) |
| | 4 | the end of "...Many thanks for your help!", with the scroll (I t1451); it stays 4 through quest II |
| varbit 2044 rag_oom_speach | 1 | help offered (I t292) |
| varbit 2047 rag_wine | 1 | Fortunato asked for vinegar (I t1050) |

## Facts the plugin relies on

- **Hand-ins.** Talking to him or using a polished bone on him gives every polished bone still wanted. The box shows the
  first two by inventory slot, or the one ("You give a bone to the Odd Old Man.").
- **Slots.** What is used is taken first, then the product goes in the first free slot (I t1092, t1110, t1146-t1153; II
  t5123, t5340-t5360). Only the empty jug stays where its jug was.
- **Vinegar** (I t1093-t1110). A jug of vinegar on a pot leaves a pot of vinegar and an empty jug, synth 1737. With more
  than one to fill, skillmulti mode 38 asks how many; one is poured a tick, the first on the choice's tick.
- **Adding bones** (II t5467-t5476). One use adds every raw bone carried, one a tick, the used one first, synth 1741. An
  empty pot answers "You'll need to fill the pot with vinegar first." (I t885).
- **Polishing** (II t5279-t5302). On a fire: animation 897 and synth 2577, three ticks later the polished bone and the
  empty pot, a tick later the next bone. No Cooking experience.
- **Completion** (I t1451): 1 Quest Point, 500 Cooking and 500 Prayer XP, jingle 152. Closing the scroll goes straight on to his offer
  of quest II (I t1455).
- **Drops.** The bones always drop while their quest wants them (`npc-drops.json`, `npc-drops:quest-item`).

## Not in either recording

Ours, or the Wiki's, until a recording shows them: the answer to "Could you remind me how to polish bones?"; quest I's
lines after handing in some of the bones; polishing on a range (animates as cooking on one does); a full inventory while
polishing (the pot drops to the floor); a start left before "Bye!" (varp 714 goes to 2 on the next talk); quest I's Wish-list (laid out as quest II's); the finished journal; Fortunato
before and after the quest (the Wiki's transcript). A potted bone's Empty option is not implemented.

## Findings

None recorded.

## Runs

No in-game run of the recorded version yet; `server/tests/rag-and-bone-man.test.cjs` plays the recorded conversations,
polishing, hand-ins and rewards of both quests through the loaded plugins. Tracked in issues
[#728](https://github.com/RSPSApp/tsps/issues/728) (q091) and [#8584](https://github.com/RSPSApp/tsps/issues/8584).
