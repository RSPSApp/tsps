---
quest: Forgettable Tale...
key: forgettable_tale
status: untested
tested:
tester:
model:
commit:
cache:
start:
travel:
---

# Forgettable Tale...

## Against live

The rsprox.com quest key returned six events in five normal-world recordings (A-E). Searching the title as text
found those five too. "Kelda hop" also found F and H. G covers the archive and I a separate quest.
A search for the second answer below returned 908 menu scripts. Searches for "Look a little harder!",
"Have you been able to deliver that letter yet" and "Talk about multicannon schematics." returned no hits.
On rsprox.net, message searches for those phrases, the second answer, "Kelda hop", "Kelda seed" and
"Forgettable Tale" found no matching submission. These searches cannot rule out other public recordings.

| | Recording | World, revision | The quest |
| --- | --- | --- | --- |
| A | [`3038ef54`](https://rsprox.com/recordings/3038ef54154c46ea9989051591be23bb/?from=1400&to=6651) | 547, 242 | ticks 1400-6651: the start to the Red Axe's first talk |
| B | [`f0da29f3`](https://rsprox.com/recordings/f0da29f3acf84751a16bf9cf54d3e906/?from=10370&to=16885) | 377, 243 | ticks 10370-16872: the start to the end |
| C | [`327b24a2`](https://rsprox.com/recordings/327b24a21c014aa1ae5d4efdccc117b8/?from=100&to=2110) | 311, 243 | ticks 102-2104: the brewed stout to the end |
| D | [`13805143`](https://rsprox.com/recordings/138051431dec44398b88a3d836df84a0/?from=1370&to=1700) | 531, 243 | start and request |
| E | [`179baf67`](https://rsprox.com/recordings/179baf6748454011ad1770edf5cf495f/?from=11559&to=11835) | 327, 243 | 11559-11585 Veldaban, 11830 reward |
| F | [`462c4b27`](https://rsprox.com/recordings/462c4b27737d454a9931ec754ad71435/?from=2858&to=3600) | 311, 243 | 2858-3096 reminder and exchange, 3230-3582 Khorvak, Gauss and Rind |
| G | [`174c8983`](https://rsprox.com/recordings/174c8983604340598e46167e0051fae1/?from=9613&to=9790) | 351, 242 | ticks 9613-9786: back into the archive by the southern cart, and the report |
| H | [`829dc687`](https://rsprox.com/recordings/829dc68753894a83b73424f8b3191bb8/?from=345&to=464) | 311, 243 | growth message and 823 to 8 (346), harvest (353), vat 736 to 68 (462) |
| I | [`0aa6caa3`](https://rsprox.com/recordings/0aa6caa37b274465b89edc1f63b2a2e1/?from=2957&to=2959) | 512, 243 | direct click on Khorvak 4895 (2957), schematics question (2958) |

The quest is `server/plugins/quests/quests/ForgettableTale.Quest.js` with `server/plugins/quests/forgettabletale/`; the vat is
[Brewing](../../brewing.md)'s and the station's carts are the [Keldagrim minecarts](../../keldagrim.md)'. Checked by
`server/tests/forgettable-tale-*.test.cjs`: `forgettable-tale-playthrough` plays it from start to end by the client's packets, each click
once; `-talks` and `-old-saves` talk by packets too; `-talk-exits` starts some boxes and rides from the plugin's own events, and
`-chat-heads` gives the page's lines to the dialogue player one after another.

### Varbit 822 (varp 521)

| Value | Comes with | Ticks |
| --- | --- | --- |
| 10 | the player's Continue of "May Guthix protect you!", with the start message | A 1497, B 10459, D 1399 |
| 20 | "I'll shtop, right after you get me shome of the good shtuff!" | A 1603, D 1529 |
| 30 | the first Kelda seed, as his talk closes | A 1685, B 10629, D 1613 |
| 40 | "Thank you! Your advice is much appreciated!" to Rind | A 2640, B 11483 |
| 50 | the hops in hand | A 4559, B 13230, H 353 |
| 60 | the glass of stout | A 5849, B 14743, C 121 |
| 65 | the stout given | A 5906, B 14796, C 191 |
| 70 | the tale's last line | A 6010, B 14886, C 285 |
| 80 | the cart conductor's talk closes | A 6094, B 14970, C 357 |
| 100 | "Thanks! I'll investigate the tunnel immediately!" to the director, with varbit 825 to 1 | A 6201, B 15078, C 465 |
| 105, 110 | the first chasm's end; the way out of the Red Axe's room (ours: 110 at the end of their talk) | B 15428, 15556; C 796, 925 |
| 115, 118 | the archive; the way on from it (ours: 118 once its papers are read, 115 not at all) | B 15827, 15932; C 1184, 1239 |
| 119, 120 | the last chasm's end, and three ticks later, with varbit 825 back to 0 (ours: 120 with the last line of the Red Axe's meeting, and 825 stays) | B 16283, 16286; C 1527, 1530 |
| 130 | "Watch out kebabs, I come for you!" | B 16598, C 1865, E 11582 |
| 140 | the reward | B 16859, C 2102, E 11830 |

The seeds' varbits: 829, 831 and 830 as each of the drinking buddies is asked ("I might... oh yesh", "Oh, I've got a sheed you
might like to borrow!" and the player's answer to Gauss's toast), 826, 828 and 827 with their seeds. Varbit 838 comes with the
beer. That Khorvak or Gauss has been asked is not saved: after a login they are asked anew.

### What each recording shows of the talks

| Talk | Ticks |
| --- | --- |
| Veldaban's offer | A 1395-1493, B 10359-10456, D 1291-1395 |
| the drunken dwarf, without and with the beer | A 1565-1681, B 10527-10626, D 1477-1609 |
| the rowdy dwarf's request: "some broken glass", "a white apron", "a brown toy horsey" | A 1728-1768, B 10656-10696, D 1630-1679 |
| his second talk, the item brought | A 2126-2161, B 10997-11028, F 3085-3096 |
| Khorvak, on the seeds at once and a stout for his | A 2272-2342, B 11133-11193, F 3230-3298 |
| Gauss and the toast | A 2520-2572, B 11376-11420, F 3469-3522 |
| Rind's advice | A 2599-2640, B 11454-11483, F 3547-3579 |
| the stout and the tale | A 5884-6010, B 14778-14886, C 169-285 |
| the cart conductor (2392 alone) | A 6070-6091, B 14950-14967, C 332-353 |
| the company director: Blue Opal's | C 429-465 |
| the company director: Yellow Fortune's | A 6167-6201, B 15048-15078 |
| the Red Axe's own, listened to | A 6561-6651, B 15441-15531, C 808-898 |
| Veldaban and the kebabs | B 16573-16602, C 1841-1868, E 11559-11585 (13963 at 11582) |

D asks for a brown toy horsey at 1671. NPC 2393 repeats the full request with animation 601 at D 2367,
2397, 14919 and 32670 and F 2858 and 3085. Without the item, Continue opens menu 219
("I'm still looking for that." / "I really don't know where to look.") at D 2371, 2401, 14923 and 32672
and F 2862. Walking away closes it (D 2373, F 2864). F returns with the horsey, gets the handover line
at 3092 and seed bit 826 at 3096. Despite the Wiki's advice to wait a few minutes, revisiting keeps the
request. The replacement trigger and both selections remain unobserved. The first answer uses the transcript's
"Look a little harder!" and the second ends after the player's line here. Keeping the request for other items
is an inference.

The quest overrides 199 NPC/speaker/text keys (189 distinct texts, 190 text/animation pairs).
Other keys use the shared lookup, including 588 for "Of course." with Elstan, then the default 589.
The packet tests cover all 28 director greetings with corresponding memberships and four conductors.

### The Kelda hops and stout

The patch (varbit 823) is raked, planted, grown and picked as a hops patch: `Patch.ForgettableTale.js` has the ticks. The hops are
grown on the fourth of the player's five-minute growth ticks (A 2678-4328, B 11518-13167) and trained Barbarian farmers can plant by hand.

The stout is done on the third or the fourth growth tick after the yeast, and its second stage (vat 70) shows on one before. Three
runs are recorded. The third is one player's over four recordings: H, [`bda3c7df`](https://rsprox.com/recordings/bda3c7df5aff422db964d356a6f7099f/?from=264&to=264),
[`57748608`](https://rsprox.com/recordings/5774860818394976b70ef582f0b7e6e5/?from=199&to=199) and C.

| Run | Yeast (69) | Second stage (70) | Done (71) |
| --- | --- | --- | --- |
| A | 4677 | 4835, the first growth tick | 5829, the third |
| B | 13369 | 14169, the second | 14659, the third |
| H to C | H 505 | `57748608` 199, the third (still 69 after H 837 and `bda3c7df` 264) | C 102, the fourth |

C 102 is about a minute after that growth tick was due: the player had just logged in. Both are rolled once, with the yeast; the odds are ours.

H also shows the pick (animation 2292 and sound 2437 at 350, XP at 353). Brewing handles the vat sequence 11743, sound 2444 and item box at 461-462.

### The archive's papers

A box, and with its Continue the paper (B 15887-15921, C 1195-1229): the employee records in 8910 at 1904,4967, the letter in 8914 and the
report in 8915. Once the records are found, the other 21 bookcases have "no other books about the Red Axe" (A 13133-13137, the one at
1907,4967). The crate of lists (8916) is not needed to go on (C 1232).

## Not as live

- **Still to come**, compared with the recordings and not built yet:
  - as scenes, which are lines and moves here: the way from Veldaban past the statue to the drunken dwarf's door (A 1497-1565, B
    10459-10527, D 1399-1477), the toast with Gauss (A 2566-2572, B 11415-11420) and the drunken dwarf's tale (A 5948-5995, C 227-273);
  - as scenes, which are lines and a move here: the Red Axe's meeting (B 16283-16476, C 1527-1718) and the end in the Laughing Miner (B
    16691-16859, C 1936-2102, E 11662-11830).
- **The patch and the stout:** a swing of the rake that pulls nothing (A 2661-2669) is not there. The archive book's later pages, which B and C do not open, are the
  Wiki's words.
- **The closed tunnel** between the cart ride in and the last chasm has its junctions, platforms and boxes
  (`Junctions.ForgettableTale.js`), but each ride is a move to its end, the Red Axe's first talk is a talk and not a scene that is
  listened to, and the camera over each chasm is not there. Live refuses a teleport down there ("You cannot teleport from down here,
  you need to go back up to Keldagrim first.", A 7136, G 9783); here it is the only way out before the end, so it is allowed.
- **Not sent**, all shared code: busy (varbit 12393) with the talks, boxes and scenes; varbit 16741 to 0 and back on recorded stage changes; client
  script 4871 as the quest starts; and at the reward varp 456 (0 to -50 to 0) and scripts 5931 and 4871 (B 16859, E 11830).
- **Not seen in the public samples checked**, so the Wiki's words without a quest-specific override (Transcript:Forgettable Tale..., revid 15278851):
  Veldaban's refusals, his repeats and his words after the quest; the drunken dwarf without a beer the second time; Khorvak's and Gauss's second talks; Rind's later talks, his letter and Elstan; what is said of lost
  seeds, hops and stout; the crate of lists; the barmaid's and the barman's talks. The journal's words are ours.
- **Inferred, not recorded:**
  - the director's greetings. Three are recorded: Blue Opal's "Hello again" (C 429), Yellow Fortune's "Hello again" (A 6167) and
    "Welcome back" (B 15048). That all seven directors have the same four, two unseen in these samples, and that they are drawn evenly, is from
    The Giant Dwarf's transcript;
  - "a", "an" or "some" before the items the rowdy dwarf is not recorded asking for, and that only the broken glass is answered as easy
    to get;
  - that Gauss's question counts as asked with either answer; the recordings have the one of a player with a glass.
- **Ours:**
  - the stout's odds: even for the third and the fourth growth tick, and for the ones before it for the second stage. The three runs show
    only that both vary;
  - another bookcase of the archive, searched before the records are found, answers as any plain bookcase does; what live says is not recorded;
  - the walk away is recorded. Extending cancellation to other interruptions is local. A tale broken off is told again without another stout until the player logs out; after that the barmaid
    gives another;
  - Kelda seeds lost after Rind's leave come back from the drunken dwarf, one a talk, up to the four given; the Wiki has that talk before the
    leave only;
  - Rind can offer the letter and pay two marrentill seeds even before planting. An interrupted
    yes leaves the offer open until handover. Only an accepted delivery at stage 5 or 6 qualifies, even with a spare letter.
    Refusal, payment and harvest close it;
  - Khorvak's "Talk about multicannon schematics." goes over to Between a Rock...'s own talk with him. I shows direct entry only;
  - the refusal to plant below level 17 Farming, in Farming's own words. Neither level is asked for at the start (Wiki, Forgettable Tale...,
    revid 15413443: 22 Cooking for the brew and 17 Farming, both boostable, neither needed to start); no such player was seen in these samples.
  - the director's "Do you have any more tasks for me?" still ends at the menu.
