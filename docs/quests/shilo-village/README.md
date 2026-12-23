---
quest: Shilo Village
key: shilo_village
status: in-progress
tested: 2026-11-16
tester: agent
model: claude-opus-5-5
commit: 79282990e
cache: osrs-242_2026-11-03
start: checkpoint
travel: manual
---

# Shilo Village

Aligned with the user's whole-quest capture (RSProx capture ShiloVillage, revision 242.1: the village before
the quest, the start at tick 1926, completion at 5257, Trufitus's two post-quest talks at 5788/5794). The
plugin is `server/plugins/quests/quests/ShiloVillage.Quest.js` with its units in
`server/plugins/quests/shilovillage/`; the words are the "Shilo Village", "Mosol Rei", "Trufitus" and "Yanni
Salika" transcript pages, corrected from the same capture in osrsreboxed-db's `capture-sources.json`.

## Stages (varp 116, zombiequeen)

| Value | Set by (capture tick) |
| --- | --- |
| 1 | the continue of Trufitus's "adventuring." line, which also takes the Wampum belt (t1926) |
| 2 | Trufitus's answer to "Erm, I don't know where to look?" (t1935); the mound's Look-at sets nothing |
| 3 | Search on the mound of earth (t2459) |
| 4 | the spade's Dig beside the mound at stage 3 (t2464), or the spade used on it from stage 1 on (see **The dig**) |
| 5 | the continue of the light's object box at the fissure (t2511) |
| 6 | the rope on the fissure (t2547) |
| 7 | down into Ah Za Rhoon (t2566) |
| 8 | out of Ah Za Rhoon by any way, a teleport included (t2885) |
| 9 | the "drop to your feet" box of the crawl into Bervirius' tomb (t3519) |
| 10 | the bone key on the carved doors, a tick after the first line (t4022; varbit 8180 zqdoor_multi 1 -> 2) |
| 11 | through the ancient gate wearing the Beads of the Dead (t4067) |
| 12 | the third bone in the tomb doors (t4592) |
| 14 | Rashiliyia's remains taken from the ground on the dolmen (t4850); 13 is never set |
| 15 | the last continue of Rashiliyia's lines on Bervirius' dolmen (t5257) |
| 16, 17 | Trufitus's first and second talks after the quest (t5788, t5794) |

