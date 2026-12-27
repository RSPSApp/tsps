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

Public rsprox.com recordings of the quest after that update, all on normal worlds in revision 243, checked against the
plugin tick by tick; a tick below is given with the first eight letters of its recording:

| Recording | What it has |
| --- | --- |
| 2f5a28894bd54e37a3d1778795f5e321, 2b82125644cd40f6a8c1c3f1f4a25beb | the whole quest |
| 856ff56a65f94e8398560e9fd974f94e, 6d7bb68cf2d04622b12402561fe85261 | the polishing and the end |
| ffc012360e5f4448b061a0bc83a72ef8, 9b261fadf99243998a5fdf87eefecd38, 66fe4088bd8142a8b1b607dc7731aa85 | the start |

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
  empty pot, a tick later the next bone. No Cooking experience. The first animation comes two ticks after the last step
  up to the fire (856ff56a t1171-t1173, 6d7bb68c t18948-t18950), and at once for a player already there (2f5a2889 t1543,
  2b821256 t1693): live's arrive delay (`ArriveDelay.js`).
- **Not sent.** varp 716 gains bit 2 as the bones are handed in (2f5a2889 t1593, 2b821256 t1749, 856ff56a t1241, 6d7bb68c
  t19049). The cache names no varbit there and nothing in the client is known to read it.
- **Completion** (I t1451): 1 Quest Point, 500 Cooking and 500 Prayer XP, jingle 152. Closing the scroll goes straight on to his offer
  of quest II (I t1455).
- **Drops.** The bones always drop while their quest wants them (`npc-drops.json`, `npc-drops:quest-item`). Quest I's lie
  there for their killer alone, with no public time, for 200 ticks (2f5a2889 t608-t966, 2b821256 t646-t1117, 9b261fad
  t11264, 66fe4088 t9948). Quest II's keep the server's ordinary drop: 200 ticks, with 100 as its private time. Nobody else
  sees those either, since an untradeable drop is never shown to others. None of these recordings shows one fall.
- **The sack.** Each of its lines has head 1266 with animation -1, no movement (2b821256 t435-t536, t1787; 2f5a2889 t1624;
  ffc01236 t5465-t5504; 9b261fad t11072-t11115).
- **Fortunato.** His shop opens on the tick that "Aaaah... say no more, friend. I have some in specially." is continued
  (2f5a2889 t1234, 2b821256 t1386, 856ff56a t347, 9b261fad t11973, 66fe4088 t10659), and on that of "Yes please."
  (0dfe66b7 t7779, revision 242). Before and after the quest it opens on the continue too, as the Wiki's page leads to it.

## Not in either recording

Ours, or the Wiki's, until a recording shows them: the answer to "Could you remind me how to polish bones?"; quest I's
lines after handing in some of the bones; polishing on a range (animates as cooking on one does); a full inventory while
polishing (the pot drops to the floor); a start left before "Bye!" (varp 714 goes to 2 on the next talk); quest I's Wish-list (laid out as quest II's); the finished journal; Fortunato
before and after the quest (the Wiki's transcript). A potted bone's Empty option is not implemented.

## Taken out of a talk

Ours: no public recording shows it. A talk of either quest, Fortunato's before and after quest I, and Bone Voyage's with the
Odd Old Man end for a player who is moved away, dies, is leaving with a teleport or is on a forced move: the line, box or
menu still open closes by the next tick and goes on to nothing, and quest II's offer after the scroll doesn't come
(`Hold.RagAndBoneMan.js`). Each talk has a chatbox owner of its own. A box or menu of something else that has come over one
ends it, stays, and closes or answers on its own continue. So does a window: the bank or another main modal, a creation menu
or other chatbox modal, or a prompt for an amount or a name; with one up, quest II's offer doesn't come either. The pour menu
pours nothing in the same cases, or once anything else has its place, another menu of the same interface included. Bones
handed in by then are in, and the next talk ends the quest.

Pouring vinegar, adding bones and polishing, with the wait before it, end for a walk, any other action, a teleport, a forced
move, or a window, box or prompt that opens. That is ours too: every recording of them stands still to the end (856ff56a
t839-t850, 6d7bb68c t18644-t18651).

## Findings

None recorded.

## Runs

No in-game run of the recorded version yet; `server/tests/rag-and-bone-man.test.cjs` plays the recorded conversations,
polishing, hand-ins and rewards of both quests through the loaded plugins. Tracked in issues
[#728](https://github.com/RSPSApp/tsps/issues/728) (q091) and [#8584](https://github.com/RSPSApp/tsps/issues/8584).
