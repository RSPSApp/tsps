---
quest: Rag and Bone Man II
key: rag_and_bone_man_ii
status: untested
tested:
tester:
model:
commit:
cache:
start:
travel:
---

# Rag and Bone Man II

Built from the same two local revision 243 recordings as [Rag and Bone Man I](../rag-and-bone-man-i/README.md), whose page
has the polishing, the hand-ins and the evidence notes the two share. "I t…" and "II t…" are their ticks. The plugin is
`server/plugins/quests/quests/RagAndBoneManII.Quest.js`.

## Variables

| Variable | Value | Set by |
| --- | --- | --- |
| varbit 16875 rag_quest_2 (varp 6253) | 1 | Yes. to "Start the Rag and Bone Man II quest?" and the sack's mumble (II t349) |
| | 2 | the end of "...Enjoy!" (II t5697) |
| varbit 16876 rag_quest_2_checked_list | 1 | reading the Wish-list during the quest (II t407) |
| varbits 2048 rag_helmet, 2049 rag_bonesack | 1 | completion (II t5697) |

The client's quest list reads 16875. An earlier version sent varp 714 = 6 instead, so the list never showed this quest
as started or complete.

## Facts the plugin relies on

- **Start.** Only Rag and Bone Man I is needed. Yes starts it; No changes nothing. Below 40 Slayer or 20 Defence (Wiki)
  a box first warns that skill levels are too low to complete it (rsprox 243/923124 tick 1630 and 243/970714 tick 1794, at
  15 and 23 Slayer, as read in review; our recording's player had the levels). Permanent Deadman ignores the Defence level.
- **Hand-ins.** After each he says whether more, one or no bones are left (II t5316, t5392, t5612). The Wish-list opens the
  long scroll with the names handed in struck through (II t5327).
- **Completion** (II t5697): 1 Quest Point, 5,000 Prayer XP, jingle 152, and both the ram skull helm and the bonesack. There is no
  choice of one.
- **Afterwards** he replaces a helm or bonesack that is owned nowhere, and only offers the ones lost (II t5730-t5767).
  Asking about the displays gets "You do not meet all of the requirements to start the Rag and Bone Man III quest."
  Rag and Bone Man III is not implemented.

## Findings

None recorded.

## Runs

No in-game run of the recorded version yet. Tracked in issues [#728](https://github.com/RSPSApp/tsps/issues/728) (q092)
and [#8584](https://github.com/RSPSApp/tsps/issues/8584).
