---
quest: The Fremennik Trials
key: fremennik_trials
status: passed-with-issues
tested: 2026-11-28
tester: agent
model: claude-opus-5-5
commit: 63e095385
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# The Fremennik Trials

A fresh account played every trial, the completion and Rellekka afterwards on branch
feat/quest-the-fremennik-trials: rewards once, relog and the offline save held, and the
post-quest townsfolk greet the player by their Fremennik name. Not proven: the recovery cases in
game (they are in the tests), and one Koschei aid was applied before the player's own hit.
The capture facts are in [docs/fremennik-trials.md](../../fremennik-trials.md).

## Recordings

Public rsprox.com recordings on normal worlds, with the ticks followed.

| Recording | Date | Revision | World | Ticks | Shows |
| --- | --- | --- | --- | --- | --- |
| [b1a6e22d](https://rsprox.com/recordings/b1a6e22da5004b6d9b3c2a097f753da9/?from=467&to=6500#t467) | 2026-12-11 | 243 | 508 | 467-6500 | the whole quest |
| [6cbc3414](https://rsprox.com/recordings/6cbc34148cb44d7a987e99ce44e5965a/?from=0&to=2790#t0) | 2026-12-20 | 243 | 309 | 0-2790 | the Warrior, the Navigator, the Seer and the completion |
| [d6aa7129](https://rsprox.com/recordings/d6aa7129339e41a3ba6b368223e6e24d/?from=3093&to=10320#t3093) | 2026-11-13 | 242 | 442 | 3093-10320 | the whole quest |
| [0a959fc5](https://rsprox.com/recordings/0a959fc5d7d14ef0ba7722f670ff6c0a/?from=0&to=5700#t0) | 2026-11-14 | 242 | 307 | 0-5700 | the Hunter to the completion, all seven votes |
| [04622a96](https://rsprox.com/recordings/04622a96c7e5439f9577155633a1a7e5/?from=0&to=6000#t0) | 2026-12-16 | 243 | 631 | 0-6000 | the Hunter to the completion, all seven votes |
| [1ceb8397](https://rsprox.com/recordings/1ceb8397a7764dd297a20e72773f506b/?from=366&to=4924#t366) | 2026-12-10 | 243 | 538 | 366-4924 | the start, the Bard, the Reveller, the Hunter and the Merchant |
| [8178bcaa](https://rsprox.com/recordings/8178bcaa8c4b4d9f9894032732487ada/?from=0&to=3658#t0) | 2026-10-31 | 241 | 465 | 0-3658 | the Hunter to the completion, from the third vote |
| [c79d4cad](https://rsprox.com/recordings/c79d4cad7c344dcbb4bc5c6080ced07d/?from=11200&to=13535#t11200) | 2026-12-16 | 243 | 501 | 11200-13535 | the start and the council's first talks |
| [b4d3a501](https://rsprox.com/recordings/b4d3a50111464505ba70e40c677fe646/?from=4440&to=6317#t4440) | 2026-11-14 | 242 | 610 | 4440-6317 | the start and the council's first talks |
| [eb72382c](https://rsprox.com/recordings/eb72382c73de48b39bf292f1d31f92a6/?from=8743&to=9202#t8743) | 2026-10-19 | 241 | 359 | 8743-9202 | the start, Olaf, Lalli and Askeladden |

## Findings

- **open** Inga (3946) could not be reached from the street in the run ("I can't reach that!");
  her after-quest talk plays through the runner.
- **fixed** The enchanted lyre's teleports, and its charges at Fossegrimen's altar, after the quest.
- **fixed** The permanent lyre enchantment.
- **open** Not implemented: Miscellania's first-visit varbits; Brundt's Charos rename.
- **fixed** After the quest, Rellekka's NPCs spoke to the player as an outerlander; Olaf sold the
  Music cape from an invented menu; the running journal was ours; the reward's level-ups came under
  the scroll; Mord and Maria refused with the pre-Trials line; Lalli's fleece could be lost to a full
  inventory. Fixed on this branch, with osrsreboxed-db#155 for the missing lines.

## Journal

The Merchant's section names what the last person asked wants. A live recording (rev 241) opens it from the chieftain's map to
Askeladden's money and on the way back; those lines, and the Warrior's "I need to fight Koschei to the death in unarmed combat",
are used as recorded. No recording opens the shopkeeper's tax reduction and the reveller's cocktail: those are Quest Helper's texts
(TheFremennikTrials.java). Quest Helper has no line for the Sailor and Olaf, so theirs is left empty. Ours: the Navigator's line.

Quest Helper's own text for the hunter has no highlight on "hunter", which live has. The recording wins, so after Sigli the helper
only moves on from his dialogue, not from the journal, as on live.

## Runs

### 2026-11-28 · agent · claude-opus-5-5

- **Start:** fresh account; Woodcutting 40, Crafting 40, Fletching 25 and melee levels set, coins,
  tinderbox, knife, axe, raw sharks and food supplied; one `::tele` to Rellekka. An adamant axe was
  added after the start (the supplied rune axe needed 41 Woodcutting).
- **Route:** Bard, Reveller (lost once, then the low-alcohol switch), Hunter (Draugen), the Merchant
  chain forwards and back, Warrior (all four Koschei forms, the pass on the would-be killing hit with
  infhp off), Navigator, Seer (riddle MIND), Brundt. Travel by walking and `travel_to`; every ladder,
  door, portal and trapdoor clicked, and every landing tile equal to the rsprox capture's.
- **Combat aids:** infhp and `set_npc_hitpoints` after the player's hits for the Draugen and forms 2-3;
  in form 1 the hitpoints were lowered before the player's own hit (an aid used too early).
- **Result:** varp 347 0 -> 10; +3 quest points; 2,812.4 XP in each of the ten skills; no item; the
  name Ralton. Repeat talk gave nothing more; relog and the saved row (stage 8) matched.
- **Post-quest:** Brundt, Thorvald, Sigli, Peer, Swensen, Olaf, Askeladden, Manni, Thora, Yrsa,
  Skulgrimen, Sigmund, Lalli, Agnar and Jarvald played their after-quest talks; the Sailor sailed to
  Miscellania and back; Mord and Maria refused until the Isles.
- **Not checked:** the recovery cases in game; the camera reset after the contest (outside the clip);
  overheads and chathead animations visually; the Quest Helper overlay.