Varbit 8180 drives the hidden tomb doors (multilocs 34657/34673): 0 jungle plants, 1 carved doors (after the
palm trees' Search, t3972), 2 hillside entrance. The palm trees themselves stay, as live's do.

## Facts the plugin relies on

- **Boxes.** Live shows about ninety of the quest's messages in a message box (229) or an object box (193)
  with the item; the rest are game messages. `Boxes.ShiloVillage.js` lists them as captured, keyed by text.
- **The cart** (multiloc 2216: 28930 "Look-at"/"Search" at 0-14, 28931 "Climb over" from 15). Search from the
  road: the box, one of Mosol's two warnings, the three-option menu, and the climb on the continue of the
  player's line (t678-689, t753-773). The climb is sequence 828 (delay 15) with sounds 4035, 4033 (13), 4034
  (19); a tick later the landing, with one line inbound and two lines outbound (t741-742, t5405-5409).
- **The metal gate** (2259/2260, west-edge walls at x 2875). From outside before the quest, the cold-gate menu:
  Yes is "The gates slowly begin to open...", a step to y 2953, then "Suddenly some Zombies grab you..." with the
  gate open and the player dragged to 2870,2953 (t708-713); No is two lines two ticks apart (t699-701). From
  inside, "The gates open very slowly." (t734). After the quest, a line each way (t5401, t5412). Open is inviswall
  38848 on both leaves with 1573/1574 on x 2874 and sound 71, shut again two ticks later.
- **The inner wooden gate** (2261/2262, east-edge walls at x 2867). "The gate won't open." before the quest
  (t719); after it, "You make your way into/out of Shilo Village." on the crossing tick, inviswall plus
  2263/2264 and sound 67 for two ticks (t5398-5421).
- **The mist** (map_anim 184 delay 3 height 124, area sound 2138): four pulses four ticks apart at one tile with
  "A green thick mist rises from the ground and starts choking you." (t726-738, t4160-4172). The Wiki (Undead
  one) gives the zombie variants' death gas, 2-3 damage within one square.
- **Mosol Rei.** "What danger is there around here?" closes the chat; he shouts overhead and in chat, and undead
  ones (5344/5342) rise at 2883,2952, 2880,2954 and 2880,2951 with a smokepuff (86, sound 1930) and a shout each
  (t830: three, t1100: one). After the quest, Follow and Talk-to's Yes are one box with a fade out, the player on
  2866,2952 two ticks later, and the box again with the fade in (t5392-5397, t5430-5433).
- **The dig** is the spade's Dig option: sequence 831 and sound 1470, the five lines two ticks apart, the fissure
  (2218) on the fifth (t2464-2472). The dug fissure is the mound again 49 ticks later (t2521); a re-dig plays 830
  then 846 with its box (t2539-2543). Before the search, Dig is still the spade's own answer: no public recording.
- **The spade used on the mound** digs it without a search, varp 116 from 1 to 4, in all four normal-world first digs
  on rsprox.com: [be4024c7](https://rsprox.com/recordings/be4024c7792b44e69dfc38272648832b/) t946,
  [c01f812a](https://rsprox.com/recordings/c01f812a6820446b8548e7fba08ddf07/) t4146,
  [0854cee5](https://rsprox.com/recordings/0854cee583594b4780c42e46a87c517e/) t27005 (all revision 243) and
  [491323d8](https://rsprox.com/recordings/491323d8b48845ae80855a6025cdb6b3/) t2832 (242). The same sequence 831, lines
  and fissure, with no sound. A player who walks up digs two ticks after arriving (0854cee5 t27003, 491323d8 t2830),
  with BUSY (12393) set on the dig's tick; one already there digs at once (be4024c7, c01f812a), with BUSY a tick
  later. The sequence ends 10 ticks after the dig's tick and BUSY is cleared at 11.
- **Nazastarool's curse** is two chat lines, split after "furnace!" (be4024c7 t2412, 491323d8 t4851,
  [59a6ff70](https://rsprox.com/recordings/59a6ff70e49b49f29d121f34b536292e/) t5577 and
  [961aabd8](https://rsprox.com/recordings/961aabd82f464a089db149b78f3ab163/) t938, both revision 243).
- **Ah Za Rhoon.** Items come on the Yes branch at the object box; repeat searches have their own lines; the
  gallows' "You search the gallows..." comes three ticks before its box. The tattered scroll opens interface 220
  and the crumpled scroll 222 (messagescroll_handwriting) with the captured lines from line 3 (t2652, t2711).
  Burying Zadimus in the sacred ground: three game messages two ticks apart with 830 and 827, the box, smoke and
  the Spirit of Zadimus (5341) at 2796,3088, and the corpse becoming the bone shard in its slot (t3199-3227).
  Dropping the corpse is the same as burying it in the wrong place (t2763).
- **Cairn Isle's bridge.** The roll comes a tick after crossing x 2779 (all four captured rolls). A fall is "You
  fall!", sound 2493, a walk through the river to 2782,2971 with a splash (68) and sound 1658, then twelve ticks
  later two lines and three hits (t3394-3410), each a tenth of the player's current hitpoints, rounded down: 54 HP
  5,5,5 (t3410), 39 HP 3,3,3 (t3457), 74 HP 7,7,7 (be4024c7 t1478, t2656; f4b5faa8 t2208), and one player at 64 HP
  6,6,6 and at 59 HP 5,5,5 (c01f812a t4769, t5000). The Wiki says floor(HP / 11).
- **Bervirius' tomb.** The crawl's teleport comes on the third box, with 827 on the second (t3513-3519, t5224-5227);
  the dolmen gives each item as its object box shows (t3600-3604); Bervirius' notes open interface 222
  (t3679); the locating crystal asks first and drains a prayer point (t3660-3666).
- **The tomb exit's key.** The tick after the player arrives, the first line and sound 2410; BUSY (12393) a tick later;
  the other lines two and four ticks after the first; outside, BUSY cleared, six ticks after it. The same in all four
  normal-world recordings on rsprox.com, from the arrival:
  [be4024c7](https://rsprox.com/recordings/be4024c7792b44e69dfc38272648832b/) t2497-2504,
  [59a6ff70](https://rsprox.com/recordings/59a6ff70e49b49f29d121f34b536292e/) t5729-5736,
  [961aabd8](https://rsprox.com/recordings/961aabd82f464a089db149b78f3ab163/) t1025-1032 (all revision 243) and
  [491323d8](https://rsprox.com/recordings/491323d8b48845ae80855a6025cdb6b3/) t4971-4978 (242).
- **Rashiliyia's tomb.** The bone key: line one, then a tick later the stage, varbit 8180 and sound 2410. The
  ancient gate opens for two ticks with sound 69. The rocks are two moves each way with their lines (down
  t4086-4093, up t4891-4897). Each bone is sequence 832 with an object box and a per-player door leaf (2248-2250);
  after the third the doors open by themselves (2251/2252, sound 46) and walk the player in (t4591-4599). The
  tomb exit's Open is always locked; the bone key lets the player out (t4902-4911).
- **Nazastarool.** The dolmen's box with a camera shake and sound 1678; the zombie six ticks after its continue, "Who
  dares disturb Rashiliyia's rest?" then "I am Nazastarool! Prepare to die!" (t4605-4616). Each death box comes seven
  ticks after the death animation, and the next form rises on the tick that box closes (be4024c7 t2265, t2326; 59a6ff70
  t5465, t5512; 961aabd8 t756, t823; 491323d8 t4789). They rise on varying tiles round the dolmen: thirteen different
  tiles in this capture's three rises and twelve on rsprox.com, normal worlds
  ([be4024c7](https://rsprox.com/recordings/be4024c7792b44e69dfc38272648832b/) t2135, t2265, t2326,
  [59a6ff70](https://rsprox.com/recordings/59a6ff70e49b49f29d121f34b536292e/) t5415, t5465, t5512,
  [961aabd8](https://rsprox.com/recordings/961aabd82f464a089db149b78f3ab163/) t648, t756, t823, all revision 243, and
  [491323d8](https://rsprox.com/recordings/491323d8b48845ae80855a6025cdb6b3/) t4556, t4726, t4789, 242). Ours picks one
  of the thirteen for every form. The six ticks after the dolmen's own box differ from the recordings: see Not covered.
  Between a form's fall and its box, a click on the dolmen opens the dolmen's box again; live does so on four of seven
  recorded clicks (see Not covered). The shake ends eleven ticks after the dolmen's box (be4024c7 t2330, t2421; 961aabd8
  t649, t757, t825), or as he rises if that is later (four of the five rises under Not covered). The dead form lies
  there until its box (be4024c7 t2258). No form drops the remains: after the ghost, the chat lines, then the two boxes,
  and an owned ground item 609 on 2893,9487 for 200 ticks (t4837-4842). Taking it sets 14 (t4850).
- **The ending.** The remains on Bervirius' dolmen: the object box, the mist at 2767,9367, Rashiliyia (5352) for
  her two lines, then "Without warning the spirit of Rashiliyia disappears.", the mist again and the completion
  (t5245-5257). The scroll lists "2 Quest Points", "Access to Shilo Village", "3,875 Crafting XP".
- **Yanni Salika.** He pays on the continue of his line with "You sell the <name> for <N> gold." (t5598-5646).
- **The strange looking stone.** The chisel on it plays 827, and a tick later the plaque comes with its object box
  and 5 Crafting XP (be4024c7 t1029-1030). The Wiki's 9 Crafting is needed; after the quest it is only "You notice
  nothing significant about this."
- **XP.** The drops are whole points, so a fraction shows as the number above or below it. The bone beads drop 4 or 3
  and the Beads of the Dead 3 or 4 (be4024c7 t1610, t1617; c01f812a t5573, t5581): 3.5 Crafting XP each, the half
  inferred. The bone key drops 4 (be4024c7 t1987, 59a6ff70 t5265, 491323d8 t4407, 961aabd8 t525), which rules 3 out, and
  the Wiki's rounded 3 rules 4 out: 3.5 again, inferred from the other two. The climb down the fissure is 3 Agility XP
  (all five: be4024c7 t1008, 59a6ff70 t4075, c01f812a t4210, 0854cee5 t27076, 491323d8 t2922; Wiki), a fall from the
  bridge 1 (all five: be4024c7 t1478, t2656; f4b5faa8 t2208; c01f812a t4769, t5000). A logout part-way through the climb
  or the fall lands the player at its end without the stage or the hits, and without that XP. The narrow
  gap is 1 Agility XP, the loose rocks 1.5 (2 at be4024c7 t1086, 1 at c01f812a t4358 and 491323d8 t3110) and the rocks
  in Rashiliyia's tomb 0.5 each way (0 then 1 at be4024c7 t2036, t2485; 1 then 0 at 491323d8 t4453, t4957). The
  recordings, by their first eight letters, all of normal worlds on rsprox.com:
  [be4024c7](https://rsprox.com/recordings/be4024c7792b44e69dfc38272648832b/) (revision 243),
  [59a6ff70](https://rsprox.com/recordings/59a6ff70e49b49f29d121f34b536292e/) (243),
  [c01f812a](https://rsprox.com/recordings/c01f812a6820446b8548e7fba08ddf07/) (243),
  [961aabd8](https://rsprox.com/recordings/961aabd82f464a089db149b78f3ab163/) (243),
  [f4b5faa8](https://rsprox.com/recordings/f4b5faa8dee14ade869d24513e9f9d26/) (243),
  [0854cee5](https://rsprox.com/recordings/0854cee583594b4780c42e46a87c517e/) (243) and
  [491323d8](https://rsprox.com/recordings/491323d8b48845ae80855a6025cdb6b3/) (242).

## Recorded differences (Wiki values kept)

- Crafting the beads, the necklace and the bone key: the Wiki's 20 Crafting.

## Not covered

- The tomb exit's "You get a sense that something seems incomplete.": the Wiki lists it under "Unknown condition". The four
  recordings above leave at stage 14 with Rashiliyia's remains taken, without it, and the server never sends it.
- Ours: the courtyard mist's and the zombie gas's chances (the capture shows one of each; the Wiki says "a
  chance"); the number of Mosol's undead (1-3: the capture shows three and one); his undead going after 500 ticks;
  "Don't warn me again" being remembered; the crystal's brighter tiers and their distances.
- One of each find: the plaque only "if unowned" (Wiki, Strange looking stone), the sacks' scroll once (Wiki, Old
  sacks), the pommel again "if lost" (Wiki, Sword pommel). An item counts while it is carried, worn, in any bank tab, on
  a steel key ring (the bone key) or on the floor, and so does what is made from it (beads, shard, key); a bank
  placeholder doesn't. Ours: a copy in the player's grave or Death's Office doesn't count either, as the way to a grave
  in Rashiliyia's tomb needs the beads; it is gone once the find is given again (`gravestones:discard`).
- Ours, with no public recording: refusing the plaque and the two scrolls to a full inventory before anything is
  taken, the words for too low a Crafting level at the stone, the sacks' "You notice nothing significant about this."
  and the dolmen leaving out the box of a find the player still has.
- Not captured: the smashed table and raft, the waterfall rocks, reading or dropping the stone-plaque, dropping the crystal, pommel or beads, the loose rocks' falling ceiling.
- Yanni's fifth quote-menu option ("Is there anything else interesting to do around here?") lives on One Small
  Favour's page; the stage-9 Trufitus lines that differ from stage 8 are not split out.
- When a form rises after the dolmen's own box: ours takes six ticks from the tick the box closes, and none of the five
  rises on rsprox.com does. Four take five (59a6ff70 t5410 to t5415, 961aabd8 t643 to t648, 491323d8 t4551 to t4556 and
  t4721 to t4726) and one takes seven (be4024c7 t2128 to t2135). No recording shows why they differ. This capture has six
  from the continue (t4606 to t4612). In 59a6ff70, 491323d8 (both) and be4024c7 the shake ends on that rise, so ours ends
  it a tick off as well.
- The dolmen clicked between a form's death and its box: live opens the dolmen's box on four recorded clicks (54, 58, 84
  and 98 ticks after the form rose: be4024c7 t2319, 961aabd8 t814, be4024c7 t2410, 961aabd8 t746) and says "The dolmen
  remains silent." on three (114, 119 and 122: 961aabd8 t937, be4024c7 t2254, t2257). No recording shows why: the ticks
  since the form rose, the ticks since the player's first cast at it and the number of casts each separate the two
  groups. Ours always opens the box.
- Ours, with no public recording: "The dolmen remains silent." while a form rises or fights, and a rise, a death box or
  the curse still to come being off once the player has left the tomb or died (the dolmen goes on from the forms beaten).

## Runs

### 2026-11-16 · agent · claude-opus-5-5

- **Start:** checkpoint stages set with `::quest`, on the worktree's server (agent MCP over HTTP).
- **Route:** the cart's warning and climb before the quest, the cold gate's Yes and the drag into the courtyard
  (the mist rose there), Mosol's Follow after the quest, the spade's Dig at stage 3, and Trufitus's two
  post-quest talks.
- **Result:** each matched the capture's lines and tiles; the stage went 15 -> 16 -> 17 at Trufitus.
- **Not checked:** a fresh run start to finish with Quest Helper.
